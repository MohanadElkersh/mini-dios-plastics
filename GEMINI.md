# Mini-DIOS Plastics — Workspace Rules

## 1. Architecture & Determinism
- **Zero LLM Math:** All optimization, validation, BPMN/DMN evaluation, KPIs, and P&L must be 100% deterministic Python + Google OR-Tools CP-SAT. No heavy external servers or graph libs (no Camunda, Neo4j, reactflow, d3, cytoscape).
- **Strict Core Isolation:** `backend/core/uem*.py` and `backend/core/di/` must contain ZERO plastics vocabulary. Put all plastics mappings/rules strictly inside `backend/adapters/plastics.py`.
- **Two-Way Labor & Parity:** Route solves via the sandbox-scoped engine selector (`USE_UEM_ENGINE` default fallback). Keep legacy `backend/core/solver.py` intact and use identical solver time/worker configs across both engines.

## 2. Persistence, Security & Render Limits (0.1 CPU / 512 MB RAM)
- Never break existing API contracts, Login Gate, `DEMO_ACCESS_CODES`, Admin auth, sandbox cookie isolation, or Neon PostgreSQL JSON snapshots (all new schema fields must be optional with safe defaults).
- Never expose or log `.env` secrets, API keys, or DB strings in code, responses, or docs.
- Respect Render Free-tier budgets (`SOLVER_NUM_WORKERS`, tiered time limits, lightweight React/SVG UI).

## 3. Frontend & Proxy
- Maintain atomic dashboard sync in `frontend/src/store.tsx`, dynamic `SAR`/`EGP` formatting, and explicit allowlisting in `frontend/src/app/api/[...path]/route.ts`.
- Support EN (LTR) + AR (RTL) via CSS logical properties (`ms-*`, `me-*`, `text-start`), mobile viewports (`375x812`, `430x932`) with zero horizontal overflow, unpinned mobile header, and top-row desktop Sign Out.

## 4. Token-Saving Execution Discipline
- Do not scan the whole repo when `@` files are provided; read only directly relevant files.
- Run only targeted `pytest` tests for touched modules (and `npm.cmd run build` only if frontend files changed) unless a full suite run is requested.
- **Docs On-Demand Only:** Do NOT edit Markdown docs or run `scripts/sync_docs_to_drive.py` unless explicitly requested. When requested, keep Track A (Human-Friendly: zero code/jargon) separate from Track B (Technical Specs) with zero secrets.
- Keep final summaries concise: modified files, test/build results, and key metrics only.