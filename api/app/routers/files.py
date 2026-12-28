"""文件上传与签名图片透明代理路由（复用 agentplatform /api/files/*）。"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, UploadFile

from app.core.auth import CurrentUser, get_current_user
from app.core.platform_client import platform_client

router = APIRouter(prefix="/files", tags=["files"])


@router.post("/upload")
async def upload_file(
    file: UploadFile,
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> dict:
    raw = await file.read()
    content_type = (file.content_type or "application/octet-stream").lower()
    is_audio = content_type.startswith("audio/") or content_type.startswith("video/webm")
    max_bytes = 10 * 1024 * 1024 if is_audio else 5 * 1024 * 1024
    if len(raw) > max_bytes:
        limit_label = "10MB" if is_audio else "5MB"
        raise HTTPException(
            status_code=422,
            detail={"code": "file_too_large", "message": f"单个文件不能超过 {limit_label}"},
        )
    upstream = await platform_client.upload_file(
        user.access_token,
        filename=file.filename or ("recording.webm" if is_audio else "snap.jpg"),
        content=raw,
        content_type=file.content_type or ("audio/webm" if is_audio else "image/jpeg"),
    )
    if upstream.status_code >= 400:
        raise HTTPException(
            status_code=upstream.status_code,
            detail={"code": "upload_failed", "message": "文件上传失败，请稍后重试"},
        )
    return upstream.json()


@router.get("/raw")
async def proxy_raw_file(request: Request) -> Response:
    upstream = await platform_client.fetch_binary("/api/files/raw", request.url.query)
    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type", "application/octet-stream"),
    )


@router.get("/img")
async def proxy_img_file(request: Request) -> Response:
    upstream = await platform_client.fetch_binary("/api/files/img", request.url.query)
    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type", "application/octet-stream"),
    )
