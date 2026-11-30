# Mini-DIOS Plastics — Workspace Rules (Claude Code)

App root: `mini-dios-workforce/` (backend = FastAPI + OR-Tools, frontend = Next.js). Docs live in repo-root `docs/`.

## 1. Zero LLM Math & Core Isolation
- All scheduling, optimization, validation, BPMN/DMN evaluation, KPIs, and P&L stay 100% deterministic Python + Google OR-Tools CP-SAT. No heavy external servers or graph libs (no Camunda, Neo4j, reactflow, d3, cytoscape).
- `backend/core/uem*.py` and `backend/core/di/` contain ZERO plastics vocabulary. All plastics mappings/rules live only in `backend/adapters/plastics.py`.

## 2. Parity & Render Safety (Free tier: 0.1 CPU / 512 MB RAM)
- Route solves through the sandbox-scoped engine selector (`USE_UEM_ENGINE` default fallback). Keep legacy `backend/core/solver.py` intact.
- `legacy_cpsat_v1` and `uem_di_v1` must share identical solver config (`max_time_in_seconds`, `relative_gap_limit`, `num_search_workers`) via `backend/core/solver_config.py` tiers (`SOLVER_TIME_LIMIT_SECONDS`, `SOLVER_FAST_TIME_LIMIT_SECONDS`, `SOLVER_NUM_WORKERS`, …).
- Never break API contracts, Login Gate, `DEMO_ACCESS_CODES`, Admin auth, sandbox cookie isolation, or Neon PostgreSQL JSON snapshot compatibility. New schema fields are optional with safe defaults.

## 3. Zero Secrets
- Never read, print, log, commit, or sync `.env`, `.env.local`, API keys, or database credentials into code, logs, responses, or docs.

## 4. Frontend Standards
- Atomic state sync in `frontend/src/lib/store.tsx`; explicit allowlisting in `frontend/src/app/api/[...path]/route.ts`; dynamic `SAR`/`EGP` formatting.
- EN (LTR) + AR (RTL) via logical CSS (`ms-*`, `me-*`, `text-start`); zero horizontal overflow at `375x812` and `430x932`; unpinned mobile header; top-row desktop Sign Out.
- Lightweight React + inline SVG only — no heavy graph/chart libraries.

## 5. Mandatory Zero-Error Verification
- Before finishing any code change: run targeted `pytest` for touched backend modules (from `mini-dios-workforce/backend`), and `npm.cmd run build` inside `mini-dios-workforce/frontend` when frontend files change. Fix every error before concluding.
- Toolchains: Node is bundled at `mini-dios-workforce\.tools\node` (prepend to `PATH`); backend tests use `mini-dios-workforce/backend/.venv` (`.venv\Scripts\python -m pytest`). The opt-in 60s strict-optimal benchmark runs with `RUN_STRICT_OPTIMAL_PARITY=1`.
- Next.js lockfile warnings on stderr can make PowerShell report exit code 1; judge the build by its output (compiled, type-checked, linted, pages generated), not the exit code alone.
- Run only targeted tests unless a full suite is requested. Don't scan the whole repo when `@` files are given.

## 6. Two-Track Documentation & Drive Sync
- Track A (plain executive language, zero code/jargon): `docs/MASTER_USER_GUIDE_AND_MANUAL.md`.
- Track B (technical): `docs/technical/TECHNICAL_REFERENCE.md`, `docs/CHANGELOG.md`, `docs/technical/CODEBASE_AND_UPDATES_LOG.md`.
- Update both tracks and run `scripts/sync_docs_to_drive.py` only when documentation sync is requested or a feature milestone finishes. Never sync secrets.
- Keep final summaries concise: modified files, test/build results, key metrics.

## 7. Industrial Engineer Review Agent
- Agent: `.claude/agents/industrial-engineer.md` (read-only: `Read`, `Grep`, `Glob`). Invoke with `@industrial-engineer` or "Use the industrial-engineer agent to review …".
- Invoke before: changing `mini-dios-workforce/backend/adapters/plastics.py`; adding or re-weighting CP-SAT constraints/objectives (`core/solver.py`, UEM compile path); tuning the default factory or pilot datasets (`core/seed.py`, `core/snapshots/`); changing CTP pricing, shift/Ramadan calendars, PM logic, Risk Radar, KPIs, or WhatsApp dispatch wording; designing any new shop-floor feature.
- It returns: Engineering Verdict, Critical Realism / Math Gaps (with `path:line`), Recommended Parameter or Constraint Improvements, Shop-Floor Adoption Notes (EN/AR). Treat its output as advice; implementation still follows sections 1–5.
