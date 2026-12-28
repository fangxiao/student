"""同步错题避坑卡与讲义到 agentplatform 个人知识库。"""

from datetime import UTC, datetime

from app.core.platform_client import platform_client
from app.models.tables import Mistake, StudentProfile


async def sync_mistake_to_personal_kb(
    token: str, profile: StudentProfile, mistake: Mistake, knowledge_name: str = ""
) -> bool:
    if not profile.personal_kb_id:
        return False
    title = f"避坑卡-{mistake.subject}-{mistake.sub_topic or knowledge_name or '错题'}"
    content = (
        f"# {title}\n\n"
        f"- 学科：{mistake.subject}\n"
        f"- 知识点：{knowledge_name or mistake.sub_topic or '通用'}\n"
        f"- 错因类型：{mistake.error_type}\n"
        f"- 避坑提醒：{mistake.summary_tip}\n\n"
        f"## 原题\n{mistake.stem_md}\n\n"
        f"## 规范解析\n{mistake.analysis_md}\n"
    )
    try:
        resp = await platform_client.request(
            "POST",
            f"/api/kb/kbs/{profile.personal_kb_id}/documents/from-text",
            token=token,
            json_body={"title": title[:120], "content": content},
        )
        if resp.status_code in (200, 201):
            mistake.kb_synced_at = datetime.now(UTC)
            return True
    except Exception:  # noqa: BLE001  知识库同步失败不阻断错题入库
        return False
    return False
