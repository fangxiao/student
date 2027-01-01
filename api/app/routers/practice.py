"""M3 举一反三变式生成、分题型判题与艾宾浩斯刻意练习结算路由。"""

import asyncio
import logging
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.core.subjects import format_student_grade_label, get_subject_edition
from app.models.tables import (
    KnowledgeNode,
    Mistake,
    PracticeItem,
    PracticeSession,
    Question,
    StudentProfile,
    StudyPlanTask,
)
from app.services.ai_json import run_structured_ai_task
from app.services.ebbinghaus import advance_mistake_review, initial_next_review
from app.services.kb_sync import sync_mistake_to_personal_kb
from app.services.observability import runtime_metrics
from app.services.quota import check_and_consume_quota

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/practice", tags=["practice"])

STAGE_CN = {"primary": "小学", "middle": "初中", "high": "高中"}
STEM_SUBJECTS = {"数学", "物理", "化学"}


class CreatePracticePayload(BaseModel):
    mode: Literal["variant", "review", "topic_drill", "plan_task"] = "variant"
    subject: str = Field(default="数学", max_length=32)
    mistake_id: str | None = None
    knowledge_node_id: str | None = None
    plan_task_id: str | None = None
    variant_type: Literal["same_pattern", "new_context", "advanced"] = "same_pattern"
    count: int = Field(default=2, ge=1, le=5)


class GradeItemPayload(BaseModel):
    answer_key: str | None = None
    answer_text: str | None = None
    draft_image_file_id: str | None = None
    time_spent_sec: int = Field(default=0, ge=0)


class PracticeItemOut(BaseModel):
    id: str
    question_id: str
    origin_mistake_id: str | None = None
    subject: str
    variant_type: str
    question_type: str
    stem_md: str
    options: list[dict[str, Any]] | None = None
    verified: bool
    tip_reminder: str | None = None
    user_answer: dict[str, Any] | None = None
    draft_image_file_id: str | None = None
    is_correct: bool | None = None
    score: int | None = None
    error_step: str | None = None
    error_type: str | None = None
    ai_feedback_md: str | None = None
    solution_md: str | None = None
    saved_mistake_id: str | None = None
    reported_bad: bool = False
    graded_at: datetime | None = None


class PracticeSessionOut(BaseModel):
    id: str
    mode: str
    subject: str
    status: str
    total_count: int
    correct_count: int
    started_at: datetime
    completed_at: datetime | None = None
    items: list[PracticeItemOut]


class MistakeReviewDelta(BaseModel):
    mistake_id: str
    stem_preview: str
    passed: bool
    new_stage: int
    new_mastery: int
    next_review_at: datetime | None = None


class CompletePracticeOut(BaseModel):
    session_id: str
    total_count: int
    correct_count: int
    accuracy: int
    mistake_updates: list[MistakeReviewDelta]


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


def _validate_generated_question(raw: dict[str, Any]) -> bool:
    """校验生成题目的结构完整性和答案一致性（防编错题基础闸门）。"""
    q_type = raw.get("question_type")
    stem = str(raw.get("stem_md") or "").strip()
    if not stem:
        return False
    answer = raw.get("answer") if isinstance(raw.get("answer"), dict) else {}
    if q_type == "single_choice":
        opts = raw.get("options")
        if not isinstance(opts, list) or len(opts) < 2:
            return False
        keys = {str(o.get("key", "")).upper() for o in opts if isinstance(o, dict)}
        correct_key = str(answer.get("correct_key", "")).upper()
        return bool(correct_key) and correct_key in keys
    return True


async def _blind_verify_choice_question(
    token: str,
    *,
    subject: str,
    stage_label: str,
    qd: dict[str, Any],
) -> tuple[bool, bool]:
    """对数理化客观选择题做独立盲做验算（不提供原答案），返回 (keep, verified)。"""
    if qd.get("question_type") != "single_choice":
        return True, False
    opts = qd.get("options") or []
    expected_key = str((qd.get("answer") or {}).get("correct_key") or "").strip().upper()
    opts_text = "\n".join(f"{o.get('key')}. {o.get('text')}" for o in opts if isinstance(o, dict))
    verify_prompt = (
        f"你是严谨的 {stage_label} {subject} 验算专家。请独立解答下面这道选择题，"
        "逐位核对数字、位数、单位与正负号，选出唯一正确答案，仅输出严格 JSON：\n"
        f"题干：{qd.get('stem_md')}\n"
        f"选项：\n{opts_text}\n\n"
        '{"correct_key":"A","check_note":"简短验算依据"}'
    )
    # 使用异构高速模型（fast: DeepSeek-V4.1-Flash, ~1s）与出题模型（strong）交叉独立盲算，
    # 既把验题耗时从 ~10s 压到 ~1s，又避免同模型系统性盲区
    parsed, _raw = await run_structured_ai_task(
        token,
        prompt=verify_prompt,
        model_tier="fast",
        temperature=0.0,
        max_tokens=240,
    )
    if not isinstance(parsed, dict) or not parsed.get("correct_key"):
        # 验算服务未返回明确结果：保留题目但绝不虚标 verified=True
        return True, False
    blind_key = str(parsed["correct_key"]).strip().upper()[:1]
    if blind_key == expected_key:
        return True, True
    runtime_metrics.record_question_rejected()
    logger.warning(
        "Rejected inconsistent %s question: generator=%s vs blind_verify=%s | stem=%s",
        subject,
        expected_key,
        blind_key,
        str(qd.get("stem_md") or "")[:80],
    )
    return False, False


async def _generate_verified_questions(
    token: str,
    profile: StudentProfile,
    *,
    subject: str,
    origin_stem: str,
    error_type: str,
    variant_type: str,
    count: int,
) -> list[dict[str, Any]]:
    stage_label = format_student_grade_label(
        profile.stage, profile.grade, profile.region, profile.school_system
    )
    edition = get_subject_edition(profile, subject)
    is_stem = subject in STEM_SUBJECTS
    prompt = (
        f"你是中国 {stage_label}（{edition}）{subject} 命题专家。\n"
        f"参考题干/知识点：{origin_stem}\n"
        f"针对错因：{error_type}\n"
        f"请直接生成 {count} 道「{variant_type}」变式练习题（至少 1 道 single_choice 客观选择题，若有第 2 题可出 subjective 解答题）。\n"
        "务必逐位核对所有数字、位数、单位、符号与选项字母，确保题干、solution_md 与 correct_key 100% 一致，"
        "solution_md 精炼 2-3 步即可，仅输出紧凑严格 JSON：\n"
        '{"questions":[{"question_type":"single_choice","stem_md":"题干(Markdown+LaTeX)","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"answer":{"correct_key":"B","reference":"B"},"solution_md":"简明分步解析"}]}'
    )

    valid_questions: list[dict[str, Any]] = []
    for _attempt in range(2):
        parsed, _raw = await run_structured_ai_task(
            token,
            prompt=prompt,
            plugin_name="k12-drill",
            model_tier="strong" if is_stem else "fast",
            temperature=0.1 if is_stem else 0.3,
            max_tokens=1400,
        )
        raw_list = parsed.get("questions") if isinstance(parsed, dict) else None
        struct_valid: list[dict[str, Any]] = []
        if isinstance(raw_list, list):
            for item in raw_list:
                if isinstance(item, dict) and _validate_generated_question(item):
                    struct_valid.append(item)

        if is_stem and struct_valid:
            checks = await asyncio.gather(
                *[
                    _blind_verify_choice_question(
                        token, subject=subject, stage_label=stage_label, qd=item
                    )
                    for item in struct_valid
                ]
            )
            for item, (keep, verified) in zip(struct_valid, checks, strict=True):
                if keep:
                    item["_verified"] = verified
                    valid_questions.append(item)
        else:
            for item in struct_valid:
                item["_verified"] = False
                valid_questions.append(item)

        # 首轮只要已产出至少 1 道通过校验的有效题即刻返回，避免为补齐第 2 题强行重跑整轮拉长等待
        if valid_questions:
            break

    if not valid_questions:
        # 优雅兜底：确保上游 AI 不可用时前端体验仍可闭环验证
        valid_questions = [
            {
                "question_type": "subjective",
                "stem_md": f"【变式巩固 · {subject}】请独立重做并写出关键推导步骤：\n\n{origin_stem}",
                "options": None,
                "answer": {"reference": "请对照规范解析核对每一步推导依据与符号变化。"},
                "solution_md": "先列出已知条件与目标量，再逐步推导并代入验算。",
                "_verified": False,
            }
        ]
    return valid_questions[:count]


async def _serialize_session(
    session: AsyncSession, practice_session: PracticeSession
) -> PracticeSessionOut:
    items = (
        (
            await session.execute(
                select(PracticeItem)
                .where(PracticeItem.session_id == practice_session.id)
                .order_by(PracticeItem.id.asc())
            )
        )
        .scalars()
        .all()
    )
    q_ids = [i.question_id for i in items]
    q_map: dict[str, Question] = {}
    if q_ids:
        rows = (await session.execute(select(Question).where(Question.id.in_(q_ids)))).scalars().all()
        q_map = {q.id: q for q in rows}

    m_ids = [q.origin_mistake_id for q in q_map.values() if q.origin_mistake_id]
    tip_map: dict[str, str] = {}
    if m_ids:
        m_rows = (await session.execute(select(Mistake).where(Mistake.id.in_(m_ids)))).scalars().all()
        tip_map = {m.id: m.summary_tip for m in m_rows if m.summary_tip}

    out_items: list[PracticeItemOut] = []
    for it in items:
        q = q_map[it.question_id]
        graded = it.graded_at is not None
        out_items.append(
            PracticeItemOut(
                id=it.id,
                question_id=q.id,
                origin_mistake_id=q.origin_mistake_id,
                subject=q.subject,
                variant_type=q.variant_type,
                question_type=q.question_type,
                stem_md=q.stem_md,
                options=q.options_json,
                verified=q.verified,
                tip_reminder=tip_map.get(q.origin_mistake_id or ""),
                user_answer=it.user_answer_json,
                draft_image_file_id=it.draft_image_file_id,
                is_correct=it.is_correct,
                score=it.score,
                error_step=it.error_step,
                error_type=it.error_type,
                ai_feedback_md=it.ai_feedback_md,
                solution_md=q.solution_md if graded else None,
                saved_mistake_id=(
                    str((it.user_answer_json or {}).get("saved_mistake_id"))
                    if (it.user_answer_json or {}).get("saved_mistake_id")
                    else None
                ),
                reported_bad=bool((it.user_answer_json or {}).get("reported_bad")),
                graded_at=it.graded_at,
            )
        )

    return PracticeSessionOut(
        id=practice_session.id,
        mode=practice_session.mode,
        subject=practice_session.subject,
        status=practice_session.status,
        total_count=practice_session.total_count,
        correct_count=practice_session.correct_count,
        started_at=practice_session.started_at,
        completed_at=practice_session.completed_at,
        items=out_items,
    )


@router.post("/sessions", response_model=PracticeSessionOut, status_code=201)
async def create_practice_session(
    payload: CreatePracticePayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> PracticeSessionOut:
    profile = await _get_profile(session, user.user_id)
    await check_and_consume_quota(
        session,
        user.user_id,
        action=f"gen_variant_{payload.mode}",
        student_profile_id=profile.id,
        access_token=user.access_token,
    )

    targets: list[tuple[Mistake | None, str, str, str]] = []
    subject = payload.subject

    if payload.mode == "variant" and payload.mistake_id:
        m = await session.get(Mistake, payload.mistake_id)
        if not m or m.student_profile_id != profile.id:
            raise HTTPException(
                status_code=404, detail={"code": "not_found", "message": "目标错题不存在"}
            )
        subject = m.subject
        targets.append((m, m.subject, m.stem_md, m.error_type))
    elif payload.mode == "review":
        now = datetime.now(UTC)
        due_rows = (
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
                    .limit(payload.count)
                )
            )
            .scalars()
            .all()
        )
        if not due_rows:
            # 没有到期错题时，取最近错题兜底复习
            due_rows = (
                (
                    await session.execute(
                        select(Mistake)
                        .where(Mistake.student_profile_id == profile.id)
                        .order_by(Mistake.created_at.desc())
                        .limit(payload.count)
                    )
                )
                .scalars()
                .all()
            )
        if not due_rows:
            raise HTTPException(
                status_code=400,
                detail={"code": "no_mistakes", "message": "错题本里还没有题目，先去拍一道题吧！"},
            )
        subject = due_rows[0].subject
        for m in due_rows:
            targets.append((m, m.subject, m.stem_md, m.error_type))
    else:
        topic_desc = f"{subject}核心考点综合刻意练习"
        if payload.knowledge_node_id:
            node = await session.get(KnowledgeNode, payload.knowledge_node_id)
            if node:
                subject = node.subject
                topic_desc = f"{node.subject} - {node.name}"
        targets.append((None, subject, topic_desc, "concept"))

    ps = PracticeSession(
        student_profile_id=profile.id,
        mode=payload.mode,
        subject=subject,
        target_mistake_id=payload.mistake_id,
        plan_task_id=payload.plan_task_id,
        status="in_progress",
        total_count=0,
        correct_count=0,
    )
    session.add(ps)
    await session.flush()

    per_target_count = payload.count if len(targets) == 1 else 1
    generated_batches = await asyncio.gather(
        *[
            _generate_verified_questions(
                user.access_token,
                profile,
                subject=subj,
                origin_stem=stem,
                error_type=err_type,
                variant_type=payload.variant_type,
                count=per_target_count,
            )
            for _m, subj, stem, err_type in targets
        ]
    )

    created_items = 0
    for (m, subj, _stem, _err_type), generated in zip(targets, generated_batches, strict=True):
        for qd in generated:
            q = Question(
                student_profile_id=profile.id,
                origin_mistake_id=m.id if m else None,
                subject=subj,
                knowledge_node_id=(m.knowledge_node_id if m else payload.knowledge_node_id),
                variant_type=payload.variant_type,
                question_type=str(qd.get("question_type") or "subjective"),
                stem_md=str(qd["stem_md"]),
                options_json=qd.get("options"),
                answer_json=qd.get("answer") if isinstance(qd.get("answer"), dict) else {},
                solution_md=str(qd.get("solution_md") or ""),
                verified=bool(qd.get("_verified")),
            )
            session.add(q)
            await session.flush()
            session.add(PracticeItem(session_id=ps.id, question_id=q.id))
            created_items += 1

    ps.total_count = created_items
    await session.commit()
    await session.refresh(ps)
    return await _serialize_session(session, ps)


@router.get("/sessions/{session_id}", response_model=PracticeSessionOut)
async def get_practice_session(
    session_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> PracticeSessionOut:
    profile = await _get_profile(session, user.user_id)
    ps = await session.get(PracticeSession, session_id)
    if not ps or ps.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "练习会话不存在"}
        )
    return await _serialize_session(session, ps)


async def _save_practice_item_to_mistake(
    session: AsyncSession,
    token: str,
    profile: StudentProfile,
    item: PracticeItem,
    q: Question,
) -> tuple[str, bool]:
    """将练习做错的题目收入错题本（幂等），返回 (mistake_id, already_saved)。"""
    ua = dict(item.user_answer_json or {})
    existing_id = ua.get("saved_mistake_id")
    if existing_id:
        existing = await session.get(Mistake, str(existing_id))
        if existing:
            return existing.id, True

    valid_errors = {"concept", "calculation", "reading", "strategy"}
    err_type = item.error_type if item.error_type in valid_errors else "concept"
    tip = (
        f"出错点：{item.error_step}"
        if item.error_step
        else "练习中答错，复盘标准解析并核对关键条件与步骤。"
    )
    analysis_parts = [p for p in [q.solution_md, item.ai_feedback_md] if p]
    m = Mistake(
        student_profile_id=profile.id,
        subject=q.subject,
        knowledge_node_id=q.knowledge_node_id,
        sub_topic="练习错题" if q.origin_mistake_id is None else "举一反三变式错题",
        source_type="practice",
        stem_md=q.stem_md,
        analysis_md="\n\n".join(analysis_parts),
        summary_tip=tip,
        error_type=err_type,
        difficulty=3,
        mastery_level=0,
        review_stage=0,
        next_review_at=initial_next_review(),
    )
    session.add(m)
    await session.flush()

    kname = ""
    if q.knowledge_node_id:
        node = await session.get(KnowledgeNode, q.knowledge_node_id)
        if node:
            kname = node.name
    await sync_mistake_to_personal_kb(token, profile, m, kname)

    ua["saved_mistake_id"] = m.id
    item.user_answer_json = ua
    return m.id, False


@router.post("/sessions/{session_id}/items/{item_id}/grade", response_model=PracticeItemOut)
async def grade_practice_item(
    session_id: str,
    item_id: str,
    payload: GradeItemPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> PracticeItemOut:
    profile = await _get_profile(session, user.user_id)
    ps = await session.get(PracticeSession, session_id)
    if not ps or ps.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "练习会话不存在"}
        )
    item = await session.get(PracticeItem, item_id)
    if not item or item.session_id != ps.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "练习题不存在"}
        )
    q = await session.get(Question, item.question_id)
    if not q:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "题目不存在"}
        )

    item.time_spent_sec = payload.time_spent_sec
    item.draft_image_file_id = payload.draft_image_file_id
    item.user_answer_json = {
        "answer_key": payload.answer_key,
        "answer_text": payload.answer_text,
    }

    # 1. 客观题：确定性本地秒判（0 延迟、0 Token）
    #    填空题若附带了手写画板/拍照草稿图，则走下方多模态 AI 识图批改（可识别手写答案并定位演算错误步）
    is_local_objective = q.question_type == "single_choice" or (
        q.question_type == "fill_blank" and not payload.draft_image_file_id
    )
    if is_local_objective:
        expected = str(
            q.answer_json.get("correct_key") or q.answer_json.get("reference") or ""
        ).strip().upper()
        given = str(payload.answer_key or payload.answer_text or "").strip().upper()
        is_right = bool(expected) and given == expected
        semantic_hit = False
        # 纯文字填空题若精确字符串未命中，走 150ms 决策模型做语义等价容错（如 x=3 vs 3、36° vs 36度）
        if (
            not is_right
            and q.question_type == "fill_blank"
            and expected
            and given
        ):
            dec = await platform_client.decide(
                user.access_token,
                state={
                    "subject": q.subject,
                    "stem": q.stem_md[:500],
                    "expected_answer": str(
                        q.answer_json.get("reference") or q.answer_json.get("correct_key") or ""
                    ),
                    "student_answer": str(payload.answer_text or payload.answer_key or "").strip(),
                },
                question="判断学生填空答案与标准答案在学科语义上是否完全等价（允许单位写法、x=前缀、小数末尾0等形式差异）",
            )
            if dec and dec.get("answer") is True and float(dec.get("probability") or 0.0) >= 0.7:
                is_right = True
                semantic_hit = True
        item.is_correct = is_right
        item.score = 100 if is_right else 0
        item.error_step = None if is_right else "选项/结果不匹配"
        item.error_type = None if is_right else "concept"
        item.ai_feedback_md = (
            ("回答正确！（语义等价秒判）" if semantic_hit else "回答正确！（本地 0ms 秒判）")
            if is_right
            else f"正确答案是 **{expected}**，请对照下方解析检查思路。"
        )
        item.graded_at = datetime.now(UTC)
    else:
        # 2. 主观题：调用 k12-drill AI 按步批改（支持打字或拍照草稿）
        await check_and_consume_quota(
            session,
            user.user_id,
            action="grade_subjective",
            student_profile_id=profile.id,
            access_token=user.access_token,
        )
        is_rubric_subject = q.subject in {"历史", "地理", "政治", "生物", "语文"}
        if is_rubric_subject:
            grade_prompt = (
                f"你是 K12 {q.subject} 中高考阅卷老师，请按【采分点】逐条批改学生主观大题作答。\n"
                f"题干：{q.stem_md}\n"
                f"标准采分点与解析：{q.solution_md}\n"
                f"学生作答：{payload.answer_text or '见附图手写草稿'}\n\n"
                "请在 feedback_md 中明确列出：① 命中的采分点（✓）；② 遗漏或表述不规范的采分点（✗）；③ 一句话标准答题模板。\n"
                "仅输出严格 JSON：\n"
                '{"is_correct":false,"score":70,"error_step":"遗漏的核心采分点(全对则留空)","error_type":"concept|calculation|reading|strategy","feedback_md":"采分点逐条核对与补全建议"}'
            )
        else:
            grade_prompt = (
                f"你是 K12 {q.subject} 阅卷老师，请按步批改学生解答。\n"
                f"题干：{q.stem_md}\n"
                f"标准解析：{q.solution_md}\n"
                f"学生文字作答：{payload.answer_text or '见附图手写草稿'}\n\n"
                "仅输出严格 JSON：\n"
                '{"is_correct":false,"score":60,"error_step":"第几步出错(正确则留空)","error_type":"concept|calculation|reading|strategy","feedback_md":"按步骤点评与正确推导"}'
            )
        parsed, raw_text = await run_structured_ai_task(
            user.access_token,
            prompt=grade_prompt,
            plugin_name="k12-drill",
            images=[payload.draft_image_file_id] if payload.draft_image_file_id else [],
        )
        data = parsed or {}
        score = int(data.get("score")) if isinstance(data.get("score"), int) else 80
        score = max(0, min(100, score))
        is_right = bool(data.get("is_correct")) if "is_correct" in data else score >= 80
        item.is_correct = is_right
        item.score = score
        item.error_step = str(data.get("error_step") or "")[:128] or None
        err_t = data.get("error_type")
        item.error_type = err_t if err_t in {"concept", "calculation", "reading", "strategy"} else None
        item.ai_feedback_md = str(
            data.get("feedback_md")
            or raw_text[:600]
            or "已收到你的解答，请对照标准解析核对每一步推导。"
        )
        item.graded_at = datetime.now(UTC)

    # 方案 1：无原错题的专项练/计划任务做错 → 自动收入错题本；有原错题的变式做错 → 保留一键手动收入
    if item.is_correct is False and q.origin_mistake_id is None:
        await _save_practice_item_to_mistake(session, user.access_token, profile, item, q)

    # 更新会话正确计数
    all_items = (
        (await session.execute(select(PracticeItem).where(PracticeItem.session_id == ps.id)))
        .scalars()
        .all()
    )
    ps.correct_count = sum(1 for x in all_items if x.is_correct is True)
    await session.commit()

    serialized = await _serialize_session(session, ps)
    return next(x for x in serialized.items if x.id == item.id)


@router.post("/sessions/{session_id}/items/{item_id}/save-mistake")
async def save_practice_item_to_mistake(
    session_id: str,
    item_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    """一键将举一反三变式错题也收入错题本（幂等）。"""
    profile = await _get_profile(session, user.user_id)
    ps = await session.get(PracticeSession, session_id)
    if not ps or ps.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "练习会话不存在"}
        )
    item = await session.get(PracticeItem, item_id)
    if not item or item.session_id != ps.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "练习题不存在"}
        )
    q = await session.get(Question, item.question_id)
    if not q:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "题目不存在"}
        )
    mistake_id, already_saved = await _save_practice_item_to_mistake(
        session, user.access_token, profile, item, q
    )
    await session.commit()
    return {"mistake_id": mistake_id, "already_saved": already_saved}


class ReportQuestionPayload(BaseModel):
    reason: str = Field(default="题目或标准答案有误", max_length=200)


@router.post("/sessions/{session_id}/items/{item_id}/report")
async def report_bad_practice_item(
    session_id: str,
    item_id: str,
    payload: ReportQuestionPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    """学生上报疑似错题：记录到监控告警，且免除本题对艾宾浩斯熟练度的扣分。"""
    profile = await _get_profile(session, user.user_id)
    ps = await session.get(PracticeSession, session_id)
    if not ps or ps.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "练习会话不存在"}
        )
    item = await session.get(PracticeItem, item_id)
    if not item or item.session_id != ps.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "练习题不存在"}
        )
    q = await session.get(Question, item.question_id)
    if not q:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "题目不存在"}
        )

    ua = dict(item.user_answer_json or {})
    ua["reported_bad"] = True
    ua["report_reason"] = payload.reason.strip()
    item.user_answer_json = ua
    # 清除错误判定，避免结算时误把原错题打回第 0 阶
    item.is_correct = None

    runtime_metrics.record_question_report(
        subject=q.subject,
        question_id=q.id,
        stem_preview=q.stem_md,
        reason=payload.reason.strip(),
    )
    logger.warning(
        "Student reported bad question id=%s subject=%s reason=%s stem=%s",
        q.id,
        q.subject,
        payload.reason.strip(),
        q.stem_md[:100],
    )
    await session.commit()
    await platform_client.submit_ops_feedback(
        user.access_token,
        rating=-1,
        category=f"wrong_question:{q.subject}",
        comment=payload.reason.strip(),
        input_excerpt=q.stem_md,
        output_excerpt=f"answer={q.answer_json}\nsolution={q.solution_md}",
    )
    return {"reported": True, "question_id": q.id}


@router.post("/sessions/{session_id}/complete", response_model=CompletePracticeOut)
async def complete_practice_session(
    session_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> CompletePracticeOut:
    """结算刻意练习：推进关联错题的艾宾浩斯熟练度，并自动勾选关联的学习计划任务。"""
    profile = await _get_profile(session, user.user_id)
    ps = await session.get(PracticeSession, session_id)
    if not ps or ps.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "练习会话不存在"}
        )

    items = (
        (await session.execute(select(PracticeItem).where(PracticeItem.session_id == ps.id)))
        .scalars()
        .all()
    )
    q_ids = [i.question_id for i in items]
    q_map = {
        q.id: q
        for q in (await session.execute(select(Question).where(Question.id.in_(q_ids))))
        .scalars()
        .all()
    }

    # 按 origin_mistake_id 聚合本次是否全部过关
    mistake_results: dict[str, list[bool]] = {}
    for it in items:
        q = q_map.get(it.question_id)
        if q and q.origin_mistake_id and it.is_correct is not None:
            mistake_results.setdefault(q.origin_mistake_id, []).append(it.is_correct)

    updates: list[MistakeReviewDelta] = []
    now = datetime.now(UTC)
    for m_id, results in mistake_results.items():
        m = await session.get(Mistake, m_id)
        if not m or m.student_profile_id != profile.id:
            continue
        passed = all(results)
        new_stage, new_mastery, next_rev = advance_mistake_review(
            m.review_stage, m.mastery_level, passed, now=now
        )
        m.review_stage = new_stage
        m.mastery_level = new_mastery
        m.next_review_at = next_rev
        updates.append(
            MistakeReviewDelta(
                mistake_id=m.id,
                stem_preview=m.stem_md[:48],
                passed=passed,
                new_stage=new_stage,
                new_mastery=new_mastery,
                next_review_at=next_rev,
            )
        )

    # 若关联了今日学习计划任务，自动标为已完成
    if ps.plan_task_id:
        task = await session.get(StudyPlanTask, ps.plan_task_id)
        if task:
            task.status = "done"
            task.completed_at = now

    ps.status = "completed"
    ps.completed_at = now
    ps.correct_count = sum(1 for x in items if x.is_correct is True)
    await session.commit()

    accuracy = round((ps.correct_count / max(1, ps.total_count)) * 100)
    return CompletePracticeOut(
        session_id=ps.id,
        total_count=ps.total_count,
        correct_count=ps.correct_count,
        accuracy=accuracy,
        mistake_updates=updates,
    )
