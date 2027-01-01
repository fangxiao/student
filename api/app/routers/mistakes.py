"""M2 错题本 CRUD、一键从讲题提取入库与个人知识库沉淀路由。"""

import asyncio
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.models.tables import KnowledgeNode, Mistake, StudentProfile
from app.services.ai_json import run_structured_ai_task
from app.services.ebbinghaus import initial_next_review
from app.services.kb_sync import sync_mistake_to_personal_kb
from app.services.quota import check_and_consume_quota

router = APIRouter(prefix="/mistakes", tags=["mistakes"])

ErrorType = Literal["concept", "calculation", "reading", "strategy"]


class MistakeCreate(BaseModel):
    subject: str = Field(..., min_length=1, max_length=32)
    knowledge_node_id: str | None = None
    sub_topic: str | None = Field(default=None, max_length=128)
    source_type: Literal["photo", "paper", "practice"] = "photo"
    image_file_id: str | None = None
    stem_md: str = Field(..., min_length=1)
    analysis_md: str = ""
    summary_tip: str = ""
    error_type: ErrorType = "concept"
    difficulty: int = Field(default=3, ge=1, le=5)
    platform_session_id: str | None = None


class MistakeExtractPayload(BaseModel):
    subject: str = Field(default="数学", max_length=32)
    problem_text: str = Field(default="", max_length=3000)
    explanation_text: str = Field(default="", max_length=6000)
    image_file_id: str | None = None
    platform_session_id: str | None = None


class MistakeUpdate(BaseModel):
    knowledge_node_id: str | None = None
    sub_topic: str | None = None
    summary_tip: str | None = None
    error_type: ErrorType | None = None
    difficulty: int | None = Field(default=None, ge=1, le=5)


class MistakeOut(BaseModel):
    id: str
    student_profile_id: str
    subject: str
    knowledge_node_id: str | None = None
    knowledge_name: str | None = None
    sub_topic: str | None = None
    source_type: str
    image_file_id: str | None = None
    stem_md: str
    analysis_md: str
    summary_tip: str
    error_type: str
    difficulty: int
    mastery_level: int
    review_stage: int
    next_review_at: datetime | None = None
    is_due: bool
    kb_synced: bool
    created_at: datetime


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


def _to_out(m: Mistake, node_map: dict[str, str], now: datetime) -> MistakeOut:
    next_rev = m.next_review_at
    is_due = False
    if next_rev is not None and m.mastery_level < 5:
        cmp_rev = next_rev if next_rev.tzinfo else next_rev.replace(tzinfo=UTC)
        is_due = cmp_rev <= now
    return MistakeOut(
        id=m.id,
        student_profile_id=m.student_profile_id,
        subject=m.subject,
        knowledge_node_id=m.knowledge_node_id,
        knowledge_name=node_map.get(m.knowledge_node_id or ""),
        sub_topic=m.sub_topic,
        source_type=m.source_type,
        image_file_id=m.image_file_id,
        stem_md=m.stem_md,
        analysis_md=m.analysis_md,
        summary_tip=m.summary_tip,
        error_type=m.error_type,
        difficulty=m.difficulty,
        mastery_level=m.mastery_level,
        review_stage=m.review_stage,
        next_review_at=m.next_review_at,
        is_due=is_due,
        kb_synced=m.kb_synced_at is not None,
        created_at=m.created_at,
    )


async def _load_node_map(session: AsyncSession) -> dict[str, str]:
    rows = (await session.execute(select(KnowledgeNode.id, KnowledgeNode.name))).all()
    return {r[0]: r[1] for r in rows}


@router.get("", response_model=list[MistakeOut])
async def list_mistakes(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    subject: str | None = Query(default=None),
    error_type: str | None = Query(default=None),
    knowledge_node_id: str | None = Query(default=None),
    due_only: bool = Query(default=False),
) -> list[MistakeOut]:
    profile = await _get_profile(session, user.user_id)
    stmt = (
        select(Mistake)
        .where(Mistake.student_profile_id == profile.id)
        .order_by(Mistake.created_at.desc())
    )
    if subject and subject != "all":
        stmt = stmt.where(Mistake.subject == subject)
    if error_type:
        stmt = stmt.where(Mistake.error_type == error_type)
    if knowledge_node_id:
        stmt = stmt.where(Mistake.knowledge_node_id == knowledge_node_id)

    rows = (await session.execute(stmt)).scalars().all()
    node_map = await _load_node_map(session)
    now = datetime.now(UTC)
    items = [_to_out(m, node_map, now) for m in rows]
    if due_only:
        items = [x for x in items if x.is_due]
    return items


@router.get("/{mistake_id}", response_model=MistakeOut)
async def get_mistake(
    mistake_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> MistakeOut:
    profile = await _get_profile(session, user.user_id)
    m = await session.get(Mistake, mistake_id)
    if not m or m.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "错题不存在"}
        )
    node_map = await _load_node_map(session)
    return _to_out(m, node_map, datetime.now(UTC))


@router.post("", response_model=MistakeOut, status_code=201)
async def create_mistake(
    payload: MistakeCreate,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> MistakeOut:
    profile = await _get_profile(session, user.user_id)
    m = Mistake(
        student_profile_id=profile.id,
        subject=payload.subject,
        knowledge_node_id=payload.knowledge_node_id,
        sub_topic=payload.sub_topic,
        source_type=payload.source_type,
        image_file_id=payload.image_file_id,
        stem_md=payload.stem_md,
        analysis_md=payload.analysis_md,
        summary_tip=payload.summary_tip,
        error_type=payload.error_type,
        difficulty=payload.difficulty,
        mastery_level=0,
        review_stage=0,
        next_review_at=initial_next_review(),
        platform_session_id=payload.platform_session_id,
    )
    session.add(m)
    await session.flush()

    node_map = await _load_node_map(session)
    await sync_mistake_to_personal_kb(
        user.access_token, profile, m, node_map.get(m.knowledge_node_id or "", "")
    )
    await session.commit()
    await session.refresh(m)
    return _to_out(m, node_map, datetime.now(UTC))


@router.post("/extract-and-save", response_model=MistakeOut, status_code=201)
async def extract_and_save_mistake(
    payload: MistakeExtractPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> MistakeOut:
    """讲题页一键存入错题本：AI 提取标准错题字段并映射到新课标知识点树，失败则自动兜底落库。"""
    profile = await _get_profile(session, user.user_id)
    await check_and_consume_quota(
        session,
        user.user_id,
        action="extract_mistake",
        student_profile_id=profile.id,
        access_token=user.access_token,
    )

    # 拉取同阶段同学科的候选新课标知识点
    candidates = (
        (
            await session.execute(
                select(KnowledgeNode).where(
                    KnowledgeNode.stage == profile.stage,
                    KnowledgeNode.subject == payload.subject,
                    KnowledgeNode.level == 2,
                )
            )
        )
        .scalars()
        .all()
    )
    cand_lines = "\n".join(f"- {n.code}: {n.name}" for n in candidates) or "无"
    code_to_id = {n.code: n.id for n in candidates}

    extract_prompt = (
        "请把下面这道刚讲完的错题整理为严格 JSON（仅输出 JSON）：\n"
        f"学科：{payload.subject}\n"
        f"题干/学生描述：{payload.problem_text or '见附图'}\n"
        f"讲题记录：{payload.explanation_text[:2500]}\n"
        f"候选新课标知识点：\n{cand_lines}\n\n"
        "JSON 结构：\n"
        '{"subject":"数学","knowledge_code":"","sub_topic":"简短考点名","stem_md":"题干","analysis_md":"规范解析","summary_tip":"一句避坑提醒","error_type":"concept","difficulty":3}'
    )

    # 场景 4：并发调用 150ms 决策模型对错因进行快速独立归类，与主提取互补兜底
    async def _fast_classify_error() -> str | None:
        dec = await platform_client.decide(
            user.access_token,
            state={
                "subject": payload.subject,
                "problem": (payload.problem_text or "")[:400],
                "explanation": (payload.explanation_text or "")[:800],
            },
            question="判断这道错题最主要的失分错因大类",
            criteria={
                "concept": "概念、定理、公式或词汇语法本身理解不清",
                "calculation": "计算失误、移项变号、位数抄错或单位换算粗心",
                "reading": "审题不清、漏看已知条件或误解题干要求",
                "strategy": "缺少解题思路、辅助线/模型迁移或答题框架不完整",
            },
        )
        if dec and dec.get("answer") in {"concept", "calculation", "reading", "strategy"}:
            if float(dec.get("confidence") or 0.0) >= 0.65:
                return str(dec["answer"])
        return None

    (extracted, _raw), fast_err_type = await asyncio.gather(
        run_structured_ai_task(
            user.access_token,
            prompt=extract_prompt,
            plugin_name="k12-tutor",
            images=[payload.image_file_id] if payload.image_file_id else [],
        ),
        _fast_classify_error(),
    )

    valid_errors = {"concept", "calculation", "reading", "strategy"}
    data = extracted or {}
    err_type = (
        data.get("error_type")
        if data.get("error_type") in valid_errors
        else (fast_err_type or "concept")
    )
    diff = data.get("difficulty")
    difficulty = int(diff) if isinstance(diff, int) and 1 <= diff <= 5 else 3
    matched_node_id = code_to_id.get(str(data.get("knowledge_code", "")))
    if not matched_node_id and candidates:
        matched_node_id = candidates[0].id

    stem_md = str(data.get("stem_md") or payload.problem_text or "拍照错题（见原图）").strip()
    analysis_md = str(data.get("analysis_md") or payload.explanation_text or "").strip()
    summary_tip = str(
        data.get("summary_tip") or "复盘解题关键步骤，注意核对已知条件与符号变化。"
    ).strip()

    m = Mistake(
        student_profile_id=profile.id,
        subject=str(data.get("subject") or payload.subject),
        knowledge_node_id=matched_node_id,
        sub_topic=str(data.get("sub_topic") or "")[:128] or None,
        source_type="photo" if payload.image_file_id else "practice",
        image_file_id=payload.image_file_id,
        stem_md=stem_md,
        analysis_md=analysis_md,
        summary_tip=summary_tip,
        error_type=err_type,
        difficulty=difficulty,
        mastery_level=0,
        review_stage=0,
        next_review_at=initial_next_review(),
        platform_session_id=payload.platform_session_id,
    )
    session.add(m)
    await session.flush()

    node_map = await _load_node_map(session)
    await sync_mistake_to_personal_kb(
        user.access_token, profile, m, node_map.get(m.knowledge_node_id or "", "")
    )
    await session.commit()
    await session.refresh(m)
    return _to_out(m, node_map, datetime.now(UTC))


@router.patch("/{mistake_id}", response_model=MistakeOut)
async def update_mistake(
    mistake_id: str,
    payload: MistakeUpdate,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> MistakeOut:
    profile = await _get_profile(session, user.user_id)
    m = await session.get(Mistake, mistake_id)
    if not m or m.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "错题不存在"}
        )
    if payload.knowledge_node_id is not None:
        m.knowledge_node_id = payload.knowledge_node_id
    if payload.sub_topic is not None:
        m.sub_topic = payload.sub_topic
    if payload.summary_tip is not None:
        m.summary_tip = payload.summary_tip
    if payload.error_type is not None:
        m.error_type = payload.error_type
    if payload.difficulty is not None:
        m.difficulty = payload.difficulty
    await session.commit()
    await session.refresh(m)
    node_map = await _load_node_map(session)
    return _to_out(m, node_map, datetime.now(UTC))


@router.delete("/{mistake_id}", status_code=204)
async def delete_mistake(
    mistake_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    profile = await _get_profile(session, user.user_id)
    m = await session.get(Mistake, mistake_id)
    if not m or m.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "错题不存在"}
        )
    await session.delete(m)
    await session.commit()
