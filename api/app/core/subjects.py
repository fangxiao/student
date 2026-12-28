"""全学科能力注册表与分科教学策略配置（驱动前端工具入口、讲题路由与计划任务类型）。"""

from dataclasses import dataclass, field


@dataclass(frozen=True)
class SubjectToolSpec:
    id: str
    label: str
    icon: str
    href: str
    description: str
    available: bool = True


@dataclass(frozen=True)
class SubjectCapability:
    subject: str
    paradigm: str  # stem | language | humanities | knowledge
    snap_strategy: str
    tools: list[SubjectToolSpec] = field(default_factory=list)
    sub_error_tags: dict[str, str] = field(default_factory=dict)


TOOL_CATALOG: dict[str, SubjectToolSpec] = {
    "snap": SubjectToolSpec(
        id="snap",
        label="拍题讲题",
        icon="📷",
        href="/snap",
        description="启发式分步讲解",
    ),
    "mistakes": SubjectToolSpec(
        id="mistakes",
        label="错题复盘",
        icon="📒",
        href="/mistakes",
        description="错题本与艾宾浩斯复习",
    ),
    "variant_drill": SubjectToolSpec(
        id="variant_drill",
        label="举一反三",
        icon="🎯",
        href="/practice",
        description="变式刷题与草稿批改",
    ),
    "vocab": SubjectToolSpec(
        id="vocab",
        label="背单词",
        icon="🔤",
        href="/practice/vocab",
        description="认词、拼写、听音选义三模式 + 艾宾浩斯记忆",
    ),
    "shadowing": SubjectToolSpec(
        id="shadowing",
        label="跟读评测",
        icon="🎙️",
        href="/practice/shadowing",
        description="示范朗读与 AI 多模态听音跟读纠音",
        available=True,
    ),
    "recite": SubjectToolSpec(
        id="recite",
        label="古诗文默写",
        icon="📜",
        href="/practice/recite",
        description="智能挖空默写、易错字标红与艾宾浩斯记忆",
    ),
    "dictation": SubjectToolSpec(
        id="dictation",
        label="字词听写",
        icon="✍️",
        href="/practice/recite?mode=dictation",
        description="语音播报听写与逐字核对",
    ),
    "essay": SubjectToolSpec(
        id="essay",
        label="作文批改",
        icon="📝",
        href="/practice/essay",
        description="中英文拍照/打字作文分维度批改、升格与好词沉淀",
        available=True,
    ),
    "formula_cards": SubjectToolSpec(
        id="formula_cards",
        label="公式记忆卡",
        icon="📐",
        href="/practice/flashcards?card_type=formula",
        description="核心公式与二级结论速记",
    ),
    "flashcards": SubjectToolSpec(
        id="flashcards",
        label="知识点闪卡",
        icon="🃏",
        href="/practice/flashcards",
        description="核心概念与采分点闪卡复习",
    ),
}


from urllib.parse import quote


def _subject_href(subject: str, tab: str | None = None) -> str:
    base = f"/subjects/{quote(subject)}"
    return f"{base}?tab={tab}" if tab else base


def _tools_for_subject(subject: str, *ids: str) -> list[SubjectToolSpec]:
    out: list[SubjectToolSpec] = []
    for i in ids:
        spec = TOOL_CATALOG.get(i)
        if not spec:
            continue
        if i == "snap":
            href = f"/snap?subject={quote(subject)}"
        elif i == "mistakes":
            href = _subject_href(subject, "mistakes")
        elif i == "variant_drill":
            href = _subject_href(subject, "drill")
        elif i == "vocab":
            href = _subject_href(subject, "vocab")
        elif i == "shadowing":
            href = _subject_href(subject, "shadowing")
        elif i == "recite":
            href = _subject_href(subject, "recite")
        elif i == "dictation":
            href = _subject_href(subject, "dictation")
        elif i == "essay":
            href = _subject_href(subject, "essay")
        elif i == "formula_cards":
            href = _subject_href(subject, "formulas")
        elif i == "flashcards":
            href = _subject_href(subject, "flashcards")
        else:
            href = spec.href
        out.append(
            SubjectToolSpec(
                id=spec.id,
                label=spec.label,
                icon=spec.icon,
                href=href,
                description=spec.description,
                available=spec.available,
            )
        )
    return out


SUBJECT_CAPABILITIES: dict[str, SubjectCapability] = {
    "数学": SubjectCapability(
        subject="数学",
        paradigm="stem",
        snap_strategy="stem_socratic",
        tools=_tools_for_subject("数学", "variant_drill", "mistakes", "formula_cards", "snap"),
        sub_error_tags={
            "sign_error": "符号出错",
            "formula_misuse": "公式套错",
            "missing_case": "分类讨论漏解",
            "aux_line": "辅助线/图形思路卡壳",
            "calculation": "计算粗心",
        },
    ),
    "物理": SubjectCapability(
        subject="物理",
        paradigm="stem",
        snap_strategy="stem_socratic",
        tools=_tools_for_subject("物理", "variant_drill", "mistakes", "formula_cards", "snap"),
        sub_error_tags={
            "force_analysis": "受力/电路分析漏项",
            "unit_conversion": "单位换算失误",
            "formula_misuse": "规律适用条件混淆",
            "model_mismatch": "物理模型识别偏差",
        },
    ),
    "化学": SubjectCapability(
        subject="化学",
        paradigm="stem",
        snap_strategy="stem_socratic",
        tools=_tools_for_subject("化学", "variant_drill", "mistakes", "formula_cards", "snap"),
        sub_error_tags={
            "equation_balance": "方程式配平/条件遗漏",
            "ion_reaction": "离子/守恒关系出错",
            "experiment_detail": "实验现象或操作细节遗漏",
        },
    ),
    "英语": SubjectCapability(
        subject="英语",
        paradigm="language",
        snap_strategy="english_reading_grammar",
        tools=_tools_for_subject("英语", "vocab", "shadowing", "essay", "mistakes"),
        sub_error_tags={
            "vocabulary": "生词/词义辨析不清",
            "grammar": "语法结构/从句混淆",
            "tense": "时态语态错误",
            "collocation": "固定搭配遗忘",
            "spelling": "拼写/词形变化错误",
            "comprehension": "长难句理解偏差",
        },
    ),
    "语文": SubjectCapability(
        subject="语文",
        paradigm="humanities",
        snap_strategy="chinese_reading_classical",
        tools=_tools_for_subject("语文", "recite", "dictation", "essay", "mistakes"),
        sub_error_tags={
            "misread_intent": "审题/主旨理解偏差",
            "missing_point": "阅读答题漏采分点",
            "typo": "默写错别字",
            "classical_word": "文言实词/虚词义项混淆",
            "rhetoric": "修辞/表现手法辨析不清",
        },
    ),
    "历史": SubjectCapability(
        subject="历史",
        paradigm="knowledge",
        snap_strategy="social_science_rubric",
        tools=_tools_for_subject("历史", "flashcards", "variant_drill", "mistakes"),
        sub_error_tags={
            "timeline_mix": "时间轴/朝代混淆",
            "cause_effect": "因果/影响分析不全",
            "material_misread": "史料信息提取偏差",
            "missing_keyword": "大题漏核心关键词",
        },
    ),
    "地理": SubjectCapability(
        subject="地理",
        paradigm="knowledge",
        snap_strategy="social_science_rubric",
        tools=_tools_for_subject("地理", "flashcards", "variant_drill", "mistakes"),
        sub_error_tags={
            "map_reading": "读图/等值线判读失误",
            "region_feature": "区域特征记忆混淆",
            "missing_keyword": "综合题漏采分维度",
        },
    ),
    "政治": SubjectCapability(
        subject="政治",
        paradigm="knowledge",
        snap_strategy="social_science_rubric",
        tools=_tools_for_subject("政治", "flashcards", "variant_drill", "mistakes"),
        sub_error_tags={
            "concept_mix": "核心原理/主体混淆",
            "material_link": "未结合材料作答",
            "missing_keyword": "漏标准术语采分点",
        },
    ),
    "生物": SubjectCapability(
        subject="生物",
        paradigm="knowledge",
        snap_strategy="social_science_rubric",
        tools=_tools_for_subject("生物", "flashcards", "variant_drill", "mistakes"),
        sub_error_tags={
            "process_mix": "生理过程/阶段混淆",
            "genetics_calc": "遗传概率推导失误",
            "experiment_var": "对照实验变量控制不清",
        },
    ),
}

DEFAULT_CAPABILITY = SubjectCapability(
    subject="综合",
    paradigm="stem",
    snap_strategy="stem_socratic",
    tools=_tools_for_subject("综合", "variant_drill", "mistakes", "flashcards", "snap"),
    sub_error_tags={},
)


def get_subject_capability(subject: str) -> SubjectCapability:
    return SUBJECT_CAPABILITIES.get(subject, DEFAULT_CAPABILITY)


def serialize_subject_capability(cap: SubjectCapability) -> dict:
    return {
        "subject": cap.subject,
        "paradigm": cap.paradigm,
        "snap_strategy": cap.snap_strategy,
        "sub_error_tags": cap.sub_error_tags,
        "tools": [
            {
                "id": t.id,
                "label": t.label,
                "icon": t.icon,
                "href": t.href,
                "description": t.description,
                "available": t.available,
            }
            for t in cap.tools
        ],
    }


def list_capabilities_for_subjects(subjects: list[str]) -> list[dict]:
    seen: set[str] = set()
    out: list[dict] = []
    for subj in subjects:
        if subj in seen:
            continue
        seen.add(subj)
        out.append(serialize_subject_capability(get_subject_capability(subj)))
    return out


STAGE_CN_MAP = {"primary": "小学", "middle": "初中", "high": "高中"}

# 全国 100% 统一使用部编/统编教材的学科（无论地区，均锁定统编版）
UNIFIED_TONGBIAN_SUBJECTS = {"语文", "历史", "政治", "道德与法治", "思想政治"}


def normalize_subject_editions(
    editions: dict[str, str] | None,
    subjects: list[str] | None = None,
    fallback_version: str = "人教版",
) -> dict[str, str]:
    """规范化分学科教材版本字典：三科强制锁定「统编版」，其余学科保留用户覆盖或回退默认版本。"""
    cleaned: dict[str, str] = {}
    if isinstance(editions, dict):
        for k, v in editions.items():
            subj = str(k).strip()
            ver = str(v).strip()
            if not subj:
                continue
            if subj in UNIFIED_TONGBIAN_SUBJECTS:
                cleaned[subj] = "统编版"
            elif ver:
                cleaned[subj] = ver[:64]
    for subj in subjects or []:
        if subj in UNIFIED_TONGBIAN_SUBJECTS:
            cleaned[subj] = "统编版"
        elif subj not in cleaned and fallback_version:
            cleaned[subj] = fallback_version
    return cleaned


def get_subject_edition(profile, subject: str) -> str:
    """按当前学科精准解析学生教材版本（三科永锁统编版，其余优先取分科覆盖，最后回退全局版本）。"""
    if subject in UNIFIED_TONGBIAN_SUBJECTS:
        return "统编版"
    editions = getattr(profile, "subject_editions_json", None) or {}
    if isinstance(editions, dict):
        custom = str(editions.get(subject) or "").strip()
        if custom:
            return custom
    return str(getattr(profile, "textbook_version", None) or "人教版")


def format_student_grade_label(
    stage: str, grade: int, region: str = "", school_system: str = "6-3"
) -> str:
    """准确格式化学生学段与年级（兼容上海/山东等五四制初中预备班/6年级）。"""
    prefix = f"{region}·" if region and region != "全国通用" else ""
    is_five_four = school_system == "5-4" or "上海" in region
    if stage == "middle" and grade == 6:
        label = "初中预备班（6年级）" if "上海" in region else "初中六年级（五四制）"
        return f"{prefix}{label}"
    sys_tag = "（五四制）" if is_five_four and stage in ("primary", "middle") and "上海" not in region else ""
    return f"{prefix}{STAGE_CN_MAP.get(stage, '')}{grade}年级{sys_tag}"
