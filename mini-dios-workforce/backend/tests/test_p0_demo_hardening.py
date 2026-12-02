"""P0 demo-hardening regression tests (Render Free: 0.1 CPU / 512 MB).

(a) Auth enforcement on formerly public compute/diagnostic routes + SSRF rejection.
(b) Per-IP login lockout isolation (no global bucket, no X-Forwarded-For spoofing).
(c) Concurrent-solve serialization with a clean 429 instead of a second CP-SAT solve.
(d) Deterministic default-factory weekly savings across worker settings and slow hardware.
"""
from __future__ import annotations

import copy
import threading
import time

import httpx
import pytest
from fastapi.testclient import TestClient

import core.solver as solver_mod
from api.routes import set_audit_store
from core.audit import AuditStore
from core.auth import get_client_ip, reset_auth_runtime_state, resolve_client_ip_from_xff
from core.default_snapshot import clear_snapshot_cache, load_snapshot, serve_default_snapshot
from core.neon_services import get_neon_function_url, invoke_neon_function, is_valid_neon_function_slug
from core.seed import default_config, demo_dataset
from core.solver import SolverBusyError, solve_plant_schedule, solver_slot
from core.solver_config import configure_cp_solver
from main import app

DEFAULT_FACTORY_WEEKLY_SAVINGS_SAR = 16527.84
DEFAULT_FACTORY_SCHEDULE_SHA_PREFIX = "4693ff2dd0d0"
ENGINES = (("legacy_cpsat_v1", "false"), ("uem_di_v1", "true"))


@pytest.fixture()
def auth_env(tmp_path, monkeypatch):
    store = AuditStore(tmp_path / "p0_hardening.db")
    set_audit_store(store)
    reset_auth_runtime_state()
    monkeypatch.setenv("AUTH_ENABLED", "true")
    monkeypatch.setenv("AUTH_SECRET_KEY", "test-hmac-secret-p0")
    monkeypatch.setenv("DEMO_ACCESS_CODES", "Executive Demo:DIOS-2026,Riyadh Plant:KSA-2026")
    monkeypatch.setenv("ADMIN_PASSWORD", "SUPER-ADMIN-99")
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "2")
    yield store
    reset_auth_runtime_state()


def _login(client: TestClient, code: str, xff: str = "198.51.100.10") -> None:
    r = client.post("/api/auth/login", json={"passcode": code}, headers={"x-forwarded-for": xff})
    assert r.status_code == 200, r.text


# --------------------------------------------------------------------------------------------
# (a) Auth enforcement + SSRF
# --------------------------------------------------------------------------------------------
def test_formerly_public_compute_and_diagnostic_routes_require_auth(auth_env):
    client = TestClient(app)
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/auth/me").status_code == 200

    for url in (
        "/api/di/blueprint?format=json&include_solved_causal=true",
        "/api/di/blueprint?format=bpmn_xml",
        "/api/neon/status",
        "/api/neon/function/hello",
    ):
        assert client.get(url).status_code == 401, url

    # A signed-in prospect can use the blueprint but not the admin-only Neon diagnostics.
    _login(client, "DIOS-2026")
    assert client.get("/api/di/blueprint?format=bpmn_xml").status_code == 200
    assert client.get("/api/neon/status").status_code == 403
    assert client.get("/api/neon/function/hello").status_code == 403


def test_neon_function_ssrf_payloads_are_rejected(auth_env, monkeypatch):
    monkeypatch.setenv("NEON_BRANCH_ID", "br-demo-123")
    monkeypatch.setenv("NEON_FUNCTION_HOST_SUFFIX", ".compute.example.neon.tech")

    def _no_network(*args, **kwargs):
        raise AssertionError("SSRF guard failed: an outbound HTTP client was created")

    monkeypatch.setattr(httpx, "Client", _no_network)

    evil = [
        "x@attacker.example#",
        "x@attacker.example",
        "x.attacker.example",
        "hello@169.254.169.254",
        "HELLO?x=1",
        "a" * 64,
        "../admin",
        "",
    ]
    for slug in evil:
        assert not is_valid_neon_function_slug(slug), slug
        assert get_neon_function_url(slug) is None, slug
        out = invoke_neon_function(slug)
        assert out["ok"] is False and "url" not in out, slug

    client = TestClient(app)
    _login(client, "SUPER-ADMIN-99")
    for raw in ("x@attacker.example%23", "x%40attacker.example", "hello.attacker.example"):
        r = client.get(f"/api/neon/function/{raw}")
        assert r.status_code == 404, (raw, r.text)

    assert is_valid_neon_function_slug("hello")
    assert get_neon_function_url("hello") == "https://br-demo-123-hello.compute.example.neon.tech"


# --------------------------------------------------------------------------------------------
# (b) Per-IP login lockout
# --------------------------------------------------------------------------------------------
def test_client_ip_resolution_ignores_client_forged_xff_entries(monkeypatch):
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "2")
    # Cloudflare + Render append: "<forged>, <real client>, <edge>"
    assert resolve_client_ip_from_xff("6.6.6.6, 203.0.113.5, 172.68.1.1") == "203.0.113.5"
    assert resolve_client_ip_from_xff("203.0.113.5, 172.68.1.1") == "203.0.113.5"
    # Single entry = our own Next.js proxy over the private network.
    assert resolve_client_ip_from_xff("203.0.113.5") == "203.0.113.5"
    assert resolve_client_ip_from_xff("") is None
    assert resolve_client_ip_from_xff(None) is None
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "1")
    assert resolve_client_ip_from_xff("6.6.6.6, 203.0.113.5") == "203.0.113.5"

    class _Req:
        headers = {"x-forwarded-for": "6.6.6.6, 203.0.113.9"}
        client = None

    assert get_client_ip(_Req()) == "203.0.113.9"


def test_login_lockout_is_per_ip_and_never_global(auth_env):
    client = TestClient(app)
    attacker = "203.0.113.66"
    prospect = "198.51.100.7"

    for _ in range(10):
        r = client.post("/api/auth/login", json={"passcode": "WRONG"}, headers={"x-forwarded-for": attacker})
        assert r.status_code == 401
    locked = client.post("/api/auth/login", json={"passcode": "DIOS-2026"}, headers={"x-forwarded-for": attacker})
    assert locked.status_code == 429

    # A different prospect (different IP) is unaffected and can sign in immediately.
    other = TestClient(app)
    ok = other.post("/api/auth/login", json={"passcode": "KSA-2026"}, headers={"x-forwarded-for": prospect})
    assert ok.status_code == 200
    assert ok.json()["authenticated"] is True


def test_attacker_cannot_lock_out_a_victim_by_forging_xff(auth_env):
    client = TestClient(app)
    victim = "198.51.100.44"
    attacker_real = "203.0.113.77"
    edge = "172.68.10.10"
    # Attacker prepends the victim's IP; Render/Cloudflare append the attacker's real IP + edge.
    for _ in range(12):
        client.post(
            "/api/auth/login",
            json={"passcode": "WRONG"},
            headers={"x-forwarded-for": f"{victim}, {attacker_real}, {edge}"},
        )
    victim_client = TestClient(app)
    ok = victim_client.post(
        "/api/auth/login", json={"passcode": "DIOS-2026"}, headers={"x-forwarded-for": f"{victim}, {edge}"}
    )
    assert ok.status_code == 200
    # ...while the attacker's real IP is the one locked.
    still_locked = client.post(
        "/api/auth/login",
        json={"passcode": "DIOS-2026"},
        headers={"x-forwarded-for": f"1.2.3.4, {attacker_real}, {edge}"},
    )
    assert still_locked.status_code == 429


# --------------------------------------------------------------------------------------------
# (c) Concurrent-solve serialization
# --------------------------------------------------------------------------------------------
def _install_slow_fake_solve(monkeypatch, hold_s: float):
    state = {"active": 0, "max_active": 0, "calls": 0}
    lock = threading.Lock()

    def fake(dataset, config, sandbox_id=None):
        with lock:
            state["active"] += 1
            state["calls"] += 1
            state["max_active"] = max(state["max_active"], state["active"])
        time.sleep(hold_s)
        with lock:
            state["active"] -= 1
        return "solved"

    monkeypatch.setattr(solver_mod, "_solve_plant_schedule_unguarded", fake)
    return state


def test_only_one_cpsat_solve_runs_at_a_time(monkeypatch):
    monkeypatch.setenv("SOLVER_MAX_CONCURRENT", "1")
    monkeypatch.setenv("SOLVER_QUEUE_TIMEOUT_SECONDS", "10")
    state = _install_slow_fake_solve(monkeypatch, hold_s=0.4)
    results: list = []

    def run():
        results.append(solve_plant_schedule(demo_dataset(), default_config()))

    threads = [threading.Thread(target=run) for _ in range(3)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert results == ["solved"] * 3
    assert state["max_active"] == 1


def test_busy_solver_returns_clean_error_instead_of_second_solve(monkeypatch):
    monkeypatch.setenv("SOLVER_MAX_CONCURRENT", "1")
    monkeypatch.setenv("SOLVER_QUEUE_TIMEOUT_SECONDS", "0.3")
    state = _install_slow_fake_solve(monkeypatch, hold_s=1.5)
    errors: list = []

    first = threading.Thread(target=lambda: solve_plant_schedule(demo_dataset(), default_config()))
    first.start()
    time.sleep(0.2)
    try:
        solve_plant_schedule(demo_dataset(), default_config())
    except SolverBusyError as exc:
        errors.append(exc)
    first.join()
    assert len(errors) == 1
    assert state["calls"] == 1 and state["max_active"] == 1


def test_solver_slot_is_reentrant_within_one_thread(monkeypatch):
    monkeypatch.setenv("SOLVER_MAX_CONCURRENT", "1")
    monkeypatch.setenv("SOLVER_QUEUE_TIMEOUT_SECONDS", "0.2")
    with solver_slot():
        with solver_slot():
            pass
    with solver_slot():  # released correctly afterwards
        pass


def test_optimize_endpoint_returns_429_while_solver_is_busy(monkeypatch, tmp_path):
    set_audit_store(AuditStore(tmp_path / "busy.db"))
    monkeypatch.setenv("AUTH_ENABLED", "false")
    monkeypatch.setenv("SOLVER_MAX_CONCURRENT", "1")
    monkeypatch.setenv("SOLVER_QUEUE_TIMEOUT_SECONDS", "0.3")
    held = threading.Event()
    release = threading.Event()

    def hold_slot():
        with solver_slot():
            held.set()
            release.wait(5)

    t = threading.Thread(target=hold_slot)
    t.start()
    held.wait(5)
    try:
        cfg = default_config().model_copy(update={"w_otif": 60}).model_dump(mode="json")  # not the default factory
        r = TestClient(app).post("/api/optimize", json={"config": cfg, "solve_mode": "fast"})
    finally:
        release.set()
        t.join()
    assert r.status_code == 429
    body = r.json()
    assert body["code"] == "solver_busy"
    assert body["detail"] and body["detail_ar"]
    assert r.headers.get("retry-after") == "5"


# --------------------------------------------------------------------------------------------
# (d) Deterministic default-factory savings
# --------------------------------------------------------------------------------------------
def test_configure_cp_solver_applies_deterministic_budget(monkeypatch):
    from ortools.sat.python import cp_model

    monkeypatch.setenv("SOLVER_DETERMINISTIC_RATIO", "0.4")
    monkeypatch.setenv("SOLVER_NUM_WORKERS", "2")
    s = cp_model.CpSolver()
    applied = configure_cp_solver(s, 25.0, 42)
    assert applied["max_deterministic_time"] == pytest.approx(10.0)
    assert s.parameters.max_deterministic_time == pytest.approx(10.0)
    assert s.parameters.interleave_search is True
    assert s.parameters.num_search_workers == 2
    assert s.parameters.max_time_in_seconds == pytest.approx(25.0)

    monkeypatch.setenv("SOLVER_DETERMINISTIC_RATIO", "0")
    s2 = cp_model.CpSolver()
    assert configure_cp_solver(s2, 25.0)["max_deterministic_time"] is None


@pytest.mark.parametrize("engine,flag", ENGINES)
def test_default_factory_snapshot_matches_a_fresh_proven_solve(monkeypatch, engine, flag):
    """The shipped snapshot must equal what the current solver proves today (guards against drift)."""
    monkeypatch.setenv("USE_UEM_ENGINE", flag)
    monkeypatch.setenv("SOLVER_NUM_WORKERS", "2")
    monkeypatch.setenv("SOLVER_RELATIVE_GAP_LIMIT", "0.0")
    monkeypatch.setenv("SOLVER_DETERMINISTIC_RATIO", "1.0")
    cfg = default_config().model_copy(deep=True)
    cfg.max_solve_seconds = 120.0
    res = solve_plant_schedule(demo_dataset(), cfg)
    assert res.status == "OPTIMAL"
    assert res.audit.solver_params["reproducible"] is True

    clear_snapshot_cache()
    snap = load_snapshot(engine, "SAR")
    assert snap is not None, "run scripts/build_default_snapshots.py"
    snap_res = snap["result"]
    assert res.financials.total_weekly_savings == pytest.approx(snap_res["financials"]["total_weekly_savings"], abs=0.005)
    assert res.audit.schedule_sha256 == snap_res["audit"]["schedule_sha256"]
    assert res.financials.total_weekly_savings == pytest.approx(DEFAULT_FACTORY_WEEKLY_SAVINGS_SAR, abs=0.005)
    assert res.audit.schedule_sha256.startswith(DEFAULT_FACTORY_SCHEDULE_SHA_PREFIX)

    egp = load_snapshot(engine, "EGP")
    assert egp is not None
    assert egp["result"]["audit"]["schedule_sha256"] == snap_res["audit"]["schedule_sha256"]


@pytest.mark.parametrize("workers", ["1", "4"])
def test_default_factory_weekly_savings_identical_across_worker_settings(monkeypatch, workers):
    """1 worker (Render Free cap) and 4 workers (laptop) reach the same proven weekly savings."""
    monkeypatch.setenv("USE_UEM_ENGINE", "false")
    monkeypatch.setenv("SOLVER_NUM_WORKERS", workers)
    monkeypatch.setenv("SOLVER_RELATIVE_GAP_LIMIT", "0.0")
    monkeypatch.setenv("SOLVER_DETERMINISTIC_RATIO", "0.5")
    cfg = default_config().model_copy(deep=True)
    cfg.max_solve_seconds = 120.0
    res = solve_plant_schedule(demo_dataset(), cfg)
    assert res.status == "OPTIMAL"
    assert res.financials.total_weekly_savings == pytest.approx(DEFAULT_FACTORY_WEEKLY_SAVINGS_SAR, abs=0.005)
    assert res.audit.schedule_sha256.startswith(DEFAULT_FACTORY_SCHEDULE_SHA_PREFIX)


@pytest.mark.parametrize("engine,flag", ENGINES)
@pytest.mark.parametrize("solve_mode", ["deep_optimal", "fast"])
def test_first_load_is_instant_and_identical_on_starved_hardware(monkeypatch, tmp_path, engine, flag, solve_mode):
    """Simulate Render Free (1 worker, tiny wall budget): the default factory still shows the proven
    numbers instantly, for the exact payload the dashboard sends on first load."""
    set_audit_store(AuditStore(tmp_path / "first_load.db"))
    monkeypatch.setenv("AUTH_ENABLED", "false")
    monkeypatch.setenv("USE_UEM_ENGINE", flag)
    monkeypatch.setenv("SOLVER_NUM_WORKERS", "1")
    monkeypatch.setenv("SOLVER_TIME_LIMIT_SECONDS", "0.5")
    monkeypatch.setenv("SOLVER_FAST_TIME_LIMIT_SECONDS", "0.5")
    clear_snapshot_cache()
    client = TestClient(app)
    demo = client.get("/api/demo-data").json()
    payload = {"dataset": demo["dataset"], "config": demo["default_config"], "solve_mode": solve_mode}

    t0 = time.perf_counter()
    r = client.post("/api/optimize", json=payload)
    elapsed = time.perf_counter() - t0
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["active_engine"] == engine
    assert body["status"] == "OPTIMAL"
    assert body["audit"]["solver_params"]["result_source"] == "default_factory_snapshot"
    assert body["audit"]["solver_params"]["solve_mode"] == solve_mode
    assert body["financials"]["total_weekly_savings"] == pytest.approx(DEFAULT_FACTORY_WEEKLY_SAVINGS_SAR, abs=0.005)
    assert elapsed < 3.0
    # The run is still recorded in the session audit log like a live solve.
    assert client.get(f"/api/audit-log/{body['run_id']}").status_code == 200


def test_snapshot_is_never_served_for_changed_inputs_or_disabled(monkeypatch):
    monkeypatch.setenv("USE_UEM_ENGINE", "false")
    ds = demo_dataset()
    cfg = default_config()
    clear_snapshot_cache()
    assert serve_default_snapshot(ds, cfg, "legacy_cpsat_v1") is not None

    changed_cfg = cfg.model_copy(update={"w_otif": 60})
    assert serve_default_snapshot(ds, changed_cfg, "legacy_cpsat_v1") is None
    changed_ds = copy.deepcopy(ds)
    changed_ds.orders[0].quantity_pcs += 1
    assert serve_default_snapshot(changed_ds, cfg, "legacy_cpsat_v1") is None
    # Wall-clock budget does not change the proven optimum, so it still matches.
    assert serve_default_snapshot(ds, cfg.model_copy(update={"max_solve_seconds": 30.0}), "legacy_cpsat_v1") is not None

    monkeypatch.setenv("DEFAULT_FACTORY_SNAPSHOT", "false")
    assert serve_default_snapshot(ds, cfg, "legacy_cpsat_v1") is None


def test_reproducible_flag_is_false_when_wall_clock_cut_the_search_first():
    """A solve stopped by the wall clock before its deterministic budget is NOT hardware-independent,
    even when CP-SAT's multi-worker deterministic-time accounting overshoots the budget."""
    from types import SimpleNamespace

    from core.solver_config import describe_reproducibility

    def fake(det_used: float, wall_used: float) -> SimpleNamespace:
        return SimpleNamespace(
            parameters=SimpleNamespace(max_deterministic_time=2.0, max_time_in_seconds=5.0),
            ResponseProto=lambda: SimpleNamespace(deterministic_time=det_used),
            WallTime=lambda: wall_used,
        )

    wall_cut = describe_reproducibility(fake(2.39, 5.01), "FEASIBLE")
    assert wall_cut["reproducible"] is False
    assert wall_cut["stopped_by"] == "wall_clock"

    budget_done = describe_reproducibility(fake(2.01, 3.2), "FEASIBLE")
    assert budget_done["reproducible"] is True
    assert budget_done["stopped_by"] == "deterministic_budget"

    proven = describe_reproducibility(fake(2.39, 5.01), "OPTIMAL")
    assert proven["reproducible"] is True
    assert proven["stopped_by"] == "proof"


# --------------------------------------------------------------------------------------------
# (e) Shared "Executive Demo" login may not own saved workspaces; a per-plant login still can
# --------------------------------------------------------------------------------------------
def test_executive_demo_login_cannot_use_pilot_workspaces(auth_env):
    shared = TestClient(app)
    _login(shared, "DIOS-2026")
    ds = demo_dataset().model_dump(mode="json")
    payload = {"name": "W", "dataset": ds}
    assert shared.get("/api/pilot-workspaces").status_code == 403
    assert shared.post("/api/pilot-workspaces", json=payload).status_code == 403
    assert shared.post("/api/pilot-workspaces/import", json={"name": "n"}).status_code == 403
    assert shared.patch("/api/pilot-workspaces/x", json={"name": "n"}).status_code == 403
    assert shared.delete("/api/pilot-workspaces/x").status_code == 403

    plant = TestClient(app)
    _login(plant, "KSA-2026", xff="198.51.100.11")
    assert plant.get("/api/pilot-workspaces").status_code == 200
    assert plant.post("/api/pilot-workspaces", json=payload).status_code == 201


def test_role_roster_solver_params_are_capped_and_have_wall_ceiling(monkeypatch):
    import core.workforce_solver as wf_mod
    from ortools.sat.python import cp_model

    seen: dict = {}

    class _Spy(cp_model.CpSolver):
        def Solve(self, model, *a, **k):
            seen["workers"] = self.parameters.num_workers
            seen["wall"] = self.parameters.max_time_in_seconds
            seen["det"] = self.parameters.max_deterministic_time
            return super().Solve(model, *a, **k)

    monkeypatch.setattr(wf_mod, "cp_model", type("M", (), {**{k: getattr(cp_model, k) for k in dir(cp_model) if not k.startswith("__")}, "CpSolver": _Spy}))
    ds, cfg = demo_dataset(), default_config()
    res = solve_plant_schedule(ds, cfg)
    assert res.workforce is not None
    assert seen, "roster solver was not invoked"
    assert seen["workers"] <= 2
    assert seen["wall"] >= 5.0
    assert 0 < seen["det"] <= 0.22
