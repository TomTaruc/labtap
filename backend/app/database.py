from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .security import redact_structure, redact_text


class ExecutionDatabase:
    """Stores strictly non-sensitive execution checkpoints and audit logs in SQLite."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    session_id TEXT PRIMARY KEY,
                    lab_title TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    state TEXT NOT NULL,
                    current_page INTEGER NOT NULL,
                    total_pages INTEGER NOT NULL,
                    active_vm TEXT,
                    started_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    completed_tasks INTEGER NOT NULL DEFAULT 0,
                    failed_tasks INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    target TEXT,
                    status TEXT NOT NULL,
                    detail TEXT,
                    FOREIGN KEY (session_id) REFERENCES sessions(session_id)
                );
                """
            )

    def upsert_session(self, record: dict[str, Any]) -> None:
        cleaned = redact_structure(record)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO sessions (
                    session_id, lab_title, mode, state, current_page, total_pages,
                    active_vm, started_at, updated_at, completed_tasks, failed_tasks
                ) VALUES (
                    :session_id, :lab_title, :mode, :state, :current_page, :total_pages,
                    :active_vm, :started_at, :updated_at, :completed_tasks, :failed_tasks
                )
                ON CONFLICT(session_id) DO UPDATE SET
                    state = excluded.state,
                    mode = excluded.mode,
                    current_page = excluded.current_page,
                    total_pages = excluded.total_pages,
                    active_vm = excluded.active_vm,
                    updated_at = excluded.updated_at,
                    completed_tasks = excluded.completed_tasks,
                    failed_tasks = excluded.failed_tasks
                """,
                cleaned,
            )

    def log_event(
        self,
        session_id: str,
        event_type: str,
        status: str,
        target: str = "",
        detail: str = "",
    ) -> dict[str, Any]:
        ts = datetime.now(timezone.utc).isoformat()
        safe_target = redact_text(target)
        safe_detail = redact_text(detail)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO events (session_id, timestamp, event_type, target, status, detail)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (session_id, ts, event_type, safe_target, status, safe_detail),
            )
        return {
            "timestamp": ts,
            "event_type": event_type,
            "target": safe_target,
            "status": status,
            "detail": safe_detail,
        }

    def get_recent_events(self, session_id: str, limit: int = 40) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT timestamp, event_type, target, status, detail
                FROM events
                WHERE session_id = ?
                ORDER BY id DESC
                LIMIT ?
                """,
                (session_id, limit),
            ).fetchall()
        return [dict(r) for r in reversed(rows)]

    def get_latest_session(self) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM sessions ORDER BY updated_at DESC LIMIT 1"
            ).fetchone()
        return dict(row) if row else None
