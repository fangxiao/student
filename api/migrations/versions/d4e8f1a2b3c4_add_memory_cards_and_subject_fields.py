"""add_memory_cards_and_subject_fields

Revision ID: d4e8f1a2b3c4
Revises: c7063273a126
Create Date: 2026-12-14 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d4e8f1a2b3c4"
down_revision: str | None = "c7063273a126"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "mistakes",
        sa.Column(
            "error_sub_tags_json",
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'[]'"),
        ),
    )
    op.add_column(
        "study_plan_tasks",
        sa.Column(
            "target_payload_json",
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'{}'"),
        ),
    )
    op.create_table(
        "memory_cards",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("student_profile_id", sa.String(length=32), nullable=False),
        sa.Column("subject", sa.String(length=32), nullable=False),
        sa.Column("card_type", sa.String(length=24), nullable=False),
        sa.Column("knowledge_node_id", sa.String(length=32), nullable=True),
        sa.Column("unit_tag", sa.String(length=64), nullable=True),
        sa.Column("front_md", sa.Text(), nullable=False),
        sa.Column("back_md", sa.Text(), nullable=False),
        sa.Column("payload_json", sa.JSON(), nullable=False),
        sa.Column("source_type", sa.String(length=24), nullable=False),
        sa.Column("mastery_level", sa.Integer(), nullable=False),
        sa.Column("review_stage", sa.Integer(), nullable=False),
        sa.Column("next_review_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["knowledge_node_id"], ["knowledge_nodes.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["student_profile_id"], ["student_profiles.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_memory_cards_profile_due",
        "memory_cards",
        ["student_profile_id", "next_review_at"],
        unique=False,
    )
    op.create_index(
        "ix_memory_cards_profile_subject",
        "memory_cards",
        ["student_profile_id", "subject", "card_type"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_memory_cards_profile_subject", table_name="memory_cards")
    op.drop_index("ix_memory_cards_profile_due", table_name="memory_cards")
    op.drop_table("memory_cards")
    op.drop_column("study_plan_tasks", "target_payload_json")
    op.drop_column("mistakes", "error_sub_tags_json")
