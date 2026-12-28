"""add_snap_sessions_table

Revision ID: c9d0e1f2a3b4
Revises: b8c9d0e1f2a3
Create Date: 2026-12-25 15:25:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c9d0e1f2a3b4"
down_revision: str | None = "b8c9d0e1f2a3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "snap_sessions",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("student_profile_id", sa.String(length=32), nullable=False),
        sa.Column("platform_session_id", sa.String(length=64), nullable=False),
        sa.Column("subject", sa.String(length=32), nullable=False, server_default="数学"),
        sa.Column("title", sa.String(length=128), nullable=False, server_default="拍题讲题"),
        sa.Column("image_urls_json", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("messages_json", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["student_profile_id"], ["student_profiles.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_snap_sessions_student_profile_id", "snap_sessions", ["student_profile_id"]
    )
    op.create_index(
        "ix_snap_sessions_platform_session_id", "snap_sessions", ["platform_session_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_snap_sessions_platform_session_id", table_name="snap_sessions")
    op.drop_index("ix_snap_sessions_student_profile_id", table_name="snap_sessions")
    op.drop_table("snap_sessions")
