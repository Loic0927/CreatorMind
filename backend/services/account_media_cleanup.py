"""Delete private account media and retain failed work for the tracking worker."""

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from backend.storage.database import session_factory
from backend.storage.oci_object_storage import delete_private_prefix
from backend.storage.sql_models import AccountMediaCleanupJobRecord

logger = logging.getLogger(__name__)


def complete_media_cleanup(user_id: str, *, due_only: bool = False) -> bool:
    with session_factory().begin() as session:
        query = select(AccountMediaCleanupJobRecord).where(AccountMediaCleanupJobRecord.user_id == user_id)
        if due_only:
            query = query.where(AccountMediaCleanupJobRecord.next_attempt_at <= datetime.now(UTC))
        job = session.scalar(query.with_for_update())
        if job is None:
            return not due_only

        try:
            for root in ("draft-assets", "publication-assets"):
                delete_private_prefix(f"{root}/{user_id}/")
        except Exception as exc:
            job.attempts += 1
            delay = min(3600, 60 * 2 ** min(job.attempts - 1, 6))
            job.next_attempt_at = datetime.now(UTC) + timedelta(seconds=delay)
            logger.warning("account_media_cleanup_pending user_id=%s error_type=%s", user_id, type(exc).__name__)
            return False

        session.delete(job)
        return True


def retry_due_media_cleanup() -> None:
    with session_factory()() as session:
        user_ids = list(
            session.scalars(
                select(AccountMediaCleanupJobRecord.user_id)
                .where(AccountMediaCleanupJobRecord.next_attempt_at <= datetime.now(UTC))
                .order_by(AccountMediaCleanupJobRecord.next_attempt_at)
                .limit(10)
            )
        )
    for user_id in user_ids:
        complete_media_cleanup(user_id, due_only=True)
