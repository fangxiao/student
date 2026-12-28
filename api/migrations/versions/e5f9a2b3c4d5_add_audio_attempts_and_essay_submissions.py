"""add_audio_attempts_and_essay_submissions

Revision ID: e5f9a2b3c4d5
Revises: d4e8f1a2b3c4
Create Date: 2026-12-14 16:45:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e5f9a2b3c4d5"
down_revision: str | None = "d4e8f1a2b3c4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "audio_attempts",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("student_profile_id", sa.String(length=32), nullable=False),
        sa.Column("subject", sa.String(length=32), nullable=False),
        sa.Column("mode", sa.String(length=24), nullable=False),
        sa.Column("memory_card_id", sa.String(length=32), nullable=True),
        sa.Column("reference_text", sa.Text(), nullable=False),
        sa.Column("audio_file_id", sa.String(length=256), nullable=True),
        sa.Column("transcript_text", sa.Text(), nullable=True),
        sa.Column("overall_score", sa.Integer(), nullable=True),
        sa.Column("word_scores_json", sa.JSON(), nullable=False),
        sa.Column("ai_feedback_md", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["memory_card_id"], ["memory_cards.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["student_profile_id"], ["student_profiles.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_audio_attempts_student_profile_id",
        "audio_attempts",
        ["student_profile_id"],
        unique=False,
    )
    op.create_index(
        "ix_audio_attempts_created_at",
        "audio_attempts",
        ["created_at"],
        unique=False,
    )

    op.create_table(
        "essay_submissions",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("student_profile_id", sa.String(length=32), nullable=False),
        sa.Column("subject", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=128), nullable=False),
        sa.Column("prompt_text", sa.Text(), nullable=False),
        sa.Column("content_text", sa.Text(), nullable=False),
        sa.Column("draft_image_file_id", sa.String(length=256), nullable=True),
        sa.Column("score", sa.Integer(), nullable=True),
        sa.Column("max_score", sa.Integer(), nullable=False),
        sa.Column("rubric_scores_json", sa.JSON(), nullable=False),
        sa.Column("annotations_json", sa.JSON(), nullable=False),
        sa.Column("polished_md", sa.Text(), nullable=False),
        sa.Column("extracted_cards_json", sa.JSON(), nullable=False),
        sa.Column("kb_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["student_profile_id"], ["student_profiles.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_essay_submissions_student_profile_id",
        "essay_submissions",
        ["student_profile_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_essay_submissions_student_profile_id", table_name="essay_submissions")
    op.drop_table("essay_submissions")
    op.drop_index("ix_audio_attempts_created_at", table_name="audio_attempts")
    op.drop_index("ix_audio_attempts_student_profile_id", table_name="audio_attempts")
    op.drop_table("audio_attempts")
