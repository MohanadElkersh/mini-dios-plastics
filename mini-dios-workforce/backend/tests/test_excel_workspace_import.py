"""One-file Excel plant import: the setup screen validates a workbook, then saves it as a plant workspace."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from api.routes import set_audit_store
from core.audit import AuditStore
from core.auth import reset_auth_runtime_state
from core.seed import default_config
from main import app

CODE = "ALEX-2026"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    set_audit_store(AuditStore(tmp_path / "pilot.db"))
    reset_auth_runtime_state()
    monkeypatch.setenv("AUTH_ENABLED", "true")
    monkeypatch.setenv("AUTH_SECRET_KEY", "test-hmac-secret-key-mini-dios-2026")
    monkeypatch.setenv("DEMO_ACCESS_CODES", f"Alexandria Plant:{CODE}")
    monkeypatch.setenv("ADMIN_PASSWORD", "SUPER-ADMIN-99")
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"passcode": CODE}).status_code == 200
    yield c
    reset_auth_runtime_state()


def test_excel_workbook_validates_and_saves_as_workspace(client: TestClient):
    tpl = client.get("/api/template.xlsx?sample=true")
    assert tpl.status_code == 200

    cfg = default_config().model_copy(update={"currency": "EGP"})
    checked = client.post(
        "/api/validate",
        files={"file": ("my_plant.xlsx", tpl.content, XLSX)},
        data={"config": cfg.model_dump_json()},
    )
    assert checked.status_code == 200, checked.text
    body = checked.json()
    assert body["report"]["ready"] is True

    saved = client.post(
        "/api/pilot-workspaces",
        json={"name": "My plant", "dataset": body["dataset"], "config": cfg.model_dump(mode="json")},
    )
    assert saved.status_code == 201, saved.text
    summary = saved.json()
    assert summary["row_counts"]["presses"] == len(body["dataset"]["presses"])
    assert summary["currency"] == "EGP"

    listed = client.get("/api/pilot-workspaces").json()["workspaces"]
    assert [w["name"] for w in listed] == ["My plant"]
