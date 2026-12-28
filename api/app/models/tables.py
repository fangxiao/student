"""MVP 10 张核心教育业务表（全部以 student_profile_id 挂载，天然支持多角色扩展）。"""

from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, new_id, utcnow


class StudentProfile(Base, TimestampMixin):
    """学生档案（不存真实姓名/学校/身份证，仅存学段/年级/地区/教材与昵称）。"""

    __tablename__ = "student_profiles"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    platform_user_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    nickname: Mapped[str] = mapped_column(String(64), nullable=False)
    stage: Mapped[str] = mapped_column(
        String(16), nullable=False
    )  # primary | middle | high
    grade: Mapped[int] = mapped_column(Integer, nullable=False)  # 1 ~ 12
    region: Mapped[str] = mapped_column(String(64), default="全国通用", nullable=False)
    school_system: Mapped[str] = mapped_column(String(8), default="6-3", nullable=False)
    textbook_version: Mapped[str] = mapped_column(
        String(64), default="人教版", nullable=False
    )
    subject_editions_json: Mapped[dict[str, str]] = mapped_column(
        JSON, default=dict, nullable=False
    )
    subjects_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    personal_kb_id: Mapped[str | None] = mapped_column(String(64), nullable=True)


class KnowledgeNode(Base):
    """全国新课标标准知识点树（一/二级预置，支持扩展三级）。"""

    __tablename__ = "knowledge_nodes"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    stage: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    subject: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    parent_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("knowledge_nodes.id", ondelete="CASCADE"), nullable=True
    )
    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    level: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class Mistake(Base, TimestampMixin):
    """结构化错题本（内置艾宾浩斯记忆曲线状态机）。"""

    __tablename__ = "mistakes"
    __table_args__ = (
        Index("ix_mistakes_profile_due", "student_profile_id", "next_review_at"),
        Index("ix_mistakes_profile_subject", "student_profile_id", "subject"),
    )

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    student_profile_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("student_profiles.id", ondelete="CASCADE"), nullable=False
    )
    subject: Mapped[str] = mapped_column(String(32), nullable=False)
    knowledge_node_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("knowledge_nodes.id", ondelete="SET NULL"), nullable=True
    )
    sub_topic: Mapped[str | None] = mapped_column(String(128), nullable=True)
    source_type: Mapped[str] = mapped_column(
        String(24), default="photo", nullable=False
    )  # photo | paper | practice
    image_file_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    stem_md: Mapped[str] = mapped_column(Text, nullable=False)
    analysis_md: Mapped[str] = mapped_column(Text, default="", nullable=False)
    summary_tip: Mapped[str] = mapped_column(Text, default="", nullable=False)
    error_type: Mapped[str] = mapped_column(
        String(32), default="concept", nullable=False
    )  # concept | calculation | reading | strategy
    error_sub_tags_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    difficulty: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    mastery_level: Mapped[int] = mapped_column(Integer, default=0, nullable=False)  # 0~5
    review_stage: Mapped[int] = mapped_column(Integer, default=0, nullable=False)  # 0~5
    next_review_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    platform_session_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    kb_synced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class Question(Base, TimestampMixin):
    """标准结构化题库（含举一反三变式题与验算校验标记）。"""

    __tablename__ = "questions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    student_profile_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    origin_mistake_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("mistakes.id", ondelete="SET NULL"), nullable=True
    )
    subject: Mapped[str] = mapped_column(String(32), nullable=False)
    knowledge_node_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("knowledge_nodes.id", ondelete="SET NULL"), nullable=True
    )
    variant_type: Mapped[str] = mapped_column(
        String(24), default="same_pattern", nullable=False
    )  # original | same_pattern | new_context | advanced
    question_type: Mapped[str] = mapped_column(
        String(24), default="single_choice", nullable=False
    )  # single_choice | multi_choice | fill_blank | subjective
    stem_md: Mapped[str] = mapped_column(Text, nullable=False)
    options_json: Mapped[list[dict] | None] = mapped_column(JSON, nullable=True)
    answer_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    solution_md: Mapped[str] = mapped_column(Text, default="", nullable=False)
    diagram_file_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class PracticeSession(Base):
    """刻意练习 / 到期复习 / 举一反三会话。"""

    __tablename__ = "practice_sessions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    student_profile_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    mode: Mapped[str] = mapped_column(
        String(24), default="variant", nullable=False
    )  # review | variant | topic_drill | plan_task
    subject: Mapped[str] = mapped_column(String(32), nullable=False)
    target_mistake_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("mistakes.id", ondelete="SET NULL"), nullable=True
    )
    plan_task_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    status: Mapped[str] = mapped_column(
        String(24), default="in_progress", nullable=False
    )  # in_progress | completed
    total_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class PracticeItem(Base):
    """单题作答与按步判题记录。"""

    __tablename__ = "practice_items"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    session_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("practice_sessions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    question_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("questions.id", ondelete="CASCADE"), nullable=False
    )
    user_answer_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    draft_image_file_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    score: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 0~100
    error_step: Mapped[str | None] = mapped_column(String(128), nullable=True)
    error_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    ai_feedback_md: Mapped[str | None] = mapped_column(Text, nullable=True)
    time_spent_sec: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    graded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class StudyPlan(Base, TimestampMixin):
    """知识点学习计划主表。"""

    __tablename__ = "study_plans"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    student_profile_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    subject: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(128), nullable=False)
    goal_desc: Mapped[str] = mapped_column(Text, default="", nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(
        String(24), default="active", nullable=False
    )  # active | completed | archived


class StudyPlanTask(Base):
    """学习计划每日微任务。"""

    __tablename__ = "study_plan_tasks"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    plan_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("study_plans.id", ondelete="CASCADE"), index=True, nullable=False
    )
    day_index: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    scheduled_date: Mapped[date] = mapped_column(Date, index=True, nullable=False)
    knowledge_node_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("knowledge_nodes.id", ondelete="SET NULL"), nullable=True
    )
    task_type: Mapped[str] = mapped_column(
        String(24), default="drill", nullable=False
    )  # concept | drill | review | summary | vocab | shadowing | recite | essay | flashcard
    target_payload_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(
        String(16), default="todo", nullable=False
    )  # todo | done | skipped
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class UserQuota(Base):
    """每日 AI 额度与未来付费权益账本基础表。"""

    __tablename__ = "user_quotas"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    platform_user_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    daily_ai_limit: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    daily_ai_used: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reset_date: Mapped[date] = mapped_column(Date, nullable=False)
    tier: Mapped[str] = mapped_column(String(24), default="beta_free", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class UsageLog(Base):
    """AI 调用成本台账与合规审计留痕。"""

    __tablename__ = "usage_logs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    platform_user_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    student_profile_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    action: Mapped[str] = mapped_column(String(48), nullable=False)
    model_name: Mapped[str] = mapped_column(String(64), default="auto", nullable=False)
    prompt_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    completion_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True, nullable=False
    )


class MemoryCard(Base, TimestampMixin):
    """统一记忆卡表（承载英语单词、语文古诗文/字词听写、数理公式、政史地生闪卡，复用艾宾浩斯）。"""

    __tablename__ = "memory_cards"
    __table_args__ = (
        Index("ix_memory_cards_profile_due", "student_profile_id", "next_review_at"),
        Index("ix_memory_cards_profile_subject", "student_profile_id", "subject", "card_type"),
    )

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    student_profile_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("student_profiles.id", ondelete="CASCADE"), nullable=False
    )
    subject: Mapped[str] = mapped_column(String(32), nullable=False)
    card_type: Mapped[str] = mapped_column(
        String(24), default="flashcard", nullable=False
    )  # vocab | poem | dictation | formula | flashcard
    knowledge_node_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("knowledge_nodes.id", ondelete="SET NULL"), nullable=True
    )
    unit_tag: Mapped[str | None] = mapped_column(String(64), nullable=True)
    front_md: Mapped[str] = mapped_column(Text, nullable=False)
    back_md: Mapped[str] = mapped_column(Text, default="", nullable=False)
    payload_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    source_type: Mapped[str] = mapped_column(
        String(24), default="manual", nullable=False
    )  # preset | snap | essay | manual | ai_import
    mastery_level: Mapped[int] = mapped_column(Integer, default=0, nullable=False)  # 0~5
    review_stage: Mapped[int] = mapped_column(Integer, default=0, nullable=False)  # 0~5
    next_review_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class AudioAttempt(Base):
    """V2.2 语音跟读 / 听写 / 背诵评测记录表（对接 agentplatform audios 多模态听音）。"""

    __tablename__ = "audio_attempts"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    student_profile_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    subject: Mapped[str] = mapped_column(String(32), default="英语", nullable=False)
    mode: Mapped[str] = mapped_column(
        String(24), default="shadowing", nullable=False
    )  # shadowing | dictation | recitation
    memory_card_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("memory_cards.id", ondelete="SET NULL"), nullable=True
    )
    reference_text: Mapped[str] = mapped_column(Text, nullable=False)
    audio_file_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    transcript_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    overall_score: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 0~100
    word_scores_json: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)
    ai_feedback_md: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True, nullable=False
    )


class EssaySubmission(Base, TimestampMixin):
    """V2.2 中英文作文批改、逐句批注、升格范文与好词好句沉淀表。"""

    __tablename__ = "essay_submissions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    student_profile_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    subject: Mapped[str] = mapped_column(String(32), default="语文", nullable=False)  # 语文 | 英语
    title: Mapped[str] = mapped_column(String(128), default="未命名作文", nullable=False)
    prompt_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    content_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    draft_image_file_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_score: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    rubric_scores_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    annotations_json: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)
    polished_md: Mapped[str] = mapped_column(Text, default="", nullable=False)
    extracted_cards_json: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)
    kb_synced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class ExamSubmission(Base, TimestampMixin):
    """整卷拍照 AI 改卷记录（多模态拆卷判分 + 决策模型并发复核与错因归类 + 错题一键沉淀）。"""

    __tablename__ = "exam_submissions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    student_profile_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    subject: Mapped[str] = mapped_column(String(32), default="数学", nullable=False)
    title: Mapped[str] = mapped_column(String(128), default="单元试卷批改", nullable=False)
    image_urls_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    total_score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_score: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_questions: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    items_json: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)
    summary_md: Mapped[str] = mapped_column(Text, default="", nullable=False)


class SnapSession(Base, TimestampMixin):
    """拍题启发式讲题历史会话记录（支持关闭页面后回看、继续追问与删除）。"""

    __tablename__ = "snap_sessions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    student_profile_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True, nullable=False
    )
    platform_session_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    subject: Mapped[str] = mapped_column(String(32), default="数学", nullable=False)
    title: Mapped[str] = mapped_column(String(128), default="拍题讲题", nullable=False)
    image_urls_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    messages_json: Mapped[list[dict]] = mapped_column(JSON, default=list, nullable=False)
