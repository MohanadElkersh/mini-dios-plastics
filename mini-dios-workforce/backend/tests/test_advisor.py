"""Ask-IE-Engineer advisor: deterministic, grounded, bilingual, never solves."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import adapters.plastics_advisor as adv
from adapters.plastics_advisor import answer_advisor, polish_preserves_facts, route_intent
from api.routes import set_audit_store
from core.audit import AuditStore
from core.auth import reset_auth_runtime_state
from core.default_snapshot import serve_default_snapshot
from core.seed import default_config, demo_dataset
from main import app

INTENTS = ("late_risk", "scrap_changeover", "tonnage_bottleneck", "ceo_summary")
FACT_KEYS = {
    "run_id", "status", "active_engine", "reproducible", "stopped_by", "solve_time_ms", "currency",
    "weekly_savings", "late_orders", "top_purge", "clamp", "bottlenecks", "fired_rules",
    "replan_from_hr", "locks_dropped", "plan_id", "created_at",
}
RESPONSE_KEYS = {
    "has_plan", "intent", "intent_source", "mode", "language", "answer_text", "summary_text",
    "sections", "entities", "facts", "ai_error",
}


@pytest.fixture(scope="module")
def default_result():
    res = serve_default_snapshot(demo_dataset(), default_config(), "uem_di_v1")
    assert res is not None
    return res


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("AUTH_ENABLED", "false")
    set_audit_store(AuditStore(tmp_path / "advisor.db"))
    reset_auth_runtime_state()
    return TestClient(app)


def _forbid_solving(monkeypatch):
    import api.routes as routes
    import core.solver as solver

    def boom(*a, **k):
        raise AssertionError("advisor must never solve")

    monkeypatch.setattr(solver, "solve_plant_schedule", boom)
    monkeypatch.setattr(solver, "_solve_plant_schedule_unguarded", boom)
    monkeypatch.setattr(solver, "solver_slot", boom)
    monkeypatch.setattr(routes, "solve_plant_schedule", boom)


def test_default_plan_savings_unchanged(default_result):
    assert default_result.financials.total_weekly_savings == 16527.84
    assert not any(j.order_id.endswith("-REM") for j in default_result.optimized.jobs)
    assert default_result.timezone == "UTC"
    assert default_result.created_at.endswith("+00:00")


@pytest.mark.parametrize("lang", ["en", "ar"])
@pytest.mark.parametrize("intent", INTENTS)
def test_every_intent_cites_exact_plan_numbers(default_result, intent, lang):
    out = answer_advisor(default_result, None, None, "", intent, lang)
    assert set(out) == RESPONSE_KEYS and set(out["facts"]) == FACT_KEYS
    assert out["has_plan"] and out["intent"] == intent and out["intent_source"] == "chip"
    assert out["mode"] == "deterministic" and out["language"] == lang and out["ai_error"] is None
    text = out["answer_text"]
    assert out["facts"]["plan_id"] in text and default_result.run_id in text
    assert "SAR" in text
    k = default_result.optimized.kpis
    if intent == "ceo_summary":
        assert "16,527.84 SAR" in text
        assert len(out["sections"][0]["bullets"]) == 3
        assert f"{k.otif_pct:.1f}%" in text
    elif intent == "scrap_changeover":
        assert f"{k.purge_scrap_kg:.1f}" in text and f"{k.changeover_hours:.1f}" in text
        top = out["facts"]["top_purge"][0]
        assert f"{top['purge_scrap_kg']:.1f}" in text and top["order_id"] in text
        assert out["facts"]["fired_rules"] and all(r["rule_id"].startswith("R_PURGE_") for r in out["facts"]["fired_rules"])
    elif intent == "tonnage_bottleneck":
        row = min(out["facts"]["clamp"], key=lambda r: r["tonnage"] - r["required_tonnage"])
        assert f"{row['required_tonnage']:g}" in text and f"{row['tonnage']}" in text and row["mold_id"] in text
        assert out["facts"]["bottlenecks"][0]["utilization_pct"] >= out["facts"]["bottlenecks"][-1]["utilization_pct"]
    else:
        assert f"{k.otif_pct:.1f}%" in text
        assert "at risk" in text or "مهددة" in text
    if lang == "ar":
        assert any("؀" <= ch <= "ۿ" for ch in text)


def test_late_risk_cites_late_order_numbers(default_result):
    res = default_result.model_copy(deep=True)
    j = next(x for x in res.optimized.jobs if x.scheduled)
    j.tardiness_hrs, j.late_penalty_cost = 5.5, 1234.5
    out = answer_advisor(res, None, None, "", "late_risk", "en")
    assert f"{j.order_id} on {j.machine_id}" in out["answer_text"]
    assert "5.5 h late" in out["answer_text"] and "1,234.50 SAR" in out["answer_text"]
    assert out["facts"]["late_orders"][0]["order_id"] == j.order_id
    assert j.order_id in out["entities"]["orders"] and j.machine_id in out["entities"]["presses"]


def test_no_plan_and_routing(default_result):
    out = answer_advisor(None, None, None, "anything", None, "en")
    assert out["has_plan"] is False and "Run a solve first" in out["answer_text"] and "شغّل" in out["answer_text"]
    assert out["sections"] == [] and out["facts"]["late_orders"] == [] and set(out["facts"]) == FACT_KEYS
    assert route_intent("which orders are late?") == ("late_risk", "keyword")
    assert route_intent("where is purge scrap") == ("scrap_changeover", "keyword")
    assert route_intent("check tonnage") == ("tonnage_bottleneck", "keyword")
    assert route_intent("لخّص الخطة للمدير التنفيذي") == ("ceo_summary", "keyword")
    assert route_intent("ليش فيه أوامر متأخرة") == ("late_risk", "keyword")
    assert route_intent("hello") == ("ceo_summary", "default")
    kw = answer_advisor(default_result, None, None, "why is anything late", None, "en")
    assert kw["intent"] == "late_risk" and kw["intent_source"] == "keyword"


def test_polish_guard_requires_every_number_and_id():
    base = "Saves 16,527.84 SAR/week. ORD-01 on P-250T finishes H74.0."
    assert polish_preserves_facts(base, "ORD-01 on P-250T ends H74.0; saves 16,527.84 SAR/week.")
    assert not polish_preserves_facts(base, "Saves about 16,000 SAR. ORD-01 on P-250T ends H74.0.")
    assert not polish_preserves_facts(base, "Saves 16,527.84 SAR/week. ORD-01 ends H74.0.")


def test_advisor_endpoint_requires_session(tmp_path, monkeypatch):
    set_audit_store(AuditStore(tmp_path / "auth.db"))
    reset_auth_runtime_state()
    monkeypatch.setenv("AUTH_ENABLED", "true")
    monkeypatch.setenv("AUTH_SECRET_KEY", "test-hmac-secret-key-mini-dios-2026")
    monkeypatch.setenv("DEMO_ACCESS_CODES", "Executive Demo:DIOS-2026")
    try:
        r = TestClient(app).post("/api/advisor/ask", json={"prompt": "x", "language": "en"})
        assert r.status_code == 401
    finally:
        reset_auth_runtime_state()


def test_advisor_endpoint_validation_and_no_solve(client, default_result, monkeypatch):
    _forbid_solving(monkeypatch)
    assert client.post("/api/advisor/ask", json={"prompt": "x" * 501}).status_code == 422
    assert client.post("/api/advisor/ask", json={"prompt": "x", "intent": "nope"}).status_code == 422
    body = {"prompt": "", "intent": "ceo_summary", "language": "en",
            "current_result": default_result.model_dump(mode="json")}
    r = client.post("/api/advisor/ask", json=body)
    assert r.status_code == 200
    data = r.json()
    assert set(data) == RESPONSE_KEYS and data["mode"] == "deterministic"
    assert "16,527.84 SAR" in data["answer_text"]
    # no plan anywhere in this fresh session -> bilingual "run a solve first", still 200
    r2 = client.post("/api/advisor/ask", json={"prompt": "late?", "language": "ar"})
    assert r2.status_code == 200 and r2.json()["has_plan"] is False


def test_advisor_falls_back_to_latest_saved_run(client, default_result, monkeypatch):
    _forbid_solving(monkeypatch)
    import api.routes as routes

    routes.get_audit_store().save_run(default_result, demo_dataset(), "local")
    r = client.post("/api/advisor/ask", json={"prompt": "", "intent": "ceo_summary"})
    assert r.status_code == 200
    data = r.json()
    assert data["has_plan"] is True and data["facts"]["run_id"] == default_result.run_id
    assert "16,527.84 SAR" in data["answer_text"]


@pytest.mark.parametrize("failure", ["unconfigured", "exception", "timeout", "altered_numbers"])
def test_ai_polish_failure_stays_deterministic(client, default_result, monkeypatch, failure):
    _forbid_solving(monkeypatch)
    monkeypatch.setenv("OFFLINE_MODE", "false")
    monkeypatch.setenv("COPILOT_MAX_LIVE_CALLS_PER_HOUR", "50")
    import core.neon_services as ns

    if failure != "unconfigured":
        monkeypatch.setenv("NEON_AI_GATEWAY_BASE_URL", "https://gateway.invalid")
        monkeypatch.setenv("NEON_AI_GATEWAY_TOKEN", "test-token")
        monkeypatch.setattr(ns, "load_neon_env", lambda: None)
        if failure == "exception":
            def fake(*a, **k):
                raise RuntimeError("gateway down")
        elif failure == "timeout":
            monkeypatch.setattr(adv, "AI_POLISH_TIMEOUT_S", 0.2)

            def fake(*a, **k):
                import time

                time.sleep(1.0)
                return "late"
        else:
            def fake(*a, **k):
                return "Saves about 1 SAR."
        monkeypatch.setattr(ns, "call_neon_ai_gateway_narration", fake)
    else:
        monkeypatch.delenv("NEON_AI_GATEWAY_BASE_URL", raising=False)
        monkeypatch.delenv("NEON_AI_GATEWAY_TOKEN", raising=False)
        monkeypatch.setattr(ns, "load_neon_env", lambda: None)
    body = {"prompt": "", "intent": "ceo_summary", "language": "en", "ai_polish": True,
            "current_result": default_result.model_dump(mode="json")}
    r = client.post("/api/advisor/ask", json=body)
    assert r.status_code == 200
    data = r.json()
    assert data["mode"] == "deterministic" and data["ai_error"]
    assert "16,527.84 SAR" in data["answer_text"]


def test_ai_polish_accepted_when_facts_survive(client, default_result, monkeypatch):
    _forbid_solving(monkeypatch)
    monkeypatch.setenv("OFFLINE_MODE", "false")
    monkeypatch.setenv("COPILOT_MAX_LIVE_CALLS_PER_HOUR", "50")
    monkeypatch.setenv("NEON_AI_GATEWAY_BASE_URL", "https://gateway.invalid")
    monkeypatch.setenv("NEON_AI_GATEWAY_TOKEN", "test-token")
    import core.neon_services as ns

    monkeypatch.setattr(ns, "load_neon_env", lambda: None)
    monkeypatch.setattr(ns, "call_neon_ai_gateway_narration", lambda system, user, *a, **k: user.split("answer:\n", 1)[1] + "\nDone.")
    body = {"prompt": "", "intent": "ceo_summary", "language": "en", "ai_polish": True,
            "current_result": default_result.model_dump(mode="json")}
    data = client.post("/api/advisor/ask", json=body).json()
    assert data["mode"] == "ai_assisted" and data["ai_error"] is None
    assert data["answer_text"].endswith("Done.")


def test_resin_change_rule_follows_colour_direction_and_arabic_floor_terms(default_result):
    from adapters.plastics_advisor import _rule_for_transition

    class J:
        def __init__(self, t, rank):
            self.transition_type, self.color_rank = t, rank

    assert _rule_for_transition(J("x", 3), J("mold_swap_resin_change", 3)) == "R_PURGE_4"
    assert _rule_for_transition(J("x", 5), J("mold_swap_resin_change", 2)) == "R_PURGE_2"
    assert _rule_for_transition(J("x", 2), J("polyolefin_resin_purge", 5)) == "R_PURGE_3"
    for intent in INTENTS:
        text = answer_advisor(default_result, None, None, "", intent, "ar")["answer_text"]
        assert "تطهير" not in text and "الساذجة" not in text and "خردة" not in text


def test_zero_slack_wording_and_tight_clamp_flag(default_result):
    en = answer_advisor(default_result, None, None, "", "late_risk", "en")["answer_text"]
    assert "no buffer" in en and "0.0 h of slack" not in en
    assert "بدون هامش" in answer_advisor(default_result, None, None, "", "late_risk", "ar")["answer_text"]
    ton = answer_advisor(default_result, None, None, "", "tonnage_bottleneck", "en")["answer_text"]
    assert "margin 17 t" in ton and "Tight (≥90% of rated)" in ton
    assert "ضيق (≥90% من القوة المقننة)" in answer_advisor(default_result, None, None, "", "tonnage_bottleneck", "ar")["answer_text"]
    ceo = answer_advisor(default_result, None, None, "", "ceo_summary", "en")["sections"][0]["bullets"]
    assert len(ceo) == 3 and "10 order(s) at risk" in ceo[2] and "top leak" in ceo[2]
