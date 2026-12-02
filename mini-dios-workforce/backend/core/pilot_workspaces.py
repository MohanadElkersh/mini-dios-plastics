"""Persistent, owner-scoped pilot workspaces (industry-agnostic JSON store).

Unlike per-login sandbox workspaces, a pilot workspace is keyed by an opaque owner key derived from the
client label with an HMAC, so it survives logout and re-login with the same access code. The raw access
code and label are never stored.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from .auth import get_auth_secret

MAX_PILOT_WORKSPACES = 10
MAX_DATASET_JSON_BYTES = 1_000_000
MAX_NAME_LEN = 60
SHARED_DEMO_LABELS = frozenset({"guided demo", "executive demo"})

PILOT_SCHEMA_SQL = (
    """
    CREATE TABLE IF NOT EXISTS pilot_workspaces (
        owner_key TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        name TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'SAR',
        source TEXT NOT NULL DEFAULT 'csv_import',
        row_counts_json TEXT NOT NULL DEFAULT '{}',
        dataset_json TEXT NOT NULL,
        config_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_key, workspace_id)
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_pilot_workspaces_owner ON pilot_workspaces (owner_key, updated_at)",
)


class PilotLimitError(Exception):
    """Owner already holds the maximum number of workspaces."""


class PilotTooLargeError(Exception):
    """Serialized dataset exceeds the size cap."""


def init_pilot_schema(db: Any) -> None:
    for stmt in PILOT_SCHEMA_SQL:
        db.execute(stmt)


def owner_key_for(client_label: str) -> str:
    msg = ("pilot-owner:" + (client_label or "").strip().lower()).encode("utf-8")
    return hmac.new(get_auth_secret().encode("utf-8"), msg, hashlib.sha256).hexdigest()[:32]


def is_shared_demo_label(client_label: str) -> bool:
    return (client_label or "").strip().lower() in SHARED_DEMO_LABELS


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _summary(row: dict[str, Any]) -> dict[str, Any]:
    try:
        counts = json.loads(row.get("row_counts_json") or "{}")
    except ValueError:
        counts = {}
    return {
        "workspace_id": row["workspace_id"],
        "name": row["name"],
        "currency": row["currency"],
        "source": row["source"],
        "row_counts": counts,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


_SUMMARY_COLS = "workspace_id, name, currency, source, row_counts_json, created_at, updated_at"


class PilotWorkspaceStore:
    """CRUD over `pilot_workspaces`; `audit_store` supplies the `_session()` DB adapter (Postgres or SQLite)."""

    def __init__(self, audit_store: Any):
        self._audit = audit_store

    def list(self, owner_key: str) -> list[dict[str, Any]]:
        with self._audit._session() as db:
            rows = db.fetchall_dicts(
                f"SELECT {_SUMMARY_COLS} FROM pilot_workspaces WHERE owner_key = ? "
                "ORDER BY updated_at DESC, created_at DESC",
                (owner_key,),
            )
        return [_summary(r) for r in rows]

    def create(
        self,
        owner_key: str,
        name: str,
        dataset: dict[str, Any],
        config: dict[str, Any],
        currency: str,
        source: str,
        row_counts: dict[str, int],
    ) -> dict[str, Any]:
        dataset_json = json.dumps(dataset, ensure_ascii=False)
        if len(dataset_json.encode("utf-8")) > MAX_DATASET_JSON_BYTES:
            raise PilotTooLargeError("Workspace dataset exceeds the 1 MB limit.")
        config_json = json.dumps(config, ensure_ascii=False)
        wid = "pw_" + uuid.uuid4().hex[:12]
        now = _now()
        with self._audit._session() as db:
            cnt_row = db.fetchone_dict(
                "SELECT COUNT(*) AS cnt FROM pilot_workspaces WHERE owner_key = ?", (owner_key,)
            )
            if cnt_row and int(cnt_row["cnt"]) >= MAX_PILOT_WORKSPACES:
                raise PilotLimitError(f"Workspace limit of {MAX_PILOT_WORKSPACES} reached.")
            db.execute(
                "INSERT INTO pilot_workspaces (owner_key, workspace_id, name, currency, source, "
                "row_counts_json, dataset_json, config_json, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (owner_key, wid, name, currency, source, json.dumps(row_counts), dataset_json, config_json, now, now),
            )
        return _summary(
            {
                "workspace_id": wid,
                "name": name,
                "currency": currency,
                "source": source,
                "row_counts_json": json.dumps(row_counts),
                "created_at": now,
                "updated_at": now,
            }
        )

    def get(self, owner_key: str, workspace_id: str) -> Optional[dict[str, Any]]:
        with self._audit._session() as db:
            row = db.fetchone_dict(
                f"SELECT {_SUMMARY_COLS}, dataset_json, config_json FROM pilot_workspaces "
                "WHERE owner_key = ? AND workspace_id = ?",
                (owner_key, workspace_id),
            )
        if row is None:
            return None
        return {
            "workspace": _summary(row),
            "dataset": json.loads(row["dataset_json"]),
            "config": json.loads(row["config_json"]),
        }

    def rename(self, owner_key: str, workspace_id: str, name: str) -> Optional[dict[str, Any]]:
        now = _now()
        with self._audit._session() as db:
            exists = db.fetchone_dict(
                "SELECT workspace_id FROM pilot_workspaces WHERE owner_key = ? AND workspace_id = ?",
                (owner_key, workspace_id),
            )
            if exists is None:
                return None
            db.execute(
                "UPDATE pilot_workspaces SET name = ?, updated_at = ? WHERE owner_key = ? AND workspace_id = ?",
                (name, now, owner_key, workspace_id),
            )
            row = db.fetchone_dict(
                f"SELECT {_SUMMARY_COLS} FROM pilot_workspaces WHERE owner_key = ? AND workspace_id = ?",
                (owner_key, workspace_id),
            )
        return _summary(row) if row else None

    def delete(self, owner_key: str, workspace_id: str) -> bool:
        with self._audit._session() as db:
            exists = db.fetchone_dict(
                "SELECT workspace_id FROM pilot_workspaces WHERE owner_key = ? AND workspace_id = ?",
                (owner_key, workspace_id),
            )
            if exists is None:
                return False
            db.execute(
                "DELETE FROM pilot_workspaces WHERE owner_key = ? AND workspace_id = ?",
                (owner_key, workspace_id),
            )
        return True
