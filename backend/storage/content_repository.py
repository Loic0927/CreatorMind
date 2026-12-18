from datetime import UTC, datetime
from functools import lru_cache
from uuid import NAMESPACE_URL, uuid4, uuid5

from sqlalchemy import select

from backend.storage.database import session_factory
from backend.storage.models import (
    InsightTextCache,
    InstagramComment,
    InstagramInsightSnapshot,
    InstagramMedia,
    TrackedPost,
)
from backend.storage.sql_models import (
    InsightTextCacheRecord,
    InstagramCommentRecord,
    InstagramInsightSnapshotRecord,
    InstagramMediaRecord,
    TrackedPostRecord,
)


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def instagram_media_key(account_id: str, provider_id: str) -> str:
    return f"instagram:{uuid5(NAMESPACE_URL, f'instagram:{account_id}:{provider_id}')}"


class ContentRepository:
    def __init__(self) -> None:
        self._local_text_cache: dict[tuple[str, str], InsightTextCache] = {}

    @property
    def persistent(self) -> bool:
        return True

    def upsert_media(self, items: list[InstagramMedia]) -> list[InstagramMedia]:
        factory = session_factory()
        stored = []
        with factory.begin() as session:
            for item in items:
                record = session.scalar(
                    select(InstagramMediaRecord).where(
                        InstagramMediaRecord.account_id == item.account_id,
                        InstagramMediaRecord.instagram_media_id == item.instagram_media_id,
                    )
                )
                if record is None:
                    record = InstagramMediaRecord(**item.model_dump())
                    session.add(record)
                else:
                    for key, value in item.model_dump(exclude={"id", "account_id", "instagram_media_id"}).items():
                        setattr(record, key, value)
                stored.append(self._media(record))
        return stored

    def media_for_account(self, account_id: str) -> list[InstagramMedia]:
        factory = session_factory()
        with factory() as session:
            records = session.scalars(
                select(InstagramMediaRecord).where(InstagramMediaRecord.account_id == account_id)
            ).all()
        return [self._media(item) for item in records]

    def create_tracked(self, user_id: str, media_id: str) -> TrackedPost:
        factory = session_factory()
        with factory.begin() as session:
            record = session.scalar(
                select(TrackedPostRecord).where(
                    TrackedPostRecord.user_id == user_id,
                    TrackedPostRecord.media_id == media_id,
                    TrackedPostRecord.is_active.is_(True),
                )
            )
            if record is None:
                record = TrackedPostRecord(
                    id=str(uuid4()),
                    user_id=user_id,
                    media_id=media_id,
                    is_active=True,
                    started_at=datetime.now(UTC),
                    stopped_at=None,
                )
                session.add(record)
                session.flush()
            return self._tracked(record)

    def tracked(self, user_id: str, active_only: bool = True) -> list[TrackedPost]:
        statement = (
            select(TrackedPostRecord)
            .where(TrackedPostRecord.user_id == user_id)
            .order_by(TrackedPostRecord.started_at.desc())
        )
        if active_only:
            statement = statement.where(TrackedPostRecord.is_active.is_(True))
        factory = session_factory()
        with factory() as session:
            return [self._tracked(item) for item in session.scalars(statement).all()]

    def stop_tracked(self, user_id: str, tracked_id: str, *, account_id: str) -> bool:
        factory = session_factory()
        with factory.begin() as session:
            record = session.scalar(
                select(TrackedPostRecord).where(
                    TrackedPostRecord.id == tracked_id,
                    TrackedPostRecord.user_id == user_id,
                    TrackedPostRecord.media_id.in_(
                        select(InstagramMediaRecord.id).where(InstagramMediaRecord.account_id == account_id)
                    ),
                )
            )
            if record is None:
                return False
            record.is_active = False
            record.stopped_at = datetime.now(UTC)
            return True

    def snapshots(self, media_ids: list[str] | None = None) -> list[InstagramInsightSnapshot]:
        statement = select(InstagramInsightSnapshotRecord)
        if media_ids is not None:
            if not media_ids:
                return []
            statement = statement.where(InstagramInsightSnapshotRecord.media_id.in_(media_ids))
        factory = session_factory()
        with factory() as session:
            records = session.scalars(statement).all()
        return [self._snapshot(item) for item in records]

    def append_snapshot(self, item: InstagramInsightSnapshot) -> InstagramInsightSnapshot:
        factory = session_factory()
        with factory.begin() as session:
            session.add(InstagramInsightSnapshotRecord(**item.model_dump()))
        return item

    def get_text_cache(self, user_id: str, cache_key: str) -> InsightTextCache | None:
        factory = session_factory()
        with factory() as session:
            record = session.scalar(
                select(InsightTextCacheRecord).where(
                    InsightTextCacheRecord.user_id == user_id,
                    InsightTextCacheRecord.cache_key == cache_key,
                )
            )
        return self._text_cache(record) if record else None

    def get_text_caches(self, user_id: str, cache_keys: list[str]) -> dict[str, InsightTextCache]:
        if not cache_keys:
            return {}
        factory = session_factory()
        with factory() as session:
            records = session.scalars(
                select(InsightTextCacheRecord).where(
                    InsightTextCacheRecord.user_id == user_id,
                    InsightTextCacheRecord.cache_key.in_(cache_keys),
                )
            )
            return {record.cache_key: self._text_cache(record) for record in records}

    def upsert_text_cache(self, item: InsightTextCache) -> InsightTextCache:
        factory = session_factory()
        with factory.begin() as session:
            record = session.scalar(
                select(InsightTextCacheRecord).where(
                    InsightTextCacheRecord.user_id == item.user_id,
                    InsightTextCacheRecord.cache_key == item.cache_key,
                )
            )
            values = item.model_dump()
            if record is None:
                session.add(InsightTextCacheRecord(**values))
            else:
                for key, value in values.items():
                    if key not in {"id", "created_at"}:
                        setattr(record, key, value)
        return item

    def upsert_comments(
        self, user_id: str, tracked_post_id: str, items: list[InstagramComment]
    ) -> list[InstagramComment]:
        factory = session_factory()
        with factory.begin() as session:
            for item in items:
                record = session.scalar(
                    select(InstagramCommentRecord).where(
                        InstagramCommentRecord.user_id == user_id,
                        InstagramCommentRecord.provider_id == item.provider_id,
                    )
                )
                values = item.model_dump()
                if record is None:
                    session.add(InstagramCommentRecord(**values))
                else:
                    for key, value in values.items():
                        if key != "id":
                            setattr(record, key, value)
        return items

    def comments(self, user_id: str, tracked_post_id: str | None = None) -> list[InstagramComment]:
        statement = select(InstagramCommentRecord).where(InstagramCommentRecord.user_id == user_id)
        if tracked_post_id is not None:
            statement = statement.where(InstagramCommentRecord.tracked_post_id == tracked_post_id)
        statement = statement.order_by(
            InstagramCommentRecord.like_count.desc(), InstagramCommentRecord.timestamp.desc()
        )
        factory = session_factory()
        with factory() as session:
            records = session.scalars(statement).all()
        return [self._comment(item) for item in records]

    def clear_local_user_cache(self, user_id: str) -> None:
        self._local_text_cache = {key: value for key, value in self._local_text_cache.items() if key[0] != user_id}

    def clear_text_cache_for_user(self, user_id: str) -> None:
        """Remove generated text when a user revokes AI-processing consent."""
        self.clear_local_user_cache(user_id)
        factory = session_factory()
        with factory.begin() as session:
            records = session.scalars(
                select(InsightTextCacheRecord).where(InsightTextCacheRecord.user_id == user_id)
            ).all()
            for record in records:
                session.delete(record)

    @staticmethod
    def _media(item: InstagramMediaRecord) -> InstagramMedia:
        return InstagramMedia(
            id=item.id,
            account_id=item.account_id,
            instagram_media_id=item.instagram_media_id,
            media_type=item.media_type,
            media_url=item.media_url,
            thumbnail_url=item.thumbnail_url,
            permalink=item.permalink,
            caption=item.caption,
            published_at=_utc(item.published_at),
            last_synced_at=_utc(item.last_synced_at),
        )

    @staticmethod
    def _tracked(item: TrackedPostRecord) -> TrackedPost:
        return TrackedPost(
            id=item.id,
            user_id=item.user_id,
            media_id=item.media_id,
            is_active=item.is_active,
            started_at=_utc(item.started_at),
            stopped_at=_utc(item.stopped_at) if item.stopped_at else None,
            first_24h_status=item.first_24h_status,
            first_24h_reason=item.first_24h_reason,
        )

    @staticmethod
    def _snapshot(item: InstagramInsightSnapshotRecord) -> InstagramInsightSnapshot:
        return InstagramInsightSnapshot(
            id=item.id,
            media_id=item.media_id,
            captured_at=_utc(item.captured_at),
            likes=item.likes,
            comments=item.comments,
            saves=item.saves,
            shares=item.shares,
            reach=item.reach,
            views=item.views,
            engagement_rate=item.engagement_rate,
            average_watch_time_ms=item.average_watch_time_ms,
            total_watch_time_ms=item.total_watch_time_ms,
            raw_metrics=item.raw_metrics or {},
            metric_status=item.metric_status or {},
            scheduled_for=_utc(item.scheduled_for) if item.scheduled_for else None,
            milestone_hours=item.milestone_hours,
            source=item.source,
            lateness_seconds=item.lateness_seconds,
        )

    @staticmethod
    def _text_cache(item: InsightTextCacheRecord) -> InsightTextCache:
        return InsightTextCache(
            id=item.id,
            user_id=item.user_id,
            tracked_post_id=item.tracked_post_id,
            cache_key=item.cache_key,
            input_hash=item.input_hash,
            text=item.text,
            model_name=item.model_name,
            created_at=_utc(item.created_at),
            updated_at=_utc(item.updated_at),
            provider=item.provider,
            prompt_version=item.prompt_version,
            facts_json=list(item.facts_json or []),
        )

    @staticmethod
    def _comment(item: InstagramCommentRecord) -> InstagramComment:
        return InstagramComment(
            id=item.id,
            provider_id=item.provider_id,
            user_id=item.user_id,
            tracked_post_id=item.tracked_post_id,
            text=item.text,
            like_count=item.like_count,
            timestamp=_utc(item.timestamp),
            is_owner_reply=item.is_owner_reply,
            fetched_at=_utc(item.fetched_at),
        )


@lru_cache(maxsize=1)
def get_content_repository() -> ContentRepository:
    return ContentRepository()
