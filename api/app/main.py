"""Student Workbench 教育业务后端入口（FastAPI）。"""

import asyncio
import logging
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import SessionLocal, engine, get_session
from app.core.platform_client import current_end_user_id, current_request_id
from app.models import Base
from app.routers import (
    audio,
    auth,
    cards,
    dashboard,
    essays,
    exams,
    files,
    mistakes,
    plans,
    points,
    practice,
    profile,
    snap,
)
from app.services.observability import build_ops_summary, runtime_metrics
from app.services.quota import (
    current_points_balance,
    current_points_charge_ctx,
    current_points_charged,
    refund_current_points_if_charged,
)
from app.services.seed import seed_knowledge_nodes

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if settings.db_migrate_on_startup:
        if settings.database_url.startswith("sqlite"):
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
            logger.info("SQLite 表结构已自动初始化")
        else:
            root = Path(__file__).resolve().parent.parent
            alembic_cfg = AlembicConfig(str(root / "alembic.ini"))
            alembic_cfg.set_main_option("script_location", str(root / "migrations"))
            await asyncio.to_thread(alembic_command.upgrade, alembic_cfg, "head")
            logger.info("student_db alembic upgrade head 完成")

    if settings.db_seed_on_startup:
        async with SessionLocal() as session:
            inserted = await seed_knowledge_nodes(session)
            if inserted:
                logger.info("已补种 %d 条新课标标准知识点", inserted)
    yield


app = FastAPI(title="Student Workbench API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-Id", "X-Points-Charged", "X-Points-Balance"],
)


@app.middleware("http")
async def observability_middleware(request: Request, call_next):
    req_id = (request.headers.get("X-Request-Id") or "").strip() or f"stu-{uuid.uuid4().hex[:12]}"
    ctx_token = current_request_id.set(req_id)
    user_ctx_token = current_end_user_id.set("")
    pts_tok = current_points_charged.set(0)
    bal_tok = current_points_balance.set(None)
    charge_ctx_tok = current_points_charge_ctx.set(None)
    t0 = time.monotonic()
    try:
        response = await call_next(request)
    except Exception as exc:
        await refund_current_points_if_charged(reason=type(exc).__name__)
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        runtime_metrics.record_http(
            method=request.method,
            path=request.url.path,
            status=500,
            latency_ms=elapsed_ms,
            detail=f"[{req_id}] {type(exc).__name__}: {exc}",
        )
        logger.exception(
            "Unhandled API error [%s]: %s %s (%dms)",
            req_id,
            request.method,
            request.url.path,
            elapsed_ms,
        )
        raise
    else:
        if response.status_code >= 500:
            await refund_current_points_if_charged(reason=f"http_{response.status_code}")
        else:
            charged = current_points_charged.get()
            bal = current_points_balance.get()
            if charged > 0:
                response.headers["X-Points-Charged"] = str(charged)
                if bal is not None:
                    response.headers["X-Points-Balance"] = str(bal)
    finally:
        current_request_id.reset(ctx_token)
        current_end_user_id.reset(user_ctx_token)
        current_points_charged.reset(pts_tok)
        current_points_balance.reset(bal_tok)
        current_points_charge_ctx.reset(charge_ctx_tok)

    response.headers["X-Request-Id"] = req_id
    elapsed_ms = int((time.monotonic() - t0) * 1000)
    path = request.url.path
    if path.startswith("/api/") and path != "/api/health":
        runtime_metrics.record_http(
            method=request.method,
            path=path,
            status=response.status_code,
            latency_ms=elapsed_ms,
            detail=f"req_id={req_id}" if response.status_code >= 400 else "",
        )
        if response.status_code >= 500 or elapsed_ms >= 3000:
            logger.warning(
                "API [%s] %s %s -> %d (%dms)",
                req_id,
                request.method,
                path,
                response.status_code,
                elapsed_ms,
            )
    return response


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": settings.app_name}


@app.get("/api/ops/summary")
async def ops_summary(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict:
    """内部运维监控摘要（仅限本机 127.0.0.1 / 容器内网探测访问，不对外网暴露）。"""
    client_host = request.client.host if request.client else ""
    if client_host not in ("127.0.0.1", "::1", "testclient", "localhost") and not client_host.startswith("172."):
        raise HTTPException(
            status_code=403,
            detail={"code": "forbidden", "message": "监控接口仅允许本机/内网访问"},
        )
    return await build_ops_summary(session)


app.include_router(auth.router, prefix="/api")
app.include_router(profile.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")
app.include_router(files.router, prefix="/api")
app.include_router(snap.router, prefix="/api")
app.include_router(mistakes.router, prefix="/api")
app.include_router(cards.router, prefix="/api")
app.include_router(audio.router, prefix="/api")
app.include_router(essays.router, prefix="/api")
app.include_router(exams.router, prefix="/api")
app.include_router(practice.router, prefix="/api")
app.include_router(plans.router, prefix="/api")
app.include_router(points.router, prefix="/api")


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    if isinstance(exc.detail, dict):
        code = exc.detail.get("code", "http_error")
        message = exc.detail.get("message", str(exc.detail))
    else:
        code = "http_error"
        message = str(exc.detail)
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": code, "message": message}},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "validation_error",
                "message": "请求参数不合法",
                "details": exc.errors(),
            }
        },
    )
