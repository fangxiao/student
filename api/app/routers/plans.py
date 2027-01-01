"""M4 薄弱点诊断、分天学习计划、任务勾选与个人知识库文档路由。"""

from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.core.subjects import (
    format_student_grade_label,
    get_subject_capability,
    get_subject_edition,
)
from app.models.tables import KnowledgeNode, Mistake, StudentProfile, StudyPlan, StudyPlanTask
from app.services.ai_json import run_structured_ai_task
from app.services.quota import check_and_consume_quota

router = APIRouter(prefix="/plans", tags=["plans"])

STAGE_CN = {"primary": "小学", "middle": "初中", "high": "高中"}


def resolve_task_href(task_type: str, subject: str, task_id: str) -> str:
    from urllib.parse import quote

    subj_base = f"/subjects/{quote(subject)}"
    if task_type == "vocab":
        return f"{subj_base}?tab=vocab"
    if task_type == "shadowing":
        return f"{subj_base}?tab=shadowing"
    if task_type == "recite":
        return f"{subj_base}?tab=recite"
    if task_type == "dictation":
        return f"{subj_base}?tab=dictation"
    if task_type == "essay":
        return f"{subj_base}?tab=essay"
    if task_type == "flashcard":
        return f"{subj_base}?tab=flashcards"
    if task_type == "concept":
        return f"{subj_base}?tab=formulas" if subject in {"数学", "物理", "化学"} else f"{subj_base}?tab=flashcards"
    if task_type == "review":
        return f"{subj_base}?tab=mistakes"
    return f"{subj_base}?tab=drill&plan_task_id={task_id}"


class WeakPointOut(BaseModel):
    knowledge_node_id: str | None = None
    subject: str
    name: str
    mistake_count: int
    mastery_pct: int


class PlanTaskOut(BaseModel):
    id: str
    plan_id: str
    day_index: int
    scheduled_date: date
    knowledge_node_id: str | None = None
    task_type: str
    target_href: str
    title: str
    status: str
    completed_at: datetime | None = None


class StudyPlanOut(BaseModel):
    id: str
    subject: str
    title: str
    goal_desc: str
    start_date: date
    end_date: date
    status: str
    tasks: list[PlanTaskOut]


class GeneratePlanPayload(BaseModel):
    subject: str = Field(default="数学", max_length=32)
    goal: str = Field(default="", max_length=300)
    days: int = Field(default=5, ge=3, le=14)


class UpdateTaskPayload(BaseModel):
    status: Literal["todo", "done", "skipped"]


class UpdatePlanPayload(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=128)
    status: Literal["active", "completed", "archived"] | None = None


class KbDocumentOut(BaseModel):
    id: str
    title: str
    status: str
    created_at: str | None = None


async def _get_profile(session: AsyncSession, platform_user_id: str) -> StudentProfile:
    profile = (
        (
            await session.execute(
                select(StudentProfile)
                .where(StudentProfile.platform_user_id == platform_user_id)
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
    return profile


@router.get("/weak-points", response_model=list[WeakPointOut])
async def get_weak_points(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> list[WeakPointOut]:
    """按新课标知识点聚合错题，计算各知识点掌握度（越低越薄弱）。"""
    profile = await _get_profile(session, user.user_id)
    mistakes = (
        (
            await session.execute(
                select(Mistake).where(Mistake.student_profile_id == profile.id)
            )
        )
        .scalars()
        .all()
    )
    node_rows = (await session.execute(select(KnowledgeNode.id, KnowledgeNode.name))).all()
    node_map = {r[0]: r[1] for r in node_rows}

    buckets: dict[tuple[str, str | None, str], list[int]] = {}
    for m in mistakes:
        name = node_map.get(m.knowledge_node_id or "") or m.sub_topic or f"{m.subject}综合考点"
        key = (m.subject, m.knowledge_node_id, name)
        buckets.setdefault(key, []).append(m.mastery_level)

    results: list[WeakPointOut] = []
    for (subj, nid, name), masteries in buckets.items():
        avg_pct = round((sum(masteries) / (len(masteries) * 5)) * 100)
        results.append(
            WeakPointOut(
                knowledge_node_id=nid,
                subject=subj,
                name=name,
                mistake_count=len(masteries),
                mastery_pct=avg_pct,
            )
        )
    results.sort(key=lambda x: (x.mastery_pct, -x.mistake_count))
    return results


@router.get("", response_model=list[StudyPlanOut])
async def list_plans(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> list[StudyPlanOut]:
    profile = await _get_profile(session, user.user_id)
    plans = (
        (
            await session.execute(
                select(StudyPlan)
                .where(StudyPlan.student_profile_id == profile.id)
                .order_by(StudyPlan.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    out: list[StudyPlanOut] = []
    for p in plans:
        tasks = (
            (
                await session.execute(
                    select(StudyPlanTask)
                    .where(StudyPlanTask.plan_id == p.id)
                    .order_by(StudyPlanTask.day_index.asc())
                )
            )
            .scalars()
            .all()
        )
        out.append(
            StudyPlanOut(
                id=p.id,
                subject=p.subject,
                title=p.title,
                goal_desc=p.goal_desc,
                start_date=p.start_date,
                end_date=p.end_date,
                status=p.status,
                tasks=[
                    PlanTaskOut(
                        id=t.id,
                        plan_id=t.plan_id,
                        day_index=t.day_index,
                        scheduled_date=t.scheduled_date,
                        knowledge_node_id=t.knowledge_node_id,
                        task_type=t.task_type,
                        target_href=(
                            str((t.target_payload_json or {}).get("href") or "")
                            or resolve_task_href(t.task_type, p.subject, t.id)
                        ),
                        title=t.title,
                        status=t.status,
                        completed_at=t.completed_at,
                    )
                    for t in tasks
                ],
            )
        )
    return out


@router.post("/generate", response_model=StudyPlanOut, status_code=201)
async def generate_study_plan(
    payload: GeneratePlanPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> StudyPlanOut:
    profile = await _get_profile(session, user.user_id)
    await check_and_consume_quota(
        session,
        user.user_id,
        action="generate_plan",
        student_profile_id=profile.id,
        access_token=user.access_token,
    )

    weak = await get_weak_points(user, session)
    subj_weak = [w for w in weak if w.subject == payload.subject] or weak
    weak_desc = (
        "、".join(f"{w.name}(掌握度{w.mastery_pct}%)" for w in subj_weak[:3])
        or f"{payload.subject}核心基础知识点"
    )
    goal_text = payload.goal.strip() or f"攻克近期薄弱点：{weak_desc}"
    stage_label = format_student_grade_label(
        profile.stage, profile.grade, profile.region, profile.school_system
    )
    edition = get_subject_edition(profile, payload.subject)

    cap = get_subject_capability(payload.subject)
    paradigm_types = {
        "language": ["vocab", "shadowing", "drill", "essay", "review"],
        "humanities": ["recite", "dictation", "essay", "review", "summary"],
        "knowledge": ["flashcard", "drill", "review", "summary"],
        "stem": ["concept", "drill", "review", "summary"],
    }.get(cap.paradigm, ["concept", "drill", "review", "summary"])
    allowed_str = "|".join(paradigm_types)

    # 场景 3：学生填写了自定义学习目标时，用 150ms 决策模型秒判侧重方向，动态优化任务配比
    focus_hint = ""
    if payload.goal.strip():
        dec = await platform_client.decide(
            user.access_token,
            state={"subject": payload.subject, "days": payload.days, "goal": payload.goal.strip()[:400]},
            question="判断学生这份学习目标最侧重哪类训练重心",
            criteria={
                "exam_sprint": "临考冲刺、短期提分、集中刷题突破重难点",
                "memory_vocab": "侧重背单词、古诗默写、字词听写或公式闪卡记忆",
                "rubric_essay": "侧重作文写作、阅读理解或主观大题采分点训练",
                "balanced": "常规均衡巩固与查漏补缺",
            },
        )
        focus = dec.get("answer") if dec and float(dec.get("confidence") or 0.0) >= 0.6 else None
        focus_map = {
            "exam_sprint": "任务编排重心：优先高频考点精练（drill）与错题回炉（review），最后 1 天安排综合复盘。",
            "memory_vocab": "任务编排重心：优先安排记忆卡/听写/默写/跟读任务，并穿插艾宾浩斯复习。",
            "rubric_essay": "任务编排重心：优先安排采分点专项（drill/essay）与答题模板总结（summary）。",
        }
        if focus in focus_map:
            focus_hint = f"\n{focus_map[focus]}"

    prompt = (
        f"你是中国 {stage_label}（{edition}）{payload.subject} 学习规划师。\n"
        f"目标：{goal_text}{focus_hint}\n"
        f"请生成一份 {payload.days} 天的微任务学习计划（每天 1 条任务，15-25 分钟），"
        f"task_type 请从 [{allowed_str}] 中选择最贴合本学科训练形态的类型，仅输出严格 JSON：\n"
        f'{{"title":"计划标题","tasks":[{{"day_index":1,"task_type":"{paradigm_types[0]}","title":"Day 1 任务描述"}}]}}'
    )
    mounted_kbs = [profile.personal_kb_id] if profile.personal_kb_id else []
    edition_kb_id = await platform_client.resolve_edition_kb_id(
        profile.stage, payload.subject, edition
    )
    if edition_kb_id and edition_kb_id not in mounted_kbs:
        mounted_kbs.append(edition_kb_id)
    parsed, _raw = await run_structured_ai_task(
        user.access_token,
        prompt=prompt,
        plugin_name="k12-planner",
        mounted_kb_ids=mounted_kbs,
    )

    today = date.today()
    plan_title = (
        str(parsed.get("title"))[:120]
        if isinstance(parsed, dict) and parsed.get("title")
        else f"{payload.subject} · {payload.days} 天专项突破计划"
    )
    raw_tasks = parsed.get("tasks") if isinstance(parsed, dict) else None
    valid_types = {
        "concept",
        "drill",
        "review",
        "summary",
        "vocab",
        "shadowing",
        "recite",
        "dictation",
        "essay",
        "flashcard",
    }

    plan = StudyPlan(
        student_profile_id=profile.id,
        subject=payload.subject,
        title=plan_title,
        goal_desc=goal_text,
        start_date=today,
        end_date=today + timedelta(days=payload.days - 1),
        status="active",
    )
    session.add(plan)
    await session.flush()

    target_node_id = subj_weak[0].knowledge_node_id if subj_weak else None
    tasks_to_create: list[StudyPlanTask] = []
    if isinstance(raw_tasks, list) and raw_tasks:
        for i, rt in enumerate(raw_tasks[: payload.days], start=1):
            if not isinstance(rt, dict):
                continue
            t_type = (
                rt.get("task_type") if rt.get("task_type") in valid_types else paradigm_types[0]
            )
            tasks_to_create.append(
                StudyPlanTask(
                    plan_id=plan.id,
                    day_index=i,
                    scheduled_date=today + timedelta(days=i - 1),
                    knowledge_node_id=target_node_id,
                    task_type=t_type,
                    target_payload_json={"subject": payload.subject},
                    title=str(rt.get("title") or f"第 {i} 天：{payload.subject}专项练习")[:160],
                    status="todo",
                )
            )

    if not tasks_to_create:
        fallback_by_paradigm = {
            "language": [
                ("vocab", f"背诵并拼写 10 个「{payload.subject}」高频核心词卡（15 分钟）"),
                ("shadowing", "完成 2 句英语精选例句跟读并查看 AI 纠音点评（15 分钟）"),
                ("drill", "完成 2 道英语语法/阅读变式题刻意练习（20 分钟）"),
                ("essay", "完成 1 篇英语小作文提交 AI 批改并收录地道表达（20 分钟）"),
                ("review", "复习本周到期单词卡与错题避坑卡（15 分钟）"),
            ],
            "humanities": [
                ("recite", "完成 2 篇必背古诗文智能挖空默写并订正易错字（15 分钟）"),
                ("dictation", "完成 1 组高频易错字词语音听写与核对（15 分钟）"),
                ("drill", "完成 2 道语文阅读理解采分点专项练习（20 分钟）"),
                ("essay", "提交 1 篇语文片段/完整作文做 AI 升格批改（20 分钟）"),
                ("review", "复盘本周语文错题与好词好句记忆卡（15 分钟）"),
            ],
            "knowledge": [
                ("flashcard", f"速记 5 张「{payload.subject}」核心概念与时间轴闪卡（15 分钟）"),
                ("drill", f"完成 2 道「{payload.subject}」材料分析采分点训练（20 分钟）"),
                ("review", f"复习到期「{payload.subject}」闪卡与易混概念错题（15 分钟）"),
                ("summary", f"整理「{payload.subject}」专题知识框架沉淀到个人库（15 分钟）"),
            ],
            "stem": [
                ("concept", f"梳理「{goal_text[:28]}」核心概念与公式卡（15 分钟）"),
                ("drill", f"完成 2 道「{payload.subject}」同型基础变式刻意练习（20 分钟）"),
                ("review", "复盘近 3 天错题避坑卡并重做易错步骤（15 分钟）"),
                ("drill", f"挑战 2 道「{payload.subject}」换情境进阶变式题（20 分钟）"),
                ("summary", f"整理「{payload.subject}」本周解题套路沉淀到个人知识库（15 分钟）"),
            ],
        }
        fallback_templates = fallback_by_paradigm.get(cap.paradigm, fallback_by_paradigm["stem"])
        for i in range(1, payload.days + 1):
            t_type, title = fallback_templates[(i - 1) % len(fallback_templates)]
            tasks_to_create.append(
                StudyPlanTask(
                    plan_id=plan.id,
                    day_index=i,
                    scheduled_date=today + timedelta(days=i - 1),
                    knowledge_node_id=target_node_id,
                    task_type=t_type,
                    target_payload_json={"subject": payload.subject},
                    title=title,
                    status="todo",
                )
            )

    session.add_all(tasks_to_create)
    await session.commit()
    for t in tasks_to_create:
        await session.refresh(t)

    return StudyPlanOut(
        id=plan.id,
        subject=plan.subject,
        title=plan.title,
        goal_desc=plan.goal_desc,
        start_date=plan.start_date,
        end_date=plan.end_date,
        status=plan.status,
        tasks=[
            PlanTaskOut(
                id=t.id,
                plan_id=t.plan_id,
                day_index=t.day_index,
                scheduled_date=t.scheduled_date,
                knowledge_node_id=t.knowledge_node_id,
                task_type=t.task_type,
                target_href=resolve_task_href(t.task_type, plan.subject, t.id),
                title=t.title,
                status=t.status,
                completed_at=t.completed_at,
            )
            for t in tasks_to_create
        ],
    )


@router.patch("/tasks/{task_id}", response_model=PlanTaskOut)
async def update_plan_task(
    task_id: str,
    payload: UpdateTaskPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> PlanTaskOut:
    profile = await _get_profile(session, user.user_id)
    task = await session.get(StudyPlanTask, task_id)
    if not task:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "学习任务不存在"}
        )
    plan = await session.get(StudyPlan, task.plan_id)
    if not plan or plan.student_profile_id != profile.id:
        raise HTTPException(
            status_code=403, detail={"code": "forbidden", "message": "无权操作该学习任务"}
        )
    task.status = payload.status
    task.completed_at = datetime.now(UTC) if payload.status == "done" else None
    await session.commit()
    await session.refresh(task)
    return PlanTaskOut(
        id=task.id,
        plan_id=task.plan_id,
        day_index=task.day_index,
        scheduled_date=task.scheduled_date,
        knowledge_node_id=task.knowledge_node_id,
        task_type=task.task_type,
        target_href=resolve_task_href(task.task_type, plan.subject, task.id),
        title=task.title,
        status=task.status,
        completed_at=task.completed_at,
    )


@router.patch("/{plan_id}", response_model=StudyPlanOut)
async def update_study_plan(
    plan_id: str,
    payload: UpdatePlanPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> StudyPlanOut:
    profile = await _get_profile(session, user.user_id)
    plan = await session.get(StudyPlan, plan_id)
    if not plan or plan.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "学习计划不存在"}
        )
    if payload.title is not None:
        plan.title = payload.title.strip()
    if payload.status is not None:
        plan.status = payload.status
    await session.commit()
    await session.refresh(plan)
    tasks = (
        (
            await session.execute(
                select(StudyPlanTask)
                .where(StudyPlanTask.plan_id == plan.id)
                .order_by(StudyPlanTask.day_index.asc())
            )
        )
        .scalars()
        .all()
    )
    return StudyPlanOut(
        id=plan.id,
        subject=plan.subject,
        title=plan.title,
        goal_desc=plan.goal_desc,
        start_date=plan.start_date,
        end_date=plan.end_date,
        status=plan.status,
        tasks=[
            PlanTaskOut(
                id=t.id,
                plan_id=t.plan_id,
                day_index=t.day_index,
                scheduled_date=t.scheduled_date,
                knowledge_node_id=t.knowledge_node_id,
                task_type=t.task_type,
                target_href=(
                    str((t.target_payload_json or {}).get("href") or "")
                    or resolve_task_href(t.task_type, plan.subject, t.id)
                ),
                title=t.title,
                status=t.status,
                completed_at=t.completed_at,
            )
            for t in tasks
        ],
    )


@router.delete("/{plan_id}", status_code=204)
async def delete_study_plan(
    plan_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    profile = await _get_profile(session, user.user_id)
    plan = await session.get(StudyPlan, plan_id)
    if not plan or plan.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "学习计划不存在"}
        )
    await session.delete(plan)
    await session.commit()


@router.delete("/tasks/{task_id}", status_code=204)
async def delete_plan_task(
    task_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    profile = await _get_profile(session, user.user_id)
    task = await session.get(StudyPlanTask, task_id)
    if not task:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "学习任务不存在"}
        )
    plan = await session.get(StudyPlan, task.plan_id)
    if not plan or plan.student_profile_id != profile.id:
        raise HTTPException(
            status_code=403, detail={"code": "forbidden", "message": "无权操作该学习任务"}
        )
    await session.delete(task)
    await session.commit()


@router.delete("/kb/documents/{doc_id}", status_code=204)
async def delete_personal_kb_document(
    doc_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    profile = await _get_profile(session, user.user_id)
    if not profile.personal_kb_id:
        raise HTTPException(
            status_code=404, detail={"code": "kb_not_found", "message": "尚未初始化个人知识库"}
        )
    try:
        resp = await platform_client.request(
            "DELETE",
            f"/api/kb/kbs/{profile.personal_kb_id}/documents/{doc_id}",
            token=user.access_token,
        )
        if resp.status_code >= 400 and resp.status_code != 404:
            raise HTTPException(
                status_code=resp.status_code,
                detail={"code": "kb_delete_failed", "message": "删除知识库文档失败"},
            )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "kb_unavailable", "message": f"知识库服务暂不可用：{exc}"},
        ) from exc


@router.get("/kb/documents", response_model=list[KbDocumentOut])
async def list_personal_kb_documents(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> list[KbDocumentOut]:
    profile = await _get_profile(session, user.user_id)
    if not profile.personal_kb_id:
        return []
    try:
        resp = await platform_client.request(
            "GET", f"/api/kb/kbs/{profile.personal_kb_id}/documents", token=user.access_token
        )
        if resp.status_code != 200:
            return []
        raw_docs = resp.json()
        if not isinstance(raw_docs, list):
            return []
        return [
            KbDocumentOut(
                id=str(d.get("id", "")),
                title=str(d.get("title") or d.get("filename") or "学习资料"),
                status=str(d.get("status", "ready")),
                created_at=str(d.get("created_at") or ""),
            )
            for d in raw_docs
        ]
    except httpx.HTTPError:
        return []


@router.post("/kb/upload", status_code=201)
async def upload_personal_kb_document(
    file: UploadFile,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict:
    profile = await _get_profile(session, user.user_id)
    if not profile.personal_kb_id:
        kb_id = await platform_client.create_personal_kb(
            user.access_token, f"{profile.nickname}的学习知识库"
        )
        if not kb_id:
            raise HTTPException(
                status_code=503,
                detail={"code": "kb_unavailable", "message": "个人知识库尚未就绪，请稍后重试"},
            )
        profile.personal_kb_id = kb_id
        await session.commit()

    content = await file.read()
    async with httpx.AsyncClient(base_url=platform_client.base_url, timeout=60.0) as client:
        resp = await client.post(
            f"/api/kb/kbs/{profile.personal_kb_id}/documents",
            headers={"Authorization": f"Bearer {user.access_token}"},
            files={
                "file": (
                    file.filename or "note.pdf",
                    content,
                    file.content_type or "application/pdf",
                )
            },
        )
    if resp.status_code >= 400:
        raise HTTPException(
            status_code=resp.status_code,
            detail={"code": "kb_upload_failed", "message": "讲义上传入库失败，请检查文件格式"},
        )
    return resp.json()
