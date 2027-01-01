"""整卷拍照 AI 改卷路由（视觉多模态拆卷判分 + 决策模型并发语义复核/错因归类 + 错题批量沉淀）。"""

import asyncio
import logging
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.core.subjects import format_student_grade_label, get_subject_edition
from app.models.tables import ExamSubmission, KnowledgeNode, Mistake, StudentProfile
from app.services.ai_json import run_structured_ai_task
from app.services.ebbinghaus import initial_next_review
from app.services.kb_sync import sync_mistake_to_personal_kb
from app.services.observability import runtime_metrics
from app.services.quota import check_and_consume_quota, earn_task_points

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/exams", tags=["exams"])

VALID_ERROR_TYPES = {"concept", "calculation", "reading", "strategy"}
STEM_SUBJECTS = {"数学", "物理", "化学"}
SEMESTER_LABELS = {
    "first_term": "上学期",
    "second_term": "下学期",
    "midterm": "期中模拟",
    "final": "期末冲刺",
    "unit": "单元测试",
}
DIFFICULTY_LABELS = {
    "basic": "基础巩固（偏基础送分题与核心概念）",
    "standard": "同步提高（贴合校内单元/期中期末标准难度）",
    "advanced": "培优拔高（含压轴综合思维与易错陷阱）",
}


class GradeExamPayload(BaseModel):
    subject: str = Field(default="数学", min_length=1, max_length=32)
    title: str = Field(default="", max_length=128)
    image_urls: list[str] = Field(..., min_length=1, max_length=4)


class ImportExamMistakesPayload(BaseModel):
    q_nos: list[str] = Field(default_factory=list)


class ExamItemOut(BaseModel):
    q_no: str
    question_type: str = "subjective"
    stem: str = ""
    options: list[dict[str, str]] | None = None
    student_answer: str = ""
    draft_image_url: str | None = None
    standard_answer: str = ""
    solution_md: str = ""
    status: str = "wrong"  # unanswered | correct | partial | wrong
    is_correct: bool = False
    score: int = 0
    max_score: int = 5
    comment: str = ""
    error_type: str | None = None
    verified_by_decide: bool = False
    saved_mistake_id: str | None = None


class ExamKnowledgeNodeOut(BaseModel):
    id: str
    code: str
    name: str
    level: int
    mistake_count: int = 0
    is_weak: bool = False


class GenerateExamPayload(BaseModel):
    subject: str = Field(default="数学", min_length=1, max_length=32)
    scope_mode: Literal["semester", "knowledge", "mistakes"] = "semester"
    semester: Literal["first_term", "second_term", "midterm", "final", "unit"] = "first_term"
    knowledge_node_ids: list[str] = Field(default_factory=list)
    custom_topic: str = Field(default="", max_length=300)
    difficulty: Literal["basic", "standard", "advanced"] = "standard"
    paper_size: Literal["quiz_5", "unit_10"] = "quiz_5"


class ExamAnswerIn(BaseModel):
    q_no: str = Field(..., min_length=1, max_length=24)
    answer_key: str | None = None
    answer_text: str | None = None
    draft_image_url: str | None = None


class SubmitExamAnswersPayload(BaseModel):
    answers: list[ExamAnswerIn] = Field(default_factory=list)


class ExamSubmissionOut(BaseModel):
    id: str
    subject: str
    title: str
    image_urls: list[str]
    total_score: int
    max_score: int
    correct_count: int
    total_questions: int
    items: list[ExamItemOut]
    summary_md: str
    created_at: datetime


class ImportExamMistakesOut(BaseModel):
    imported_count: int
    skipped_count: int
    exam: ExamSubmissionOut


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


def _to_out(e: ExamSubmission) -> ExamSubmissionOut:
    items = [ExamItemOut(**it) for it in (e.items_json or []) if isinstance(it, dict)]
    return ExamSubmissionOut(
        id=e.id,
        subject=e.subject,
        title=e.title,
        image_urls=list(e.image_urls_json or []),
        total_score=e.total_score,
        max_score=e.max_score,
        correct_count=e.correct_count,
        total_questions=e.total_questions,
        items=items,
        summary_md=e.summary_md,
        created_at=e.created_at,
    )


async def _refine_item_with_decide(
    token: str,
    *,
    subject: str,
    item: dict[str, Any],
) -> dict[str, Any]:
    """利用 150ms 决策模型做两件事：
    1) 对判错的填空/简答题做语义等价复核（避免 36° vs 36度、1/2 vs 0.5 被误杀）；
    2) 对确认为错误/部分正确的题做秒级错因归类。
    """
    q_type = str(item.get("question_type") or "subjective")
    status = str(item.get("status") or "wrong")
    student_ans = str(item.get("student_answer") or "").strip()
    std_ans = str(item.get("standard_answer") or "").strip()

    # 1) 填空/简答判错时，若学生确实写了答案且与参考答案均非空，做语义等价复核
    if (
        status == "wrong"
        and q_type in ("fill_blank", "short_answer")
        and student_ans
        and std_ans
        and student_ans not in ("未作答", "空白", "无")
    ):
        dec_eq = await platform_client.decide(
            token,
            state={
                "subject": subject,
                "stem": str(item.get("stem") or "")[:400],
                "standard_answer": std_ans[:200],
                "student_answer": student_ans[:200],
            },
            question="判断学生作答与标准答案在学科语义上是否完全等价（允许单位写法、x=前缀、分数小数等价等形式差异）",
        )
        if dec_eq and dec_eq.get("answer") is True and float(dec_eq.get("probability") or 0.0) >= 0.78:
            item["status"] = "correct"
            item["is_correct"] = True
            item["score"] = int(item.get("max_score") or 5)
            item["error_type"] = None
            item["verified_by_decide"] = True
            old_comment = str(item.get("comment") or "").strip()
            item["comment"] = (
                f"经决策模型语义复核与标准答案等价，判定正确。{old_comment}"
                if old_comment
                else "经决策模型语义复核与标准答案等价，判定正确。"
            )
            return item

    # 2) 对最终为 wrong / partial 的题目，用决策模型做精准错因分类
    if item.get("status") in ("wrong", "partial"):
        dec_err = await platform_client.decide(
            token,
            state={
                "subject": subject,
                "stem": str(item.get("stem") or "")[:350],
                "student_answer": student_ans[:200] or "未作答",
                "standard_answer": std_ans[:200],
                "comment": str(item.get("comment") or "")[:300],
            },
            question="判断这道试卷失分题最主要的错因大类",
            criteria={
                "concept": "知识点、公式、概念或词汇语法本身掌握不牢或未作答",
                "calculation": "计算粗心、符号/小数点/移项失误或抄写偏差",
                "reading": "审题不清、看漏条件或答非所问",
                "strategy": "解题思路受阻、缺少辅助步骤或采分点遗漏",
            },
        )
        if (
            dec_err
            and dec_err.get("answer") in VALID_ERROR_TYPES
            and float(dec_err.get("confidence") or 0.0) >= 0.65
        ):
            item["error_type"] = str(dec_err["answer"])
            item["verified_by_decide"] = True
    return item


@router.get("", response_model=list[ExamSubmissionOut])
async def list_exams(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    subject: str | None = Query(default=None),
) -> list[ExamSubmissionOut]:
    profile = await _get_profile(session, user.user_id)
    stmt = (
        select(ExamSubmission)
        .where(ExamSubmission.student_profile_id == profile.id)
        .order_by(ExamSubmission.created_at.desc())
        .limit(20)
    )
    if subject and subject != "all":
        stmt = stmt.where(ExamSubmission.subject == subject)
    rows = (await session.execute(stmt)).scalars().all()
    return [_to_out(r) for r in rows]


@router.get("/knowledge-nodes", response_model=list[ExamKnowledgeNodeOut])
async def list_exam_knowledge_nodes(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    subject: str = Query(default="数学"),
) -> list[ExamKnowledgeNodeOut]:
    """拉取当前学段与学科的新课标知识点，并标记学生近期薄弱错题考点。"""
    profile = await _get_profile(session, user.user_id)
    nodes = (
        (
            await session.execute(
                select(KnowledgeNode)
                .where(
                    KnowledgeNode.stage == profile.stage,
                    KnowledgeNode.subject == subject,
                    KnowledgeNode.level == 2,
                )
                .order_by(KnowledgeNode.sort_order.asc(), KnowledgeNode.code.asc())
            )
        )
        .scalars()
        .all()
    )
    if not nodes:
        nodes = (
            (
                await session.execute(
                    select(KnowledgeNode)
                    .where(
                        KnowledgeNode.stage == profile.stage,
                        KnowledgeNode.subject == subject,
                    )
                    .order_by(KnowledgeNode.sort_order.asc(), KnowledgeNode.code.asc())
                )
            )
            .scalars()
            .all()
        )
    mistakes = (
        (
            await session.execute(
                select(Mistake).where(
                    Mistake.student_profile_id == profile.id,
                    Mistake.subject == subject,
                )
            )
        )
        .scalars()
        .all()
    )
    counts: dict[str, int] = {}
    for m in mistakes:
        if m.knowledge_node_id:
            counts[m.knowledge_node_id] = counts.get(m.knowledge_node_id, 0) + 1

    return [
        ExamKnowledgeNodeOut(
            id=n.id,
            code=n.code,
            name=n.name,
            level=n.level,
            mistake_count=counts.get(n.id, 0),
            is_weak=counts.get(n.id, 0) > 0,
        )
        for n in nodes
    ]


async def _blind_verify_exam_choice(
    token: str,
    *,
    subject: str,
    stage_label: str,
    item: dict[str, Any],
) -> tuple[bool, bool]:
    """理科选择题异构独立盲算验题（fast 模型核对 strong 出题），拦截错题。"""
    if item.get("question_type") != "single_choice" or not item.get("options"):
        return True, False
    expected_key = str(item.get("standard_answer") or "").strip().upper()[:1]
    if expected_key not in {"A", "B", "C", "D"}:
        return False, False
    opts_text = "\n".join(
        f"{o.get('key')}. {o.get('text')}"
        for o in item["options"]
        if isinstance(o, dict)
    )
    verify_prompt = (
        f"你是严谨的 {stage_label} {subject} 验算专家。请独立解答下面这道选择题，"
        "逐位核对数字、位数、单位与正负号，选出唯一正确答案，仅输出严格 JSON：\n"
        f"题干：{item.get('stem')}\n"
        f"选项：\n{opts_text}\n\n"
        '{"correct_key":"A"}'
    )
    parsed, _raw = await run_structured_ai_task(
        token,
        prompt=verify_prompt,
        model_tier="fast",
        temperature=0.0,
        max_tokens=180,
    )
    if not isinstance(parsed, dict) or not parsed.get("correct_key"):
        return True, False
    blind_key = str(parsed["correct_key"]).strip().upper()[:1]
    if blind_key == expected_key:
        return True, True
    runtime_metrics.record_question_rejected()
    logger.warning(
        "Rejected inconsistent exam %s choice: gen=%s vs blind=%s | stem=%s",
        subject,
        expected_key,
        blind_key,
        str(item.get("stem") or "")[:80],
    )
    return False, False


@router.post("/generate", response_model=ExamSubmissionOut, status_code=201)
async def generate_mock_exam(
    payload: GenerateExamPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ExamSubmissionOut:
    """按学期/阶段或指定知识点 AI 并发组卷（理科启用异构双模型独立盲算验题）。"""
    profile = await _get_profile(session, user.user_id)
    await check_and_consume_quota(
        session,
        user.user_id,
        action="generate_exam",
        student_profile_id=profile.id,
        access_token=user.access_token,
    )

    stage_label = format_student_grade_label(
        profile.stage, profile.grade, profile.region, profile.school_system
    )
    edition = get_subject_edition(profile, payload.subject)
    semester_cn = SEMESTER_LABELS.get(payload.semester, "上学期")
    diff_cn = DIFFICULTY_LABELS.get(payload.difficulty, "同步提高")
    is_stem = payload.subject in STEM_SUBJECTS

    selected_node_names: list[str] = []
    if payload.knowledge_node_ids:
        rows = (
            (
                await session.execute(
                    select(KnowledgeNode).where(KnowledgeNode.id.in_(payload.knowledge_node_ids))
                )
            )
            .scalars()
            .all()
        )
        selected_node_names = [n.name for n in rows]

    if payload.scope_mode == "mistakes":
        recent_mistakes = (
            (
                await session.execute(
                    select(Mistake)
                    .where(
                        Mistake.student_profile_id == profile.id,
                        Mistake.subject == payload.subject,
                        Mistake.mastery_level < 5,
                    )
                    .order_by(Mistake.next_review_at.asc(), Mistake.created_at.desc())
                    .limit(6)
                )
            )
            .scalars()
            .all()
        )
        if recent_mistakes:
            briefs = "; ".join(
                f"[{m.sub_topic or '错题'}] {m.stem_md[:80]}" for m in recent_mistakes
            )
            scope_desc = (
                f"错题巩固专项卷（请围绕学生近期以下未攻克错题出同型变式题与易错陷阱题）：{briefs}"
            )
            if payload.custom_topic.strip():
                scope_desc += f"；补充要求：{payload.custom_topic.strip()}"
        else:
            scope_desc = f"考试范围：{stage_label} {edition} {payload.subject}高频易错点巩固训练"
        default_title = f"{stage_label}{payload.subject} · 错题巩固卷"
    elif payload.scope_mode == "knowledge" and (selected_node_names or payload.custom_topic.strip()):
        topics_text = "、".join(selected_node_names)
        if payload.custom_topic.strip():
            topics_text = f"{topics_text}；补充重点：{payload.custom_topic.strip()}" if topics_text else payload.custom_topic.strip()
        scope_desc = f"专项知识点范围：{topics_text}"
        default_title = f"{stage_label}{payload.subject} · {selected_node_names[0] if selected_node_names else payload.custom_topic.strip()[:16]}专项卷"
    else:
        extra = f"（重点关注：{payload.custom_topic.strip()}）" if payload.custom_topic.strip() else ""
        scope_desc = f"考试范围：{stage_label} {edition} {payload.subject}【{semester_cn}】核心必考知识点{extra}"
        default_title = f"{stage_label}{payload.subject}{semester_cn}模拟卷"

    if payload.paper_size == "unit_10":
        n_choice, choice_pts = 5, 6
        n_fill, fill_pts = 3, 10
        n_subj, subj_pts = 2, 20
        size_label = "单元测验卷（10 题 · 满分 100 分）"
    else:
        n_choice, choice_pts = 3, 5
        n_fill, fill_pts = 1, 5
        n_subj, subj_pts = 1, 10
        size_label = "课堂小测卷（5 题 · 满分 30 分）"

    tier = "strong" if is_stem else "fast"
    temp = 0.15 if is_stem else 0.3

    choice_prompt = (
        f"你是中国 {stage_label}（{edition}）{payload.subject} 命题专家。\n"
        f"{scope_desc}\n"
        f"难度定位：{diff_cn}\n"
        f"请命制 {n_choice} 道高质量单选题（single_choice，每题 {choice_pts} 分）。\n"
        "务必逐位核对所有数字、单位、符号与选项字母，确保题干、solution_md 与 standard_answer(A/B/C/D) 100% 一致。\n"
        "仅输出紧凑严格 JSON：\n"
        '{"questions":[{"question_type":"single_choice","stem":"题干(Markdown+LaTeX)","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"standard_answer":"B","solution_md":"简明分步解析"}]}'
    )
    non_choice_prompt = (
        f"你是中国 {stage_label}（{edition}）{payload.subject} 命题专家。\n"
        f"{scope_desc}\n"
        f"难度定位：{diff_cn}\n"
        f"请命制 {n_fill} 道填空题（fill_blank，每题 {fill_pts} 分）和 {n_subj} 道解答/综合大题（subjective，每题 {subj_pts} 分），共 {n_fill + n_subj} 道题。\n"
        "填空题 standard_answer 给出简洁精准标准答案；解答题 standard_answer 给出最终结论或核心采分要点，solution_md 给出规范分步解析。\n"
        "仅输出紧凑严格 JSON：\n"
        '{"questions":[{"question_type":"fill_blank","stem":"题干","standard_answer":"简洁标准答案","solution_md":"解析"},{"question_type":"subjective","stem":"解答题干","standard_answer":"最终结论/采分点","solution_md":"分步解析"}]}'
    )

    (choice_parsed, _), (non_choice_parsed, _) = await asyncio.gather(
        run_structured_ai_task(
            user.access_token,
            prompt=choice_prompt,
            plugin_name="k12-drill",
            model_tier=tier,
            temperature=temp,
            max_tokens=2000,
        ),
        run_structured_ai_task(
            user.access_token,
            prompt=non_choice_prompt,
            plugin_name="k12-drill",
            model_tier=tier,
            temperature=temp,
            max_tokens=2200,
        ),
    )

    choice_items: list[dict[str, Any]] = []
    raw_choices = choice_parsed.get("questions") if isinstance(choice_parsed, dict) else None
    if isinstance(raw_choices, list):
        for raw in raw_choices[:n_choice]:
            if not isinstance(raw, dict) or not str(raw.get("stem") or "").strip():
                continue
            opts = raw.get("options")
            if not isinstance(opts, list) or len(opts) < 2:
                continue
            ans_key = str(raw.get("standard_answer") or "").strip().upper()[:1]
            if ans_key not in {"A", "B", "C", "D"}:
                continue
            choice_items.append(
                {
                    "question_type": "single_choice",
                    "stem": str(raw["stem"]).strip()[:1200],
                    "options": [
                        {"key": str(o.get("key") or "")[:4], "text": str(o.get("text") or "").strip()}
                        for o in opts
                        if isinstance(o, dict) and o.get("key")
                    ],
                    "student_answer": "",
                    "draft_image_url": None,
                    "standard_answer": ans_key,
                    "solution_md": str(raw.get("solution_md") or "").strip()[:1200],
                    "status": "unanswered",
                    "is_correct": False,
                    "score": 0,
                    "max_score": choice_pts,
                    "comment": "",
                    "error_type": None,
                    "verified_by_decide": False,
                    "saved_mistake_id": None,
                }
            )

    if is_stem and choice_items:
        checks = await asyncio.gather(
            *[
                _blind_verify_exam_choice(
                    user.access_token, subject=payload.subject, stage_label=stage_label, item=it
                )
                for it in choice_items
            ]
        )
        filtered_choices: list[dict[str, Any]] = []
        for it, (keep, verified) in zip(choice_items, checks, strict=True):
            if keep:
                it["verified_by_decide"] = verified
                filtered_choices.append(it)
        choice_items = filtered_choices

    non_choice_items: list[dict[str, Any]] = []
    raw_non = non_choice_parsed.get("questions") if isinstance(non_choice_parsed, dict) else None
    if isinstance(raw_non, list):
        for raw in raw_non[: n_fill + n_subj]:
            if not isinstance(raw, dict) or not str(raw.get("stem") or "").strip():
                continue
            qt = str(raw.get("question_type") or "subjective")
            if qt not in ("fill_blank", "subjective"):
                qt = "subjective"
            pts = fill_pts if qt == "fill_blank" else subj_pts
            non_choice_items.append(
                {
                    "question_type": qt,
                    "stem": str(raw["stem"]).strip()[:1500],
                    "options": None,
                    "student_answer": "",
                    "draft_image_url": None,
                    "standard_answer": str(raw.get("standard_answer") or "").strip()[:600],
                    "solution_md": str(raw.get("solution_md") or "").strip()[:1500],
                    "status": "unanswered",
                    "is_correct": False,
                    "score": 0,
                    "max_score": pts,
                    "comment": "",
                    "error_type": None,
                    "verified_by_decide": False,
                    "saved_mistake_id": None,
                }
            )

    all_items = choice_items + non_choice_items
    if not all_items:
        raise HTTPException(
            status_code=502,
            detail={"code": "exam_generate_empty", "message": "暂时未能生成有效试卷题目，请重试"},
        )

    for idx, it in enumerate(all_items, start=1):
        it["q_no"] = str(idx)

    max_score = sum(int(it["max_score"]) for it in all_items)
    summary_md = f"{size_label} · {scope_desc} · 难度：{diff_cn.split('（')[0]}"

    exam = ExamSubmission(
        student_profile_id=profile.id,
        subject=payload.subject,
        title=default_title[:128],
        image_urls_json=[],
        total_score=0,
        max_score=max_score,
        correct_count=0,
        total_questions=len(all_items),
        items_json=all_items,
        summary_md=summary_md,
    )
    session.add(exam)
    await session.commit()
    await session.refresh(exam)
    await earn_task_points(
        access_token=user.access_token,
        platform_user_id=user.user_id,
        event_type="snap_solve",
        amount=10,
        idempotency_key=f"exam_gen:{exam.id}",
        meta={"exam_id": exam.id, "subject": exam.subject, "source": "generate_exam"},
    )
    return _to_out(exam)


@router.post("/{exam_id}/submit", response_model=ExamSubmissionOut)
async def submit_mock_exam_answers(
    exam_id: str,
    payload: SubmitExamAnswersPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ExamSubmissionOut:
    """在线交卷并整卷并行判分（选择题 0ms + 填空题 150ms 决策模型语义复核 + 解答题/手写板 AI 按步批改）。"""
    profile = await _get_profile(session, user.user_id)
    exam = await session.get(ExamSubmission, exam_id)
    if not exam or exam.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "试卷不存在"}
        )

    ans_map = {a.q_no: a for a in payload.answers}
    has_ai_subjective = any(
        (
            it.get("question_type") == "subjective"
            or (it.get("question_type") == "fill_blank" and bool(ans_map.get(str(it.get("q_no"))) and ans_map[str(it.get("q_no"))].draft_image_url))
        )
        and ans_map.get(str(it.get("q_no")))
        and (
            (ans_map[str(it.get("q_no"))].answer_text or "").strip()
            or ans_map[str(it.get("q_no"))].draft_image_url
        )
        for it in (exam.items_json or [])
        if isinstance(it, dict)
    )
    if has_ai_subjective:
        await check_and_consume_quota(
            session,
            user.user_id,
            action="grade_exam_submit",
            student_profile_id=profile.id,
            access_token=user.access_token,
        )

    sem = asyncio.Semaphore(6)

    async def _grade_one(raw_item: dict[str, Any]) -> dict[str, Any]:
        it = dict(raw_item)
        q_no = str(it.get("q_no") or "")
        ans = ans_map.get(q_no)
        q_type = str(it.get("question_type") or "subjective")
        max_sc = int(it.get("max_score") or 5)
        std_ans = str(it.get("standard_answer") or "").strip()

        given_key = (ans.answer_key or "").strip().upper() if ans else ""
        given_text = (ans.answer_text or "").strip() if ans else ""
        draft_img = ans.draft_image_url if ans else None

        it["draft_image_url"] = draft_img
        it["student_answer"] = given_key or given_text or ("见手写板作答" if draft_img else "未作答")

        # 未作答：直接判错
        if not given_key and not given_text and not draft_img:
            it["status"] = "wrong"
            it["is_correct"] = False
            it["score"] = 0
            it["comment"] = "本题未作答，建议结合标准解析补齐思路。"
            it["error_type"] = "concept"
            return it

        # 1. 选择题：0ms 本地秒判
        if q_type == "single_choice":
            ok = bool(std_ans) and given_key == std_ans.upper()[:1]
            it["status"] = "correct" if ok else "wrong"
            it["is_correct"] = ok
            it["score"] = max_sc if ok else 0
            it["comment"] = "回答正确！" if ok else f"正确答案是 {std_ans}，请对照解析复盘。"
            it["error_type"] = None if ok else "concept"
            return it

        # 2. 纯文字填空题：0ms 精确匹配 + 150ms 决策模型语义等价秒判
        if q_type == "fill_blank" and not draft_img:
            ok = bool(std_ans) and given_text.upper() == std_ans.upper()
            semantic_ok = False
            if not ok and std_ans and given_text:
                async with sem:
                    dec = await platform_client.decide(
                        user.access_token,
                        state={
                            "subject": exam.subject,
                            "stem": str(it.get("stem") or "")[:400],
                            "standard_answer": std_ans[:200],
                            "student_answer": given_text[:200],
                        },
                        question="判断学生填空答案与标准答案在学科语义上是否完全等价（忽略单位写法、x=前缀、小数末尾0或中英文表达差异）",
                    )
                if dec and dec.get("answer") is True and float(dec.get("probability") or 0.0) >= 0.72:
                    ok = True
                    semantic_ok = True
                    it["verified_by_decide"] = True
            it["status"] = "correct" if ok else "wrong"
            it["is_correct"] = ok
            it["score"] = max_sc if ok else 0
            it["comment"] = (
                "回答正确（经决策模型语义等价复核）！"
                if semantic_ok
                else ("回答正确！" if ok else f"参考答案：{std_ans}，请检查关键步骤或单位。")
            )
            it["error_type"] = None if ok else "calculation"
            return it

        # 3. 解答题或带手写板图片的填空题：AI 按步批改 + 决策模型错因归类
        grade_prompt = (
            f"你是 K12 {exam.subject} 阅卷老师，请按满分 {max_sc} 分批改学生本题作答。\n"
            f"题干：{it.get('stem')}\n"
            f"标准答案与解析：{std_ans}\n{it.get('solution_md')}\n"
            f"学生作答：{given_text or '见附图手写板草稿'}\n"
            "仅输出严格 JSON：\n"
            f'{{"status":"correct|partial|wrong","score":{max_sc},"error_type":"concept|calculation|reading|strategy","comment":"简明按步点评与扣分原因"}}'
        )
        async with sem:
            parsed, raw_text = await run_structured_ai_task(
                user.access_token,
                prompt=grade_prompt,
                plugin_name="k12-drill",
                images=[draft_img] if draft_img else [],
                model_tier="fast",
                temperature=0.1,
                max_tokens=500,
            )
        gdata = parsed if isinstance(parsed, dict) else {}
        sc = gdata.get("score")
        score_val = max(0, min(max_sc, int(sc))) if isinstance(sc, (int, float)) else 0
        st = str(gdata.get("status") or "").lower()
        if st not in ("correct", "partial", "wrong"):
            st = "correct" if score_val >= max_sc else ("partial" if score_val > 0 else "wrong")
        it["status"] = st
        it["is_correct"] = st == "correct"
        it["score"] = score_val
        it["comment"] = str(gdata.get("comment") or raw_text[:300] or "请对照标准解析核对解题步骤。").strip()
        err_t = gdata.get("error_type")
        it["error_type"] = str(err_t) if err_t in VALID_ERROR_TYPES and st != "correct" else None
        if st != "correct" and not it["error_type"]:
            async with sem:
                it = await _refine_item_with_decide(user.access_token, subject=exam.subject, item=it)
        return it

    graded_items = list(
        await asyncio.gather(*[_grade_one(it) for it in (exam.items_json or []) if isinstance(it, dict)])
    )
    exam.items_json = graded_items
    exam.total_questions = len(graded_items)
    exam.correct_count = sum(1 for it in graded_items if it["status"] == "correct")
    exam.total_score = sum(int(it["score"]) for it in graded_items)
    exam.max_score = sum(int(it["max_score"]) for it in graded_items) or 100
    wrong_nos = [str(it["q_no"]) for it in graded_items if it["status"] != "correct"]
    exam.summary_md = (
        f"在线交卷批改完成：得分 **{exam.total_score} / {exam.max_score}**（答对 {exam.correct_count}/{exam.total_questions} 题）。"
        + (f" 需重点订正第 {'、'.join(wrong_nos)} 题，可一键批量收入错题本进入艾宾浩斯复习。" if wrong_nos else " 全部答对，掌握得非常扎实！")
    )
    await session.commit()
    await session.refresh(exam)
    return _to_out(exam)


@router.get("/{exam_id}", response_model=ExamSubmissionOut)
async def get_exam(
    exam_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ExamSubmissionOut:
    profile = await _get_profile(session, user.user_id)
    exam = await session.get(ExamSubmission, exam_id)
    if not exam or exam.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "试卷批改记录不存在"}
        )
    return _to_out(exam)


@router.post("/grade", response_model=ExamSubmissionOut, status_code=201)
async def grade_exam_paper(
    payload: GradeExamPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ExamSubmissionOut:
    """整卷拍照 AI 改卷：视觉多模态整卷拆题判分 + 决策模型并发语义复核与错因归类。"""
    profile = await _get_profile(session, user.user_id)
    await check_and_consume_quota(
        session,
        user.user_id,
        action="grade_exam",
        student_profile_id=profile.id,
        access_token=user.access_token,
    )

    stage_label = format_student_grade_label(
        profile.stage, profile.grade, profile.region, profile.school_system
    )
    edition = get_subject_edition(profile, payload.subject)
    prompt = (
        f"你是严谨的中国 {stage_label}（{edition}）{payload.subject} 阅卷老师。\n"
        f"学生上传了 {len(payload.image_urls)} 页已完成作答的纸质试卷照片。\n"
        "请仔细阅读图片中的每一道题与学生手写答案（含未作答的空白题），逐题核对正误并打分。\n"
        "要求：\n"
        "1. 严格按试卷上的题号顺序列出每一道题（如 '1', '2', '3(1)'）；\n"
        "2. 如实转写学生手写答案（空白填 '未作答'），给出规范参考答案与简明判分理由；\n"
        "3. question_type 仅取 single_choice | fill_blank | short_answer | subjective；\n"
        "4. status 仅取 correct | partial | wrong；若卷面未标分值，请按常规题型合理估算每题满分；\n"
        "5. 最后在 summary_md 中用 2–3 条要点总结本套试卷的核心薄弱知识点与提分建议。\n"
        "仅输出严格 JSON：\n"
        '{"title":"试卷标题","summary_md":"整体诊断与复习建议","items":[{"q_no":"1","question_type":"single_choice","stem":"简明题干","student_answer":"B","standard_answer":"A","status":"wrong","score":0,"max_score":3,"comment":"简短点评与正确思路","error_type":"concept"}]}'
    )

    parsed, raw_text = await run_structured_ai_task(
        user.access_token,
        prompt=prompt,
        plugin_name="k12-drill",
        images=payload.image_urls,
        model_tier="default",
        temperature=0.1,
        max_tokens=3200,
    )

    data = parsed if isinstance(parsed, dict) else {}
    raw_items = data.get("items") if isinstance(data.get("items"), list) else []

    normalized_items: list[dict[str, Any]] = []
    for idx, raw in enumerate(raw_items, start=1):
        if not isinstance(raw, dict):
            continue
        status = str(raw.get("status") or "").strip().lower()
        if status not in ("correct", "partial", "wrong"):
            status = "correct" if raw.get("is_correct") else "wrong"
        max_sc = raw.get("max_score")
        max_score_val = int(max_sc) if isinstance(max_sc, (int, float)) and max_sc > 0 else 5
        sc = raw.get("score")
        if isinstance(sc, (int, float)):
            score_val = max(0, min(max_score_val, int(sc)))
        else:
            score_val = max_score_val if status == "correct" else (max_score_val // 2 if status == "partial" else 0)
        q_type = str(raw.get("question_type") or "subjective")
        if q_type not in ("single_choice", "fill_blank", "short_answer", "subjective"):
            q_type = "subjective"
        err_t = raw.get("error_type")
        normalized_items.append(
            {
                "q_no": str(raw.get("q_no") or idx)[:24],
                "question_type": q_type,
                "stem": str(raw.get("stem") or f"第 {idx} 题").strip()[:1000],
                "student_answer": str(raw.get("student_answer") or "未作答").strip()[:500],
                "standard_answer": str(raw.get("standard_answer") or "").strip()[:500],
                "status": status,
                "is_correct": status == "correct",
                "score": score_val,
                "max_score": max_score_val,
                "comment": str(raw.get("comment") or "").strip()[:800],
                "error_type": str(err_t) if err_t in VALID_ERROR_TYPES and status != "correct" else None,
                "verified_by_decide": False,
                "saved_mistake_id": None,
            }
        )

    # 并发用决策模型（~150ms）做语义等价复核与错因归类（单卷最多并发 20 题防过载）
    if normalized_items:
        sem = asyncio.Semaphore(8)

        async def _guarded(it: dict[str, Any]) -> dict[str, Any]:
            async with sem:
                return await _refine_item_with_decide(
                    user.access_token, subject=payload.subject, item=it
                )

        normalized_items = list(
            await asyncio.gather(*[_guarded(it) for it in normalized_items[:25]])
        ) + normalized_items[25:]

    total_questions = len(normalized_items)
    correct_count = sum(1 for it in normalized_items if it["status"] == "correct")
    total_score = sum(int(it["score"]) for it in normalized_items)
    max_score = sum(int(it["max_score"]) for it in normalized_items) or 100

    title = (
        payload.title.strip()
        or str(data.get("title") or "").strip()
        or f"{payload.subject}整卷批改"
    )[:128]
    summary_md = str(
        data.get("summary_md")
        or (
            f"本次共识别 {total_questions} 道题，答对 {correct_count} 道，得分 {total_score}/{max_score}。"
            if total_questions
            else raw_text[:600] or "已完成试卷扫描，请确保照片光线充足、字迹清晰后重试。"
        )
    ).strip()

    exam = ExamSubmission(
        student_profile_id=profile.id,
        subject=payload.subject,
        title=title,
        image_urls_json=payload.image_urls,
        total_score=total_score,
        max_score=max_score,
        correct_count=correct_count,
        total_questions=total_questions,
        items_json=normalized_items,
        summary_md=summary_md,
    )
    session.add(exam)
    await session.commit()
    await session.refresh(exam)
    await earn_task_points(
        access_token=user.access_token,
        platform_user_id=user.user_id,
        event_type="snap_solve",
        amount=10,
        idempotency_key=f"exam_grade:{exam.id}",
        meta={"exam_id": exam.id, "subject": exam.subject, "source": "grade_exam"},
    )
    return _to_out(exam)


@router.post("/{exam_id}/import-mistakes", response_model=ImportExamMistakesOut)
async def import_exam_mistakes(
    exam_id: str,
    payload: ImportExamMistakesPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ImportExamMistakesOut:
    """将试卷批改中的错题批量收入错题本（幂等去重，自动进入艾宾浩斯复习并同步个人知识库）。"""
    profile = await _get_profile(session, user.user_id)
    exam = await session.get(ExamSubmission, exam_id)
    if not exam or exam.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "试卷批改记录不存在"}
        )

    # 查找该学科默认知识点作为兜底映射
    default_node = (
        (
            await session.execute(
                select(KnowledgeNode)
                .where(
                    KnowledgeNode.stage == profile.stage,
                    KnowledgeNode.subject == exam.subject,
                    KnowledgeNode.level == 2,
                )
                .limit(1)
            )
        )
        .scalars()
        .first()
    )

    selected_nos = set(payload.q_nos)
    updated_items: list[dict[str, Any]] = []
    imported = 0
    skipped = 0
    first_img = exam.image_urls_json[0] if exam.image_urls_json else None

    for raw in exam.items_json or []:
        it = dict(raw)
        is_target = it.get("status") in ("wrong", "partial") and (
            not selected_nos or str(it.get("q_no")) in selected_nos
        )
        if not is_target:
            updated_items.append(it)
            continue
        if it.get("saved_mistake_id"):
            skipped += 1
            updated_items.append(it)
            continue

        analysis_parts = [
            f"来源试卷：{exam.title} · 第 {it.get('q_no')} 题",
            f"我的作答：{it.get('student_answer') or '未作答'}",
            f"参考答案：{it.get('standard_answer') or '见解析'}",
        ]
        if it.get("comment"):
            analysis_parts.append(f"批改点评：{it['comment']}")

        err_type = it.get("error_type") if it.get("error_type") in VALID_ERROR_TYPES else "concept"
        m = Mistake(
            student_profile_id=profile.id,
            subject=exam.subject,
            knowledge_node_id=default_node.id if default_node else None,
            sub_topic=f"{exam.title} 第{it.get('q_no')}题"[:128],
            source_type="paper",
            image_file_id=first_img,
            stem_md=str(it.get("stem") or f"第 {it.get('q_no')} 题"),
            analysis_md="\n\n".join(analysis_parts),
            summary_tip=str(it.get("comment") or "复盘试卷错题，核对关键步骤与易错点。")[:300],
            error_type=err_type,
            difficulty=3,
            mastery_level=0,
            review_stage=0,
            next_review_at=initial_next_review(),
        )
        session.add(m)
        await session.flush()
        await sync_mistake_to_personal_kb(
            user.access_token, profile, m, default_node.name if default_node else ""
        )
        it["saved_mistake_id"] = m.id
        imported += 1
        updated_items.append(it)

    exam.items_json = updated_items
    await session.commit()
    await session.refresh(exam)
    return ImportExamMistakesOut(
        imported_count=imported,
        skipped_count=skipped,
        exam=_to_out(exam),
    )


@router.delete("/{exam_id}", status_code=204)
async def delete_exam(
    exam_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    profile = await _get_profile(session, user.user_id)
    exam = await session.get(ExamSubmission, exam_id)
    if not exam or exam.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "试卷批改记录不存在"}
        )
    await session.delete(exam)
    await session.commit()
