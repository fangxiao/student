"""轻量自建监控与分析服务：采集请求延迟、4xx/5xx 异常环形缓冲与今日活跃/用量聚合。"""

from collections import deque
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.tables import (
    AudioAttempt,
    EssaySubmission,
    MemoryCard,
    Mistake,
    PracticeSession,
    StudentProfile,
    UsageLog,
)

STARTED_AT = datetime.now(UTC)


@dataclass
class ErrorEvent:
    ts: str
    method: str
    path: str
    status: int
    latency_ms: int
    detail: str = ""


@dataclass
class SlowEvent:
    ts: str
    method: str
    path: str
    status: int
    latency_ms: int


class RuntimeMetrics:
    """进程内零依赖环形缓冲，实时追踪请求量、错误与慢请求。"""

    def __init__(self, max_events: int = 100) -> None:
        self.total_requests = 0
        self.status_4xx = 0
        self.status_5xx = 0
        self.recent_errors: deque[ErrorEvent] = deque(maxlen=max_events)
        self.recent_slow: deque[SlowEvent] = deque(maxlen=max_events)
        self.recent_llm_latencies: deque[int] = deque(maxlen=200)
        self.llm_calls_ok = 0
        self.llm_calls_fail = 0
        self.questions_rejected_by_verifier = 0
        self.recent_question_reports: deque[dict[str, Any]] = deque(maxlen=50)

    def record_http(
        self,
        *,
        method: str,
        path: str,
        status: int,
        latency_ms: int,
        detail: str = "",
    ) -> None:
        self.total_requests += 1
        now_iso = datetime.now(UTC).isoformat(timespec="seconds")
        if status >= 500:
            self.status_5xx += 1
            self.recent_errors.appendleft(
                ErrorEvent(
                    ts=now_iso,
                    method=method,
                    path=path,
                    status=status,
                    latency_ms=latency_ms,
                    detail=detail[:240],
                )
            )
        elif status >= 400 and status not in (401, 404):
            self.status_4xx += 1
            self.recent_errors.appendleft(
                ErrorEvent(
                    ts=now_iso,
                    method=method,
                    path=path,
                    status=status,
                    latency_ms=latency_ms,
                    detail=detail[:240],
                )
            )
        if latency_ms >= 3000:
            self.recent_slow.appendleft(
                SlowEvent(
                    ts=now_iso,
                    method=method,
                    path=path,
                    status=status,
                    latency_ms=latency_ms,
                )
            )

    def record_llm(self, *, ok: bool, latency_ms: int) -> None:
        if ok:
            self.llm_calls_ok += 1
            self.recent_llm_latencies.append(latency_ms)
        else:
            self.llm_calls_fail += 1

    def record_question_rejected(self) -> None:
        self.questions_rejected_by_verifier += 1

    def record_question_report(
        self, *, subject: str, question_id: str, stem_preview: str, reason: str
    ) -> None:
        self.recent_question_reports.appendleft(
            {
                "ts": datetime.now(UTC).isoformat(timespec="seconds"),
                "subject": subject,
                "question_id": question_id,
                "stem_preview": stem_preview[:80],
                "reason": reason[:160],
            }
        )

    def snapshot(self) -> dict[str, Any]:
        lats = sorted(self.recent_llm_latencies)
        avg_ms = round(sum(lats) / len(lats)) if lats else 0
        p95_ms = lats[int(len(lats) * 0.95)] if lats else 0
        return {
            "started_at": STARTED_AT.isoformat(timespec="seconds"),
            "uptime_sec": int((datetime.now(UTC) - STARTED_AT).total_seconds()),
            "http": {
                "total_requests": self.total_requests,
                "status_4xx": self.status_4xx,
                "status_5xx": self.status_5xx,
            },
            "llm": {
                "calls_ok": self.llm_calls_ok,
                "calls_fail": self.llm_calls_fail,
                "avg_latency_ms": avg_ms,
                "p95_latency_ms": p95_ms,
                "questions_rejected_by_verifier": self.questions_rejected_by_verifier,
            },
            "recent_errors": [asdict(e) for e in list(self.recent_errors)[:20]],
            "recent_slow": [asdict(e) for e in list(self.recent_slow)[:15]],
            "recent_question_reports": list(self.recent_question_reports)[:20],
        }


runtime_metrics = RuntimeMetrics()


async def build_ops_summary(session: AsyncSession) -> dict[str, Any]:
    """聚合数据库侧活跃度、功能使用分布与进程侧实时错误/延迟。"""
    today_start = datetime.combine(date.today(), datetime.min.time(), tzinfo=UTC)

    total_profiles = (await session.execute(select(func.count(StudentProfile.id)))).scalar_one()
    total_mistakes = (await session.execute(select(func.count(Mistake.id)))).scalar_one()
    total_cards = (await session.execute(select(func.count(MemoryCard.id)))).scalar_one()
    total_practices = (await session.execute(select(func.count(PracticeSession.id)))).scalar_one()
    total_audio = (await session.execute(select(func.count(AudioAttempt.id)))).scalar_one()
    total_essays = (await session.execute(select(func.count(EssaySubmission.id)))).scalar_one()

    active_users_today = (
        await session.execute(
            select(func.count(func.distinct(UsageLog.platform_user_id))).where(
                UsageLog.created_at >= today_start
            )
        )
    ).scalar_one()

    action_rows = (
        await session.execute(
            select(UsageLog.action, func.count(UsageLog.id))
            .where(UsageLog.created_at >= today_start)
            .group_by(UsageLog.action)
        )
    ).all()
    today_actions = {str(r[0]): int(r[1]) for r in action_rows}

    return {
        "runtime": runtime_metrics.snapshot(),
        "business": {
            "total_profiles": int(total_profiles),
            "active_users_today": int(active_users_today),
            "today_ai_calls": sum(today_actions.values()),
            "today_actions": today_actions,
            "totals": {
                "mistakes": int(total_mistakes),
                "memory_cards": int(total_cards),
                "practice_sessions": int(total_practices),
                "audio_attempts": int(total_audio),
                "essay_submissions": int(total_essays),
            },
        },
    }
