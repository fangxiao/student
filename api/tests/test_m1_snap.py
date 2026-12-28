"""M1 拍题上传与启发式流式讲题测试。"""

from collections.abc import AsyncGenerator, AsyncIterator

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
from app.models.tables import StudentProfile


@pytest.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
        session.add(
            StudentProfile(
                platform_user_id="plat-user-m1",
                nickname="小明",
                stage="middle",
                grade=8,
                region="全国通用",
                textbook_version="人教版",
                subjects_json=["数学", "物理"],
                personal_kb_id="kb-m1-001",
            )
        )
        await session.commit()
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
            user_id="plat-user-m1",
            email="m1@example.com",
            role="user",
            access_token="mock-m1-token",
        )

    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_current_user] = _override_user

    with TestClient(app) as tc:
        yield tc

    app.dependency_overrides.clear()


def test_snap_upload_and_session_and_sse_explain(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    captured: dict = {}

    async def _mock_upload(_token: str, *, filename: str, content: bytes, content_type: str):
        captured["upload_size"] = len(content)
        return httpx.Response(200, json={"url": "/api/files/raw?p=snap.jpg&sig=ok", "size": len(content)})

    async def _mock_resolve(_token: str, plugin_name: str) -> str | None:
        assert plugin_name == "k12-tutor"
        return "plugin-k12-tutor-id"

    async def _mock_create_session(_token: str, *, plugin_id: str | None, mounted_kb_ids: list[str]):
        captured["plugin_id"] = plugin_id
        captured["mounted_kb_ids"] = mounted_kb_ids
        return httpx.Response(201, json={"id": "sess-m1-001"})

    async def _mock_stream(
        _token: str,
        *,
        session_id: str,
        content: str,
        images: list[str] | None = None,
        docs=None,
        audios: list[str] | None = None,
    ) -> AsyncIterator[bytes]:
        captured["stream_sid"] = session_id
        captured["stream_content"] = content
        captured["stream_images"] = images
        yield b'event: status\ndata: {"text":"thinking"}\n\n'
        yield b'event: delta\ndata: {"text":"$\\\\angle B = 36^\\\\circ$"}\n\n'
        yield b"event: done\ndata: {}\n\n"

    monkeypatch.setattr(platform_client, "upload_file", _mock_upload)
    monkeypatch.setattr(platform_client, "resolve_plugin_id", _mock_resolve)
    monkeypatch.setattr(platform_client, "create_chat_session", _mock_create_session)
    monkeypatch.setattr(platform_client, "stream_chat_message", _mock_stream)

    # 1. 上传图片
    up = client.post(
        "/api/files/upload",
        files={"file": ("q1.jpg", b"fake-jpeg-bytes", "image/jpeg")},
    )
    assert up.status_code == 200
    img_url = up.json()["url"]
    assert img_url.startswith("/api/files/raw")

    # 2. 创建讲题会话（自动挂载个人知识库 + k12-tutor）
    sess = client.post("/api/snap/sessions", json={"subject": "数学"})
    assert sess.status_code == 201
    assert sess.json() == {"session_id": "sess-m1-001", "plugin_attached": True}
    assert captured["mounted_kb_ids"] == ["kb-m1-001"]

    # 3. 发起启发式流式讲题（验证扣减额度 + 流式返回）
    sse_resp = client.post(
        "/api/snap/sessions/sess-m1-001/explain",
        json={
            "subject": "数学",
            "mode": "hint_first",
            "prompt": "AB=AC, ∠C=36°",
            "images": [img_url],
        },
    )
    assert sse_resp.status_code == 200
    assert "event: delta" in sse_resp.text
    assert "启发式引导模式" in captured["stream_content"]
    assert "初中8年级" in captured["stream_content"]
    assert captured["stream_images"] == [img_url]

    # 4. 验证额度已扣减 1 次
    quota = client.get("/api/profile/quota").json()
    assert quota["daily_ai_used"] == 1
