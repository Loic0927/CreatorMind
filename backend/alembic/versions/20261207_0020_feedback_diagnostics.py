"""Persist feedback rejection reasons and TikTok generation logs."""

import sqlalchemy as sa
from alembic import op

revision = "20261207_0020"
down_revision = "20261125_0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("ai_generation_log") as batch:
        batch.alter_column("status", existing_type=sa.String(16), type_=sa.String(64), existing_nullable=False)
        batch.alter_column("tracked_post_id", existing_type=sa.String(36), nullable=True)
        batch.add_column(sa.Column("tiktok_tracked_post_id", sa.String(36), nullable=True))
        batch.create_foreign_key(
            "fk_ai_generation_log_tiktok_post",
            "tiktok_tracked_posts",
            ["tiktok_tracked_post_id"],
            ["id"],
            ondelete="CASCADE",
        )
        batch.create_index("ix_ai_generation_log_tiktok_tracked_post_id", ["tiktok_tracked_post_id"])


def downgrade() -> None:
    logs = sa.table("ai_generation_log", sa.column("tracked_post_id"), sa.column("status"))
    op.execute(logs.delete().where(logs.c.tracked_post_id.is_(None)))
    op.execute(logs.update().where(logs.c.status.like("invalid:%")).values(status="invalid"))
    with op.batch_alter_table("ai_generation_log") as batch:
        batch.drop_index("ix_ai_generation_log_tiktok_tracked_post_id")
        batch.drop_constraint("fk_ai_generation_log_tiktok_post", type_="foreignkey")
        batch.drop_column("tiktok_tracked_post_id")
        batch.alter_column("tracked_post_id", existing_type=sa.String(36), nullable=False)
        batch.alter_column("status", existing_type=sa.String(64), type_=sa.String(16), existing_nullable=False)
