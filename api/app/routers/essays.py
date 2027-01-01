"""V2.2 中英文作文拍照/打字批改、逐句批注、升格示范与好词好句一键沉淀路由。"""

from datetime import UTC, datetime
from typing import Annotated, Any, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.core.subjects import format_student_grade_label, get_subject_edition
from app.models.tables import EssaySubmission, MemoryCard, StudentProfile
from app.services.ai_json import run_structured_ai_task
from app.services.quota import check_and_consume_quota

router = APIRouter(prefix="/essays", tags=["essays"])

STAGE_CN = {"primary": "小学", "middle": "初中", "high": "高中"}


class GradeEssayPayload(BaseModel):
    subject: Literal["语文", "英语"] = "语文"
    title: str = Field(default="未命名作文", max_length=128)
    prompt_text: str = Field(default="", max_length=2000)
    content_text: str = Field(default="", max_length=10000)
    draft_image_file_id: str | None = Field(default=None, max_length=256)
    max_score: int | None = Field(default=None, ge=10, le=100)


class EssayAnnotationOut(BaseModel):
    quote: str
    type: Literal["grammar", "wording", "highlight"] = "wording"
    comment: str
    suggestion: str = ""


class EssayExtractedCardOut(BaseModel):
    front_md: str
    back_md: str
    card_type: Literal["vocab", "flashcard"] = "flashcard"


class EssaySubmissionOut(BaseModel):
    id: str
    subject: str
    title: str
    prompt_text: str
    content_text: str
    draft_image_file_id: str | None = None
    score: int
    max_score: int
    rubric_scores: dict[str, Any]
    annotations: list[EssayAnnotationOut]
    polished_md: str
    extracted_cards: list[EssayExtractedCardOut]
    kb_synced: bool
    created_at: datetime


class CollectEssayCardsOut(BaseModel):
    imported_count: int
    skipped_count: int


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


def _to_out(e: EssaySubmission) -> EssaySubmissionOut:
    anns: list[EssayAnnotationOut] = []
    for item in e.annotations_json or []:
        if not isinstance(item, dict) or not item.get("comment"):
            continue
        t = str(item.get("type") or "wording")
        if t not in ("grammar", "wording", "highlight"):
            t = "wording"
        anns.append(
            EssayAnnotationOut(
                quote=str(item.get("quote") or ""),
                type=t,  # type: ignore[arg-type]
                comment=str(item.get("comment") or ""),
                suggestion=str(item.get("suggestion") or ""),
            )
        )

    cards: list[EssayExtractedCardOut] = []
    for item in e.extracted_cards_json or []:
        if not isinstance(item, dict) or not item.get("front_md"):
            continue
        ct = str(item.get("card_type") or ("vocab" if e.subject == "英语" else "flashcard"))
        if ct not in ("vocab", "flashcard"):
            ct = "flashcard"
        cards.append(
            EssayExtractedCardOut(
                front_md=str(item["front_md"]),
                back_md=str(item.get("back_md") or ""),
                card_type=ct,  # type: ignore[arg-type]
            )
        )

    return EssaySubmissionOut(
        id=e.id,
        subject=e.subject,
        title=e.title,
        prompt_text=e.prompt_text,
        content_text=e.content_text,
        draft_image_file_id=e.draft_image_file_id,
        score=e.score if e.score is not None else 0,
        max_score=e.max_score,
        rubric_scores=dict(e.rubric_scores_json or {}),
        annotations=anns,
        polished_md=e.polished_md,
        extracted_cards=cards,
        kb_synced=e.kb_synced_at is not None,
        created_at=e.created_at,
    )


async def _sync_essay_to_kb(token: str, profile: StudentProfile, essay: EssaySubmission) -> bool:
    if not profile.personal_kb_id:
        return False
    lines = [
        f"# 作文批改档案 · {essay.subject} · {essay.title}",
        f"- 得分：{essay.score} / {essay.max_score}",
        f"- 题目要求：{essay.prompt_text or '自由命题'}",
        "",
        "## 升格范文与亮点表达",
        essay.polished_md[:2000],
    ]
    try:
        resp = await platform_client.request(
            "POST",
            f"/api/kb/kbs/{profile.personal_kb_id}/documents/from-text",
            token=token,
            json_body={
                "title": f"[{essay.subject}作文] {essay.title[:40]}",
                "content": "\n".join(lines),
            },
        )
        if resp.status_code in (200, 201):
            essay.kb_synced_at = datetime.now(UTC)
            return True
    except httpx.HTTPError:
        return False
    return False


@router.get("", response_model=list[EssaySubmissionOut])
async def list_essays(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    subject: str | None = Query(default=None),
) -> list[EssaySubmissionOut]:
    profile = await _get_profile(session, user.user_id)
    stmt = (
        select(EssaySubmission)
        .where(EssaySubmission.student_profile_id == profile.id)
        .order_by(EssaySubmission.created_at.desc())
        .limit(30)
    )
    if subject and subject != "all":
        stmt = stmt.where(EssaySubmission.subject == subject)
    rows = (await session.execute(stmt)).scalars().all()
    return [_to_out(e) for e in rows]


@router.get("/{essay_id}", response_model=EssaySubmissionOut)
async def get_essay(
    essay_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> EssaySubmissionOut:
    profile = await _get_profile(session, user.user_id)
    e = await session.get(EssaySubmission, essay_id)
    if not e or e.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "作文记录不存在"}
        )
    return _to_out(e)


@router.post("/grade", response_model=EssaySubmissionOut, status_code=201)
async def grade_essay(
    payload: GradeEssayPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> EssaySubmissionOut:
    """提交中/英文作文（打字或手写拍照），按学段课标分维度评分、逐句批注、升格并提取好词好句。"""
    if not payload.content_text.strip() and not payload.draft_image_file_id:
        raise HTTPException(
            status_code=422,
            detail={"code": "empty_essay", "message": "请输入作文正文或上传手写作文照片"},
        )

    profile = await _get_profile(session, user.user_id)
    await check_and_consume_quota(
        session,
        user.user_id,
        action=f"essay_grade_{payload.subject}",
        student_profile_id=profile.id,
        access_token=user.access_token,
    )

    max_score = payload.max_score or (20 if payload.subject == "英语" else 50)
    stage_label = format_student_grade_label(
        profile.stage, profile.grade, profile.region, profile.school_system
    )
    edition = get_subject_edition(profile, payload.subject)
    rubric_desc = (
        '{"要点完整": 4, "语法准确": 4, "词汇丰富": 4, "行文连贯": 4}'
        if payload.subject == "英语"
        else '{"立意审题": 11, "结构层次": 10, "语言表达": 11, "文采亮点": 9}'
    )
    card_type_default = "vocab" if payload.subject == "英语" else "flashcard"

    prompt = (
        f"你是中国 {stage_label}（{edition}）{payload.subject} 阅卷与写作指导名师。\n"
        f"满分：{max_score} 分\n"
        f"作文标题：{payload.title}\n"
        f"题目要求：{payload.prompt_text or '未提供（请结合正文判断立意与切题度）'}\n"
        f"学生正文：{payload.content_text.strip() or '见附图手写作文（请先准确识别正文再批改）'}\n\n"
        "请完成：\n"
        "1. 按课标分维度打分并给出总分；\n"
        "2. 挑选 3–5 处典型句子做逐句批注（含语法/病句 `grammar`、表达升级 `wording`、亮点表扬 `highlight`）；\n"
        "3. 保留学生原有核心意思，写出一版更地道/更有文采的【升格示范稿】；\n"
        "4. 提取 2–4 个值得收录进记忆卡的【好词好句 / 地道表达】。\n"
        "仅输出严格 JSON：\n"
        '{"recognized_text":"若为图片则输出识别正文否则留空","score":42,'
        f'"rubric_scores":{rubric_desc},'
        '"annotations":[{"quote":"原句","type":"wording","comment":"点评说明","suggestion":"升格改写"}],'
        '"polished_md":"升格后的完整示范稿",'
        f'"extracted_cards":[{{"front_md":"好词/地道表达","back_md":"释义与例句/用法说明","card_type":"{card_type_default}"}}]}}'
    )

    parsed, raw_text = await run_structured_ai_task(
        user.access_token,
        prompt=prompt,
        plugin_name="k12-tutor",
        images=[payload.draft_image_file_id] if payload.draft_image_file_id else [],
        model_tier="strong",
        max_tokens=3000,
    )

    data = parsed or {}
    recognized = str(data.get("recognized_text") or "").strip()
    content_final = payload.content_text.strip() or recognized or "（手写作文见原图）"
    raw_score = data.get("score")
    score = (
        max(0, min(max_score, int(raw_score)))
        if isinstance(raw_score, (int, float))
        else round(max_score * 0.8)
    )
    rubric = data.get("rubric_scores") if isinstance(data.get("rubric_scores"), dict) else {}
    annotations = data.get("annotations") if isinstance(data.get("annotations"), list) else []
    extracted = data.get("extracted_cards") if isinstance(data.get("extracted_cards"), list) else []
    polished = str(
        data.get("polished_md")
        or raw_text[:2000]
        or "整体思路清晰，建议在开头点题、中间补充具体细节描写，并在结尾升华主题。"
    ).strip()

    essay = EssaySubmission(
        student_profile_id=profile.id,
        subject=payload.subject,
        title=payload.title.strip() or "未命名作文",
        prompt_text=payload.prompt_text.strip(),
        content_text=content_final,
        draft_image_file_id=payload.draft_image_file_id,
        score=score,
        max_score=max_score,
        rubric_scores_json=rubric,
        annotations_json=annotations,
        polished_md=polished,
        extracted_cards_json=extracted,
    )
    session.add(essay)
    await session.flush()
    await _sync_essay_to_kb(user.access_token, profile, essay)
    await session.commit()
    await session.refresh(essay)
    return _to_out(essay)


@router.post("/{essay_id}/collect-cards", response_model=CollectEssayCardsOut, status_code=201)
async def collect_essay_cards(
    essay_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> CollectEssayCardsOut:
    """一键将作文批改提炼出的好词好句 / 地道表达收入统一记忆卡库（自动去重）。"""
    profile = await _get_profile(session, user.user_id)
    essay = await session.get(EssaySubmission, essay_id)
    if not essay or essay.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "作文记录不存在"}
        )

    existing_rows = (
        (
            await session.execute(
                select(MemoryCard.front_md).where(
                    MemoryCard.student_profile_id == profile.id,
                    MemoryCard.subject == essay.subject,
                )
            )
        )
        .scalars()
        .all()
    )
    existing_keys = {x.strip().lower() for x in existing_rows}

    now = datetime.now(UTC)
    imported = 0
    skipped = 0
    for item in essay.extracted_cards_json or []:
        if not isinstance(item, dict):
            continue
        front = str(item.get("front_md") or "").strip()
        if not front or front.lower() in existing_keys:
            skipped += 1
            continue
        existing_keys.add(front.lower())
        ct = str(item.get("card_type") or ("vocab" if essay.subject == "英语" else "flashcard"))
        if ct not in ("vocab", "poem", "dictation", "formula", "flashcard"):
            ct = "flashcard"
        session.add(
            MemoryCard(
                student_profile_id=profile.id,
                subject=essay.subject,
                card_type=ct,
                unit_tag=f"作文积累·{essay.title[:24]}",
                front_md=front,
                back_md=str(item.get("back_md") or "").strip(),
                payload_json={"word": front} if ct == "vocab" else {},
                source_type="essay",
                mastery_level=0,
                review_stage=0,
                next_review_at=now,
            )
        )
        imported += 1

    await session.commit()
    return CollectEssayCardsOut(imported_count=imported, skipped_count=skipped)


@router.delete("/{essay_id}", status_code=204)
async def delete_essay(
    essay_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    profile = await _get_profile(session, user.user_id)
    essay = await session.get(EssaySubmission, essay_id)
    if not essay or essay.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "作文记录不存在"}
        )
    await session.delete(essay)
    await session.commit()
