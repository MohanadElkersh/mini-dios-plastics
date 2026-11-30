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

## 7. 6-Agent Engineering Team (Routing Playbook)
Agents live in `.claude/agents/`. Invoke with `@<name>` or "Use the <name> agent to …".

| Agent | Model / Tools | Role | Trigger |
|---|---|---|---|
| `@tech-lead-architect` | sonnet · read-only | File-by-file plan, one owner per file; guards core isolation, API contracts, parity, Render 512 MB / 0.1 CPU | Any change touching 2+ files, an API field/endpoint, solver config, or both backend and frontend |
| `@industrial-engineer` | opus · read-only | Plastics/shop-floor realism review (`path:line`, ranges with units, EN/AR wording) | `adapters/plastics.py`, CP-SAT constraints/objective weights, seed/snapshots, CTP pricing, shift/Ramadan calendars, PM, Risk Radar, KPIs, WhatsApp dispatch, new shop-floor features |
| `@operations-engineer` | sonnet · read-only | End-to-end operator flow, Theory of Constraints, failure recovery (FMEA), human-in-the-loop friction, KPI/incentive alignment, Delete → Simplify → Accelerate → Automate | Before adding or changing a user workflow, onboarding/CSV import, pilot workspace feature, alert, Copilot/Risk Radar action, Gantt interaction, WhatsApp dispatch, PDF brief or export; pre-pilot operational readiness audits |
| `@backend-solver-engineer` | sonnet · edit/write/bash | Builds in `mini-dios-workforce/backend/` (FastAPI, Neon, CP-SAT, adapter, tests) | Backend files assigned by the plan |
| `@frontend-ui-engineer` | sonnet · edit/write/bash | Builds in `mini-dios-workforce/frontend/` (React/Next.js, inline SVG, i18n, proxy allowlist) | Frontend files assigned by the plan |
| `@qa-security-engineer` | sonnet · read + bash | Targeted `pytest`, `npm.cmd run build`, silent-failure hunt, auth/SSRF/lockout/staging checks, Playwright when available | After every build step and before every commit |

**Reviewer lanes (no overlap)**
- `industrial-engineer`: is the plastics physics and solver math right (tonnage, purge scrap, cycle times, constraint/objective weights)?
- `operations-engineer`: can a real plant team run it every day on a bad shift (journey flow, handoffs, recovery paths, decision latency, alert fatigue, adoption)?
- `tech-lead-architect`: which files change, who owns them, and does it fit contracts, parity and Render limits? It turns the other two reviews into the plan.
- A reviewer that spots an issue in another lane names it in one line and hands it to that owner.

**Order:** Plan (`tech-lead-architect`, + `industrial-engineer` when plastics realism is involved, + `operations-engineer` when a user workflow, alert, dispatch/export output or pilot feature is involved) → Build (`backend-solver-engineer` / `frontend-ui-engineer`, in parallel only when their files don't overlap) → Verify (`qa-security-engineer`). Domain reviews run first or in parallel and feed the tech lead's plan. A FAIL verdict goes back to the owning builder; re-verify before commit. Single-file, non-domain fixes may skip Plan. Before a pilot goes live, run `operations-engineer` as a full operational readiness audit of the end-to-end journey.

**Guardrails**
- One owner per file per task, set in the plan. Builders edit only files assigned to them; backend never edits `frontend/`, frontend never edits `backend/`. Neither touches `.claude/`, `CLAUDE.md`, `docs/`, `scripts/demo_video/`, `exports/` or `probe5.py` unless the plan names them.
- Reviewers (`tech-lead-architect`, `industrial-engineer`, `operations-engineer`, `qa-security-engineer`) never edit source and never own a file in a plan; QA uses Bash only for tests, builds and read-only git. Their output is advice; sections 1–5 still govern implementation.
- No agent reads or prints secrets (section 3). No agent commits or pushes; the user approves commits.
