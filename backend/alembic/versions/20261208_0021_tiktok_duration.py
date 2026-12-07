"""Store TikTok Display API's reported video duration."""

import sqlalchemy as sa
from alembic import op

revision = "20261208_0021"
down_revision = "20261207_0020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tiktok_tracked_posts", sa.Column("duration_seconds", sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("tiktok_tracked_posts") as batch:
        batch.drop_column("duration_seconds")
