"""幂等补种全国小初高新课标一/二级知识点树。"""

import json
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.tables import KnowledgeNode

SEED_FILE = Path(__file__).resolve().parents[2] / "seeds" / "knowledge_nodes.json"


async def seed_knowledge_nodes(session: AsyncSession) -> int:
    if not SEED_FILE.exists():
        return 0
    raw = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    existing_codes = set((await session.execute(select(KnowledgeNode.code))).scalars().all())
    inserted = 0

    for idx, parent in enumerate(raw):
        p_code = parent["code"]
        if p_code in existing_codes:
            p_node = (
                await session.execute(select(KnowledgeNode).where(KnowledgeNode.code == p_code))
            ).scalar_one()
        else:
            p_node = KnowledgeNode(
                stage=parent["stage"],
                subject=parent["subject"],
                code=p_code,
                name=parent["name"],
                level=1,
                sort_order=idx,
            )
            session.add(p_node)
            await session.flush()
            existing_codes.add(p_code)
            inserted += 1

        for c_idx, child in enumerate(parent.get("children", [])):
            c_code = child["code"]
            if c_code in existing_codes:
                continue
            session.add(
                KnowledgeNode(
                    stage=parent["stage"],
                    subject=parent["subject"],
                    parent_id=p_node.id,
                    code=c_code,
                    name=child["name"],
                    level=2,
                    sort_order=c_idx,
                )
            )
            existing_codes.add(c_code)
            inserted += 1

    if inserted:
        await session.commit()
    return inserted
