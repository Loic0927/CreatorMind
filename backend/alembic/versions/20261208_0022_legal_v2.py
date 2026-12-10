"""Record new signup declarations and queue private media deletion."""

import sqlalchemy as sa
from alembic import op

revision = "20261208_0022"
down_revision = "20261208_0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("privacy_policy_version", sa.String(32)))
    op.add_column("users", sa.Column("terms_version", sa.String(32)))
    op.add_column("users", sa.Column("legal_accepted_at", sa.DateTime(timezone=True)))
    op.add_column("users", sa.Column("age_confirmed_at", sa.DateTime(timezone=True)))
    op.create_table(
        "account_media_cleanup_jobs",
        sa.Column("user_id", sa.String(36), primary_key=True),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("next_attempt_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_account_media_cleanup_jobs_next_attempt_at", "account_media_cleanup_jobs", ["next_attempt_at"])


def downgrade() -> None:
    op.drop_table("account_media_cleanup_jobs")
    with op.batch_alter_table("users") as batch:
        batch.drop_column("age_confirmed_at")
        batch.drop_column("legal_accepted_at")
        batch.drop_column("terms_version")
        batch.drop_column("privacy_policy_version")
