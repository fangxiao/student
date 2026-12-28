"""新课标知识点树与今日工作台聚合路由（含到期错题列表与今日计划任务）。"""

from datetime import UTC, date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.core.subjects import list_capabilities_for_subjects
from app.models.tables import (
    AudioAttempt,
    EssaySubmission,
    ExamSubmission,
    KnowledgeNode,
    MemoryCard,
    Mistake,
    PracticeSession,
    StudentProfile,
    StudyPlan,
    StudyPlanTask,
    UsageLog,
)
from app.routers.plans import resolve_task_href
from app.routers.profile import _to_out
from app.schemas.student import KnowledgeNodeOut, QuotaOut, StudentProfileOut
from app.services.quota import get_or_create_quota

router = APIRouter(tags=["workbench"])


class DueMistakePreview(BaseModel):
    id: str
    subject: str
    sub_topic: str | None = None
    stem_preview: str
    error_type: str
    review_stage: int


class TodayTaskPreview(BaseModel):
    id: str
    plan_id: str
    subject: str
    task_type: str
    target_href: str
    title: str
    status: str


class DueCardPreview(BaseModel):
    id: str
    subject: str
    card_type: str
    unit_tag: str | None = None
    front_preview: str
    review_stage: int


class TodaySummaryOut(BaseModel):
    profile: StudentProfileOut
    quota: QuotaOut
    active_subject: str | None = None
    subject_due_counts: dict[str, int] = {}
    due_mistakes_count: int
    total_mistakes_count: int
    due_cards_count: int
    total_cards_count: int
    today_tasks_total: int
    today_tasks_done: int
    due_mistakes: list[DueMistakePreview]
    due_cards: list[DueCardPreview]
    today_tasks: list[TodayTaskPreview]
    subject_capabilities: list[dict]


@router.get("/subjects/capabilities")
async def get_subject_capabilities(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> list[dict]:
    profile = (
        (
            await session.execute(
                select(StudentProfile)
                .where(StudentProfile.platform_user_id == user.user_id)
                .order_by(StudentProfile.created_at.asc())
            )
        )
        .scalars()
        .first()
    )
    subjects = list(profile.subjects_json) if profile and profile.subjects_json else ["数学", "语文", "英语"]
    return list_capabilities_for_subjects(subjects)


@router.get("/knowledge-nodes", response_model=list[KnowledgeNodeOut])
async def list_knowledge_nodes(
    session: Annotated[AsyncSession, Depends(get_session)],
    stage: str | None = Query(default=None),
    subject: str | None = Query(default=None),
) -> list[KnowledgeNodeOut]:
    stmt = select(KnowledgeNode).order_by(
        KnowledgeNode.stage, KnowledgeNode.subject, KnowledgeNode.level, KnowledgeNode.sort_order
    )
    if stage:
        stmt = stmt.where(KnowledgeNode.stage == stage)
    if subject:
        stmt = stmt.where(KnowledgeNode.subject == subject)
    rows = (await session.execute(stmt)).scalars().all()
    return [
        KnowledgeNodeOut(
            id=n.id,
            stage=n.stage,
            subject=n.subject,
            parent_id=n.parent_id,
            code=n.code,
            name=n.name,
            level=n.level,
            sort_order=n.sort_order,
        )
        for n in rows
    ]


@router.get("/dashboard/today", response_model=TodaySummaryOut)
async def get_today_dashboard(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    subject: str | None = Query(default=None),
) -> TodaySummaryOut:
    profile = (
        (
            await session.execute(
                select(StudentProfile)
                .where(StudentProfile.platform_user_id == user.user_id)
                .order_by(StudentProfile.created_at.asc())
            )
        )
        .scalars()
        .first()
    )
    if not profile:
        raise HTTPException(
            status_code=404,
            detail={"code": "profile_not_found", "message": "请先完成学生档案引导"},
        )

    now = datetime.now(UTC)
    today = date.today()
    profile_subjects = list(profile.subjects_json or [])
    if subject == "default":
        scoped_subject = profile_subjects[0] if profile_subjects else "数学"
    elif subject and subject != "all":
        if profile_subjects and subject not in profile_subjects:
            scoped_subject = profile_subjects[0]
        else:
            scoped_subject = subject
    else:
        scoped_subject = None

    # 计算每个学科的今日到期总数（用于顶部学科切换器红点提示）
    all_due_mistakes = (
        (
            await session.execute(
                select(Mistake)
                .where(
                    Mistake.student_profile_id == profile.id,
                    Mistake.next_review_at.is_not(None),
                    Mistake.next_review_at <= now,
                    Mistake.mastery_level < 5,
                )
                .order_by(Mistake.next_review_at.asc())
            )
        )
        .scalars()
        .all()
    )
    all_due_cards = (
        (
            await session.execute(
                select(MemoryCard)
                .where(
                    MemoryCard.student_profile_id == profile.id,
                    MemoryCard.next_review_at.is_not(None),
                    MemoryCard.next_review_at <= now,
                    MemoryCard.mastery_level < 5,
                )
                .order_by(MemoryCard.next_review_at.asc())
            )
        )
        .scalars()
        .all()
    )
    subject_due_counts: dict[str, int] = {s: 0 for s in (profile.subjects_json or [])}
    for m in all_due_mistakes:
        subject_due_counts[m.subject] = subject_due_counts.get(m.subject, 0) + 1
    for c in all_due_cards:
        subject_due_counts[c.subject] = subject_due_counts.get(c.subject, 0) + 1

    total_mistakes_stmt = select(func.count(Mistake.id)).where(
        Mistake.student_profile_id == profile.id
    )
    if scoped_subject:
        total_mistakes_stmt = total_mistakes_stmt.where(Mistake.subject == scoped_subject)
    total_mistakes = (await session.execute(total_mistakes_stmt)).scalar_one()

    due_rows = (
        [m for m in all_due_mistakes if m.subject == scoped_subject]
        if scoped_subject
        else all_due_mistakes
    )

    total_cards_stmt = select(func.count(MemoryCard.id)).where(
        MemoryCard.student_profile_id == profile.id
    )
    if scoped_subject:
        total_cards_stmt = total_cards_stmt.where(MemoryCard.subject == scoped_subject)
    total_cards = (await session.execute(total_cards_stmt)).scalar_one()

    due_card_rows = (
        [c for c in all_due_cards if c.subject == scoped_subject]
        if scoped_subject
        else all_due_cards
    )

    plan_stmt = select(StudyPlan).where(
        StudyPlan.student_profile_id == profile.id, StudyPlan.status == "active"
    )
    if scoped_subject:
        plan_stmt = plan_stmt.where(StudyPlan.subject == scoped_subject)
    active_plans = (await session.execute(plan_stmt)).scalars().all()
    plan_subject_map = {p.id: p.subject for p in active_plans}

    today_task_rows = []
    if plan_subject_map:
        today_task_rows = (
            (
                await session.execute(
                    select(StudyPlanTask)
                    .where(
                        StudyPlanTask.plan_id.in_(list(plan_subject_map.keys())),
                        StudyPlanTask.scheduled_date == today,
                    )
                    .order_by(StudyPlanTask.day_index.asc())
                )
            )
            .scalars()
            .all()
        )

    today_tasks_done = sum(1 for t in today_task_rows if t.status == "done")
    quota = await get_or_create_quota(session, user.user_id)
    await session.commit()

    return TodaySummaryOut(
        profile=_to_out(profile),
        quota=QuotaOut(
            daily_ai_limit=quota.daily_ai_limit,
            daily_ai_used=quota.daily_ai_used,
            remaining=max(0, quota.daily_ai_limit - quota.daily_ai_used),
            reset_date=quota.reset_date,
            tier=quota.tier,
        ),
        active_subject=scoped_subject,
        subject_due_counts=subject_due_counts,
        due_mistakes_count=len(due_rows),
        total_mistakes_count=int(total_mistakes),
        due_cards_count=len(due_card_rows),
        total_cards_count=int(total_cards),
        today_tasks_total=len(today_task_rows),
        today_tasks_done=today_tasks_done,
        due_mistakes=[
            DueMistakePreview(
                id=m.id,
                subject=m.subject,
                sub_topic=m.sub_topic,
                stem_preview=m.stem_md[:60],
                error_type=m.error_type,
                review_stage=m.review_stage,
            )
            for m in due_rows[:5]
        ],
        due_cards=[
            DueCardPreview(
                id=c.id,
                subject=c.subject,
                card_type=c.card_type,
                unit_tag=c.unit_tag,
                front_preview=c.front_md[:48],
                review_stage=c.review_stage,
            )
            for c in due_card_rows[:6]
        ],
        today_tasks=[
            TodayTaskPreview(
                id=t.id,
                plan_id=t.plan_id,
                subject=plan_subject_map.get(t.plan_id, "综合"),
                task_type=t.task_type,
                target_href=resolve_task_href(
                    t.task_type, plan_subject_map.get(t.plan_id, "综合"), t.id
                ),
                title=t.title,
                status=t.status,
            )
            for t in today_task_rows
        ],
        subject_capabilities=list_capabilities_for_subjects(list(profile.subjects_json or [])),
    )


class DailyTrendItem(BaseModel):
    date: str
    label: str
    mistakes_added: int
    practice_count: int
    ai_calls: int


class SubjectMasteryItem(BaseModel):
    subject: str
    total_mistakes: int
    mastered_mistakes: int
    due_mistakes: int
    total_cards: int
    mastered_cards: int
    exam_count: int
    avg_exam_score_pct: int | None = None


class WeakNodeInsight(BaseModel):
    knowledge_node_id: str | None = None
    subject: str
    name: str
    mistake_count: int
    mastery_pct: int


class InsightsOut(BaseModel):
    streak_days: int
    active_days_14d: int
    total_mistakes: int
    mastered_mistakes: int
    total_cards: int
    mastered_cards: int
    total_practice_sessions: int
    total_exams: int
    total_essays: int
    total_audio_attempts: int
    error_type_breakdown: dict[str, int]
    daily_trend: list[DailyTrendItem]
    subject_mastery: list[SubjectMasteryItem]
    weak_nodes: list[WeakNodeInsight]


@router.get("/dashboard/insights", response_model=InsightsOut)
async def get_learning_insights(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    days: int = Query(default=14, ge=7, le=30),
) -> InsightsOut:
    """学情成长报告聚合接口：连胜天数、近 N 天学习趋势、错因分布、各科掌握度与薄弱知识点。"""
    profile = (
        (
            await session.execute(
                select(StudentProfile)
                .where(StudentProfile.platform_user_id == user.user_id)
                .order_by(StudentProfile.created_at.asc())
            )
        )
        .scalars()
        .first()
    )
    if not profile:
        raise HTTPException(
            status_code=404,
            detail={"code": "profile_not_found", "message": "请先完成学生档案引导"},
        )

    now = datetime.now(UTC)
    today = date.today()
    start_date = today - timedelta(days=days - 1)

    mistakes = (
        (await session.execute(select(Mistake).where(Mistake.student_profile_id == profile.id)))
        .scalars()
        .all()
    )
    cards = (
        (
            await session.execute(
                select(MemoryCard).where(MemoryCard.student_profile_id == profile.id)
            )
        )
        .scalars()
        .all()
    )
    sessions = (
        (
            await session.execute(
                select(PracticeSession).where(PracticeSession.student_profile_id == profile.id)
            )
        )
        .scalars()
        .all()
    )
    exams = (
        (
            await session.execute(
                select(ExamSubmission).where(ExamSubmission.student_profile_id == profile.id)
            )
        )
        .scalars()
        .all()
    )
    essays = (
        (
            await session.execute(
                select(EssaySubmission).where(EssaySubmission.student_profile_id == profile.id)
            )
        )
        .scalars()
        .all()
    )
    audios = (
        (
            await session.execute(
                select(AudioAttempt).where(AudioAttempt.student_profile_id == profile.id)
            )
        )
        .scalars()
        .all()
    )
    usage_rows = (
        (
            await session.execute(
                select(UsageLog).where(UsageLog.student_profile_id == profile.id)
            )
        )
        .scalars()
        .all()
    )

    def _to_date(dt: datetime | None) -> date | None:
        if not dt:
            return None
        if dt.tzinfo is not None:
            return dt.astimezone().date()
        return dt.date()

    active_dates: set[date] = set()
    mistakes_by_day: dict[date, int] = {}
    practice_by_day: dict[date, int] = {}
    ai_by_day: dict[date, int] = {}

    for m in mistakes:
        d = _to_date(m.created_at)
        if d:
            active_dates.add(d)
            mistakes_by_day[d] = mistakes_by_day.get(d, 0) + 1
    for s in sessions:
        d = _to_date(s.started_at)
        if d:
            active_dates.add(d)
            practice_by_day[d] = practice_by_day.get(d, 0) + 1
    for u in usage_rows:
        d = _to_date(u.created_at)
        if d:
            active_dates.add(d)
            ai_by_day[d] = ai_by_day.get(d, 0) + 1
    for ex in exams:
        d = _to_date(ex.created_at)
        if d:
            active_dates.add(d)
    for es in essays:
        d = _to_date(es.created_at)
        if d:
            active_dates.add(d)
    for au in audios:
        d = _to_date(au.created_at)
        if d:
            active_dates.add(d)

    streak = 0
    cursor = today if today in active_dates else today - timedelta(days=1)
    while cursor in active_dates:
        streak += 1
        cursor -= timedelta(days=1)

    daily_trend: list[DailyTrendItem] = []
    active_days_window = 0
    for i in range(days):
        d = start_date + timedelta(days=i)
        if d in active_dates:
            active_days_window += 1
        daily_trend.append(
            DailyTrendItem(
                date=d.isoformat(),
                label=d.strftime("%m/%d"),
                mistakes_added=mistakes_by_day.get(d, 0),
                practice_count=practice_by_day.get(d, 0),
                ai_calls=ai_by_day.get(d, 0),
            )
        )

    error_breakdown = {"concept": 0, "calculation": 0, "reading": 0, "strategy": 0}
    for m in mistakes:
        et = m.error_type if m.error_type in error_breakdown else "concept"
        error_breakdown[et] += 1

    subjects = list(profile.subjects_json or [])
    for m in mistakes:
        if m.subject not in subjects:
            subjects.append(m.subject)

    subject_mastery: list[SubjectMasteryItem] = []
    for subj in subjects:
        sm = [m for m in mistakes if m.subject == subj]
        sc = [c for c in cards if c.subject == subj]
        se = [ex for ex in exams if ex.subject == subj and ex.max_score > 0]
        due_m = sum(
            1
            for m in sm
            if m.mastery_level < 5
            and m.next_review_at is not None
            and (m.next_review_at if m.next_review_at.tzinfo else m.next_review_at.replace(tzinfo=UTC)) <= now
        )
        avg_pct = (
            round(sum((ex.total_score / ex.max_score) * 100 for ex in se) / len(se))
            if se
            else None
        )
        subject_mastery.append(
            SubjectMasteryItem(
                subject=subj,
                total_mistakes=len(sm),
                mastered_mistakes=sum(1 for m in sm if m.mastery_level >= 5),
                due_mistakes=due_m,
                total_cards=len(sc),
                mastered_cards=sum(1 for c in sc if c.mastery_level >= 5),
                exam_count=len(se),
                avg_exam_score_pct=avg_pct,
            )
        )

    node_ids = list({m.knowledge_node_id for m in mistakes if m.knowledge_node_id})
    node_name_map: dict[str, str] = {}
    if node_ids:
        nrows = (
            (await session.execute(select(KnowledgeNode).where(KnowledgeNode.id.in_(node_ids))))
            .scalars()
            .all()
        )
        node_name_map = {n.id: n.name for n in nrows}

    grouped_weak: dict[tuple[str, str | None, str], list[Mistake]] = {}
    for m in mistakes:
        name = node_name_map.get(m.knowledge_node_id or "", "") or m.sub_topic or "未归类知识点"
        key = (m.subject, m.knowledge_node_id, name)
        grouped_weak.setdefault(key, []).append(m)

    weak_nodes: list[WeakNodeInsight] = []
    for (subj, nid, name), grp in grouped_weak.items():
        avg_m = round((sum(x.mastery_level for x in grp) / (len(grp) * 5)) * 100)
        weak_nodes.append(
            WeakNodeInsight(
                knowledge_node_id=nid,
                subject=subj,
                name=name,
                mistake_count=len(grp),
                mastery_pct=avg_m,
            )
        )
    weak_nodes.sort(key=lambda x: (x.mastery_pct, -x.mistake_count))

    return InsightsOut(
        streak_days=streak,
        active_days_14d=active_days_window,
        total_mistakes=len(mistakes),
        mastered_mistakes=sum(1 for m in mistakes if m.mastery_level >= 5),
        total_cards=len(cards),
        mastered_cards=sum(1 for c in cards if c.mastery_level >= 5),
        total_practice_sessions=len(sessions),
        total_exams=len(exams),
        total_essays=len(essays),
        total_audio_attempts=len(audios),
        error_type_breakdown=error_breakdown,
        daily_trend=daily_trend,
        subject_mastery=subject_mastery,
        weak_nodes=weak_nodes[:10],
    )
