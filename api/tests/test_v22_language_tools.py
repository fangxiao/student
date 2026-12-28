"""V2.2 英语多模态跟读评测与中英文作文批改/升格/好词沉淀测试。"""

from collections.abc import AsyncGenerator

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.auth import CurrentUser, get_current_user
from app.core.config import settings
from app.core.db import get_session
from app.core.platform_client import platform_client
from app.main import app
from app.models import Base
from app.routers import audio as audio_router
from app.routers import essays as essays_router
from app.services.seed import seed_knowledge_nodes


@pytest.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
        await seed_knowledge_nodes(session)
        yield session
    await engine.dispose()


@pytest.fixture
def client(db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(settings, "db_migrate_on_startup", False)
    monkeypatch.setattr(settings, "db_seed_on_startup", False)

    async def _override_session() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    async def _override_user() -> CurrentUser:
        return CurrentUser(
            user_id="plat-v22-user",
            email="v22@example.com",
            role="user",
            access_token="mock-token",
        )

    async def _mock_create_kb(_token: str, _name: str) -> str:
        return "kb-v22-001"

    async def _mock_platform_req(_method: str, _path: str, **_kwargs) -> httpx.Response:
        return httpx.Response(201, json={"id": "doc-essay-001"})

    monkeypatch.setattr(platform_client, "create_personal_kb", _mock_create_kb)
    monkeypatch.setattr(platform_client, "request", _mock_platform_req)
    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_current_user] = _override_user

    with TestClient(app) as tc:
        tc.post(
            "/api/profile",
            json={
                "nickname": "思远",
                "stage": "middle",
                "grade": 8,
                "region": "全国通用",
                "textbook_version": "人教版",
                "subjects": ["英语", "语文", "数学"],
            },
        )
        yield tc

    app.dependency_overrides.clear()


def test_v22_tools_enabled_in_capabilities(client: TestClient) -> None:
    caps = client.get("/api/subjects/capabilities").json()
    en_cap = next(c for c in caps if c["subject"] == "英语")
    zh_cap = next(c for c in caps if c["subject"] == "语文")
    shadowing = next(t for t in en_cap["tools"] if t["id"] == "shadowing")
    essay = next(t for t in zh_cap["tools"] if t["id"] == "essay")
    assert shadowing["available"] is True
    assert shadowing["href"] == "/subjects/%E8%8B%B1%E8%AF%AD?tab=shadowing"
    assert essay["available"] is True
    assert essay["href"] == "/subjects/%E8%AF%AD%E6%96%87?tab=essay"


def test_shadowing_multimodal_evaluation_and_card_advance(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    samples = client.get("/api/audio/samples", params={"subject": "英语"}).json()
    assert len(samples) >= 3

    card = client.post(
        "/api/cards",
        json={
            "subject": "英语",
            "card_type": "vocab",
            "front_md": "environment",
            "back_md": "n. 环境",
            "payload": {"word": "environment"},
        },
    ).json()

    captured_audios: list[list[str]] = []

    async def _mock_audio_eval(_token: str, **kwargs):
        captured_audios.append(list(kwargs.get("audios") or []))
        return (
            {
                "transcript": "We should protect the environment.",
                "overall_score": 88,
                "word_scores": [
                    {"word": "We", "status": "good", "score": 95},
                    {"word": "should", "status": "good", "score": 92},
                    {"word": "protect", "status": "good", "score": 90},
                    {"word": "the", "status": "good", "score": 90},
                    {"word": "environment", "status": "warn", "score": 76},
                ],
                "feedback_md": "整体流畅，注意 environment 重音在第二音节。",
            },
            "{}",
        )

    monkeypatch.setattr(audio_router, "run_structured_ai_task", _mock_audio_eval)

    resp = client.post(
        "/api/audio/shadowing/evaluate",
        json={
            "subject": "英语",
            "mode": "shadowing",
            "reference_text": "We should protect the environment.",
            "audio_file_id": "/api/files/raw?path=audio/test.webm",
            "memory_card_id": card["id"],
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["overall_score"] == 88
    assert len(data["word_scores"]) == 5
    assert captured_audios == [["/api/files/raw?path=audio/test.webm"]]

    # 关联记忆卡应因跟读 >= 75 分推进到第 1 阶
    cards = client.get("/api/cards", params={"subject": "英语"}).json()
    updated = next(c for c in cards if c["id"] == card["id"])
    assert updated["review_stage"] == 1

    # 历史列表可查
    attempts = client.get("/api/audio/attempts", params={"subject": "英语"}).json()
    assert len(attempts) == 1


def test_essay_grading_and_collect_cards(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def _mock_essay_ai(_token: str, **_kwargs):
        return (
            {
                "score": 17,
                "rubric_scores": {"要点完整": 5, "语法准确": 4, "词汇丰富": 4, "行文连贯": 4},
                "annotations": [
                    {
                        "quote": "I very like reading.",
                        "type": "grammar",
                        "comment": "副词 very 不能直接修饰动词 like。",
                        "suggestion": "I enjoy reading very much.",
                    }
                ],
                "polished_md": "I enjoy reading very much because it broadens my horizons.",
                "extracted_cards": [
                    {
                        "front_md": "broaden one's horizons",
                        "back_md": "开阔眼界",
                        "card_type": "vocab",
                    }
                ],
            },
            "{}",
        )

    monkeypatch.setattr(essays_router, "run_structured_ai_task", _mock_essay_ai)

    grade_resp = client.post(
        "/api/essays/grade",
        json={
            "subject": "英语",
            "title": "My Hobby",
            "prompt_text": "介绍你的爱好",
            "content_text": "I very like reading books every day.",
        },
    )
    assert grade_resp.status_code == 201
    essay = grade_resp.json()
    assert essay["score"] == 17
    assert essay["max_score"] == 20
    assert essay["kb_synced"] is True
    assert len(essay["annotations"]) == 1
    assert len(essay["extracted_cards"]) == 1

    # 一键收录好词到记忆卡库（二次点击幂等去重）
    c1 = client.post(f"/api/essays/{essay['id']}/collect-cards")
    assert c1.status_code == 201
    assert c1.json() == {"imported_count": 1, "skipped_count": 0}

    c2 = client.post(f"/api/essays/{essay['id']}/collect-cards")
    assert c2.status_code == 201
    assert c2.json() == {"imported_count": 0, "skipped_count": 1}

    # 删除档案
    assert client.delete(f"/api/essays/{essay['id']}").status_code == 204
