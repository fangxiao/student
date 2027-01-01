"""M1 拍题与启发式流式讲题路由。"""

from datetime import date, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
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
from app.models.tables import SnapSession, StudentProfile
from app.services.quota import check_and_consume_quota, earn_task_points

router = APIRouter(prefix="/snap", tags=["snap"])

STAGE_CN = {"primary": "小学", "middle": "初中", "high": "高中"}


class CreateSnapSessionPayload(BaseModel):
    subject: str = Field(default="数学", max_length=32)


class SnapSessionOut(BaseModel):
    session_id: str
    plugin_attached: bool


class SnapMessageItem(BaseModel):
    role: Literal["user", "assistant"]
    content: str
    mode: str | None = None
    images: list[str] = Field(default_factory=list)


class SnapHistoryOut(BaseModel):
    id: str
    session_id: str
    subject: str
    title: str
    image_urls: list[str]
    messages: list[dict[str, Any]]
    created_at: datetime
    updated_at: datetime


class SaveSnapMessagesPayload(BaseModel):
    title: str | None = Field(default=None, max_length=128)
    image_urls: list[str] | None = None
    messages: list[SnapMessageItem] = Field(default_factory=list)


class ExplainPayload(BaseModel):
    subject: str = Field(default="数学", max_length=32)
    mode: Literal["hint_first", "next_hint", "full_solution", "followup"] = "hint_first"
    prompt: str = Field(default="", max_length=2000)
    images: list[str] = Field(default_factory=list)
    audios: list[str] = Field(default_factory=list)


def _build_socratic_prompt(profile: StudentProfile, payload: ExplainPayload) -> str:
    stage_label = format_student_grade_label(
        profile.stage, profile.grade, profile.region, profile.school_system
    )
    edition = get_subject_edition(profile, payload.subject)
    cap = get_subject_capability(payload.subject)
    header = (
        f"[学生画像：{stage_label} · {edition} · 学科：{payload.subject} · 策略：{cap.snap_strategy}]\n"
        "请严格遵守对应学段与教材版本的新课标教学深度（严禁超纲），数学/理科公式使用标准 LaTeX（行内 $...$，独立块 $$...$$）。\n"
    )
    if payload.mode == "hint_first":
        if cap.snap_strategy == "english_reading_grammar":
            body = (
                "这是一道我刚拍下来的英语题目（见附图或下方文字）。\n"
                "请启用【英语启发式引导模式】：\n"
                "1. 先拆解题干/关键句的句子主干（主谓宾/从句结构）与核心词汇线索；\n"
                "2. 点出本题考察的语法点、时态语态或固定搭配线索；\n"
                "3. 提出 1 个引导性小问题让我自己判断选项或填空，**不要直接给出最终答案**。\n"
            )
        elif cap.snap_strategy == "chinese_reading_classical":
            body = (
                "这是一道我刚拍下来的语文题目（见附图或下方文字）。\n"
                "请启用【语文启发式引导模式】：\n"
                "1. 先拆解题干关键词与设问角度（审题定位）；\n"
                "2. 引导我回到原文找关键句、修辞/表现手法或文言实词虚词义项；\n"
                "3. 给出答题思路框架并留 1 个核心采分点让我自己组织语言，**不要直接给出完整标准答案**。\n"
            )
        elif cap.snap_strategy == "social_science_rubric":
            body = (
                f"这是一道我刚拍下来的{payload.subject}题目（见附图或下方文字）。\n"
                "请启用【概念与采分点启发模式】：\n"
                "1. 帮我定位本题涉及的课本核心概念/时空背景/基本原理；\n"
                "2. 提示材料或图表中的 1–2 个关键信息线索；\n"
                "3. 提出 1 个引导小问题让我自己联想核心关键词，**不要直接给出最终答案**。\n"
            )
        else:
            body = (
                "这是一道我刚拍下来的题目（见附图或下方文字）。\n"
                "请启用【启发式引导模式】：\n"
                "1. 先用简明要点拆解已知条件与隐含条件；\n"
                "2. 如果涉及几何/函数/物理受力或电路图，尽量结合图形说明关键点；\n"
                "3. 给出第一步思考方向和 1 个具体的小填空问题让我自己算，**不要直接给出最终答案**。\n"
            )
        if payload.prompt.strip():
            body += f"\n补充说明/题干文字：{payload.prompt.strip()}"
        return header + body
    if payload.mode == "next_hint":
        return header + (
            "我还需要【再提示一步】：请承接刚才的思路，再往前推进一个关键推导/分析步骤，"
            "仍保留最后一步让我自己得出最终答案。"
            + (f"\n我的想法：{payload.prompt.strip()}" if payload.prompt.strip() else "")
        )
    if payload.mode == "full_solution":
        if cap.snap_strategy == "english_reading_grammar":
            return header + (
                "我已理解大致方向，请给出【英语完整规范解析】：\n"
                "1. 逐句翻译或语法结构拆解，说明排除干扰项的理由；\n"
                "2. 明确最终答案；\n"
                "3. 列出 2–4 个本题值得收录进生词本的【核心词汇/固定搭配】（含音标与中文释义）；\n"
                "4. 总结 1 句话「避坑提醒」。"
            )
        if cap.snap_strategy == "chinese_reading_classical":
            return header + (
                "我已理解大致方向，请给出【语文完整规范解析】：\n"
                "1. 按中高考阅卷标准分点拆解采分点（原文依据 + 分析 + 作用/主旨）；\n"
                "2. 给出规范参考答案与通用答题模板；\n"
                "3. 若涉及古诗文/易错字词，列出值得背诵记忆的关键名句或实词义项；\n"
                "4. 总结 1 句话「避坑提醒」。"
            )
        if cap.snap_strategy == "social_science_rubric":
            return header + (
                f"我已理解大致方向，请给出【{payload.subject}完整规范解析】：\n"
                "1. 按采分点逐条列出答案依据（教材原理 + 材料对应）；\n"
                "2. 明确最终答案；\n"
                "3. 总结 1 句话「易混概念避坑提醒」。"
            )
        return header + (
            "我已理解大致方向，请给出【完整规范解析】：\n"
            "1. 编号分步详解（每步写清依据）；\n"
            "2. 明确最终答案；\n"
            "3. 总结 1 句话「避坑提醒」，指出本题最容易错在哪里。"
        )
    if payload.audios and not payload.prompt.strip():
        return header + "学生发送了一段语音提问/追问（见附带音频），请先准确听取语音内容，再用启发式方式简明回应。"
    return header + f"学生追问：{payload.prompt.strip()}"


async def _get_student_profile(session: AsyncSession, platform_user_id: str) -> StudentProfile:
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


@router.post("/sessions", response_model=SnapSessionOut, status_code=201)
async def create_snap_session(
    payload: CreateSnapSessionPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> SnapSessionOut:
    profile = await _get_student_profile(session, user.user_id)
    plugin_id = await platform_client.resolve_plugin_id(user.access_token, "k12-tutor")
    mounted_kbs = [profile.personal_kb_id] if profile.personal_kb_id else []
    edition = get_subject_edition(profile, payload.subject)
    edition_kb_id = await platform_client.resolve_edition_kb_id(
        profile.stage, payload.subject, edition
    )
    if edition_kb_id and edition_kb_id not in mounted_kbs:
        mounted_kbs.append(edition_kb_id)

    upstream = await platform_client.create_chat_session(
        user.access_token,
        plugin_id=plugin_id,
        mounted_kb_ids=mounted_kbs,
    )
    if upstream.status_code >= 400:
        raise HTTPException(
            status_code=upstream.status_code,
            detail={"code": "session_create_failed", "message": "创建讲题会话失败"},
        )
    data = upstream.json()
    sid = str(data["id"])
    snap_row = SnapSession(
        student_profile_id=profile.id,
        platform_session_id=sid,
        subject=payload.subject or "数学",
        title=f"{payload.subject or '数学'} · 拍题讲题",
        image_urls_json=[],
        messages_json=[],
    )
    session.add(snap_row)
    await session.commit()
    return SnapSessionOut(session_id=sid, plugin_attached=plugin_id is not None)


@router.get("/sessions", response_model=list[SnapHistoryOut])
async def list_snap_sessions(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    subject: str | None = Query(default=None),
) -> list[SnapHistoryOut]:
    profile = await _get_student_profile(session, user.user_id)
    stmt = (
        select(SnapSession)
        .where(SnapSession.student_profile_id == profile.id)
        .order_by(SnapSession.updated_at.desc(), SnapSession.created_at.desc())
        .limit(40)
    )
    if subject and subject != "all":
        stmt = stmt.where(SnapSession.subject == subject)
    rows = (await session.execute(stmt)).scalars().all()
    return [
        SnapHistoryOut(
            id=r.id,
            session_id=r.platform_session_id,
            subject=r.subject,
            title=r.title,
            image_urls=list(r.image_urls_json or []),
            messages=list(r.messages_json or []),
            created_at=r.created_at,
            updated_at=r.updated_at,
        )
        for r in rows
    ]


@router.get("/sessions/{session_id}", response_model=SnapHistoryOut)
async def get_snap_session(
    session_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> SnapHistoryOut:
    profile = await _get_student_profile(session, user.user_id)
    row = (
        (
            await session.execute(
                select(SnapSession).where(
                    SnapSession.student_profile_id == profile.id,
                    (SnapSession.platform_session_id == session_id) | (SnapSession.id == session_id),
                )
            )
        )
        .scalars()
        .first()
    )
    if not row:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "讲题会话记录不存在"}
        )
    return SnapHistoryOut(
        id=row.id,
        session_id=row.platform_session_id,
        subject=row.subject,
        title=row.title,
        image_urls=list(row.image_urls_json or []),
        messages=list(row.messages_json or []),
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.post("/sessions/{session_id}/messages", response_model=SnapHistoryOut)
async def save_snap_session_messages(
    session_id: str,
    payload: SaveSnapMessagesPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> SnapHistoryOut:
    profile = await _get_student_profile(session, user.user_id)
    row = (
        (
            await session.execute(
                select(SnapSession).where(
                    SnapSession.student_profile_id == profile.id,
                    (SnapSession.platform_session_id == session_id) | (SnapSession.id == session_id),
                )
            )
        )
        .scalars()
        .first()
    )
    if not row:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "讲题会话记录不存在"}
        )
    if payload.title and payload.title.strip():
        row.title = payload.title.strip()[:128]
    if payload.image_urls is not None:
        row.image_urls_json = list(payload.image_urls)[:6]
    if payload.messages:
        row.messages_json = [m.model_dump() for m in payload.messages][-60:]
    await session.commit()
    await session.refresh(row)
    if any(m.role == "assistant" and m.content.strip() for m in payload.messages):
        await earn_task_points(
            access_token=user.access_token,
            platform_user_id=user.user_id,
            event_type="snap_solve",
            amount=10,
            idempotency_key=f"snap:{row.id}:{date.today().isoformat()}",
            meta={"session_id": row.id, "subject": row.subject, "source": "snap_explain"},
        )
    return SnapHistoryOut(
        id=row.id,
        session_id=row.platform_session_id,
        subject=row.subject,
        title=row.title,
        image_urls=list(row.image_urls_json or []),
        messages=list(row.messages_json or []),
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.delete("/sessions/{session_id}", status_code=204)
async def delete_snap_session(
    session_id: str,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    profile = await _get_student_profile(session, user.user_id)
    row = (
        (
            await session.execute(
                select(SnapSession).where(
                    SnapSession.student_profile_id == profile.id,
                    (SnapSession.platform_session_id == session_id) | (SnapSession.id == session_id),
                )
            )
        )
        .scalars()
        .first()
    )
    if not row:
        raise HTTPException(
            status_code=404, detail={"code": "not_found", "message": "讲题会话记录不存在"}
        )
    await session.delete(row)
    await session.commit()


@router.post("/sessions/{session_id}/explain")
async def explain_snap_question(
    session_id: str,
    payload: ExplainPayload,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> StreamingResponse:
    if payload.mode == "followup" and not payload.prompt.strip() and not payload.audios:
        raise HTTPException(
            status_code=422,
            detail={"code": "empty_prompt", "message": "请输入或语音说出你想追问的内容"},
        )
    profile = await _get_student_profile(session, user.user_id)
    await check_and_consume_quota(
        session,
        user.user_id,
        action=f"snap_{payload.mode}",
        student_profile_id=profile.id,
        access_token=user.access_token,
    )
    await session.commit()

    composed = _build_socratic_prompt(profile, payload)
    # 场景 2：学生文字追问时，用 150ms 决策模型秒判意图，精准路由苏格拉底引导策略
    if payload.mode == "followup" and payload.prompt.strip():
        dec = await platform_client.decide(
            user.access_token,
            state={"subject": payload.subject, "student_message": payload.prompt.strip()[:500]},
            question="判断学生在启发式讲题追问中的当前意图",
            criteria={
                "attempt": "学生在尝试给出自己的推导步骤、思路或答案",
                "stuck": "学生表示卡壳、没听懂，希望老师换种方式再提示一步",
                "ask_answer": "学生直接索要最终答案或希望跳过思考步骤",
                "other": "其他常规提问或补充说明",
            },
        )
        intent = dec.get("answer") if dec and float(dec.get("confidence") or 0.0) >= 0.6 else None
        intent_hints = {
            "attempt": "\n[教学路由提示：学生正在尝试作答，请先肯定其正确思路，再精准指出偏差并引导修正。]",
            "stuck": "\n[教学路由提示：学生表示卡壳，请换一个更直观生活化或拆得更细的视角再提示一步。]",
            "ask_answer": "\n[教学路由提示：学生倾向直接要答案，请温和鼓励，只给最关键的下一步提示，暂不直接泄露最终答案。]",
        }
        if intent in intent_hints:
            composed += intent_hints[intent]

    event_iter = platform_client.stream_chat_message(
        user.access_token,
        session_id=session_id,
        content=composed,
        images=payload.images,
        audios=payload.audios,
    )
    return StreamingResponse(
        event_iter,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
