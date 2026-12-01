"""Unknown press id in a scenario -> clean bilingual HTTP 422 (never silently skipped, never a 500)."""
from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from api.routes import set_audit_store
from core.audit import AuditStore
from core.copilot import execute_simulate_plant_scenario
from core.disruptions import UnknownMachineError, apply_plant_scenarios, validate_scenario_presses
from core.ontology import MachineBreakdown
from core.seed import default_config, demo_dataset
from core.solver import solve_plant_schedule
from main import app

BAD_ID = "P-999X"


def _bad_cfg():
    cfg = default_config().model_copy(deep=True)
    cfg.max_solve_seconds = 1.0
    cfg.scenarios.machine_breakdowns = [MachineBreakdown(machine_id=BAD_ID, start_hr=48.0, duration_hrs=12.0)]
    return cfg


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    set_audit_store(AuditStore(tmp_path / "unknown_press.db"))
    return TestClient(app)


def _assert_bilingual_detail(body: dict) -> None:
    assert body["code"] == "unknown_press"
    detail = body["detail"]
    assert isinstance(detail, str)
    assert f'Press "{BAD_ID}" was not found in this plant. Valid presses: ' in detail
    assert "P-500T" in detail
    assert f'المكبس "{BAD_ID}" غير موجود في هذا المصنع. المكابس المتاحة: ' in detail


def test_core_validation_raises_typed_bilingual_error():
    ds = demo_dataset()
    with pytest.raises(UnknownMachineError) as ei:
        validate_scenario_presses(ds, _bad_cfg())
    assert ei.value.machine_id == BAD_ID
    assert "P-500T" in ei.value.valid_ids
    with pytest.raises(UnknownMachineError):
        apply_plant_scenarios(ds, _bad_cfg())
    with pytest.raises(UnknownMachineError):
        solve_plant_schedule(ds, _bad_cfg())
    validate_scenario_presses(ds, default_config())  # valid / empty scenarios stay silent


@pytest.mark.parametrize("flag", ["false", "true"])  # legacy_cpsat_v1 / uem_di_v1
def test_optimize_unknown_press_is_422_for_both_engines(client: TestClient, monkeypatch, flag):
    monkeypatch.setenv("USE_UEM_ENGINE", flag)
    payload = {
        "dataset": demo_dataset().model_dump(mode="json"),
        "config": _bad_cfg().model_dump(mode="json"),
    }
    for path in ("/api/optimize", "/api/solve"):
        r = client.post(path, json=payload)
        assert r.status_code == 422, r.text
        _assert_bilingual_detail(r.json())


def test_workforce_solve_unknown_press_is_422(client: TestClient):
    r = client.post(
        "/api/workforce/solve",
        json={"dataset": demo_dataset().model_dump(mode="json"), "config": _bad_cfg().model_dump(mode="json")},
    )
    assert r.status_code == 422, r.text
    _assert_bilingual_detail(r.json())


def test_copilot_tool_raises_unknown_press_instead_of_dropping_it():
    args = {"machine_breakdowns": [{"machine_id": BAD_ID, "start_hr": 48, "duration_hrs": 12}]}
    with pytest.raises(UnknownMachineError):
        execute_simulate_plant_scenario(args, demo_dataset(), default_config())


def test_copilot_endpoint_surfaces_unknown_press_as_422(client: TestClient, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-gemini-key")
    monkeypatch.setenv("OFFLINE_MODE", "false")

    def fake_generate_content(**kwargs):
        return SimpleNamespace(
            function_calls=[
                SimpleNamespace(
                    name="simulate_plant_scenario",
                    args={"machine_breakdowns": [{"machine_id": BAD_ID, "start_hr": 48, "duration_hrs": 12}]},
                )
            ],
            candidates=[SimpleNamespace(content=SimpleNamespace(role="model", parts=[]))],
            text="",
        )

    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = fake_generate_content
    with patch("google.genai.Client", return_value=mock_client):
        r = client.post(
            "/api/copilot/ask",
            json={
                "prompt": "Simulate a breakdown on the missing press",
                "dataset": demo_dataset().model_dump(mode="json"),
                "config": default_config().model_dump(mode="json"),
            },
        )
    assert r.status_code == 422, r.text
    _assert_bilingual_detail(r.json())
