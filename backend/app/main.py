from __future__ import annotations

import logging
import os
import signal
import sys
import threading
import time
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .ai_provider import AiProviderManager
from .config import BACKEND_VERSION, MIN_EXTENSION_VERSION, Settings, get_settings
from .database import ExecutionDatabase
from .models import (
    AgentNextActionRequest,
    AgentNextActionResponse,
    AiProviderConfigRequest,
    AiProviderTestResponse,
    InstructionParseRequest,
    InstructionParseResponse,
    OcrExtractRequest,
    OcrExtractResponse,
    SessionActionRequest,
    SessionStartRequest,
    SessionStatusResponse,
    TaskPlanRequest,
    TaskPlanResponse,
    TaskVerifyRequest,
    TaskVerifyResponse,
    VisionAnalyzeRequest,
    VisionAnalyzeResponse,
)
from .ocr import LocalOcrEngine
from .parser import InstructionParserAndPlanner
from .security import is_origin_allowed, redact_text, verify_bearer_token
from .session_manager import SessionManager
from .vision import ComputerVisionEngine, crop_base64_image, decode_base64_image

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("labpilot.backend")


def create_app(custom_settings: Settings | None = None) -> FastAPI:
    settings = custom_settings or get_settings()
    settings.ensure_host_is_loopback()
    auth_token = settings.ensure_runtime_token()

    app = FastAPI(
        title="LabPilot Local Vision & Automation Backend",
        version=BACKEND_VERSION,
        docs_url="/docs",
        redoc_url=None,
    )

    app.state.settings = settings
    app.state.auth_token = auth_token
    app.state.started_at = time.time()

    db = ExecutionDatabase(settings.db_path)
    ocr_engine = LocalOcrEngine()
    vision_engine = ComputerVisionEngine(ocr_engine)
    parser_planner = InstructionParserAndPlanner(vision_engine)
    ai_manager = AiProviderManager(settings)
    session_manager = SessionManager(db)

    app.state.db = db
    app.state.ocr = ocr_engine
    app.state.vision = vision_engine
    app.state.parser = parser_planner
    app.state.ai = ai_manager
    app.state.sessions = session_manager

    # Strictly restrict CORS to local loopback and Chrome extensions
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^(chrome-extension://[a-p]{32}|http://(127\.0\.0\.1|localhost)(:\d+)?)$",
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-LabPilot-Token", "X-LabPilot-Extension-Version"],
    )

    @app.middleware("http")
    async def origin_guard(request: Request, call_next: Any) -> Any:
        origin = request.headers.get("origin")
        if origin and not is_origin_allowed(origin):
            return JSONResponse(
                status_code=status.HTTP_403_FORBIDDEN,
                content={"error": "Origin not allowed", "origin": origin},
            )
        return await call_next(request)

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        safe_msg = redact_text(str(exc))
        logger.error("Unhandled error on %s: %s", request.url.path, safe_msg)
        return JSONResponse(
            status_code=500,
            content={"error": "internal_server_error", "detail": safe_msg},
        )

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "service": "labpilot-backend",
            "version": BACKEND_VERSION,
            "min_extension_version": MIN_EXTENSION_VERSION,
            "host": settings.host,
            "port": settings.port,
            "uptime_seconds": round(time.time() - app.state.started_at, 2),
            "ocr_available": ocr_engine.available,
            "ocr_engine": ocr_engine.engine_name,
            "opencv_available": True,
            "auth_required": True,
        }

    @app.get("/capabilities", dependencies=[Depends(verify_bearer_token)])
    async def capabilities() -> dict[str, Any]:
        return {
            "version": BACKEND_VERSION,
            "min_extension_version": MIN_EXTENSION_VERSION,
            "endpoints": [
                "/health",
                "/capabilities",
                "/session/start",
                "/session/pause",
                "/session/resume",
                "/session/stop",
                "/session/status",
                "/vision/analyze",
                "/ocr/extract",
                "/instructions/parse",
                "/tasks/plan",
                "/tasks/verify",
                "/ai/configure",
                "/ai/test-connection",
                "/agent/next-action",
                "/ws/status",
                "/shutdown",
            ],
            "ocr": {
                "available": ocr_engine.available,
                "engine": ocr_engine.engine_name,
                "error": ocr_engine.init_error,
            },
            "vision": {
                "opencv": True,
                "template_matching": True,
                "visual_diff": True,
                "layout_heuristics": True,
            },
            "ai_provider": ai_manager.get_public_status(),
        }

    @app.post("/session/start", response_model=SessionStatusResponse, dependencies=[Depends(verify_bearer_token)])
    async def session_start(req: SessionStartRequest) -> SessionStatusResponse:
        return await session_manager.start(req)

    @app.post("/session/pause", response_model=SessionStatusResponse, dependencies=[Depends(verify_bearer_token)])
    async def session_pause(req: SessionActionRequest | None = None) -> SessionStatusResponse:
        return await session_manager.pause(req.reason if req else None)

    @app.post("/session/resume", response_model=SessionStatusResponse, dependencies=[Depends(verify_bearer_token)])
    async def session_resume(req: SessionActionRequest | None = None) -> SessionStatusResponse:
        return await session_manager.resume(req.reason if req else None)

    @app.post("/session/stop", response_model=SessionStatusResponse, dependencies=[Depends(verify_bearer_token)])
    async def session_stop(req: SessionActionRequest | None = None) -> SessionStatusResponse:
        return await session_manager.stop(req.reason if req else None)

    @app.get("/session/status", response_model=SessionStatusResponse, dependencies=[Depends(verify_bearer_token)])
    async def session_status() -> SessionStatusResponse:
        return session_manager.get_status()

    @app.post("/ocr/extract", response_model=OcrExtractResponse, dependencies=[Depends(verify_bearer_token)])
    async def ocr_extract(req: OcrExtractRequest) -> OcrExtractResponse:
        try:
            img = decode_base64_image(req.image_base64)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid image data: {exc}") from exc
        h, w = img.shape[:2]
        items, full_text, elapsed_ms = ocr_engine.extract(
            img, region=req.region, redact_sensitive=req.redact_sensitive
        )
        return OcrExtractResponse(
            engine=ocr_engine.engine_name,
            items=items,
            full_text=full_text,
            image_width=w,
            image_height=h,
            elapsed_ms=elapsed_ms,
        )

    @app.post("/vision/analyze", response_model=VisionAnalyzeResponse, dependencies=[Depends(verify_bearer_token)])
    async def vision_analyze(req: VisionAnalyzeRequest) -> VisionAnalyzeResponse:
        try:
            result = vision_engine.analyze(
                image_base64=req.image_base64,
                previous_image_base64=req.previous_image_base64,
                target_query=req.target_query,
                template_base64=req.template_base64,
                expected_keywords=req.expected_keywords,
                os_hint=req.os_hint,
                run_ocr=req.run_ocr,
            )
            return result
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Vision analysis failed: {redact_text(str(exc))}") from exc

    @app.post("/instructions/parse", response_model=InstructionParseResponse, dependencies=[Depends(verify_bearer_token)])
    async def instructions_parse(req: InstructionParseRequest) -> InstructionParseResponse:
        parsed = parser_planner.parse(req)
        await session_manager.record_progress(
            "instructions_parsed",
            "ok",
            f"Page {req.page_number}/{req.total_pages}",
            parsed.summary,
            page_number=req.page_number,
        )
        return parsed

    @app.post("/tasks/plan", response_model=TaskPlanResponse, dependencies=[Depends(verify_bearer_token)])
    async def tasks_plan(req: TaskPlanRequest) -> TaskPlanResponse:
        plan_resp = parser_planner.plan(req)
        if req.use_ai_provider and ai_manager.provider != "local_deterministic":
            ai_prop = await ai_manager.propose_action(
                req.parsed.summary,
                "\n".join(s.original_instruction for s in req.parsed.steps),
                req.screenshot_base64,
            )
            if ai_prop is not None:
                plan_resp.next_proposal = ai_prop
                plan_resp.planner_source = ai_manager.provider
        return plan_resp

    @app.post("/tasks/verify", response_model=TaskVerifyResponse, dependencies=[Depends(verify_bearer_token)])
    async def tasks_verify(req: TaskVerifyRequest) -> TaskVerifyResponse:
        verdict = parser_planner.verify(req)
        await session_manager.record_progress(
            "task_verified",
            "verified" if verdict.verified else "failed",
            req.task.target_element,
            verdict.reason,
            increment_completed=verdict.verified,
            increment_failed=not verdict.verified,
        )
        return verdict

    @app.post("/ai/configure", dependencies=[Depends(verify_bearer_token)])
    async def ai_configure(req: AiProviderConfigRequest) -> dict[str, Any]:
        return ai_manager.configure(req)

    @app.post("/ai/test-connection", response_model=AiProviderTestResponse, dependencies=[Depends(verify_bearer_token)])
    async def ai_test_connection(req: AiProviderConfigRequest | None = None) -> AiProviderTestResponse:
        return await ai_manager.test_connection(req)

    @app.post("/agent/next-action", response_model=AgentNextActionResponse, dependencies=[Depends(verify_bearer_token)])
    async def agent_next_action(req: AgentNextActionRequest) -> AgentNextActionResponse:
        cropped_b64: str | None = None
        ocr_text = ""
        if req.screenshot_base64:
            try:
                max_w = 448 if ai_manager.provider == "local_vision_http" else 1280
                img_bgr, cropped_b64 = crop_base64_image(req.screenshot_base64, req.surface_crop, max_width=max_w)
                if ocr_engine.available:
                    _, ocr_text, _ = ocr_engine.extract(img_bgr, redact_sensitive=False)
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"Screenshot processing failed: {redact_text(str(exc))}") from exc

        try:
            decision = await ai_manager.decide_next_action(req, cropped_b64, ocr_text)
        except Exception as exc:
            err_msg = str(exc) or type(exc).__name__
            raise HTTPException(status_code=502, detail=f"{type(exc).__name__}: {redact_text(err_msg)}") from exc

        await session_manager.record_progress(
            "agent_decision",
            "ok",
            decision.target,
            f"{decision.action.value}: {decision.reasoning}",
            page_number=req.page_number,
        )
        return decision

    @app.post("/shutdown", dependencies=[Depends(verify_bearer_token)])
    async def shutdown_server() -> dict[str, Any]:
        """Clean authenticated shutdown endpoint invoked by stop-backend scripts."""
        def _stop() -> None:
            time.sleep(0.35)
            os.kill(os.getpid(), signal.SIGTERM)

        threading.Thread(target=_stop, daemon=True).start()
        return {"status": "shutting_down"}

    @app.websocket("/ws/status")
    async def ws_status(websocket: WebSocket) -> None:
        token = websocket.query_params.get("token")
        if token != app.state.auth_token:
            await websocket.close(code=4401)
            return
        await session_manager.register_ws(websocket)
        try:
            while True:
                msg = await websocket.receive_text()
                if msg.strip().lower() == "ping":
                    await websocket.send_json({"type": "pong", "status": session_manager.get_status().model_dump()})
        except WebSocketDisconnect:
            session_manager.unregister_ws(websocket)
        except Exception:
            session_manager.unregister_ws(websocket)

    return app


app = create_app()


def main() -> None:
    import uvicorn

    settings = get_settings()
    logger.info(
        "Starting LabPilot backend v%s on http://%s:%d (token stored in backend/.labpilot_token)",
        BACKEND_VERSION,
        settings.host,
        settings.port,
    )
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        reload=False,
        log_level=settings.log_level.lower(),
    )


if __name__ == "__main__":
    main()
