"""主观题按步批改技能（支持文字或手写草稿图）。"""

from agentplatform.sdk import skill


@skill(
    id="skill:k12_grade_subjective",
    version="0.1.0",
    description="对学生的解答题/计算题/作文/翻译作答进行按步批改，定位具体出错步骤与错因类型",
    schema={
        "type": "object",
        "properties": {
            "subject": {"type": "string", "description": "学科"},
            "stem_md": {"type": "string", "description": "题干"},
            "solution_md": {"type": "string", "description": "标准解析"},
            "student_answer": {"type": "string", "description": "学生作答文字（或附图说明）"},
        },
        "required": ["subject", "stem_md", "solution_md", "student_answer"],
    },
    prompt=(
        "你是严厉但鼓励学生的 K12 {{subject}} 阅卷老师。\n"
        "题干：{{stem_md}}\n"
        "标准解析：{{solution_md}}\n"
        "学生作答：{{student_answer}}\n\n"
        "请按步骤批改并仅输出严格 JSON：\n"
        '{"is_correct":false,"score":60,"error_step":"第 2 步提取负号未变号","error_type":"calculation","feedback_md":"先肯定做对的步骤，再清晰指出出错那一步和正确推导"}'
    ),
)
async def k12_grade_subjective() -> None:
    pass
