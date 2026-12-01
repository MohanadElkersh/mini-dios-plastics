"""Pilot Input Wizard: POST /api/pilot-wizard/validate."""
from __future__ import annotations

import copy
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from api.routes import set_audit_store
from core.audit import AuditStore
from core.auth import reset_auth_runtime_state
from main import app

CODE_A = "ALEX-2026"
URL = "/api/pilot-wizard/validate"


@pytest.fixture()
def env(tmp_path, monkeypatch):
    set_audit_store(AuditStore(tmp_path / "wiz.db"))
    reset_auth_runtime_state()
    monkeypatch.setenv("AUTH_ENABLED", "true")
    monkeypatch.setenv("AUTH_SECRET_KEY", "test-hmac-secret-key-mini-dios-2026")
    monkeypatch.setenv("DEMO_ACCESS_CODES", f"Alexandria Plant:{CODE_A}")
    monkeypatch.setenv("ADMIN_PASSWORD", "SUPER-ADMIN-99")
    monkeypatch.setenv("ALLOW_INSTANT_DEMO", "true")
    yield
    reset_auth_runtime_state()


def login(code: str = CODE_A) -> TestClient:
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"passcode": code}).status_code == 200
    return c


def _sunday() -> date:
    d = date(2027, 1, 3)
    assert (d.weekday() + 1) % 7 == 0
    return d


def sample() -> dict:
    start = _sunday()

    def due(n: int) -> str:
        return (start + timedelta(days=n)).isoformat()

    return {
        "plant": {
            "name": "Sample Plant", "currency": "SAR", "plan_start": start.isoformat(), "horizon_hrs": 168,
            "weekly_off_days": [], "base_tariff_per_kwh": 0.32, "peak_start_hr": 13, "peak_end_hr": 17,
            "peak_tariff_multiplier": 1.4,
        },
        "presses": [
            {"press_id": "P-01", "tonnage_t": 250, "hourly_cost": 160, "energy_kwh_per_hr": 38, "supports_hot_runner": True},
            {"press_id": "P-02", "tonnage_t": 450, "hourly_cost": 220, "energy_kwh_per_hr": 60, "supports_hot_runner": True,
             "maintenance": [{"start_hr": 120, "end_hr": 128}]},
        ],
        "molds": [
            {"mold_id": "M-CAP", "required_tonnage_t": 150, "cavities": 24, "cycle_time_s": 8, "is_hot_runner": True,
             "changeover_min": 60, "compatible_presses": ["P-01", "P-02"], "current_shots": 120000, "pm_interval_shots": 1000000, "pm_duration_h": 4},
            {"mold_id": "M-TUB", "required_tonnage_t": 200, "cavities": 4, "cycle_time_s": 10, "is_hot_runner": True,
             "changeover_min": 90, "compatible_presses": ["P-01", "P-02"], "current_shots": 50000, "pm_interval_shots": 500000, "pm_duration_h": 4},
            {"mold_id": "M-PAIL", "required_tonnage_t": 320, "cavities": 1, "cycle_time_s": 32, "is_hot_runner": False,
             "changeover_min": 120, "compatible_presses": ["P-02"], "current_shots": 20000, "pm_interval_shots": 300000, "pm_duration_h": 6},
        ],
        "changeover": {},
        "orders": [
            {"order_id": "SO-001", "mold_id": "M-CAP", "resin": "HDPE", "color": "Natural", "quantity_pcs": 150000,
             "part_weight_g": 2.6, "due_date": due(3), "due_hour": 0, "unit_price": 0.03},
            {"order_id": "SO-002", "mold_id": "M-CAP", "resin": "HDPE", "color": "Blue", "quantity_pcs": 100000,
             "part_weight_g": 2.6, "due_date": due(5), "due_hour": 0, "unit_price": 0.03},
            {"order_id": "SO-003", "mold_id": "M-TUB", "resin": "PP", "color": "Black", "quantity_pcs": 40000,
             "part_weight_g": 18, "due_date": due(4), "due_hour": 0, "is_export": True, "container_id": "CNT-SOK-01",
             "late_penalty_per_hr": 500, "unit_price": 0.12},
            {"order_id": "SO-004", "mold_id": "M-PAIL", "resin": "PP", "color": "White", "quantity_pcs": 6000,
             "part_weight_g": 280, "due_date": due(6), "due_hour": 6, "unit_price": 4.5},
        ],
    }


def run(c: TestClient, payload: dict) -> dict:
    r = c.post(URL, json=payload)
    assert r.status_code == 200, r.text
    return r.json()


def err_codes(rep: dict) -> set[str]:
    return {i["code"] for i in rep["errors"]}


def find(rep: dict, code: str) -> dict:
    hit = [i for i in rep["errors"] + rep["warnings"] if i["code"] == code]
    assert hit, (code, rep["errors"], rep["warnings"])
    return hit[0]


# 1) sample ---------------------------------------------------------------------------------
def test_sample_validates_and_builds_dataset(env):
    rep = run(login(), sample())
    assert rep["ok"] is True, rep["errors"]
    assert rep["errors"] == [] and rep["plan_start"] == _sunday().isoformat()
    assert rep["counts"] == {"presses": 2, "molds": 3, "orders": 4}
    ds, cfg = rep["dataset"], rep["config"]
    assert (len(ds["presses"]), len(ds["molds"]), len(ds["orders"])) == (2, 3, 4)
    assert {r["resin_code"] for r in ds["resins"]} == {"PP", "HDPE"}
    by = {o["order_id"]: o for o in ds["orders"]}
    assert by["SO-001"]["due_hr"] == 72 and by["SO-004"]["due_hr"] == 150
    assert by["SO-003"]["late_penalty_per_hr"] == 500 and by["SO-001"]["late_penalty_per_hr"] == 300
    p2 = [p for p in ds["presses"] if p["machine_id"] == "P-02"][0]
    assert [(w["start_hr"], w["end_hr"]) for w in p2["downtime_windows"]] == [(120, 128)]
    phys = cfg["physics"]
    assert (phys["peak_start_hr"], phys["peak_end_hr"], phys["peak_tariff_multiplier"]) == (13, 17, 1.4)
    assert phys["dark_to_light_purge_mins"] == 135 and cfg["energy_tariff_per_kwh"] == 0.32


def test_config_reflects_inputs(env):
    p = sample()
    p["plant"].update(peak_start_hr=10, peak_end_hr=14, peak_tariff_multiplier=2.0, avoid_peak_tariff_hrs=True, horizon_hrs=240)
    p["changeover"] = {"light_to_dark_purge_mins": 30, "light_to_dark_purge_kg": 5, "dark_to_light_purge_mins": 150,
                       "dark_to_light_purge_kg": 40, "incompatible_resin_purge_mins": 200, "incompatible_resin_purge_kg": 60}
    cfg = run(login(), p)["config"]
    assert cfg["avoid_peak_tariff_hrs"] is True
    ph = cfg["physics"]
    assert (ph["peak_start_hr"], ph["peak_end_hr"], ph["horizon_hrs"]) == (10, 14, 240)
    assert (ph["light_to_dark_purge_mins"], ph["dark_to_light_purge_kg"], ph["incompatible_resin_purge_mins"]) == (30, 40, 200)


# 2) save -----------------------------------------------------------------------------------
def test_result_saves_as_pilot_workspace(env):
    c = login()
    rep = run(c, sample())
    r = c.post("/api/pilot-workspaces", json={"name": "Wizard Plant", "dataset": rep["dataset"], "config": rep["config"]})
    assert r.status_code == 201, r.text
    wid = r.json()["workspace_id"]
    got = c.get(f"/api/pilot-workspaces/{wid}").json()
    assert got["dataset"]["name"] == "Sample Plant" and len(got["dataset"]["orders"]) == 4


# 3) solve ----------------------------------------------------------------------------------
def test_result_solves_with_all_orders_scheduled(env):
    c = login()
    rep = run(c, sample())
    r = c.post("/api/solve", json={"dataset": rep["dataset"], "config": rep["config"], "solve_mode": "fast"})
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["status"].lower() in ("feasible", "optimal")
    assert res["audit"]["all_hard_constraints_passed"] is True
    assert res["optimized"]["unscheduled_order_ids"] == []
    assert {j["order_id"] for j in res["optimized"]["jobs"]} == {"SO-001", "SO-002", "SO-003", "SO-004"}


# 4) errors ---------------------------------------------------------------------------------
def test_mold_no_press_fits_step3(env):
    p = sample()
    p["molds"][2]["required_tonnage_t"] = 900
    rep = run(login(), p)
    assert rep["ok"] is False and rep["dataset"] is None and rep["config"] is None
    i = find(rep, "MOLD_NO_PRESS_FITS")
    assert i["step"] == 3 and i["row_id"] == "M-PAIL" and i["index"] == 2 and i["message_en"] and i["message_ar"]


def test_order_unknown_mold_step5(env):
    p = sample()
    p["orders"][0]["mold_id"] = "M-NOPE"
    i = find(run(login(), p), "UNKNOWN_MOLD")
    assert i["step"] == 5 and i["row_id"] == "SO-001"


def test_duplicate_press_id(env):
    p = sample()
    p["presses"][1]["press_id"] = "p-01"
    i = find(run(login(), p), "DUPLICATE_ID")
    assert i["step"] == 2 and i["index"] == 1


def test_peak_window_step1(env):
    p = sample()
    p["plant"].update(peak_start_hr=17, peak_end_hr=13)
    i = find(run(login(), p), "PEAK_WINDOW")
    assert i["step"] == 1


def test_purge_order_step4(env):
    p = sample()
    p["changeover"] = {"light_to_dark_purge_mins": 100, "dark_to_light_purge_mins": 50}
    i = find(run(login(), p), "PURGE_ORDER")
    assert i["step"] == 4


def test_due_beyond_336h_and_overdue(env):
    p = sample()
    p["orders"][0]["due_date"] = (_sunday() + timedelta(days=20)).isoformat()
    p["orders"][1]["due_date"] = (_sunday() - timedelta(days=3)).isoformat()
    rep = run(login(), p)
    assert find(rep, "ORDER_TOO_FAR")["step"] == 5 and find(rep, "ORDER_TOO_FAR")["row_id"] == "SO-001"
    assert find(rep, "ORDER_OVERDUE")["row_id"] == "SO-002"


def test_empty_presses_and_bad_values_do_not_422(env):
    p = sample()
    p["presses"] = []
    rep = run(login(), p)
    assert "NO_PRESSES" in err_codes(rep)
    q = sample()
    q["plant"]["horizon_hrs"] = "abc"
    q["molds"][0]["cavities"] = None
    q["orders"][0]["quantity_pcs"] = -4
    q["bogus"] = 1
    rep = run(login(), q)
    assert {"FIELD_NOT_NUMBER", "FIELD_REQUIRED", "FIELD_RANGE"} <= err_codes(rep)
    assert all(i["step"] in range(1, 6) for i in rep["errors"])


def test_export_buffer_folded_and_warnings(env):
    p = sample()
    p["orders"][2]["export_buffer_hrs"] = 12
    p["orders"][3]["is_export"] = True
    rep = run(login(), p)
    assert rep["ok"] and {o["order_id"]: o for o in rep["dataset"]["orders"]}["SO-003"]["due_hr"] == 84
    assert find(rep, "EXPORT_NO_CONTAINER")["row_id"] == "SO-004"


def test_weekly_off_days_become_downtime(env):
    p = sample()
    p["plant"]["weekly_off_days"] = [5]  # Friday; plan starts Sunday -> hours 120-144
    rep = run(login(), p)
    assert rep["ok"], rep["errors"]
    for press in rep["dataset"]["presses"]:
        wins = [(w["start_hr"], w["end_hr"]) for w in press["downtime_windows"]]
        assert any(s <= 120 and e >= 144 for s, e in wins), wins


# 5) EGP ------------------------------------------------------------------------------------
def test_egp_conversion(env):
    p = sample()
    p["plant"].update(currency="EGP", fx_egp_per_sar=13, base_tariff_per_kwh=4.16)
    p["presses"][0]["hourly_cost"] = 2080
    p["presses"][1]["hourly_cost"] = 2860
    p["orders"][0]["unit_price"] = 0.39
    p["orders"][2]["late_penalty_per_hr"] = 6500
    rep = run(login(), p)
    assert rep["ok"], rep["errors"]
    ds, cfg = rep["dataset"], rep["config"]
    assert ds["presses"][0]["hourly_operating_cost"] == pytest.approx(160)
    assert cfg["currency"] == "EGP" and cfg["fx_egp_per_sar"] == 13
    assert cfg["energy_tariff_per_kwh"] == pytest.approx(0.32) and cfg["physics"]["energy_tariff_per_kwh"] == pytest.approx(0.32)
    by = {o["order_id"]: o for o in ds["orders"]}
    assert by["SO-001"]["unit_selling_price"] == pytest.approx(0.03) and by["SO-003"]["late_penalty_per_hr"] == pytest.approx(500)


# 6) auth -----------------------------------------------------------------------------------
def test_guided_demo_and_unauthenticated(env):
    assert TestClient(app).post(URL, json=sample()).status_code in (401, 403)
    demo = TestClient(app)
    assert demo.post("/api/auth/login", json={"instant_demo": True}).status_code == 200
    r = demo.post(URL, json=sample())
    assert r.status_code == 200 and r.json()["ok"] is True
    rep = r.json()
    assert demo.post("/api/pilot-workspaces", json={"name": "x", "dataset": rep["dataset"], "config": rep["config"]}).status_code == 403


# fix round -------------------------------------------------------------------------------
def test_pvc_validates_and_solves(env):
    c = login()
    p = sample()
    p["orders"][3]["resin"] = "PVC"
    rep = run(c, p)
    assert rep["ok"], rep["errors"]
    assert "PVC" in {r["resin_code"] for r in rep["dataset"]["resins"]}
    r = c.post("/api/solve", json={"dataset": rep["dataset"], "config": rep["config"], "solve_mode": "fast"})
    assert r.status_code == 200, r.text
    assert r.json()["optimized"]["unscheduled_order_ids"] == []


def test_large_demand_gets_sufficient_stock(env):
    p = sample()
    p["orders"][3].update(quantity_pcs=30000, part_weight_g=800, due_date=(_sunday() + timedelta(days=13)).isoformat(), due_hour=0)
    p["plant"]["horizon_hrs"] = 336
    rep = run(login(), p)
    assert rep["ok"], rep["errors"]
    pp = [r for r in rep["dataset"]["resins"] if r["resin_code"] == "PP"][0]
    demand = (30000 * 800 + 40000 * 18) / 1000
    assert pp["virgin_available_kg"] >= 1.25 * demand
    assert "RESIN_INVENTORY_DEFICIT" not in {i["code"] for i in rep["warnings"]}
    i = find(rep, "RESIN_STOCK_ASSUMED")
    assert i["step"] == 3 and i["severity"] == "info" and i["message_ar"]


def test_tariff_low(env):
    p = sample()
    p["plant"]["base_tariff_per_kwh"] = 0.02
    i = find(run(login(), p), "TARIFF_LOW")
    assert i["step"] == 1 and i["message_ar"]


def test_hot_runner_distinct_code(env):
    p = sample()
    for pr in p["presses"]:
        pr["supports_hot_runner"] = False
    rep = run(login(), p)
    i = find(rep, "MOLD_NO_HOT_RUNNER_PRESS")
    assert i["step"] == 3 and "MOLD_NO_PRESS_FITS" not in err_codes(rep)


def test_run_too_long(env):
    p = sample()
    p["orders"][3]["quantity_pcs"] = 1_000_000  # 1 cavity x 32 s
    i = find(run(login(), p), "RUN_TOO_LONG")
    assert i["step"] == 5 and i["row_id"] == "SO-004"


def test_list_cap_422(env):
    p = sample()
    p["presses"] = [{"press_id": f"P-{n}", "tonnage_t": 100, "hourly_cost": 100} for n in range(31)]
    assert login().post(URL, json=p).status_code == 422


def test_overlong_strings_are_field_errors_not_echoed(env):
    p = sample()
    big = "X" * 100_000
    p["plant"]["name"] = big
    p["presses"][0]["name"] = big
    p["orders"][0]["customer"] = big
    p["orders"][1]["due_date"] = big
    p["orders"][2]["order_id"] = big
    rep = run(login(), p)
    assert rep["ok"] is False
    assert {"name", "customer", "due_date", "order_id"} <= {i["field"] for i in rep["errors"]}
    assert all(len(i["message_en"]) < 400 and len(i["message_ar"]) < 400 and big[:100] not in i["message_en"] for i in rep["errors"])
