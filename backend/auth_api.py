import logging
import os
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy import delete, select

from backend.auth import (
    AuthenticatedUser,
    ai_processing_consent_at,
    create_login_code,
    get_account_context,
    invalid_reviewer_credentials,
    normalize_email,
    require_user,
    revoke_session,
    set_ai_processing_consent,
    sign_in_with_reviewer_password,
    update_account_context,
    verify_login_code,
)
from backend.config import is_production
from backend.services.account_context import (
    AccountContextFields,
    context_as_dict,
    preview_context,
    serialize_account_context,
    suggest_context_from_posts,
)
from backend.services.account_media_cleanup import complete_media_cleanup
from backend.services.email_login import (
    EmailDeliveryError,
    reviewer_login_code_matches,
    reviewer_login_enabled_for,
    send_login_code,
)
from backend.services.instagram_sync import request_account_sync
from backend.services.reviewer_login import MAX_REVIEWER_PASSWORD_LENGTH
from backend.storage.database import session_factory
from backend.storage.oci_object_storage import oci_storage_enabled
from backend.storage.sql_models import (
    AccountMediaCleanupJobRecord,
    AIGenerationLogRecord,
    AuthSessionRecord,
    InsightTextCacheRecord,
    InstagramCommentRecord,
    InstagramConnectionRecord,
    InstagramInsightCollectionJobRecord,
    InstagramInsightSnapshotRecord,
    InstagramMediaRecord,
    LoginCodeRecord,
    MediaAssetRecord,
    OAuthStateRecord,
    PostDraftRecord,
    PostPublicationRecord,
    PredictionHistoryRecord,
    TikTokConnectionRecord,
    TikTokOAuthStateRecord,
    TrackedPostRecord,
    UserRecord,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])


class ReviewerPasswordRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            try:
                return await handler(request)
            except RequestValidationError:
                # FastAPI's default validation response can echo submitted input.
                raise invalid_reviewer_credentials() from None

        return handle


reviewer_router = APIRouter(route_class=ReviewerPasswordRoute)


class EmailRequest(BaseModel):
    email: str
    intent: Literal["sign_in", "sign_up"] = "sign_in"


class VerifyCodeRequest(BaseModel):
    email: str
    code: str = Field(pattern=r"^\d{6}$")
    intent: Literal["sign_in", "sign_up"] = "sign_in"
    privacy_terms_accepted: bool = False
    ai_processing_consent: bool = False
    age_16_confirmed: bool = False
    privacy_policy_version: str | None = None
    terms_version: str | None = None


class ReviewerPasswordRequest(BaseModel):
    email: str
    password: SecretStr = Field(min_length=1, max_length=MAX_REVIEWER_PASSWORD_LENGTH)


PRIVACY_POLICY_VERSION = "2026-12-08"
TERMS_VERSION = "2026-12-08"


class AccountContextRequest(BaseModel):
    account_theme: str = Field(default="", max_length=300)
    about_this_account: str = Field(default="", max_length=3000)
    target_audience: str = Field(default="", max_length=2000)
    tone_keys: list[str] = Field(default_factory=list, max_length=3)
    tone_other: str = Field(default="", max_length=120)
    content_formats: list[str] = Field(default_factory=list, max_length=5)
    caption_language: str = Field(default="auto", max_length=40)
    primary_category: str = Field(default="", max_length=40)
    primary_category_other: str = Field(default="", max_length=120)
    audience_age_ranges: list[str] = Field(default_factory=list, max_length=7)
    preferred_hashtags: list[str] = Field(default_factory=list, max_length=10)


def _consent_payload(user_id: str) -> dict:
    consented_at = ai_processing_consent_at(user_id)
    return {
        "ai_processing_consented": consented_at is not None,
        "ai_processing_consented_at": consented_at.isoformat() if consented_at else None,
    }


def _login_response(
    user: UserRecord, token: str, expires_at: datetime, background_tasks: BackgroundTasks | None
) -> dict:
    if background_tasks is not None:
        background_tasks.add_task(request_account_sync, user.id)
    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_at": expires_at.isoformat(),
        "user": {"id": user.id, "email": user.email, **_consent_payload(user.id)},
    }


@router.post("/request-code")
def request_code(payload: EmailRequest) -> dict:
    email = normalize_email(payload.email)
    factory = session_factory()
    with factory() as session:
        account_exists = session.scalar(select(UserRecord.id).where(UserRecord.email == email)) is not None

    if payload.intent == "sign_in" and not account_exists:
        raise HTTPException(
            status_code=404,
            detail={"code": "account_not_found", "message": "No account exists for this email. Create one first."},
        )
    if payload.intent == "sign_up" and account_exists:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "account_exists",
                "message": "An account already exists for this email. Sign in instead.",
            },
        )

    code = create_login_code(email)
    reviewer_login = reviewer_login_enabled_for(email)
    if reviewer_login:
        logger.info("review_login_code_requested email=%s", email)
    else:
        try:
            send_login_code(email, code)
        except EmailDeliveryError as exc:
            raise HTTPException(status_code=503, detail={"code": "email_unavailable", "message": str(exc)}) from None
    response = {"sent": True, "message": "Check your email for a six-digit sign-in code."}
    if not reviewer_login and not is_production() and not os.getenv("POSTBRIDGE_SMTP_HOST"):
        response["development_code"] = code
    return response


@router.post("/verify-code")
def verify_code(payload: VerifyCodeRequest, background_tasks: BackgroundTasks = None) -> dict:
    email = normalize_email(payload.email)
    if payload.intent == "sign_up" and not (payload.privacy_terms_accepted and payload.ai_processing_consent):
        raise HTTPException(
            status_code=400,
            detail={
                "code": "registration_consent_required",
                "message": "Accept the Privacy Policy, Terms, and AI processing notice to create an account.",
            },
        )
    legal_versions = None
    if payload.intent == "sign_up":
        if not payload.age_16_confirmed:
            raise HTTPException(
                status_code=400,
                detail={"code": "age_confirmation_required", "message": "Confirm that you are at least 16 years old."},
            )
        legal_versions = (PRIVACY_POLICY_VERSION, TERMS_VERSION)
        if (payload.privacy_policy_version, payload.terms_version) != legal_versions:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "legal_version_mismatch",
                    "message": "Update or reload Post Bridge and review the current Privacy Policy and Terms.",
                },
            )
    reviewer_login = reviewer_login_enabled_for(email)
    if reviewer_login:
        logger.info("review_login_verification_attempted email=%s", email)
    user, token, expires_at = verify_login_code(
        email,
        payload.code,
        intent=payload.intent,
        ai_processing_consent=payload.ai_processing_consent,
        legal_versions=legal_versions,
        reviewer_code_match=reviewer_login_code_matches(payload.code) if reviewer_login else None,
    )
    if reviewer_login:
        logger.info("review_login_verified email=%s", email)
    return _login_response(user, token, expires_at, background_tasks)


@reviewer_router.post(
    "/reviewer-password",
    responses={
        401: {"description": "Invalid credentials"},
        429: {"description": "Too many attempts"},
        "4XX": {"description": "Request rejected"},
    },
)
def verify_reviewer_password(payload: ReviewerPasswordRequest, background_tasks: BackgroundTasks) -> dict:
    user, token, expires_at = sign_in_with_reviewer_password(payload.email, payload.password.get_secret_value())
    return _login_response(user, token, expires_at, background_tasks)


router.include_router(reviewer_router)


@router.get("/session")
def session(user: AuthenticatedUser = Depends(require_user)) -> dict:
    return {"user": {"id": user.id, "email": user.email, **_consent_payload(user.id)}}


@router.get("/ai-processing-consent")
def ai_processing_consent(user: AuthenticatedUser = Depends(require_user)) -> dict:
    return _consent_payload(user.id)


@router.post("/ai-processing-consent")
def grant_ai_processing_consent(
    user: AuthenticatedUser = Depends(require_user),
    background_tasks: BackgroundTasks = None,
) -> dict:
    set_ai_processing_consent(user.id, True)
    # A consent grant is a write-side event. Queue generated text rather than
    # making the consent request itself wait for Gemini or media downloads.
    if background_tasks is not None:
        from backend.services.insight_refresh import refresh_cached_insights

        background_tasks.add_task(refresh_cached_insights, user.id)
    return _consent_payload(user.id)


@router.delete(
    "/ai-processing-consent", responses={202: {"description": "Account closed; private media cleanup pending"}}
)
def revoke_ai_processing_consent(
    user: AuthenticatedUser = Depends(require_user),
    response: Response = None,
) -> dict:
    return delete_account(user, response)


@router.get("/account-context")
def account_context(user: AuthenticatedUser = Depends(require_user)) -> dict:
    return context_as_dict(get_account_context(user.id))


@router.patch("/account-context")
def save_account_context(
    payload: AccountContextRequest,
    user: AuthenticatedUser = Depends(require_user),
    background_tasks: BackgroundTasks = None,
) -> dict:
    try:
        encoded = serialize_account_context(AccountContextFields(**payload.model_dump()))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    update_account_context(user.id, encoded)
    # Generated analysis includes the saved context in its input hash. Refresh
    # it from this write-side event so read endpoints never need to generate.
    if background_tasks is not None:
        from backend.services.insight_refresh import refresh_cached_insights

        background_tasks.add_task(refresh_cached_insights, user.id, None, True)
    return context_as_dict(encoded)


@router.get("/account-context/suggest")
def suggest_account_context(user: AuthenticatedUser = Depends(require_user)) -> dict:
    factory = session_factory()
    with factory() as session:
        records = session.execute(
            select(InstagramMediaRecord.caption, InstagramMediaRecord.media_type, InstagramMediaRecord.thumbnail_url)
            .join(InstagramConnectionRecord, InstagramConnectionRecord.id == InstagramMediaRecord.account_id)
            .join(TrackedPostRecord, TrackedPostRecord.media_id == InstagramMediaRecord.id)
            .where(InstagramConnectionRecord.user_id == user.id)
            .order_by(InstagramMediaRecord.published_at.desc())
            .limit(10)
        ).all()
    return suggest_context_from_posts(
        [{"caption": row.caption, "media_type": row.media_type, "thumbnail_url": row.thumbnail_url} for row in records]
    )


@router.post("/account-context/preview")
def preview_account_context(payload: AccountContextRequest, user: AuthenticatedUser = Depends(require_user)) -> dict:
    del user
    return preview_context(AccountContextFields(**payload.model_dump()))


@router.post("/logout")
def logout(user: AuthenticatedUser = Depends(require_user)) -> dict:
    revoke_session(user.token_hash)
    return {"logged_out": True}


@router.delete("/account", responses={202: {"description": "Account closed; private media cleanup pending"}})
def delete_account(user: AuthenticatedUser = Depends(require_user), response: Response = None) -> dict:
    factory = session_factory()
    with factory.begin() as session:
        account = session.scalar(select(UserRecord).where(UserRecord.id == user.id).with_for_update())
        has_media = session.scalar(select(MediaAssetRecord.id).where(MediaAssetRecord.user_id == user.id).limit(1))
        if account is not None and (oci_storage_enabled() or has_media is not None):
            session.add(AccountMediaCleanupJobRecord(user_id=user.id, attempts=0, next_attempt_at=datetime.now(UTC)))
        tracked_ids = list(session.scalars(select(TrackedPostRecord.id).where(TrackedPostRecord.user_id == user.id)))
        media_ids = set(session.scalars(select(TrackedPostRecord.media_id).where(TrackedPostRecord.user_id == user.id)))
        connection_ids = list(
            session.scalars(select(InstagramConnectionRecord.id).where(InstagramConnectionRecord.user_id == user.id))
        )
        if connection_ids:
            media_ids.update(
                session.scalars(
                    select(InstagramMediaRecord.id).where(InstagramMediaRecord.account_id.in_(connection_ids))
                )
            )

        # RESTRICT relationships require this order regardless of database
        # cascade timing: publications -> drafts -> media assets.
        session.execute(delete(PostPublicationRecord).where(PostPublicationRecord.user_id == user.id))
        session.execute(delete(PostDraftRecord).where(PostDraftRecord.user_id == user.id))
        session.execute(delete(MediaAssetRecord).where(MediaAssetRecord.user_id == user.id))

        # Delete every record that references tracked posts before deleting the
        # tracked posts themselves. AI logs do not carry a user_id, so they are
        # selected through the owned tracked-post IDs.
        session.execute(
            delete(InstagramInsightCollectionJobRecord).where(InstagramInsightCollectionJobRecord.user_id == user.id)
        )
        if tracked_ids:
            session.execute(delete(AIGenerationLogRecord).where(AIGenerationLogRecord.tracked_post_id.in_(tracked_ids)))
        session.execute(delete(InstagramCommentRecord).where(InstagramCommentRecord.user_id == user.id))
        session.execute(delete(InsightTextCacheRecord).where(InsightTextCacheRecord.user_id == user.id))

        if media_ids:
            session.execute(
                delete(InstagramInsightSnapshotRecord).where(InstagramInsightSnapshotRecord.media_id.in_(media_ids))
            )
        session.execute(delete(TrackedPostRecord).where(TrackedPostRecord.user_id == user.id))
        if media_ids:
            session.execute(delete(InstagramMediaRecord).where(InstagramMediaRecord.id.in_(media_ids)))

        session.execute(delete(PredictionHistoryRecord).where(PredictionHistoryRecord.user_id == user.id))
        session.execute(delete(InstagramConnectionRecord).where(InstagramConnectionRecord.user_id == user.id))
        session.execute(delete(TikTokConnectionRecord).where(TikTokConnectionRecord.user_id == user.id))
        session.execute(delete(TikTokOAuthStateRecord).where(TikTokOAuthStateRecord.user_id == user.id))
        session.execute(delete(AuthSessionRecord).where(AuthSessionRecord.user_id == user.id))
        session.execute(delete(OAuthStateRecord).where(OAuthStateRecord.user_id == user.id))
        session.execute(delete(LoginCodeRecord).where(LoginCodeRecord.email == user.email))
        session.execute(delete(UserRecord).where(UserRecord.id == user.id))
    if not complete_media_cleanup(user.id):
        if response is not None:
            response.status_code = 202
        return {"deleted": False, "status": "pending"}
    return {"deleted": True}
