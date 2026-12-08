from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timezone
from typing import Any
from fastapi import WebSocket

from .database import ExecutionDatabase
from .models import (
    AutomationMode,
    ExecutionState,
    SessionStartRequest,
    SessionStatusResponse,
)


class SessionManager:
    """Tracks real backend automation sessions, persists checkpoints, and broadcasts WS status."""

    def __init__(self, db: ExecutionDatabase) -> None:
        self.db = db
        self._session: dict[str, Any] | None = None
        self._sockets: set[WebSocket] = set()

    async def register_ws(self, ws: WebSocket) -> None:
        await ws.accept()
        self._sockets.add(ws)
        await ws.send_json(self.get_status().model_dump())

    def unregister_ws(self, ws: WebSocket) -> None:
        self._sockets.discard(ws)

    async def _broadcast(self) -> None:
        if not self._sockets:
            return
        payload = self.get_status().model_dump()
        stale: list[WebSocket] = []
        for ws in list(self._sockets):
            try:
                await ws.send_json(payload)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self._sockets.discard(ws)

    async def start(self, req: SessionStartRequest) -> SessionStatusResponse:
        now = datetime.now(timezone.utc).isoformat()
        sid = f"sess_{uuid.uuid4().hex[:12]}"
        self._session = {
            "session_id": sid,
            "lab_title": req.lab_title,
            "mode": req.mode.value,
            "state": ExecutionState.ANALYZING.value,
            "current_page": req.current_page,
            "total_pages": req.total_pages,
            "active_vm": req.active_vm,
            "started_at": now,
            "updated_at": now,
            "completed_tasks": 0,
            "failed_tasks": 0,
        }
        self.db.upsert_session(self._session)
        self.db.log_event(sid, "session_start", "ok", req.lab_title, f"Mode={req.mode.value}, Page={req.current_page}/{req.total_pages}")
        await self._broadcast()
        return self.get_status()

    async def pause(self, reason: str | None = None) -> SessionStatusResponse:
        if not self._session:
            return self.get_status()
        self._session["state"] = ExecutionState.PAUSED.value
        self._session["updated_at"] = datetime.now(timezone.utc).isoformat()
        self.db.upsert_session(self._session)
        self.db.log_event(self._session["session_id"], "session_pause", "ok", "", reason or "Paused by user")
        await self._broadcast()
        return self.get_status()

    async def resume(self, reason: str | None = None) -> SessionStatusResponse:
        if not self._session:
            return self.get_status()
        self._session["state"] = ExecutionState.ANALYZING.value
        self._session["updated_at"] = datetime.now(timezone.utc).isoformat()
        self.db.upsert_session(self._session)
        self.db.log_event(self._session["session_id"], "session_resume", "ok", "", reason or "Resumed by user")
        await self._broadcast()
        return self.get_status()

    async def stop(self, reason: str | None = None) -> SessionStatusResponse:
        if not self._session:
            return self.get_status()
        self._session["state"] = ExecutionState.STOPPED.value
        self._session["updated_at"] = datetime.now(timezone.utc).isoformat()
        self.db.upsert_session(self._session)
        self.db.log_event(self._session["session_id"], "session_stop", "ok", "", reason or "Stopped")
        await self._broadcast()
        return self.get_status()

    async def record_progress(
        self,
        event_type: str,
        status: str,
        target: str = "",
        detail: str = "",
        page_number: int | None = None,
        increment_completed: bool = False,
        increment_failed: bool = False,
    ) -> None:
        if not self._session:
            return
        if page_number is not None:
            self._session["current_page"] = page_number
        if increment_completed:
            self._session["completed_tasks"] += 1
        if increment_failed:
            self._session["failed_tasks"] += 1
        self._session["updated_at"] = datetime.now(timezone.utc).isoformat()
        self.db.upsert_session(self._session)
        self.db.log_event(self._session["session_id"], event_type, status, target, detail)
        await self._broadcast()

    def get_status(self) -> SessionStatusResponse:
        if not self._session:
            return SessionStatusResponse(active=False, state=ExecutionState.IDLE)
        sid = self._session["session_id"]
        state = ExecutionState(self._session["state"])
        is_active = state not in (ExecutionState.IDLE, ExecutionState.STOPPED, ExecutionState.COMPLETED, ExecutionState.FAILED)
        return SessionStatusResponse(
            active=is_active,
            session_id=sid,
            state=state,
            mode=AutomationMode(self._session["mode"]),
            lab_title=self._session["lab_title"],
            current_page=self._session["current_page"],
            total_pages=self._session["total_pages"],
            active_vm=self._session["active_vm"],
            started_at=self._session["started_at"],
            updated_at=self._session["updated_at"],
            completed_tasks=self._session["completed_tasks"],
            failed_tasks=self._session["failed_tasks"],
            recent_events=self.db.get_recent_events(sid, limit=25),
        )
