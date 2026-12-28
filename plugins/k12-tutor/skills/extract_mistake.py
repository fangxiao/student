"""错题结构化提取技能：从讲题对话中提取可入库的标准错题 JSON。"""

from agentplatform.sdk import skill


@skill(
    id="skill:k12_extract_mistake",
    version="0.1.0",
    description="从题干与讲解记录中提取标准错题 JSON（学科、知识点、错因类型、规范解析与一句避坑卡）",
    schema={
        "type": "object",
        "properties": {
            "subject": {"type": "string", "description": "学科"},
            "problem_text": {"type": "string", "description": "题目原文"},
            "explanation": {"type": "string", "description": "讲解与学生错因上下文"},
            "candidate_nodes": {"type": "string", "description": "可选：候选新课标知识点列表"},
        },
        "required": ["subject", "problem_text"],
    },
    prompt=(
        "请将以下错题整理为严格 JSON（不要输出 markdown 代码块之外的多余解释）：\n"
        "学科：{{subject}}\n"
        "题目：{{problem_text}}\n"
        "讲解与错因上下文：{{explanation}}\n"
        "候选标准知识点：{{candidate_nodes}}\n\n"
        "JSON 字段规范：\n"
        "{\n"
        '  "subject": "数学",\n'
        '  "knowledge_code": "从候选知识点中选最匹配的 code，无匹配则空字符串",\n'
        '  "sub_topic": "简短具体考点名称(≤20字)",\n'
        '  "stem_md": "规范化后的题干(Markdown+LaTeX)",\n'
        '  "analysis_md": "清晰的分步规范解析(Markdown+LaTeX)",\n'
        '  "summary_tip": "一句话避坑卡(≤50字，直击易错点)",\n'
        '  "error_type": "concept | calculation | reading | strategy 四选一",\n'
        '  "difficulty": 3\n'
        "}\n"
    ),
)
async def k12_extract_mistake() -> None:
    pass
