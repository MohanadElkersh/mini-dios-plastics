"""Cold-start retry window, rate-limit memory bounds and upload size limits (PR #1 hardening)."""
from __future__ import annotations

import io

import pytest
from fastapi.testclient import TestClient

import api.routes as routes
import core.auth as auth
from core.audit import (
    AuditStore,
    PostgresUnavailableError,
    connect_retry_plan,
    connect_retry_wait_seconds,
)
from core.upload_limits import max_upload_bytes
from main import app


def test_default_retry_window_covers_neon_cold_start(monkeypatch) -> None:
    for name in ("DATABASE_CONNECT_ATTEMPTS", "DATABASE_CONNECT_BACKOFF_SECONDS", "DATABASE_CONNECT_TIMEOUT_SECONDS"):
        monkeypatch.delenv(name, raising=False)
    attempts, backoff, timeout = connect_retry_plan()
    assert (attempts, backoff, timeout) == (5, 1.5, 5)
    waited = connect_retry_wait_seconds(attempts, backoff)
    assert waited == 15.0  # 1.5 + 3 + 4.5 + 6
    assert waited >= 12.0  # Oregon -> Frankfurt Neon Free wake-up margin
    assert waited + attempts * timeout <= 60  # still fails loudly well within a request timeout


def test_failed_start_answers_503_fast_during_cooldown(monkeypatch) -> None:
    calls = {"n": 0}

    def boom(*_a, **_k):
        calls["n"] += 1
        raise PostgresUnavailableError("down")

    monkeypatch.setattr(routes, "_audit_store", None)
    monkeypatch.setattr(routes, "_audit_store_failed_at", 0.0)
    monkeypatch.setattr(routes, "AuditStore", boom)
    with pytest.raises(PostgresUnavailableError):
        routes.get_audit_store()
    with pytest.raises(PostgresUnavailableError):
        routes.get_audit_store()
    assert calls["n"] == 1  # second request did not run another full retry cycle

    client = TestClient(app, raise_server_exceptions=False)
    res = client.get("/api/workspaces")
    assert res.status_code == 503
    assert res.json()["code"] == "database_unavailable"
    assert res.headers["Retry-After"] == "5"


def test_rate_limit_buckets_stay_bounded(monkeypatch) -> None:
    monkeypatch.setenv("RATE_LIMIT_MAX_TRACKED_KEYS", "64")
    monkeypatch.setenv("COPILOT_MAX_LIVE_CALLS_PER_HOUR", "100")
    monkeypatch.setenv("COPILOT_MAX_LIVE_CALLS_PER_HOUR_GLOBAL", "100000")
    auth.reset_auth_runtime_state()
    try:
        for i in range(500):
            auth.consume_copilot_live_quota(f"session:{i}")
            auth.record_login_failure(f"10.0.{i // 256}.{i % 256}")
            auth.check_login_rate_limit(f"192.168.{i // 256}.{i % 256}")
        assert len(auth._copilot_calls) <= 65
        assert auth.COPILOT_GLOBAL_BUCKET in auth._copilot_calls
        assert len(auth._copilot_calls[auth.COPILOT_GLOBAL_BUCKET]) == 500  # app-wide cap never reset
        assert len(auth._login_failures) <= 65
        assert not any(k.startswith("192.168.") for k in auth._login_failures)  # checks alone store nothing
    finally:
        auth.reset_auth_runtime_state()


def test_oversized_upload_rejected_with_413(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("AUTH_ENABLED", "false")
    routes.set_audit_store(AuditStore(tmp_path / "limits.db"))
    client = TestClient(app)
    big = b"0" * (max_upload_bytes() + 1)

    res = client.post(
        "/api/validate",
        files={"file": ("plant.xlsx", io.BytesIO(big), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert res.status_code == 413
    body = res.json()
    assert "10 MB" in body["detail"] and "ميجابايت" in body["detail"]
    assert body["code"] == "file_too_large"

    res = client.post(
        "/api/backtest/replay",
        files={"file": ("log.csv", io.BytesIO(big), "text/csv")},
    )
    assert res.status_code == 413


def test_upload_just_under_limit_is_not_blocked_by_size(monkeypatch) -> None:
    monkeypatch.setenv("MAX_UPLOAD_MB", "1")
    from core.upload_limits import ensure_upload_size

    ensure_upload_size(1024 * 1024)  # exactly at the limit is allowed
    with pytest.raises(Exception) as exc:
        ensure_upload_size(1024 * 1024 + 1)
    assert getattr(exc.value, "status_code", None) == 413


def test_oversized_request_body_rejected_before_parsing(monkeypatch) -> None:
    from core.upload_limits import max_request_bytes

    monkeypatch.setenv("AUTH_ENABLED", "false")
    client = TestClient(app)
    res = client.post(
        "/api/workspaces/import/validate",
        content=b"{" + b" " * max_request_bytes() + b"}",
        headers={"content-type": "application/json"},
    )
    assert res.status_code == 413
    assert res.json()["code"] == "file_too_large"
