import type {
  AdvisorAnswer,
  AdvisorIntent,
  AdminEngineModeStatus,
  AdminEngineModeSwitchResponse,
  AuditLogItem,
  AuthStatus,
  BacktestReplayReport,
  CheckpointRestoreResponse,
  CheckpointsListResponse,
  CopilotResult,
  CTPCommitResponse,
  CTPQuoteRequest,
  CTPQuoteResult,
  Currency,
  DecisionCheckpoint,
  DIBlueprintResponse,
  EngineOverrideInput,
  FinancialReport,
  GuidedSetupRequest,
  GuidedSetupResponse,
  CsvImportReport,
  CsvImportRequest,
  Lang,
  PilotImportResponse,
  PilotWizardRequest,
  PilotWizardResponse,
  PilotWorkspaceList,
  PilotWorkspaceLoad,
  PilotWorkspaceSummary,
  PlantDataset,
  PlantWorkspace,
  ProductionOrder,
  RiskRadarReport,
  SolveMode,
  SolveResult,
  SolverConfig,
  ValidationReport,
  WhatsAppDispatchRequest,
  WhatsAppDispatchResponse,
  WorkforceCallout,
  WorkforceResult,
  WorkspaceSummary,
} from "./types";

// Default to same-origin `/api/*` (proxied by Next.js rewrites to BACKEND_INTERNAL_URL)
// so HttpOnly SameSite=Lax auth cookies work seamlessly in both local dev and hosted HTTPS.
export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/+$/, "");

export class SessionExpiredError extends Error {
  readonly sessionExpired = true;
  constructor(message = "Session expired") {
    super(message);
    this.name = "SessionExpiredError";
  }
}

let unauthorizedHandler: (() => void) | null = null;
let unauthorizedFired = false;

/** Register the single 401 callback (store). Passing null unregisters. Re-arms the debounce. */
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
  unauthorizedFired = false;
}

/** Re-arm 401 handling after a successful login. */
export function resetUnauthorizedLatch(): void {
  unauthorizedFired = false;
}

const AUTH_EXEMPT_PATHS = ["/api/auth/login", "/api/auth/me", "/api/auth/logout"];

function isAuthExempt(url: string): boolean {
  return AUTH_EXEMPT_PATHS.some((p) => url.includes(p));
}

async function handleJson<T>(res: Response): Promise<T> {
  // Read the response body stream strictly once to avoid
  // "Failed to execute 'text' on 'Response': body stream already read".
  const raw = await res.text();
  let parsed: unknown = undefined;
  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
  }

  if (res.status === 401 && !isAuthExempt(res.url || "")) {
    if (!unauthorizedFired) {
      unauthorizedFired = true;
      try {
        unauthorizedHandler?.();
      } catch {
        // never let the handler break callers
      }
    }
    throw new SessionExpiredError();
  }

  if (!res.ok) {
    let detail = "";
    if (parsed && typeof parsed === "object" && "detail" in parsed) {
      const d = (parsed as { detail: unknown }).detail;
      detail = typeof d === "string" ? d : JSON.stringify(d);
    } else if (parsed !== undefined) {
      detail = typeof parsed === "string" ? parsed : JSON.stringify(parsed);
    } else {
      const trimmed = raw.trim();
      // Avoid dumping raw HTML error pages from Cloudflare/Render into toast notifications
      detail = /^<!DOCTYPE|^<html/i.test(trimmed) ? "" : trimmed.slice(0, 300);
    }

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      const wakeMsg = `Server is waking up (HTTP ${res.status}). Please retry in a few seconds.`;
      throw new Error(detail ? `${wakeMsg} (${detail})` : wakeMsg);
    }

    if (res.status === 508) {
      throw new Error(
        detail ||
          `HTTP 508 Loop Detected — check BACKEND_INTERNAL_URL proxy configuration.`
      );
    }

    throw new Error(detail ? `${detail} (HTTP ${res.status})` : `HTTP ${res.status}`);
  }

  if (parsed !== undefined) {
    return parsed as T;
  }
  throw new Error(`Invalid JSON response from server (HTTP ${res.status})`);
}

// --------------------------------------------------------------------------------------------
// Auth & Hosted Sandbox Endpoints
// --------------------------------------------------------------------------------------------
export async function fetchAuthMe(): Promise<AuthStatus> {
  const res = await fetch(`${API_BASE}/api/auth/me`, {
    cache: "no-store",
    credentials: "include",
  });
  return handleJson<AuthStatus>(res);
}

export async function loginWithPasscodeApi(passcode: string): Promise<AuthStatus> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ passcode, instant_demo: false }),
  });
  return handleJson<AuthStatus>(res);
}

export async function loginInstantDemoApi(): Promise<AuthStatus> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ passcode: "", instant_demo: true }),
  });
  return handleJson<AuthStatus>(res);
}

export async function logoutApi(): Promise<{ authenticated: boolean; logged_out: boolean }> {
  const res = await fetch(`${API_BASE}/api/auth/logout`, {
    method: "POST",
    credentials: "include",
  });
  return handleJson(res);
}

export async function resetSandboxApi(): Promise<{
  reset: boolean;
  session_id: string;
  dataset: PlantDataset;
  default_config: SolverConfig;
}> {
  const res = await fetch(`${API_BASE}/api/sandbox/reset`, {
    method: "POST",
    credentials: "include",
  });
  return handleJson(res);
}

// --------------------------------------------------------------------------------------------
// Operational Endpoints
// --------------------------------------------------------------------------------------------
export async function fetchDemoData(): Promise<{ dataset: PlantDataset; default_config: SolverConfig }> {
  const res = await fetch(`${API_BASE}/api/demo-data`, {
    cache: "no-store",
    credentials: "include",
  });
  return handleJson(res);
}

export function getTemplateDownloadUrl(sample = true): string {
  return `${API_BASE}/api/template.xlsx?sample=${sample ? "true" : "false"}`;
}

export async function validatePlantJson(
  dataset: PlantDataset,
  config?: SolverConfig
): Promise<{ dataset: PlantDataset; report: ValidationReport }> {
  const res = await fetch(`${API_BASE}/api/validate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ dataset, config }),
  });
  return handleJson(res);
}

export async function validateExcelFile(
  file: File,
  config?: SolverConfig
): Promise<{ dataset: PlantDataset; report: ValidationReport }> {
  const form = new FormData();
  form.append("file", file);
  if (config) {
    form.append("config", JSON.stringify(config));
  }
  const res = await fetch(`${API_BASE}/api/validate`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  return handleJson(res);
}

// Client-side ceiling for CP-SAT solve requests (Deep Optimal tier + workforce + cold-start headroom)
export const SOLVE_FETCH_TIMEOUT_MS = 90_000;

async function fetchWithSolveTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SOLVE_FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(`Optimization request timed out after ${SOLVE_FETCH_TIMEOUT_MS / 1000} seconds. Please try Fast Demo mode or retry.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function solvePlantScheduleApi(
  dataset: PlantDataset | null,
  config: SolverConfig,
  solveMode: SolveMode = "deep_optimal"
): Promise<SolveResult> {
  const res = await fetchWithSolveTimeout(`${API_BASE}/api/optimize`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ dataset, config, solve_mode: solveMode }),
  });
  return handleJson(res);
}

export async function solveWorkforceApi(
  dataset: PlantDataset,
  config: SolverConfig,
  result?: SolveResult | null,
  workerCallouts?: WorkforceCallout[]
): Promise<{ workforce: WorkforceResult | null; financials: FinancialReport; risk_radar?: RiskRadarReport | null }> {
  const res = await fetch(`${API_BASE}/api/workforce/solve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      dataset,
      config,
      result: result ?? undefined,
      worker_callouts: workerCallouts ?? [],
    }),
  });
  return handleJson(res);
}

export async function exportDatasetExcel(dataset: PlantDataset): Promise<Blob> {
  const res = await fetch(`${API_BASE}/api/export-dataset.xlsx`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(dataset),
  });
  if (!res.ok) {
    throw new Error(`Dataset export failed (HTTP ${res.status})`);
  }
  return res.blob();
}

export async function exportBriefExcel(
  runId: string | null,
  currency: Currency,
  result?: SolveResult | null,
  dataset?: PlantDataset | null,
  config?: SolverConfig | null
): Promise<Blob> {
  const res = await fetch(`${API_BASE}/api/export-brief.xlsx`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      run_id: runId,
      result: result ?? undefined,
      dataset: dataset ?? undefined,
      config: config ?? undefined,
      currency,
    }),
  });
  if (!res.ok) {
    throw new Error(`Export failed (HTTP ${res.status})`);
  }
  return res.blob();
}

export async function fetchAuditLog(limit = 20): Promise<AuditLogItem[]> {
  const res = await fetch(`${API_BASE}/api/audit-log?limit=${limit}`, {
    cache: "no-store",
    credentials: "include",
  });
  const data = await handleJson<{ runs: AuditLogItem[] }>(res);
  return data.runs;
}

export async function fetchAuditRun(runId: string): Promise<SolveResult> {
  const res = await fetch(`${API_BASE}/api/audit-log/${runId}`, {
    cache: "no-store",
    credentials: "include",
  });
  return handleJson(res);
}

export async function askCopilotApi(
  prompt: string,
  dataset?: PlantDataset | null,
  config?: SolverConfig | null,
  currentResult?: SolveResult | null,
  language: Lang = "en"
): Promise<CopilotResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    const res = await fetch(`${API_BASE}/api/copilot/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        prompt,
        dataset,
        config,
        current_result: currentResult,
        language,
      }),
      signal: controller.signal,
    });
    return await handleJson<CopilotResult>(res);
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("Copilot request timed out after 25 seconds. Please try again.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function askAdvisorApi(
  prompt: string,
  intent: AdvisorIntent | null,
  language: Lang,
  currentResult?: SolveResult | null,
  dataset?: PlantDataset | null,
  config?: SolverConfig | null
): Promise<AdvisorAnswer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${API_BASE}/api/advisor/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        prompt: prompt.slice(0, 500),
        intent,
        language,
        current_result: currentResult ?? null,
        dataset: dataset ?? null,
        config: config ?? null,
        ai_polish: false,
      }),
      signal: controller.signal,
    });
    return await handleJson<AdvisorAnswer>(res);
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(
        language === "ar"
          ? "انتهت مهلة الطلب (١٢ ثانية). حاول مجدداً."
          : "Advisor request timed out after 12 seconds. Please try again."
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchWorkspaces(): Promise<WorkspaceSummary[]> {
  const res = await fetch(`${API_BASE}/api/workspaces`, {
    cache: "no-store",
    credentials: "include",
  });
  const data = await handleJson<{ workspaces: WorkspaceSummary[] }>(res);
  return data.workspaces;
}

export async function saveWorkspaceApi(payload: {
  workspace_id: string;
  name: string;
  dataset: PlantDataset;
  config?: SolverConfig;
}): Promise<PlantWorkspace> {
  const res = await fetch(`${API_BASE}/api/workspaces`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  return handleJson<PlantWorkspace>(res);
}

export async function getWorkspaceApi(workspaceId: string): Promise<PlantWorkspace> {
  const res = await fetch(`${API_BASE}/api/workspaces/${encodeURIComponent(workspaceId)}`, {
    cache: "no-store",
    credentials: "include",
  });
  return handleJson<PlantWorkspace>(res);
}

export async function deleteWorkspaceApi(
  workspaceId: string
): Promise<{ deleted: boolean; workspace_id: string }> {
  const res = await fetch(`${API_BASE}/api/workspaces/${encodeURIComponent(workspaceId)}`, {
    method: "DELETE",
    credentials: "include",
  });
  return handleJson<{ deleted: boolean; workspace_id: string }>(res);
}

// --------------------------------------------------------------------------------------------
// v1.3 Decision Intelligence Upgrade Endpoints (Backtest, Guided Onboarding, Integration Exports)
// --------------------------------------------------------------------------------------------
export function getBacktestTemplateUrl(format: "csv" | "xlsx" = "csv"): string {
  return `${API_BASE}/api/backtest/template?format=${format}`;
}

export async function runBacktestSampleApi(
  currency: Currency,
  dataset?: PlantDataset | null,
  config?: SolverConfig | null
): Promise<BacktestReplayReport> {
  const res = await fetch(`${API_BASE}/api/backtest/replay`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      mode: "sample_30day_log",
      currency,
      dataset: dataset ?? undefined,
      config: config ?? undefined,
    }),
  });
  return handleJson<BacktestReplayReport>(res);
}

export async function uploadBacktestFileApi(
  file: File,
  currency: Currency,
  dataset?: PlantDataset | null,
  config?: SolverConfig | null
): Promise<BacktestReplayReport> {
  const form = new FormData();
  form.append("file", file);
  form.append("currency", currency);
  if (dataset) {
    form.append("dataset", JSON.stringify(dataset));
  }
  if (config) {
    form.append("config", JSON.stringify(config));
  }
  const res = await fetch(`${API_BASE}/api/backtest/replay`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  return handleJson<BacktestReplayReport>(res);
}

export async function generateGuidedWorkspaceApi(
  payload: GuidedSetupRequest
): Promise<GuidedSetupResponse> {
  const res = await fetch(`${API_BASE}/api/onboarding/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  return handleJson<GuidedSetupResponse>(res);
}

export async function downloadIntegrationExportApi(
  format: "xlsx" | "csv" | "json",
  runId?: string | null,
  currency?: Currency
): Promise<Blob> {
  const endpoint =
    format === "xlsx"
      ? "schedule.xlsx"
      : format === "csv"
        ? "schedule.csv"
        : "erp-payload.json";
  const params = new URLSearchParams();
  if (runId) params.set("run_id", runId);
  if (currency) params.set("currency", currency);
  const qs = params.toString() ? `?${params.toString()}` : "";

  const res = await fetch(`${API_BASE}/api/export/${endpoint}${qs}`, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Export ${endpoint} failed (HTTP ${res.status})`);
  }
  return res.blob();
}

// --------------------------------------------------------------------------------------------
// v1.4 Persistence Checkpoints, CTP Rush-Order Quoter & WhatsApp Shift Dispatch Endpoints
// --------------------------------------------------------------------------------------------
export async function fetchCheckpointsApi(seedIfEmpty = true): Promise<CheckpointsListResponse> {
  const res = await fetch(
    `${API_BASE}/api/checkpoints?limit=25&seed_if_empty=${seedIfEmpty ? "true" : "false"}`,
    {
      cache: "no-store",
      credentials: "include",
    }
  );
  return handleJson<CheckpointsListResponse>(res);
}

export async function createCheckpointApi(payload: {
  trigger_source: string;
  title_en: string;
  title_ar: string;
  dataset?: PlantDataset | null;
  config?: SolverConfig | null;
  result?: SolveResult | null;
}): Promise<{
  storage_backend: "postgres" | "sqlite_fallback";
  checkpoint: DecisionCheckpoint;
  checkpoints: DecisionCheckpoint[];
}> {
  const res = await fetch(`${API_BASE}/api/checkpoints`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function restoreCheckpointApi(
  checkpointId: string
): Promise<CheckpointRestoreResponse> {
  const res = await fetch(
    `${API_BASE}/api/checkpoints/${encodeURIComponent(checkpointId)}/restore`,
    {
      method: "POST",
      credentials: "include",
    }
  );
  return handleJson<CheckpointRestoreResponse>(res);
}

export async function quoteCtpRushOrderApi(
  payload: CTPQuoteRequest
): Promise<CTPQuoteResult> {
  const res = await fetch(`${API_BASE}/api/quote/ctp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  return handleJson<CTPQuoteResult>(res);
}

export async function commitCtpRushOrderApi(payload: {
  candidate_order: ProductionOrder;
  dataset?: PlantDataset | null;
  config?: SolverConfig | null;
  workspace_id?: string;
}): Promise<CTPCommitResponse> {
  const res = await fetch(`${API_BASE}/api/quote/ctp/commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  return handleJson<CTPCommitResponse>(res);
}

export async function generateWhatsAppDispatchApi(
  payload: WhatsAppDispatchRequest
): Promise<WhatsAppDispatchResponse> {
  const res = await fetch(`${API_BASE}/api/dispatch/whatsapp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  return handleJson<WhatsAppDispatchResponse>(res);
}

// --------------------------------------------------------------------------------------------
// Admin Solver Engine Switcher & 5-Layer DI Blueprint Export Endpoints
// --------------------------------------------------------------------------------------------
export async function fetchAdminEngineModeApi(): Promise<AdminEngineModeStatus> {
  const res = await fetch(`${API_BASE}/api/admin/engine-mode`, {
    cache: "no-store",
    credentials: "include",
  });
  return handleJson<AdminEngineModeStatus>(res);
}

export async function switchAdminEngineModeApi(payload: {
  engine: EngineOverrideInput;
  dataset?: PlantDataset | null;
  config?: SolverConfig | null;
  workspace_id?: string;
  solve_mode?: SolveMode;
}): Promise<AdminEngineModeSwitchResponse> {
  const res = await fetchWithSolveTimeout(`${API_BASE}/api/admin/engine-mode`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  return handleJson<AdminEngineModeSwitchResponse>(res);
}

export function getDiBlueprintUrl(
  format: "json" | "bpmn_xml" | "dmn_xml" = "json",
  opts?: { includeSolvedCausal?: boolean; workspaceId?: string }
): string {
  const params = new URLSearchParams();
  params.set("format", format);
  if (opts?.includeSolvedCausal) {
    params.set("include_solved_causal", "true");
  }
  if (opts?.workspaceId) {
    params.set("workspace_id", opts.workspaceId);
  }
  return `${API_BASE}/api/di/blueprint?${params.toString()}`;
}

export async function fetchDiBlueprintJsonApi(opts?: {
  includeSolvedCausal?: boolean;
  workspaceId?: string;
}): Promise<DIBlueprintResponse> {
  const res = await fetch(
    getDiBlueprintUrl("json", {
      includeSolvedCausal: opts?.includeSolvedCausal ?? false,
      workspaceId: opts?.workspaceId,
    }),
    {
      cache: "no-store",
      credentials: "include",
    }
  );
  return handleJson<DIBlueprintResponse>(res);
}

export async function downloadDiBlueprintArtifact(
  format: "json" | "bpmn_xml" | "dmn_xml"
): Promise<void> {
  const res = await fetch(getDiBlueprintUrl(format), {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(`Blueprint export failed (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const filename =
    format === "bpmn_xml"
      ? "mini_dios_plastics_workflow.bpmn20.xml"
      : format === "dmn_xml"
      ? "mini_dios_plastics_rules.dmn13.xml"
      : "mini_dios_plastics_di_blueprint.json";
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

// --------------------------------------------------------------------------------------------
// Pilot Workspaces (persistent per access-code owner) & Plant CSV Import
// --------------------------------------------------------------------------------------------
export class PilotApiError extends Error {
  status: number;
  report: CsvImportReport | null;
  constructor(message: string, status: number, report: CsvImportReport | null = null) {
    super(message);
    this.name = "PilotApiError";
    this.status = status;
    this.report = report;
  }
}

async function handlePilot<T>(res: Response): Promise<T> {
  // 401 shares the central session-expiry handling used by every other call (Login Gate, draft kept).
  if (res.ok || res.status === 401) return handleJson<T>(res);
  const raw = await res.text();
  let parsed: unknown;
  try {
    parsed = raw ? JSON.parse(raw) : undefined;
  } catch {
    parsed = undefined;
  }
  let message = `HTTP ${res.status}`;
  let report: CsvImportReport | null = null;
  const detail =
    parsed && typeof parsed === "object" ? (parsed as { detail?: unknown }).detail : undefined;
  if (typeof detail === "string") {
    message = detail;
  } else if (detail && typeof detail === "object") {
    const d = detail as { message?: unknown; report?: CsvImportReport };
    if (typeof d.message === "string") message = d.message;
    if (d.report && typeof d.report === "object") report = d.report;
  }
  throw new PilotApiError(message, res.status, report);
}

export async function listPilotWorkspacesApi(): Promise<PilotWorkspaceList> {
  const res = await fetch(`${API_BASE}/api/pilot-workspaces`, { cache: "no-store", credentials: "include" });
  return handlePilot<PilotWorkspaceList>(res);
}

export async function getPilotWorkspaceApi(id: string): Promise<PilotWorkspaceLoad> {
  const res = await fetch(`${API_BASE}/api/pilot-workspaces/${encodeURIComponent(id)}`, {
    cache: "no-store",
    credentials: "include",
  });
  return handlePilot<PilotWorkspaceLoad>(res);
}

export async function savePilotWorkspaceApi(body: {
  name: string;
  dataset: PlantDataset;
  config?: SolverConfig;
}): Promise<PilotWorkspaceSummary> {
  const res = await fetch(`${API_BASE}/api/pilot-workspaces`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  return handlePilot<PilotWorkspaceSummary>(res);
}

export async function renamePilotWorkspaceApi(id: string, name: string): Promise<PilotWorkspaceSummary> {
  const res = await fetch(`${API_BASE}/api/pilot-workspaces/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ name }),
  });
  return handlePilot<PilotWorkspaceSummary>(res);
}

export async function deletePilotWorkspaceApi(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/pilot-workspaces/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
  });
  await handlePilot<{ deleted: boolean }>(res);
}

export async function validatePlantCsvApi(body: CsvImportRequest): Promise<CsvImportReport> {
  const res = await fetch(`${API_BASE}/api/workspaces/import/validate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  return handlePilot<CsvImportReport>(res);
}

export async function importPilotWorkspaceApi(
  body: CsvImportRequest & { name: string }
): Promise<PilotImportResponse> {
  const res = await fetch(`${API_BASE}/api/pilot-workspaces/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  return handlePilot<PilotImportResponse>(res);
}

export async function downloadPlantCsvTemplate(kind: "presses" | "molds" | "orders"): Promise<void> {
  const res = await fetch(`${API_BASE}/api/workspaces/templates/${kind}.csv`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    throw new PilotApiError(`HTTP ${res.status}`, res.status);
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `mini-dios-${kind}-template.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export async function validatePilotWizardApi(body: PilotWizardRequest): Promise<PilotWizardResponse> {
  const res = await fetch(`${API_BASE}/api/pilot-wizard/validate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  return handlePilot<PilotWizardResponse>(res);
}
