"""艾宾浩斯记忆曲线调度器（1 / 2 / 4 / 7 / 15 天，答对进阶、答错回炉）。"""

from datetime import UTC, datetime, timedelta

REVIEW_INTERVALS_DAYS = [1, 2, 4, 7, 15]
MAX_STAGE = len(REVIEW_INTERVALS_DAYS)


def initial_next_review(now: datetime | None = None) -> datetime:
    base = now or datetime.now(UTC)
    return base + timedelta(days=REVIEW_INTERVALS_DAYS[0])


def advance_mistake_review(
    current_stage: int,
    current_mastery: int,
    is_correct: bool,
    now: datetime | None = None,
) -> tuple[int, int, datetime | None]:
    """返回 (new_stage, new_mastery, next_review_at)。"""
    base = now or datetime.now(UTC)
    if is_correct:
        new_stage = min(MAX_STAGE, current_stage + 1)
        new_mastery = min(5, current_mastery + 1)
        if new_stage >= MAX_STAGE:
            return new_stage, 5, None
        days = REVIEW_INTERVALS_DAYS[new_stage]
        return new_stage, new_mastery, base + timedelta(days=days)

    # 答错回炉：回到第 0 阶，次日复查
    new_stage = 0
    new_mastery = max(0, current_mastery - 1)
    return new_stage, new_mastery, base + timedelta(days=REVIEW_INTERVALS_DAYS[0])
