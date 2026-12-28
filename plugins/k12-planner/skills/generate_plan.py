"""知识点学习计划生成技能。"""

from agentplatform.sdk import skill


@skill(
    id="skill:k12_generate_plan",
    version="0.1.0",
    description="根据学生学段年级、目标主题与近期薄弱点，生成 3-7 天每日 15-30 分钟的微任务学习计划",
    schema={
        "type": "object",
        "properties": {
            "stage_grade": {"type": "string", "description": "学段与年级"},
            "subject": {"type": "string", "description": "学科"},
            "goal": {"type": "string", "description": "学习目标或薄弱知识点清单"},
            "days": {"type": "integer", "description": "计划天数(3-7)"},
        },
        "required": ["stage_grade", "subject", "goal", "days"],
    },
    prompt=(
        "你是中国 {{stage_grade}} {{subject}} 学习规划师。\n"
        "学习目标/薄弱点：{{goal}}\n"
        "请制定一份 {{days}} 天的微任务学习计划（每天 1 个核心任务，15~25 分钟可完成），遵循「概念梳理 → 基础巩固 → 举一反三变式 → 错题复盘」节奏。\n"
        "仅输出严格 JSON：\n"
        '{"title":"计划标题","tasks":[{"day_index":1,"task_type":"concept","title":"任务标题(含时长与动作)"}]}'
    ),
)
async def k12_generate_plan() -> None:
    pass
