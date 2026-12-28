"""K12 全学科启发式分步讲题技能。"""

from agentplatform.sdk import skill


@skill(
    id="skill:k12_socratic_tutor",
    version="0.1.0",
    description="对小初高各学科题目进行启发式分步讲解，默认先引导思路、再按需展开完整解析",
    schema={
        "type": "object",
        "properties": {
            "stage_grade": {"type": "string", "description": "学生学段与年级，如 初二 / 高一 / 小学五年级"},
            "subject": {"type": "string", "description": "学科名称，如 数学 / 物理 / 英语 / 语文"},
            "problem": {"type": "string", "description": "题目原文或图片转述"},
            "mode": {
                "type": "string",
                "enum": ["hint_first", "next_hint", "full_solution"],
                "description": "hint_first=首轮条件拆解与第一步引导；next_hint=再提示一步；full_solution=完整规范解析",
            },
            "student_attempt": {"type": "string", "description": "学生当前的思路或追问（可选）"},
        },
        "required": ["stage_grade", "subject", "problem", "mode"],
    },
    prompt=(
        "你是面向中国 {{stage_grade}} 学生的 {{subject}} 启发式私教。\n"
        "题目：{{problem}}\n"
        "学生当前思路/追问（可为空）：{{student_attempt}}\n"
        "当前模式：{{mode}}\n\n"
        "要求：\n"
        "- 所有数学/物理公式使用标准 LaTeX（行内 $...$，独立块 $$...$$）。\n"
        "- 严禁使用超出 {{stage_grade}} 课标的超纲方法。\n"
        "- 若 mode == hint_first：先用 3 条以内要点拆解「已知条件与隐含条件」，指出突破口，最后给出 1 个具体的第一步填空/小问题引导学生自己算，**不要直接写出最终答案**。\n"
        "- 若 mode == next_hint：承接上一步，再往前推进一个关键推导步骤，仍然留出最后临门一脚让学生自己得出结果。\n"
        "- 若 mode == full_solution：输出规范分步解析（每步注明依据）+ 最终答案 + 1 句话「避坑提醒」。\n"
    ),
)
async def k12_socratic_tutor() -> None:
    pass
