from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.storage.sql_models import UserRecord


def current_connection(record, user_id: str):
    return select(record).where(record.user_id == user_id, record.status != "disconnected")


def lock_connection_owner(session: Session, user_id: str) -> bool:
    # Serialize OAuth callbacks even when the user has no connection row yet.
    # Account deletion locks this same row before removing platform data.
    return session.scalar(select(UserRecord.id).where(UserRecord.id == user_id).with_for_update()) is not None
