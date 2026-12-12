"""Pilot workspaces (persistent, owner-scoped) and plant CSV import."""
from __future__ import annotations

import sqlite3

import pytest
from fastapi.testclient import TestClient

from api.routes import set_audit_store
from core.audit import AuditStore
from core.auth import reset_auth_runtime_state
from core.seed import default_config, demo_dataset
from main import app

CODE_A, CODE_B = "ALEX-2026", "KSA-2026"


@pytest.fixture()
def env(tmp_path, monkeypatch):
    db = tmp_path / "pilot.db"
    store = AuditStore(db)
    set_audit_store(store)
    reset_auth_runtime_state()
    monkeypatch.setenv("AUTH_ENABLED", "true")
    monkeypatch.setenv("AUTH_SECRET_KEY", "test-hmac-secret-key-mini-dios-2026")
    monkeypatch.setenv("DEMO_ACCESS_CODES", f"Alexandria Plant:{CODE_A},Riyadh Plant:{CODE_B}")
    monkeypatch.setenv("ADMIN_PASSWORD", "SUPER-ADMIN-99")
    monkeypatch.setenv("ALLOW_INSTANT_DEMO", "true")
    yield db
    reset_auth_runtime_state()


def login(code: str) -> TestClient:
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"passcode": code}).status_code == 200
    return c


PRESSES = "Press ID,Clamp Force (t),Hot Runner\nP-1,320,TRUE\nP-2,150,FALSE\n"
MOLDS = (
    "Mold ID,Compatible Presses,Cavities,Cycle Time (s),Required Clamp Force (t),Hot Runner\n"
    "M-1,P-1|P-2,4,20,100,FALSE\n"
    "M-2,P-1,2,30,250,FALSE\n"
)
ORDERS = (
    "Order No.,Mold ID,Resin,Color,Quantity (pcs),Part Weight (g),Due Date\n"
    "O-1,M-1,PP,Natural,4000,10,2026-12-10\n"
    "O-2,M-2,HDPE,White,2000,20,2026-12-12\n"
)


def body(p=PRESSES, m=MOLDS, o=ORDERS, **kw):
    d = {"presses_csv": p, "molds_csv": m, "orders_csv": o, "plan_start": "2026-12-06"}
    d.update(kw)
    return d


def validate(c, **kw):
    r = c.post("/api/workspaces/import/validate", json=body(**kw))
    assert r.status_code == 200, r.text
    return r.json()


def codes(rep, key="errors"):
    return {i["code"] for i in rep[key]}


# (a) auth ----------------------------------------------------------------------------------
def test_unauthenticated_rejected(env):
    c = TestClient(app)
    calls = [
        ("get", "/api/pilot-workspaces", None),
        ("post", "/api/pilot-workspaces", {}),
        ("post", "/api/pilot-workspaces/import", {}),
        ("get", "/api/pilot-workspaces/x", None),
        ("patch", "/api/pilot-workspaces/x", {"name": "n"}),
        ("delete", "/api/pilot-workspaces/x", None),
        ("post", "/api/workspaces/import/validate", body()),
        ("get", "/api/workspaces/templates/presses.csv", None),
    ]
    for method, url, js in calls:
        r = getattr(c, method)(url, **({"json": js} if js is not None else {}))
        assert r.status_code in (401, 403), (method, url, r.status_code)


# (b) isolation -----------------------------------------------------------------------------
def test_cross_tenant_isolation_and_no_raw_identity_stored(env):
    a, b = login(CODE_A), login(CODE_B)
    r = a.post("/api/pilot-workspaces/import", json={**body(), "name": "Plant A"})
    assert r.status_code == 201, r.text
    wid = r.json()["workspace"]["workspace_id"]
    assert b.get("/api/pilot-workspaces").json()["workspaces"] == []
    assert b.get(f"/api/pilot-workspaces/{wid}").status_code == 404
    assert b.patch(f"/api/pilot-workspaces/{wid}", json={"name": "hijack"}).status_code == 404
    assert b.delete(f"/api/pilot-workspaces/{wid}").status_code == 404
    assert a.get(f"/api/pilot-workspaces/{wid}").json()["workspace"]["name"] == "Plant A"

    conn = sqlite3.connect(str(env))
    dump = " ".join(str(v) for row in conn.execute("SELECT * FROM pilot_workspaces") for v in row)
    conn.close()
    for secret in (CODE_A, "Alexandria Plant", "alexandria plant"):
        assert secret not in dump


# (c) lifecycle -----------------------------------------------------------------------------
def test_save_logout_relogin_rename_delete_limit_and_guided_demo(env):
    a = login(CODE_A)
    ds = demo_dataset()
    r = a.post(
        "/api/pilot-workspaces",
        json={"name": "Saved", "dataset": ds.model_dump(mode="json"), "config": default_config().model_dump(mode="json")},
    )
    assert r.status_code == 201
    summ = r.json()
    assert summ["row_counts"]["presses"] == len(ds.presses) and summ["source"] == "saved"
    wid = summ["workspace_id"]
    a.post("/api/auth/logout")
    assert a.get("/api/pilot-workspaces").status_code == 401

    a2 = login(CODE_A)
    lst = a2.get("/api/pilot-workspaces").json()
    assert lst["max_workspaces"] == 10 and [w["workspace_id"] for w in lst["workspaces"]] == [wid]
    got = a2.get(f"/api/pilot-workspaces/{wid}").json()
    assert got["dataset"]["name"] == ds.name and "config" in got

    assert a2.patch(f"/api/pilot-workspaces/{wid}", json={"name": "Renamed"}).json()["name"] == "Renamed"
    assert a2.patch(f"/api/pilot-workspaces/{wid}", json={"name": ""}).status_code == 422
    assert a2.patch(f"/api/pilot-workspaces/{wid}", json={"name": "x" * 61}).status_code == 422
    assert a2.delete(f"/api/pilot-workspaces/{wid}").json() == {"deleted": True, "workspace_id": wid}
    assert a2.get(f"/api/pilot-workspaces/{wid}").status_code == 404

    payload = {"name": "W", "dataset": ds.model_dump(mode="json")}
    for _ in range(10):
        assert a2.post("/api/pilot-workspaces", json=payload).status_code == 201
    over = a2.post("/api/pilot-workspaces", json=payload)
    assert over.status_code == 409 and "detail" in over.json()

    demo = TestClient(app)
    assert demo.post("/api/auth/login", json={"instant_demo": True}).status_code == 200
    assert demo.get("/api/pilot-workspaces").status_code == 403
    assert demo.post("/api/pilot-workspaces", json=payload).status_code == 403
    assert demo.post("/api/pilot-workspaces/import", json={**body(), "name": "n"}).status_code == 403
    assert demo.get("/api/workspaces/templates/molds.csv").status_code == 200
    assert demo.post("/api/workspaces/import/validate", json=body()).status_code == 200


# (d) CSV validator -------------------------------------------------------------------------
def test_templates_validate_together_bom_and_arabic_roundtrip(env):
    c = login(CODE_A)
    texts = {}
    for kind in ("presses", "molds", "orders"):
        r = c.get(f"/api/workspaces/templates/{kind}.csv")
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("text/csv")
        assert r.headers["content-disposition"] == f'attachment; filename="mini-dios-{kind}-template.csv"'
        assert r.content[:3] == b"\xef\xbb\xbf"
        texts[kind] = r.content.decode("utf-8-sig")
        assert "/" in texts[kind].splitlines()[0]
    assert c.get("/api/workspaces/templates/bogus.csv").status_code == 404
    assert "رقم المكبس" in texts["presses"]
    rep = c.post(
        "/api/workspaces/import/validate",
        json={"presses_csv": texts["presses"], "molds_csv": texts["molds"], "orders_csv": texts["orders"]},
    ).json()
    assert rep["ok"] is True, rep["errors"]
    assert rep["counts"] == {k: {"total": 1, "valid": 1} for k in ("presses", "molds", "orders")}
    # headers only in Arabic also parse
    ar_press = "رقم الماكينة,قوة القفل (طن)\nP-9,200\n"
    assert validate(c, p=ar_press, m=MOLDS.replace("P-1|P-2", "P-9").replace("250", "150"))["counts"]["presses"]["valid"] == 1


def test_validator_rules(env):
    c = login(CODE_A)
    assert validate(c)["ok"] is True

    rep = validate(c, p="Press ID,Clamp Force (t)\nP-1,\nP-2,150\n")
    assert any(i["code"] == "CSV_REQUIRED" and i["file"] == "presses" and i["row"] == 2 for i in rep["errors"])
    assert rep["counts"]["presses"] == {"total": 2, "valid": 1}

    # M-2 needs 250 t but only P-2 (150 t) is listed -> warning + order error
    rep = validate(c, m=MOLDS.replace("M-2,P-1", "M-2,P-2"))
    w = [i for i in rep["warnings"] if i["code"] == "MOLD_PRESS_UNDER_TONNAGE"]
    assert w and "M-2" in w[0]["message_en"] and w[0]["message_ar"]
    assert "MOLD_NO_FIT" in codes(rep, "warnings")
    assert "ORDER_NO_PRESS" in codes(rep) and rep["ok"] is False

    assert "CSV_BAD_COLOR" in codes(validate(c, o=ORDERS.replace("White", "Green")))
    assert "CSV_BAD_RESIN" in codes(validate(c, o=ORDERS.replace("HDPE", "POM")))
    rep = validate(c, m=MOLDS.replace(",4,20,", ",4,-5,"))
    assert any(i["code"] == "CSV_RANGE" and i["row"] == 2 for i in rep["errors"])
    rep = validate(c, o=ORDERS.replace("2026-12-12", "31-31-2026"))
    assert any(i["code"] == "CSV_BAD_DATE" and i["row"] == 3 for i in rep["errors"])
    assert "UNKNOWN_MOLD" in codes(validate(c, o=ORDERS.replace("M-2", "M-9")))
    assert "CSV_DUP_ID" in codes(validate(c, p=PRESSES + "p-1,100,TRUE\n"))
    assert "CSV_MISSING_COL" in codes(validate(c, p="Press ID\nP-1\n"))
    assert "CSV_EMPTY" in codes(validate(c, o=ORDERS.splitlines()[0] + "\n"))
    # LLDPE alias, Arabic color/resin aliases, DD/MM/YYYY date (day first)
    rep = validate(c, o=ORDERS.replace("PP,Natural", "LLDPE,أبيض").replace("2026-12-12", "12/12/2026"))
    assert rep["ok"] is True and "RESIN_ALIAS_LLDPE" in codes(rep, "warnings")


def test_arabic_digits_and_semicolon_delimiter(env):
    c = login(CODE_A)
    presses = "Press ID;Clamp Force (t);Energy (kWh/h)\nP-1;٣٢٠;٥٢٫٥\n"
    molds = "Mold ID;Cavities;Cycle Time (s);Required Clamp Force (t)\nM-1;٤;٢٠;١٠٠\n"
    orders = "Order No.;Mold ID;Resin;Color;Quantity (pcs);Part Weight (g);Due Date\nO-1;M-1;PP;Natural;٤٠٠٠;١٠٫٥;٢٠٢٦-١٢-١٠\n"
    rep = validate(c, p=presses, m=molds, o=orders)
    assert rep["ok"] is True, rep["errors"]
    assert "AUTO_COMPAT" in codes(rep, "warnings")


def test_too_many_rows_and_oversize(env):
    c = login(CODE_A)
    many = "Press ID,Clamp Force (t)\n" + "".join(f"P-{i},100\n" for i in range(31))
    assert "CSV_TOO_MANY_ROWS" in codes(validate(c, p=many))
    big = "Press ID,Clamp Force (t)\nP-1," + "9" * (300 * 1024) + "\n"
    r = c.post("/api/workspaces/import/validate", json=body(p=big))
    assert r.status_code == 413


def test_validate_writes_nothing(env):
    c = login(CODE_A)
    conn = sqlite3.connect(str(env))
    before = [conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("pilot_workspaces", "saved_workspaces", "plastics_audit_runs")]
    validate(c)
    c.get("/api/workspaces/templates/orders.csv")
    after = [conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("pilot_workspaces", "saved_workspaces", "plastics_audit_runs")]
    conn.close()
    assert before == after
    # a failing import saves nothing and returns 422 with report
    r = c.post("/api/pilot-workspaces/import", json={**body(o=ORDERS.replace("White", "Green")), "name": "bad"})
    assert r.status_code == 422 and r.json()["detail"]["report"]["ok"] is False
    assert c.get("/api/pilot-workspaces").json()["workspaces"] == []


# (e) solve ---------------------------------------------------------------------------------
def test_imported_dataset_solves_and_default_snapshot_unaffected(env):
    c = login(CODE_A)
    r = c.post("/api/pilot-workspaces/import", json={**body(), "name": "Solve me"})
    assert r.status_code == 201, r.text
    data = r.json()
    wid = data["workspace"]["workspace_id"]
    stored = c.get(f"/api/pilot-workspaces/{wid}").json()
    solve = c.post("/api/solve", json={"dataset": stored["dataset"], "config": stored["config"], "solve_mode": "fast"})
    assert solve.status_code == 200, solve.text
    assert solve.json()["audit"]["all_hard_constraints_passed"] is True
    assert {o["order_id"] for o in stored["dataset"]["orders"]} == {"O-1", "O-2"}

    base = c.post("/api/solve", json={"config": default_config().model_dump(mode="json")})
    assert base.status_code == 200
    assert base.json()["audit"]["all_hard_constraints_passed"] is True


def test_arabic_csv_with_bom_imports_and_solves(env):
    """Formal Arabic headers, Arabic customer and item names, UTF-8 BOM: parse end to end into a valid plan."""
    c = login(CODE_A)
    bom = "﻿"
    presses = bom + "رقم المكبس,اسم المكبس,قوة القفل (طن),يدعم القنوات الساخنة,الحالة\nP-1,مكبس الحقن الكبير,320,نعم,يعمل\nP-2,مكبس صغير,150,لا,يعمل\n"
    molds = (
        bom + "رقم القالب,اسم القالب,المكابس المناسبة,عدد التجاويف,زمن الدورة (ث),قوة القفل المطلوبة (طن),قنوات ساخنة\n"
        "M-1,قالب غطاء,P-1|P-2,4,20,100,لا\n"
        "M-2,قالب جركن,P-1,2,30,250,لا\n"
    )
    orders = (
        bom + "رقم أمر التشغيل,العميل,الصنف,رقم القالب,الخامة,اللون,الكمية (قطعة),وزن القطعة (غرام),تاريخ التسليم\n"
        "O-1,شركة النيل للتعبئة,غطاء أبيض ٣٨ مم,M-1,بولي بروبيلين,أبيض,4000,10,2026-12-10\n"
        "O-2,مصنع الرياض,جركن ٥ لتر,M-2,HDPE,طبيعي,2000,20,2026-12-12\n"
    )
    rep = validate(c, p=presses, m=molds, o=orders)
    assert rep["ok"] is True, rep["errors"]
    assert rep["counts"] == {k: {"total": 2, "valid": 2} for k in ("presses", "molds", "orders")}

    r = c.post("/api/pilot-workspaces/import", json={**body(p=presses, m=molds, o=orders), "name": "مصنع تجريبي"})
    assert r.status_code == 201, r.text
    wid = r.json()["workspace"]["workspace_id"]
    stored = c.get(f"/api/pilot-workspaces/{wid}").json()
    blob = str(stored["dataset"])
    for name in ("شركة النيل للتعبئة", "غطاء أبيض ٣٨ مم", "جركن ٥ لتر"):
        assert name in blob
    solve = c.post("/api/solve", json={"dataset": stored["dataset"], "config": stored["config"], "solve_mode": "fast"})
    assert solve.status_code == 200, solve.text
    assert solve.json()["audit"]["all_hard_constraints_passed"] is True


def test_legacy_arabic_headers_still_parse(env):
    """Files filled in from the earlier template wording keep working."""
    c = login(CODE_A)
    presses = "رقم الماكينة,قوة القفل (طن),هوت رنر\nP-1,320,نعم\nP-2,150,لا\n"
    molds = (
        "رقم الإسطمبة,الماكينات المناسبة,عدد العيون,زمن الدورة (ث),قوة القفل المطلوبة (طن)\n"
        "M-1,P-1|P-2,4,20,100\nM-2,P-1,2,30,250\n"
    )
    orders = (
        "رقم أمر الشغل,رقم الإسطمبة,الخامة,اللون,الكمية (قطعة),وزن القطعة (جم),تاريخ التسليم\n"
        "O-1,M-1,PP,Natural,4000,10,2026-12-10\nO-2,M-2,HDPE,White,2000,20,2026-12-12\n"
    )
    rep = validate(c, p=presses, m=molds, o=orders)
    assert rep["ok"] is True, rep["errors"]
