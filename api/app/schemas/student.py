"""M0 核心请求与响应 Schema。"""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class LoginPayload(BaseModel):
    email: str
    password: str


class RegisterPayload(BaseModel):
    email: str
    password: str
    invite_code: str | None = None


class StudentProfileCreate(BaseModel):
    nickname: str = Field(..., min_length=1, max_length=64)
    stage: Literal["primary", "middle", "high"]
    grade: int = Field(..., ge=1, le=12)
    region: str = Field(default="全国通用", max_length=64)
    school_system: Literal["6-3", "5-4"] = "6-3"
    textbook_version: str = Field(default="人教版", max_length=64)
    subject_editions: dict[str, str] = Field(default_factory=dict)
    subjects: list[str] = Field(default_factory=lambda: ["数学", "语文", "英语"])


class StudentProfileUpdate(BaseModel):
    nickname: str | None = Field(default=None, min_length=1, max_length=64)
    stage: Literal["primary", "middle", "high"] | None = None
    grade: int | None = Field(default=None, ge=1, le=12)
    region: str | None = Field(default=None, max_length=64)
    school_system: Literal["6-3", "5-4"] | None = None
    textbook_version: str | None = Field(default=None, max_length=64)
    subject_editions: dict[str, str] | None = None
    subjects: list[str] | None = None


class StudentProfileOut(BaseModel):
    id: str
    platform_user_id: str
    nickname: str
    stage: str
    grade: int
    region: str
    school_system: str = "6-3"
    textbook_version: str
    subject_editions: dict[str, str] = Field(default_factory=dict)
    subjects: list[str]
    personal_kb_id: str | None = None
    created_at: datetime


class QuotaOut(BaseModel):
    daily_ai_limit: int
    daily_ai_used: int
    remaining: int
    reset_date: date
    tier: str


class KnowledgeNodeOut(BaseModel):
    id: str
    stage: str
    subject: str
    parent_id: str | None = None
    code: str
    name: str
    level: int
    sort_order: int


class TodaySummaryOut(BaseModel):
    profile: StudentProfileOut
    quota: QuotaOut
    due_mistakes_count: int
    total_mistakes_count: int
    today_tasks_total: int
    today_tasks_done: int
