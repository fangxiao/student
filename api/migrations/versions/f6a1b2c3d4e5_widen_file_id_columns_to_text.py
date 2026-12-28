"""widen_file_id_columns_to_text

Revision ID: f6a1b2c3d4e5
Revises: e5f9a2b3c4d5
Create Date: 2026-12-18 13:55:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f6a1b2c3d4e5"
down_revision: str | None = "e5f9a2b3c4d5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column(
        "mistakes",
        "image_file_id",
        existing_type=sa.String(length=128),
        type_=sa.Text(),
        existing_nullable=True,
    )
    op.alter_column(
        "questions",
        "diagram_file_id",
        existing_type=sa.String(length=128),
        type_=sa.Text(),
        existing_nullable=True,
    )
    op.alter_column(
        "practice_items",
        "draft_image_file_id",
        existing_type=sa.String(length=128),
        type_=sa.Text(),
        existing_nullable=True,
    )
    op.alter_column(
        "audio_attempts",
        "audio_file_id",
        existing_type=sa.String(length=256),
        type_=sa.Text(),
        existing_nullable=True,
    )
    op.alter_column(
        "essay_submissions",
        "draft_image_file_id",
        existing_type=sa.String(length=256),
        type_=sa.Text(),
        existing_nullable=True,
    )


def downgrade() -> None:
    op.alter_column(
        "essay_submissions",
        "draft_image_file_id",
        existing_type=sa.Text(),
        type_=sa.String(length=256),
        existing_nullable=True,
    )
    op.alter_column(
        "audio_attempts",
        "audio_file_id",
        existing_type=sa.Text(),
        type_=sa.String(length=256),
        existing_nullable=True,
    )
    op.alter_column(
        "practice_items",
        "draft_image_file_id",
        existing_type=sa.Text(),
        type_=sa.String(length=128),
        existing_nullable=True,
    )
    op.alter_column(
        "questions",
        "diagram_file_id",
        existing_type=sa.Text(),
        type_=sa.String(length=128),
        existing_nullable=True,
    )
    op.alter_column(
        "mistakes",
        "image_file_id",
        existing_type=sa.Text(),
        type_=sa.String(length=128),
        existing_nullable=True,
    )
