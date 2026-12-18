"""Keep platform connection history and scope posts to their connection."""

import sqlalchemy as sa
from alembic import op

revision = "20261218_0023"
down_revision = "20261208_0022"
branch_labels = None
depends_on = None

CURRENT = sa.text("status <> 'disconnected'")
MEDIA_NAMING = {"uq": "uq_%(table_name)s_%(column_0_name)s"}


def _old_media_constraint() -> str:
    if op.get_context().dialect.name == "sqlite":
        return "uq_instagram_media_instagram_media_id"
    return "instagram_media_instagram_media_id_key"


def upgrade() -> None:
    with op.batch_alter_table("instagram_connections") as batch:
        batch.drop_constraint("uq_instagram_connections_user_id", type_="unique")
        batch.drop_constraint("uq_instagram_connections_instagram_user_id", type_="unique")
        batch.create_unique_constraint("uq_instagram_connections_user_provider", ["user_id", "instagram_user_id"])
        batch.add_column(sa.Column("profile_picture_url", sa.Text()))
    op.create_index("ix_instagram_connections_instagram_user_id", "instagram_connections", ["instagram_user_id"])

    with op.batch_alter_table("tiktok_connections") as batch:
        batch.drop_constraint("uq_tiktok_connections_user_id", type_="unique")
        batch.drop_constraint("uq_tiktok_connections_open_id", type_="unique")
        batch.create_unique_constraint("uq_tiktok_connections_user_provider", ["user_id", "open_id"])
        batch.add_column(sa.Column("username", sa.String(255)))

    for platform in ("instagram", "tiktok"):
        op.create_index(
            f"uq_{platform}_connections_current_user",
            f"{platform}_connections",
            ["user_id"],
            unique=True,
            postgresql_where=CURRENT,
            sqlite_where=CURRENT,
        )

    with op.batch_alter_table("instagram_media", naming_convention=MEDIA_NAMING) as batch:
        batch.drop_constraint(_old_media_constraint(), type_="unique")
        batch.create_unique_constraint("uq_instagram_media_account_provider", ["account_id", "instagram_media_id"])

    with op.batch_alter_table("tiktok_tracked_posts") as batch:
        batch.add_column(sa.Column("connection_id", sa.String(36), nullable=True))
        batch.create_foreign_key(
            "fk_tiktok_tracked_posts_connection", "tiktok_connections", ["connection_id"], ["id"], ondelete="CASCADE"
        )
        batch.drop_constraint("uq_tiktok_tracked_posts_user_video", type_="unique")
        batch.create_unique_constraint("uq_tiktok_tracked_posts_connection_video", ["connection_id", "video_id"])
    # The old schema recorded one connection per user and no open_id on the
    # post. Assign existing history where that connection still exists.
    op.execute(
        """
        UPDATE tiktok_tracked_posts
        SET connection_id = (SELECT id FROM tiktok_connections WHERE user_id = tiktok_tracked_posts.user_id)
        """
    )
    for platform, cache_key in (
        ("instagram", "account_insight:instagram"),
        ("instagram", "reflection:latest-post"),
        ("tiktok", "account_insight:tiktok"),
    ):
        op.execute(
            f"""
            UPDATE insight_text_cache
            SET cache_key = cache_key || ':' || (
                SELECT id FROM {platform}_connections WHERE user_id = insight_text_cache.user_id
            )
            WHERE cache_key = '{cache_key}' AND EXISTS (
                SELECT 1 FROM {platform}_connections WHERE user_id = insight_text_cache.user_id
            )
            """
        )


def downgrade() -> None:
    # Restoring the old uniqueness constraints fails if users have since
    # connected multiple accounts. Retained history must not be discarded.
    for platform, provider_column in (("instagram", "instagram_user_id"), ("tiktok", "open_id")):
        with op.batch_alter_table(f"{platform}_connections") as batch:
            batch.create_unique_constraint(f"uq_{platform}_connections_user_id", ["user_id"])
            batch.create_unique_constraint(f"uq_{platform}_connections_{provider_column}", [provider_column])
            batch.drop_constraint(f"uq_{platform}_connections_user_provider", type_="unique")
        op.drop_index(f"uq_{platform}_connections_current_user", table_name=f"{platform}_connections")

    for cache_key in ("account_insight:instagram", "reflection:latest-post", "account_insight:tiktok"):
        op.execute(f"UPDATE insight_text_cache SET cache_key = '{cache_key}' WHERE cache_key LIKE '{cache_key}:%'")
    with op.batch_alter_table("tiktok_tracked_posts") as batch:
        batch.drop_constraint("uq_tiktok_tracked_posts_connection_video", type_="unique")
        batch.create_unique_constraint("uq_tiktok_tracked_posts_user_video", ["user_id", "video_id"])
        batch.drop_constraint("fk_tiktok_tracked_posts_connection", type_="foreignkey")
        batch.drop_column("connection_id")
    with op.batch_alter_table("instagram_media") as batch:
        batch.drop_constraint("uq_instagram_media_account_provider", type_="unique")
        batch.create_unique_constraint(_old_media_constraint(), ["instagram_media_id"])
    op.drop_index("ix_instagram_connections_instagram_user_id", table_name="instagram_connections")
    with op.batch_alter_table("instagram_connections") as batch:
        batch.drop_column("profile_picture_url")
    with op.batch_alter_table("tiktok_connections") as batch:
        batch.drop_column("username")
