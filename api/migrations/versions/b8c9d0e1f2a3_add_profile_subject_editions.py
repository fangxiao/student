"""add_profile_subject_editions

Revision ID: b8c9d0e1f2a3
Revises: a7b8c9d0e1f2
Create Date: 2026-12-24 13:45:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b8c9d0e1f2a3"
down_revision: str | None = "a7b8c9d0e1f2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "student_profiles",
        sa.Column(
            "school_system",
            sa.String(length=8),
            nullable=False,
            server_default="6-3",
        ),
    )
    op.add_column(
        "student_profiles",
        sa.Column(
            "subject_editions_json",
            sa.JSON(),
            nullable=False,
            server_default="{}",
        ),
    )


def downgrade() -> None:
    op.drop_column("student_profiles", "subject_editions_json")
    op.drop_column("student_profiles", "school_system")
