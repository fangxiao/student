"""V2.1 统一记忆卡路由（英语单词、语文古诗文/字词听写、数理公式、政史地生闪卡 + 艾宾浩斯复习）。"""

import json
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.core.subjects import format_student_grade_label, get_subject_edition
from app.models.tables import MemoryCard, StudentProfile
from app.services.ai_json import run_structured_ai_task
from app.services.ebbinghaus import advance_mistake_review
from app.services.quota import check_and_consume_quota, earn_task_points

router = APIRouter(prefix="/cards", tags=["cards"])

CardType = Literal["vocab", "poem", "dictation", "formula", "flashcard"]
ReviewResult = Literal["remembered", "fuzzy", "forgot"]
STAGE_CN = {"primary": "小学", "middle": "初中", "high": "高中"}


class MemoryCardCreate(BaseModel):
    subject: str = Field(..., min_length=1, max_length=32)
    card_type: CardType = "flashcard"
    knowledge_node_id: str | None = None
    unit_tag: str | None = Field(default=None, max_length=64)
    front_md: str = Field(..., min_length=1)
    back_md: str = ""
    payload: dict[str, Any] = Field(default_factory=dict)
    source_type: Literal["preset", "snap", "essay", "manual", "ai_import"] = "manual"


class MemoryCardBatchCreate(BaseModel):
    cards: list[MemoryCardCreate] = Field(..., min_length=1, max_length=50)


class MemoryCardUpdate(BaseModel):
    front_md: str | None = Field(default=None, min_length=1)
    back_md: str | None = None
    unit_tag: str | None = Field(default=None, max_length=64)
    payload: dict[str, Any] | None = None


class ImportFromMediaPayload(BaseModel):
    subject: str = Field(default="英语", max_length=32)
    card_type: CardType = "vocab"
    unit_tag: str | None = Field(default=None, max_length=64)
    source_text: str = Field(default="", max_length=5000)
    image_file_id: str | None = None
    max_cards: int = Field(default=12, ge=1, le=30)


class CardReviewPayload(BaseModel):
    result: ReviewResult | None = None
    typed_answer: str | None = Field(default=None, max_length=500)
    handwriting_image_url: str | None = Field(default=None, max_length=2000)


class MemoryCardOut(BaseModel):
    id: str
    student_profile_id: str
    subject: str
    card_type: str
    knowledge_node_id: str | None = None
    unit_tag: str | None = None
    front_md: str
    back_md: str
    payload: dict[str, Any]
    source_type: str
    mastery_level: int
    review_stage: int
    next_review_at: datetime | None = None
    is_due: bool
    created_at: datetime


class CardReviewOut(BaseModel):
    card: MemoryCardOut
    passed: bool
    expected_answer: str | None = None
    recognized_text: str | None = None


class PresetPackOut(BaseModel):
    pack_id: str
    title: str
    stage: str
    subject: str
    card_type: str
    unit_tag: str
    description: str
    card_count: int


class ImportResultOut(BaseModel):
    imported_count: int
    skipped_count: int
    cards: list[MemoryCardOut]


@lru_cache(maxsize=1)
def _load_preset_packs() -> list[dict[str, Any]]:
    seed_path = Path(__file__).resolve().parent.parent.parent / "seeds" / "preset_cards.json"
    if not seed_path.exists():
        return []
    raw = json.loads(seed_path.read_text(encoding="utf-8"))
    return raw if isinstance(raw, list) else []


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


def _to_out(c: MemoryCard, now: datetime) -> MemoryCardOut:
    next_rev = c.next_review_at
    is_due = False
    if next_rev is not None and c.mastery_level < 5:
        cmp_rev = next_rev if next_rev.tzinfo else next_rev.replace(tzinfo=UTC)
        is_due = cmp_rev <= now
    return MemoryCardOut(
        id=c.id,
        student_profile_id=c.student_profile_id,
        subject=c.subject,
        card_type=c.card_type,
        knowledge_node_id=c.knowledge_node_id,
        unit_tag=c.unit_tag,
        front_md=c.front_md,
        back_md=c.back_md,
        payload=dict(c.payload_json or {}),
        source_type=c.source_type,
        mastery_level=c.mastery_level,
        review_stage=c.review_stage,
        next_review_at=c.next_review_at,
        is_due=is_due,
        created_at=c.created_at,
    )


def _normalize_text(text: str) -> str:
    return "".join(text.strip().lower().split())


@router.get("/presets", response_model=list[PresetPackOut])
async def list_preset_packs(
    stage: str | None = Query(default=None),
    subject: str | None = Query(default=None),
) -> list[PresetPackOut]:
    """查询按学段/学科预置的精选记忆卡包（英语词库、必背古诗文、易错字词、数理公式）。"""
    packs = _load_preset_packs()
    out: list[PresetPackOut] = []
    for p in packs:
        if stage and p.get("stage") != stage:
            continue
        if subject and subject != "all" and p.get("subject") != subject:
            continue
        out.append(
            PresetPackOut(
                pack_id=str(p["pack_id"]),
                title=str(p["title"]),
                stage=str(p["stage"]),
                subject=str(p["subject"]),
                card_type=str(p["card_type"]),
                unit_tag=str(p.get("unit_tag") or ""),
                description=str(p.get("description") or ""),
                card_count=len(p.get("cards") or []),
            )
        )
    return out


@router.post("/presets/{pack_id}/import", response_model=ImportResultOut, status_code=201)
async def import_preset_pack(
    pack_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ImportResultOut:
    """一键导入预置卡包到个人记忆卡库（按 front_md 自动去重）。"""
    profile = await _get_profile(session, user.user_id)
    pack = next((p for p in _load_preset_packs() if p.get("pack_id") == pack_id), None)
    if not pack:
        raise HTTPException(
            status_code=404,
            detail={"code": "preset_not_found", "message": "未找到对应的预置记忆卡包"},
        )

    existing_rows = (
        (
            await session.execute(
                select(MemoryCard.front_md).where(
                    MemoryCard.student_profile_id == profile.id,
                    MemoryCard.subject == str(pack["subject"]),
                    MemoryCard.card_type == str(pack["card_type"]),
                )
            )
        )
        .scalars()
        .all()
    )
    existing_keys = {_normalize_text(x) for x in existing_rows}

    now = datetime.now(UTC)
    created: list[MemoryCard] = []
    skipped = 0
    for item in pack.get("cards") or []:
        front = str(item.get("front_md") or "").strip()
        if not front or _normalize_text(front) in existing_keys:
            skipped += 1
            continue
        existing_keys.add(_normalize_text(front))
        c = MemoryCard(
            student_profile_id=profile.id,
            subject=str(pack["subject"]),
            card_type=str(pack["card_type"]),
            unit_tag=str(pack.get("unit_tag") or "") or None,
            front_md=front,
            back_md=str(item.get("back_md") or "").strip(),
            payload_json=dict(item.get("payload") or {}),
            source_type="preset",
            mastery_level=0,
            review_stage=0,
            next_review_at=now,
        )
        session.add(c)
        created.append(c)

    await session.commit()
    for c in created:
        await session.refresh(c)

    return ImportResultOut(
        imported_count=len(created),
        skipped_count=skipped,
        cards=[_to_out(c, now) for c in created],
    )


@router.get("", response_model=list[MemoryCardOut])
async def list_cards(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    subject: str | None = Query(default=None),
    card_type: str | None = Query(default=None),
    unit_tag: str | None = Query(default=None),
    due_only: bool = Query(default=False),
    q: str | None = Query(default=None),
    mastery_filter: str | None = Query(default=None),
) -> list[MemoryCardOut]:
    profile = await _get_profile(session, user.user_id)
    stmt = (
        select(MemoryCard)
        .where(MemoryCard.student_profile_id == profile.id)
        .order_by(MemoryCard.next_review_at.asc(), MemoryCard.created_at.desc())
    )
    if subject and subject != "all":
        stmt = stmt.where(MemoryCard.subject == subject)
    if card_type and card_type != "all":
        stmt = stmt.where(MemoryCard.card_type == card_type)
    if unit_tag:
        stmt = stmt.where(MemoryCard.unit_tag == unit_tag)
    if mastery_filter == "new":
        stmt = stmt.where(MemoryCard.mastery_level == 0)
    elif mastery_filter == "learning":
        stmt = stmt.where(MemoryCard.mastery_level >= 1, MemoryCard.mastery_level < 5)
    elif mastery_filter == "mastered":
        stmt = stmt.where(MemoryCard.mastery_level >= 5)

    rows = (await session.execute(stmt)).scalars().all()
    now = datetime.now(UTC)
    items = [_to_out(c, now) for c in rows]
    if due_only:
        items = [x for x in items if x.is_due]
    if q and q.strip():
        kw = q.strip().lower()
        items = [
            x
            for x in items
            if kw in x.front_md.lower()
            or kw in x.back_md.lower()
            or kw in (x.unit_tag or "").lower()
        ]
    return items


@router.patch("/{card_id}", response_model=MemoryCardOut)
async def update_card(
    card_id: str,
    payload: MemoryCardUpdate,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> MemoryCardOut:
    profile = await _get_profile(session, user.user_id)
    card = await session.get(MemoryCard, card_id)
    if not card or card.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "记忆卡不存在"}
        )
    if payload.front_md is not None:
        card.front_md = payload.front_md.strip()
    if payload.back_md is not None:
        card.back_md = payload.back_md.strip()
    if payload.unit_tag is not None:
        card.unit_tag = payload.unit_tag.strip() or None
    if payload.payload is not None:
        card.payload_json = payload.payload
    await session.commit()
    await session.refresh(card)
    return _to_out(card, datetime.now(UTC))


@router.post("", response_model=MemoryCardOut, status_code=201)
async def create_card(
    payload: MemoryCardCreate,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> MemoryCardOut:
    profile = await _get_profile(session, user.user_id)
    now = datetime.now(UTC)
    c = MemoryCard(
        student_profile_id=profile.id,
        subject=payload.subject,
        card_type=payload.card_type,
        knowledge_node_id=payload.knowledge_node_id,
        unit_tag=payload.unit_tag,
        front_md=payload.front_md.strip(),
        back_md=payload.back_md.strip(),
        payload_json=payload.payload,
        source_type=payload.source_type,
        mastery_level=0,
        review_stage=0,
        next_review_at=now,
    )
    session.add(c)
    await session.commit()
    await session.refresh(c)
    return _to_out(c, now)


@router.post("/batch", response_model=ImportResultOut, status_code=201)
async def batch_create_cards(
    payload: MemoryCardBatchCreate,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ImportResultOut:
    profile = await _get_profile(session, user.user_id)
    now = datetime.now(UTC)
    created: list[MemoryCard] = []
    for item in payload.cards:
        c = MemoryCard(
            student_profile_id=profile.id,
            subject=item.subject,
            card_type=item.card_type,
            knowledge_node_id=item.knowledge_node_id,
            unit_tag=item.unit_tag,
            front_md=item.front_md.strip(),
            back_md=item.back_md.strip(),
            payload_json=item.payload,
            source_type=item.source_type,
            mastery_level=0,
            review_stage=0,
            next_review_at=now,
        )
        session.add(c)
        created.append(c)
    await session.commit()
    for c in created:
        await session.refresh(c)
    return ImportResultOut(
        imported_count=len(created),
        skipped_count=0,
        cards=[_to_out(c, now) for c in created],
    )


@router.post("/import-from-media", response_model=ImportResultOut, status_code=201)
async def import_cards_from_media(
    payload: ImportFromMediaPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ImportResultOut:
    """拍照上传课本单元词表/古诗文、粘贴文本，或直接按「当前年级+教材+单元名」由 AI 自动生成结构化记忆卡组并落库。"""
    if (
        not payload.source_text.strip()
        and not payload.image_file_id
        and not (payload.unit_tag and payload.unit_tag.strip())
    ):
        raise HTTPException(
            status_code=422,
            detail={
                "code": "empty_source",
                "message": "请上传课本图片、粘贴内容，或填写教材单元名由 AI 按你的年级自动生成",
            },
        )

    profile = await _get_profile(session, user.user_id)
    await check_and_consume_quota(
        session,
        user.user_id,
        action="import_cards_media",
        student_profile_id=profile.id,
        access_token=user.access_token,
    )

    stage_label = format_student_grade_label(
        profile.stage, profile.grade, profile.region, profile.school_system
    )
    edition = get_subject_edition(profile, payload.subject)
    card_hint = {
        "vocab": (
            '每张卡格式：{"front_md":"英文单词或词组","back_md":"词性+中文释义与双语例句",'
            '"payload":{"word":"...","phonetic":"/.../","pos":"n./v.","meaning_zh":"...","examples":[{"en":"...","zh":"..."}]}}'
        ),
        "poem": (
            '每张卡格式：{"front_md":"《篇名》·作者（朝代）","back_md":"全文或重点名句",'
            '"payload":{"title":"...","author":"...","dynasty":"...","sentences":["..."],"key_blanks":[{"prompt":"...","answer":"...","hard_chars":["..."]}]}}'
        ),
        "dictation": (
            '每张卡格式：{"front_md":"拼音（释义提示）","back_md":"标准词语与易错字提醒",'
            '"payload":{"word":"...","pinyin":"...","hint":"...","hard_chars":["..."]}}'
        ),
        "formula": (
            '每张卡格式：{"front_md":"公式/定理或化学方程式名称","back_md":"LaTeX公式与适用条件",'
            '"payload":{"topic":"...","pitfall":"...","equation_plain":"若为化学方程式填纯文本配平式否则留空"}}'
        ),
        "flashcard": (
            '每张卡格式：{"front_md":"核心问题/概念","back_md":"标准答案与采分点",'
            '"payload":{"keywords":["..."]}}'
        ),
    }[payload.card_type]

    unit_desc = payload.unit_tag.strip() if payload.unit_tag else ""
    source_desc = payload.source_text.strip()
    if not source_desc and not payload.image_file_id and unit_desc:
        task_line = (
            f"请严格依据中国【{edition} · {stage_label} · {payload.subject}】"
            f"的「{unit_desc}」教学大纲与课本重点，直接生成 {min(payload.max_cards, 8)} 张高质量「{payload.card_type}」记忆卡。\n"
        )
    else:
        task_line = (
            f"请结合学生画像（{edition} · {stage_label} · {payload.subject}），"
            f"根据附图或下方文本，提取最多 {payload.max_cards} 张「{payload.card_type}」记忆卡。\n"
            f"文本内容：{source_desc or '见附图'}\n"
        )

    prompt = (
        f"你是中国 {stage_label} {payload.subject} 教研助手。\n"
        f"{task_line}\n"
        f"{card_hint}\n"
        '仅输出严格 JSON：{"unit_tag":"单元/篇目标签","cards":[...]}'
    )

    parsed, _raw = await run_structured_ai_task(
        user.access_token,
        prompt=prompt,
        plugin_name="k12-tutor",
        images=[payload.image_file_id] if payload.image_file_id else [],
    )

    now = datetime.now(UTC)
    raw_cards = parsed.get("cards") if isinstance(parsed, dict) else None
    unit_tag = payload.unit_tag or (
        str(parsed.get("unit_tag") or "")[:64] if isinstance(parsed, dict) else ""
    ) or None

    parsed_items: list[dict[str, Any]] = []
    if isinstance(raw_cards, list):
        for item in raw_cards[: payload.max_cards]:
            if isinstance(item, dict) and str(item.get("front_md") or "").strip():
                parsed_items.append(item)

    # 降级兜底：若 AI 不可用但用户粘贴了多行文本，按行拆分为可用卡片
    if not parsed_items and payload.source_text.strip():
        for line in payload.source_text.strip().splitlines()[: payload.max_cards]:
            cleaned = line.strip()
            if not cleaned:
                continue
            parts = cleaned.split("-", 1) if "-" in cleaned else cleaned.split(":", 1)
            front = parts[0].strip()
            back = parts[1].strip() if len(parts) > 1 else cleaned
            parsed_items.append({"front_md": front, "back_md": back, "payload": {}})

    if not parsed_items:
        raise HTTPException(
            status_code=502,
            detail={"code": "ai_extract_empty", "message": "暂未能从内容中提取出有效记忆卡，请补充清晰文本重试"},
        )

    created: list[MemoryCard] = []
    for item in parsed_items:
        c = MemoryCard(
            student_profile_id=profile.id,
            subject=payload.subject,
            card_type=payload.card_type,
            unit_tag=unit_tag,
            front_md=str(item["front_md"]).strip(),
            back_md=str(item.get("back_md") or "").strip(),
            payload_json=item.get("payload") if isinstance(item.get("payload"), dict) else {},
            source_type="ai_import",
            mastery_level=0,
            review_stage=0,
            next_review_at=now,
        )
        session.add(c)
        created.append(c)

    await session.commit()
    for c in created:
        await session.refresh(c)

    return ImportResultOut(
        imported_count=len(created),
        skipped_count=0,
        cards=[_to_out(c, now) for c in created],
    )


@router.post("/{card_id}/review", response_model=CardReviewOut)
async def review_card(
    card_id: str,
    payload: CardReviewPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> CardReviewOut:
    """提交单张记忆卡复习结果（支持自评 remembered/fuzzy/forgot 或拼写/默写文本比对），更新艾宾浩斯进度。"""
    profile = await _get_profile(session, user.user_id)
    c = await session.get(MemoryCard, card_id)
    if not c or c.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "记忆卡不存在"}
        )

    now = datetime.now(UTC)
    expected: str | None = None
    recognized_text: str | None = None
    result = payload.result

    answer_to_check = payload.typed_answer
    if answer_to_check is None and payload.handwriting_image_url:
        # 手写板图片：调用多模态大模型如实识字（严禁自动帮学生纠错拼写或错别字）
        ocr_lang = "英文单词或短语" if c.subject == "英语" else "中文汉字或诗句"
        ocr_prompt = (
            f"请仔细识别附图中学生手写的{ocr_lang}。\n"
            "务必**严格按学生实际写出的字母或汉字如实转写，严禁自动纠错或补全拼写错误/错别字**。\n"
            '仅输出严格 JSON：{"recognized_text":"学生手写内容"}'
        )
        parsed_ocr, raw_ocr = await run_structured_ai_task(
            user.access_token,
            prompt=ocr_prompt,
            images=[payload.handwriting_image_url],
            temperature=0.0,
            max_tokens=200,
        )
        if isinstance(parsed_ocr, dict) and parsed_ocr.get("recognized_text") is not None:
            recognized_text = str(parsed_ocr["recognized_text"]).strip()
        else:
            recognized_text = (raw_ocr or "").strip()[:200]
        answer_to_check = recognized_text

    if answer_to_check is not None:
        pj = c.payload_json or {}
        if c.card_type in ("vocab", "dictation") and pj.get("word"):
            expected = str(pj["word"])
        elif c.card_type == "formula" and pj.get("equation_plain"):
            expected = str(pj["equation_plain"])
        elif c.card_type == "poem" and isinstance(pj.get("key_blanks"), list) and pj["key_blanks"]:
            expected = str(pj["key_blanks"][0].get("answer") or c.back_md)
        else:
            expected = c.front_md if c.card_type == "vocab" else c.back_md
        matched = _normalize_text(answer_to_check) == _normalize_text(expected)
        if matched:
            result = "remembered"
        elif (
            answer_to_check.strip()
            and expected
            and c.card_type in ("flashcard", "formula", "poem")
        ):
            # 精确字符串未命中时，用 150ms 决策模型做语义掌握度容错判定（拼写/听写保持严格逐字核对）
            dec = await platform_client.decide(
                user.access_token,
                state={
                    "subject": c.subject,
                    "card_type": c.card_type,
                    "prompt": c.front_md[:400],
                    "standard_answer": expected[:400],
                    "student_answer": answer_to_check.strip()[:400],
                },
                question="评估学生作答与标准答案的语义掌握程度",
                criteria={
                    "remembered": "核心意思正确且关键要点完整（允许同义表达或略去次要修饰词）",
                    "fuzzy": "答对了一部分核心意思但遗漏了关键要点或存在小偏差",
                    "forgot": "回答错误、答非所问或完全无关",
                },
            )
            if (
                dec
                and dec.get("answer") in ("remembered", "fuzzy", "forgot")
                and float(dec.get("confidence") or 0.0) >= 0.65
            ):
                result = dec["answer"]
            else:
                result = "forgot"
        else:
            result = "forgot"

    if result is None:
        raise HTTPException(
            status_code=422,
            detail={"code": "missing_review_result", "message": "请提供复习结果或作答内容"},
        )

    if result == "fuzzy":
        # 模糊：保持当前熟练度，次日再强化一次
        c.next_review_at = now + timedelta(days=1)
        passed = False
    else:
        passed = result == "remembered"
        new_stage, new_mastery, next_rev = advance_mistake_review(
            c.review_stage, c.mastery_level, passed, now=now
        )
        c.review_stage = new_stage
        c.mastery_level = new_mastery
        c.next_review_at = next_rev

    await session.commit()
    await session.refresh(c)
    if passed:
        await earn_task_points(
            access_token=user.access_token,
            platform_user_id=user.user_id,
            event_type="card_review",
            amount=10,
            idempotency_key=f"card_review:{c.id}:{now.date().isoformat()}",
            meta={"card_id": c.id, "subject": c.subject},
        )
    return CardReviewOut(
        card=_to_out(c, now),
        passed=passed,
        expected_answer=expected,
        recognized_text=recognized_text,
    )


@router.delete("/{card_id}", status_code=204)
async def delete_card(
    card_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    profile = await _get_profile(session, user.user_id)
    c = await session.get(MemoryCard, card_id)
    if not c or c.student_profile_id != profile.id:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "记忆卡不存在"}
        )
    await session.delete(c)
    await session.commit()
