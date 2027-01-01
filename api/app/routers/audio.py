"""V2.2 英语跟读 / 听写 / 语音背诵评测路由（对接 agentplatform audios 多模态听音能力）。"""

import re
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.core.subjects import format_student_grade_label
from app.models.tables import AudioAttempt, MemoryCard, StudentProfile
from app.services.ai_json import run_structured_ai_task
from app.services.ebbinghaus import advance_mistake_review
from app.services.quota import check_and_consume_quota

router = APIRouter(prefix="/audio", tags=["audio"])

STAGE_CN = {"primary": "小学", "middle": "初中", "high": "高中"}


class EvaluateShadowingPayload(BaseModel):
    subject: str = Field(default="英语", max_length=32)
    mode: Literal["shadowing", "dictation", "recitation"] = "shadowing"
    reference_text: str = Field(..., min_length=1, max_length=2000)
    audio_file_id: str | None = Field(default=None, max_length=256)
    memory_card_id: str | None = None
    transcript_hint: str | None = Field(default=None, max_length=2000)


class WordScoreOut(BaseModel):
    word: str
    status: Literal["good", "warn", "miss"] = "good"
    score: int = 90


class AudioAttemptOut(BaseModel):
    id: str
    subject: str
    mode: str
    memory_card_id: str | None = None
    reference_text: str
    audio_file_id: str | None = None
    transcript_text: str | None = None
    overall_score: int
    word_scores: list[WordScoreOut]
    ai_feedback_md: str
    created_at: datetime


class ShadowingSampleOut(BaseModel):
    id: str
    stage: str
    subject: str
    title: str
    reference_text: str
    translation: str
    focus_tip: str


SHADOWING_SAMPLES: list[dict[str, str]] = [
    {
        "id": "en-mid-1",
        "stage": "middle",
        "subject": "英语",
        "title": "环保倡议（中考高频话题）",
        "reference_text": "We should try our best to protect the environment and save water every day.",
        "translation": "我们应该尽力保护环境，每天节约用水。",
        "focus_tip": "注意 environment 的重音在第二音节 /ɪnˈvaɪrənmənt/，以及 try our best 的连读。",
    },
    {
        "id": "en-mid-2",
        "stage": "middle",
        "subject": "英语",
        "title": "学习习惯与坚持",
        "reference_text": "Reading English aloud for fifteen minutes every morning helps improve your pronunciation.",
        "translation": "每天早上大声朗读英语十五分钟有助于提高你的发音。",
        "focus_tip": "注意 aloud /əˈlaʊd/ 与 pronunciation /prəˌnʌnsiˈeɪʃn/ 的清晰饱满发音。",
    },
    {
        "id": "en-mid-3",
        "stage": "middle",
        "subject": "英语",
        "title": "面对挑战与自信",
        "reference_text": "Every challenge is a chance to grow stronger, so always be confident in yourself.",
        "translation": "每一次挑战都是变得更强的机会，所以永远要相信自己。",
        "focus_tip": "注意 challenge、chance、confident 的词首辅音与句中自然停顿。",
    },
    {
        "id": "en-pri-1",
        "stage": "primary",
        "subject": "英语",
        "title": "校园日常对话",
        "reference_text": "My favorite subject is English, and I like reading stories in the library.",
        "translation": "我最喜欢的科目是英语，我喜欢在图书馆读故事书。",
        "focus_tip": "注意 favorite 与 library 的清晰发音，语调轻快自然。",
    },
    {
        "id": "en-high-1",
        "stage": "high",
        "subject": "英语",
        "title": "科技与平衡生活",
        "reference_text": "Although technology brings great convenience to our lives, we should never lose face-to-face communication.",
        "translation": "尽管科技给我们的生活带来了极大便利，但我们绝不应失去面对面的交流。",
        "focus_tip": "注意 Although 引导让步状语从句的语调微升，以及 convenience、communication 的重音位置。",
    },
]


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


def _fallback_word_scores(reference_text: str, transcript: str | None) -> tuple[int, list[dict[str, Any]]]:
    tokens = re.findall(r"[A-Za-z']+|[\u4e00-\u9fff]", reference_text)
    if not tokens:
        return 80, []
    if not transcript or not transcript.strip():
        return 80, [{"word": w, "status": "good", "score": 82} for w in tokens]
    spoken_set = {t.lower() for t in re.findall(r"[A-Za-z']+|[\u4e00-\u9fff]", transcript)}
    scores: list[dict[str, Any]] = []
    hits = 0
    for w in tokens:
        if w.lower() in spoken_set:
            hits += 1
            scores.append({"word": w, "status": "good", "score": 92})
        else:
            scores.append({"word": w, "status": "miss", "score": 40})
    overall = round((hits / len(tokens)) * 100)
    return overall, scores


def _to_out(a: AudioAttempt) -> AudioAttemptOut:
    raw_ws = a.word_scores_json if isinstance(a.word_scores_json, list) else []
    word_scores: list[WordScoreOut] = []
    for item in raw_ws:
        if not isinstance(item, dict) or not item.get("word"):
            continue
        st = str(item.get("status") or "good")
        if st not in ("good", "warn", "miss"):
            st = "good"
        sc = item.get("score")
        score_val = int(sc) if isinstance(sc, (int, float)) else 85
        word_scores.append(
            WordScoreOut(
                word=str(item["word"]),
                status=st,  # type: ignore[arg-type]
                score=max(0, min(100, score_val)),
            )
        )
    return AudioAttemptOut(
        id=a.id,
        subject=a.subject,
        mode=a.mode,
        memory_card_id=a.memory_card_id,
        reference_text=a.reference_text,
        audio_file_id=a.audio_file_id,
        transcript_text=a.transcript_text,
        overall_score=a.overall_score if a.overall_score is not None else 0,
        word_scores=word_scores,
        ai_feedback_md=a.ai_feedback_md,
        created_at=a.created_at,
    )


class TtsPayload(BaseModel):
    text: str = Field(..., min_length=1, max_length=10000)
    lang: Literal["en-GB", "en-US", "zh-CN"] = "en-GB"
    speed: float = Field(default=1.0, ge=0.5, le=2.0)


@router.post("/tts")
async def synthesize_tts_audio(
    payload: TtsPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> Response:
    """代理 agentplatform 神经语音 TTS（支持英式/美式/中文 + SHA256 服务端缓存）。"""
    try:
        upstream = await platform_client.synthesize_tts(
            user.access_token,
            text=payload.text.strip(),
            lang=payload.lang,
            speed=payload.speed,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502,
            detail={"code": "tts_unavailable", "message": f"语音合成服务暂不可用：{exc}"},
        ) from exc

    if upstream.status_code >= 400:
        raise HTTPException(
            status_code=upstream.status_code,
            detail={"code": "tts_failed", "message": "语音合成失败，请稍后重试"},
        )

    headers: dict[str, str] = {}
    if upstream.headers.get("x-tts-cache"):
        headers["X-TTS-Cache"] = upstream.headers["x-tts-cache"]
    if upstream.headers.get("cache-control"):
        headers["Cache-Control"] = upstream.headers["cache-control"]
    return Response(
        content=upstream.content,
        status_code=200,
        media_type=upstream.headers.get("content-type", "audio/mpeg"),
        headers=headers,
    )


@router.get("/samples", response_model=list[ShadowingSampleOut])
async def list_shadowing_samples(
    stage: str | None = Query(default=None),
    subject: str | None = Query(default=None),
) -> list[ShadowingSampleOut]:
    out: list[ShadowingSampleOut] = []
    for s in SHADOWING_SAMPLES:
        if stage and s["stage"] != stage:
            continue
        if subject and subject != "all" and s["subject"] != subject:
            continue
        out.append(ShadowingSampleOut(**s))
    return out


@router.get("/attempts", response_model=list[AudioAttemptOut])
async def list_audio_attempts(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    subject: str | None = Query(default=None),
    mode: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=50),
) -> list[AudioAttemptOut]:
    profile = await _get_profile(session, user.user_id)
    stmt = (
        select(AudioAttempt)
        .where(AudioAttempt.student_profile_id == profile.id)
        .order_by(AudioAttempt.created_at.desc())
        .limit(limit)
    )
    if subject and subject != "all":
        stmt = stmt.where(AudioAttempt.subject == subject)
    if mode and mode != "all":
        stmt = stmt.where(AudioAttempt.mode == mode)
    rows = (await session.execute(stmt)).scalars().all()
    return [_to_out(a) for a in rows]


@router.post("/shadowing/evaluate", response_model=AudioAttemptOut, status_code=201)
async def evaluate_shadowing(
    payload: EvaluateShadowingPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> AudioAttemptOut:
    """上传跟读/背诵音频（或转写文本）并调用 agentplatform 多模态大模型进行听音打分与逐词纠音。"""
    if not payload.audio_file_id and not (payload.transcript_hint and payload.transcript_hint.strip()):
        raise HTTPException(
            status_code=422,
            detail={"code": "missing_audio", "message": "请先录音上传或提供跟读转写文本"},
        )

    profile = await _get_profile(session, user.user_id)
    await check_and_consume_quota(
        session,
        user.user_id,
        action=f"audio_{payload.mode}_eval",
        student_profile_id=profile.id,
        access_token=user.access_token,
    )

    stage_label = format_student_grade_label(
        profile.stage, profile.grade, profile.region, profile.school_system
    )
    prompt = (
        f"你是中国 {stage_label} {payload.subject} 口语与朗读评测老师。\n"
        f"评测模式：{payload.mode}\n"
        f"标准原文：{payload.reference_text}\n"
        + (f"辅助转写参考：{payload.transcript_hint}\n" if payload.transcript_hint else "")
        + "请仔细听取附带的学生录音，逐词评估准确度、发音清晰度、重音连读与流利度，仅输出严格 JSON：\n"
        '{"transcript":"学生实际读出的文本","overall_score":86,'
        '"word_scores":[{"word":"We","status":"good","score":95},{"word":"environment","status":"warn","score":72}],'
        '"feedback_md":"用鼓励但具体的中文给出 2-3 条发音/重音/流利度改进建议"}'
    )

    parsed, raw_text = await run_structured_ai_task(
        user.access_token,
        prompt=prompt,
        plugin_name="k12-tutor",
        audios=[payload.audio_file_id] if payload.audio_file_id else [],
    )

    data = parsed or {}
    transcript = str(data.get("transcript") or payload.transcript_hint or "").strip() or None
    raw_ws = data.get("word_scores")
    if isinstance(raw_ws, list) and raw_ws:
        word_scores = raw_ws
        raw_score = data.get("overall_score")
        overall = (
            max(0, min(100, int(raw_score)))
            if isinstance(raw_score, (int, float))
            else 82
        )
    else:
        overall, word_scores = _fallback_word_scores(payload.reference_text, transcript)

    feedback = str(
        data.get("feedback_md")
        or raw_text[:500]
        or "已完成本轮朗读评测，建议重点关注标黄/标红词汇的发音饱满度与句中停顿。"
    ).strip()

    attempt = AudioAttempt(
        student_profile_id=profile.id,
        subject=payload.subject,
        mode=payload.mode,
        memory_card_id=payload.memory_card_id,
        reference_text=payload.reference_text.strip(),
        audio_file_id=payload.audio_file_id,
        transcript_text=transcript,
        overall_score=overall,
        word_scores_json=word_scores,
        ai_feedback_md=feedback,
    )
    session.add(attempt)

    # 若关联了记忆卡，跟读 ≥ 75 分自动推进艾宾浩斯熟练度
    if payload.memory_card_id:
        card = await session.get(MemoryCard, payload.memory_card_id)
        if card and card.student_profile_id == profile.id:
            passed = overall >= 75
            new_stage, new_mastery, next_rev = advance_mistake_review(
                card.review_stage, card.mastery_level, passed, now=datetime.now(UTC)
            )
            card.review_stage = new_stage
            card.mastery_level = new_mastery
            card.next_review_at = next_rev

    await session.commit()
    await session.refresh(attempt)
    return _to_out(attempt)


@router.post("/asr")
async def proxy_voice_asr(
    file: Annotated[UploadFile, File(...)],
    user: Annotated[CurrentUser, Depends(get_current_user)],
    lang: Annotated[str, Form()] = "zh",
    context: Annotated[str, Form()] = "",
) -> dict[str, Any]:
    """代理调用 agentplatform 统一语音转文字接口（支持 webm/m4a/mp3/wav 自动转码与多引擎容灾）。"""
    content = await file.read()
    if not content:
        raise HTTPException(
            status_code=422, detail={"code": "empty_audio", "message": "音频文件为空"}
        )
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(
            status_code=422, detail={"code": "file_too_large", "message": "语音文件不能超过 10MB"}
        )
    norm_lang = "en" if lang.lower().startswith("en") else "zh"
    try:
        upstream = await platform_client.transcribe_audio(
            user.access_token,
            filename=file.filename or "voice.webm",
            content=content,
            content_type=file.content_type or "audio/webm",
            lang=norm_lang,
            context=context,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502,
            detail={"code": "asr_upstream_failed", "message": f"语音识别服务暂不可用: {exc}"},
        ) from exc
    if upstream.status_code >= 400:
        raise HTTPException(
            status_code=upstream.status_code,
            detail={"code": "asr_failed", "message": "语音识别失败，请重试"},
        )
    data = upstream.json()
    text = str(data.get("text") or data.get("transcript") or "").strip()
    return {"text": text}
