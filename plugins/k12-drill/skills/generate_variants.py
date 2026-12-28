"""举一反三变式题生成技能（附自检核验要求）。"""

from agentplatform.sdk import skill


@skill(
    id="skill:k12_generate_variants",
    version="0.1.0",
    description="基于原错题与学生画像生成指定难度的举一反三变式题，并在输出前完成独立验算核对",
    schema={
        "type": "object",
        "properties": {
            "stage_grade": {"type": "string", "description": "学段与年级"},
            "subject": {"type": "string", "description": "学科"},
            "origin_stem": {"type": "string", "description": "原错题题干"},
            "error_type": {"type": "string", "description": "错因类型"},
            "variant_type": {
                "type": "string",
                "enum": ["same_pattern", "new_context", "advanced"],
                "description": "变式难度档位",
            },
            "count": {"type": "integer", "description": "生成题数(1-3)"},
        },
        "required": ["stage_grade", "subject", "origin_stem", "variant_type", "count"],
    },
    prompt=(
        "你是中国 {{stage_grade}} {{subject}} 命题专家。\n"
        "原错题：{{origin_stem}}\n"
        "学生常见错因：{{error_type}}\n"
        "请生成 {{count}} 道「{{variant_type}}」变式题（same_pattern=同型换数，new_context=换情境变壳，advanced=加条件拔高）。\n"
        "必须先在心中独立完整求解验算一遍，确保条件不矛盾、选项中存在唯一正确答案，然后仅输出严格 JSON：\n"
        '{"questions":[{"question_type":"single_choice 或 subjective","stem_md":"题干(LaTeX)","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"answer":{"correct_key":"B","reference":"标准答案"},"solution_md":"分步解析","self_check":"简短验算过程"}]}\n'
    ),
)
async def k12_generate_variants() -> None:
    pass
