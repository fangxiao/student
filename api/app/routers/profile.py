"""学生档案（Onboarding / 切换年级学科）与每日额度接口。"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.core.subjects import normalize_subject_editions
from app.models.tables import StudentProfile
from app.schemas.student import (
    QuotaOut,
    StudentProfileCreate,
    StudentProfileOut,
    StudentProfileUpdate,
)
from app.services.quota import get_or_create_quota

router = APIRouter(prefix="/profile", tags=["profile"])


def _to_out(profile: StudentProfile) -> StudentProfileOut:
    subjects = list(profile.subjects_json or [])
    editions = normalize_subject_editions(
        getattr(profile, "subject_editions_json", None),
        subjects=subjects,
        fallback_version=profile.textbook_version,
    )
    return StudentProfileOut(
        id=profile.id,
        platform_user_id=profile.platform_user_id,
        nickname=profile.nickname,
        stage=profile.stage,
        grade=profile.grade,
        region=profile.region,
        school_system=getattr(profile, "school_system", "6-3") or "6-3",
        textbook_version=profile.textbook_version,
        subject_editions=editions,
        subjects=subjects,
        personal_kb_id=profile.personal_kb_id,
        created_at=profile.created_at,
    )


@router.get("/me", response_model=StudentProfileOut | None)
async def get_my_profile(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> StudentProfileOut | None:
    stmt = (
        select(StudentProfile)
        .where(StudentProfile.platform_user_id == user.user_id)
        .order_by(StudentProfile.created_at.asc())
    )
    profile = (await session.execute(stmt)).scalars().first()
    return _to_out(profile) if profile else None


@router.post("", response_model=StudentProfileOut, status_code=201)
async def create_profile(
    payload: StudentProfileCreate,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> StudentProfileOut:
    kb_id = await platform_client.create_personal_kb(
        user.access_token, f"{payload.nickname}的学习知识库"
    )
    editions = normalize_subject_editions(
        payload.subject_editions,
        subjects=payload.subjects,
        fallback_version=payload.textbook_version,
    )
    profile = StudentProfile(
        platform_user_id=user.user_id,
        nickname=payload.nickname,
        stage=payload.stage,
        grade=payload.grade,
        region=payload.region,
        school_system=payload.school_system,
        textbook_version=payload.textbook_version,
        subject_editions_json=editions,
        subjects_json=payload.subjects,
        personal_kb_id=kb_id,
    )
    session.add(profile)
    await get_or_create_quota(session, user.user_id)
    await session.commit()
    await session.refresh(profile)
    return _to_out(profile)


@router.patch("/me", response_model=StudentProfileOut)
async def update_my_profile(
    payload: StudentProfileUpdate,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> StudentProfileOut:
    stmt = (
        select(StudentProfile)
        .where(StudentProfile.platform_user_id == user.user_id)
        .order_by(StudentProfile.created_at.asc())
    )
    profile = (await session.execute(stmt)).scalars().first()
    if not profile:
        raise HTTPException(
            status_code=404,
            detail={"code": "profile_not_found", "message": "请先完成学生学习档案设置"},
        )
    if payload.nickname is not None:
        profile.nickname = payload.nickname
    if payload.stage is not None:
        profile.stage = payload.stage
    if payload.grade is not None:
        profile.grade = payload.grade
    if payload.region is not None:
        profile.region = payload.region
    if payload.school_system is not None:
        profile.school_system = payload.school_system
    if payload.textbook_version is not None:
        profile.textbook_version = payload.textbook_version
    if payload.subjects is not None:
        profile.subjects_json = payload.subjects
    if payload.subject_editions is not None:
        profile.subject_editions_json = normalize_subject_editions(
            payload.subject_editions,
            subjects=list(profile.subjects_json or []),
            fallback_version=profile.textbook_version,
        )
    await session.commit()
    await session.refresh(profile)
    return _to_out(profile)


@router.get("/quota", response_model=QuotaOut)
async def get_my_quota(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> QuotaOut:
    quota = await get_or_create_quota(session, user.user_id)
    await session.commit()
    return QuotaOut(
        daily_ai_limit=quota.daily_ai_limit,
        daily_ai_used=quota.daily_ai_used,
        remaining=max(0, quota.daily_ai_limit - quota.daily_ai_used),
        reset_date=quota.reset_date,
        tier=quota.tier,
    )
