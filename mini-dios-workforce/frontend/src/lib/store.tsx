"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  commitCtpRushOrderApi,
  createCheckpointApi,
  deleteWorkspaceApi,
  deletePilotWorkspaceApi,
  getPilotWorkspaceApi,
  listPilotWorkspacesApi,
  renamePilotWorkspaceApi,
  savePilotWorkspaceApi,
  exportBriefExcel,
  exportDatasetExcel,
  fetchAdminEngineModeApi,
  fetchAuditLog,
  fetchAuditRun,
  fetchAuthMe,
  fetchCheckpointsApi,
  fetchDemoData,
  fetchDiBlueprintJsonApi,
  fetchWorkspaces,
  getWorkspaceApi,
  loginInstantDemoApi,
  loginWithPasscodeApi,
  logoutApi,
  PilotApiError,
  SessionExpiredError,
  resetUnauthorizedLatch,
  setUnauthorizedHandler,
  resetSandboxApi,
  restoreCheckpointApi,
  saveWorkspaceApi,
  solvePlantScheduleApi,
  solveWorkforceApi,
  switchAdminEngineModeApi,
  validateExcelFile,
  validatePlantJson,
} from "./api";
import { COPY } from "./i18n";
import { defaultWizardData } from "./pilotWizard";
import type {
  AppliedScenarioDelta,
  PilotWorkspaceSummary,
  AuditLogItem,
  AuthStatus,
  BacktestReplayReport,
  Currency,
  DecisionCheckpoint,
  DIBlueprintResponse,
  DIBlueprintTab,
  EngineMode,
  EngineOverrideInput,
  FactoryWorker,
  GuidedSetupResponse,
  Lang,
  MachineBreakdown,
  Mold,
  MoldPmLock,
  PinnedScenario,
  PilotListStatus,
  PinnedSlotId,
  PlantDataset,
  PlantPhysicsConfig,
  PlantWorkspace,
  PressMachine,
  ProductionOrder,
  ProjectView,
  ReadinessChecklistItem,
  ResinCode,
  ResinShortage,
  ResinStock,
  ScenarioDisruptions,
  SolveMode,
  SolveResult,
  SolverConfig,
  ValidationReport,
  ViewTab,
  WizardData,
  WizardDraft,
  WorkforceConfig,
  WorkspaceMode,
  WorkspaceSummary,
} from "./types";

export type AskMode = "copilot" | "advisor" | "whatif";
export type QuickModalType = "press" | "mold" | "resin" | "order" | "physics";
export type StudioSubTab = "presses" | "molds" | "resins" | "orders" | "physics";

const STUDIO_STORAGE_KEY = "mini_dios_plastics_studio_v1";
const PINNED_STORAGE_KEY = "mini_dios_plastics_pinned_v1";
const LANG_STORAGE_KEY = "dios_lang_v1";
const CURRENCY_PREF_STORAGE_KEY = "dios_currency_pref_v1";

/** First-visit guesses from the browser: Arabic for Arabic browsers, EGP for visitors in Egypt. */
function browserLocales(): string[] {
  if (typeof navigator === "undefined") return [];
  const list = navigator.languages && navigator.languages.length > 0 ? navigator.languages : [navigator.language];
  return list.filter(Boolean).map((l) => l.toLowerCase());
}

function guessBrowserLang(): Lang | null {
  const locales = browserLocales();
  if (locales.length === 0) return null;
  return locales[0].startsWith("ar") ? "ar" : null;
}

function browserLooksEgyptian(): boolean {
  if (browserLocales().some((l) => l.endsWith("-eg"))) return true;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone === "Africa/Cairo";
  } catch {
    return false;
  }
}
const SOLVE_MODE_STORAGE_KEY = "mini_dios_plastics_solve_mode_v1";
const PIN_SLOTS: PinnedSlotId[] = ["A", "B", "C"];

function storageKeyForSession(base: string, sessionId?: string | null): string {
  if (!sessionId || sessionId === "local") return base;
  return `${base}_${sessionId}`;
}

const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function slugLabel(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/** Studio draft key: stable per client_label (survives session-id rotation); 'local' keeps base. */
function draftStorageKey(
  base: string,
  sessionId?: string | null,
  clientLabel?: string | null
): string {
  if (!sessionId || sessionId === "local") return base;
  const slug = clientLabel ? slugLabel(clientLabel) : "";
  if (!slug) return `${base}_${sessionId}`;
  return `${base}_label_${slug}`;
}

type LabelKind = "shared" | "admin" | "prospect";

/** Shared demo labels (Guided Demo / Executive Demo): read-only, nothing persisted per visitor. */
function isSharedDemoLabel(label: string | null | undefined): boolean {
  const l = (label ?? "").trim().toLowerCase();
  return l === "guided demo" || l === "executive demo";
}

/** shared = Guided/Executive Demo label; admin = admin / local dev / auth disabled; prospect = any other access-code label. */
function computeLabelKind(status: AuthStatus): LabelKind {
  if (!status.auth_enabled) return "admin";
  const label = (status.client_label ?? "").trim().toLowerCase();
  if (isSharedDemoLabel(label)) return "shared";
  if (status.is_admin || label === "admin" || label === "local plant") return "admin";
  return "prospect";
}

/** Technical proof panels (constraint checks, audit trail, decision blueprint) are admin-only. */
export function isAdminAuth(status: AuthStatus): boolean {
  return Boolean(
    status.is_admin || !status.auth_enabled || (status.client_label ?? "").trim().toLowerCase() === "admin"
  );
}

function wizardDraftStorageKey(label: string | null | undefined): string {
  return `dios_pilot_wizard_v1_${slugLabel(label ?? "") || "default"}`;
}

function lastWorkspaceStorageKey(label: string | null | undefined): string {
  return `dios_last_ws_${slugLabel(label ?? "") || "default"}`;
}

function loadWizardDraftFromStorage(label: string | null | undefined): WizardDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(wizardDraftStorageKey(label));
    if (!raw) return null;
    const p = JSON.parse(raw);
    const d = p?.data;
    if (!d || typeof d !== "object" || !d.plant || !Array.isArray(d.presses) || !Array.isArray(d.molds) || !Array.isArray(d.orders) || !d.changeover) {
      return null;
    }
    const base = defaultWizardData();
    const step = Math.min(6, Math.max(1, Number(p.step) || 1));
    const maxStep = Math.min(6, Math.max(step, Number(p.maxStep) || step));
    return {
      step,
      maxStep,
      savedAt: typeof p.savedAt === "number" ? p.savedAt : Date.now(),
      data: {
        plant: { ...base.plant, ...d.plant },
        presses: d.presses,
        molds: d.molds,
        changeover: { ...base.changeover, ...d.changeover },
        orders: d.orders,
      } as WizardData,
    };
  } catch {
    return null;
  }
}

function deriveScenarioLabel(cfg: SolverConfig, lang: Lang): string {
  const sc = cfg.scenarios;
  const isAr = lang === "ar";
  if (sc.machine_breakdowns.length > 0) {
    const bd = sc.machine_breakdowns[0];
    return isAr
      ? `عطل ${bd.machine_id} (${bd.duration_hrs}س)`
      : `${bd.machine_id} Down ${bd.duration_hrs}h`;
  }
  if (sc.resin_shortages.length > 0) {
    const rs = sc.resin_shortages[0];
    return isAr
      ? `صدمة خام ${rs.resin_code}`
      : `${rs.resin_code} Supply Shock`;
  }
  if (sc.rush_orders.length > 0) {
    return isAr
      ? `أمر عاجل (+${sc.rush_orders.length})`
      : `Rush Order (+${sc.rush_orders.length})`;
  }
  if (sc.mold_pm_locks.length > 0) {
    return isAr
      ? `صيانة ${sc.mold_pm_locks[0].mold_id}`
      : `Mold ${sc.mold_pm_locks[0].mold_id} PM Lock`;
  }
  if (cfg.w_changeover_scrap >= 55) {
    return isAr ? "أقل هالك وتنظيف" : "Min Purge & Scrap";
  }
  if (cfg.w_otif >= 55) {
    return isAr ? "صفر تأخير تصدير" : "Exports on time first";
  }
  if (cfg.w_energy_cost >= 45) {
    return isAr ? "توفير الكهرباء" : "Low Energy Cost";
  }
  if (cfg.ramadan_shift_mode) {
    return isAr ? "خطة ورديات رمضان 6س" : "Ramadan 6h Plan";
  }
  if (cfg.avoid_peak_tariff_hrs) {
    return isAr ? "تجنب ذروة الكهرباء" : "Peak Tariff Avoid";
  }
  return isAr ? "الخطة المتوازنة" : "Balanced Plan";
}

const EMPTY_SCENARIOS: ScenarioDisruptions = {
  machine_breakdowns: [],
  resin_shortages: [],
  mold_pm_locks: [],
  rush_orders: [],
  allow_regrind_override_pct: null,
};

export const DEFAULT_PHYSICS: PlantPhysicsConfig = {
  horizon_hrs: 168,
  light_to_dark_purge_mins: 25,
  light_to_dark_purge_kg: 4.0,
  dark_to_light_purge_mins: 135,
  dark_to_light_purge_kg: 32.0,
  incompatible_resin_purge_mins: 180,
  incompatible_resin_purge_kg: 48.0,
  energy_tariff_per_kwh: 0.32,
  peak_tariff_multiplier: 1.4,
  peak_start_hr: 13,
  peak_end_hr: 17,
  holding_cost_per_kg_per_day: 0.05,
  ramadan_shift_hours: 6,
  max_solve_seconds: 5.0,
  weekly_fixed_overhead: 18500,
  scrap_regrind_recovery_pct: 10,
  annual_operating_weeks: 50,
  fg_storage_capacity_tons: 22.0,
  wip_holding_cost_per_ton_day: 85.0,
};

export const DEFAULT_WORKFORCE: WorkforceConfig = {
  shift_length_hrs: 8,
  standard_weekly_hours: 40,
  min_rest_hours: 11,
  min_consecutive_days_off: 1,
  presses_per_operator: 2,
  w_labor_cost: 50,
  w_coverage: 35,
  w_fairness: 15,
};

const DEFAULT_CONFIG: SolverConfig = {
  w_changeover_scrap: 35,
  w_otif: 35,
  w_energy_cost: 15,
  w_working_capital: 15,
  currency: "SAR",
  fx_egp_per_sar: 13.0,
  energy_tariff_per_kwh: 0.32,
  avoid_peak_tariff_hrs: false,
  ramadan_shift_mode: false,
  autonomous_pm_window: false,
  container_sync_enabled: true,
  max_solve_seconds: 5.0,
  random_seed: 42,
  num_workers: 8,
  physics: DEFAULT_PHYSICS,
  workforce: DEFAULT_WORKFORCE,
  scenarios: EMPTY_SCENARIOS,
};

function normalizeConfig(raw?: Partial<SolverConfig> | null): SolverConfig {
  const physics: PlantPhysicsConfig = {
    ...DEFAULT_PHYSICS,
    ...(raw?.physics ?? {}),
  };
  const workforce: WorkforceConfig = {
    ...DEFAULT_WORKFORCE,
    ...(raw?.workforce ?? {}),
  };
  if (raw?.energy_tariff_per_kwh !== undefined && raw?.physics?.energy_tariff_per_kwh === undefined) {
    physics.energy_tariff_per_kwh = raw.energy_tariff_per_kwh;
  }
  if (raw?.max_solve_seconds !== undefined && raw?.physics?.max_solve_seconds === undefined) {
    physics.max_solve_seconds = Math.min(30, Math.max(1, raw.max_solve_seconds));
  }
  return {
    ...DEFAULT_CONFIG,
    ...(raw ?? {}),
    energy_tariff_per_kwh: physics.energy_tariff_per_kwh,
    max_solve_seconds: physics.max_solve_seconds,
    physics,
    workforce,
    scenarios: {
      ...EMPTY_SCENARIOS,
      ...(raw?.scenarios ?? {}),
    },
  };
}

function countDatasetAndPhysicsDiffs(
  ds: PlantDataset | null,
  cfg: SolverConfig,
  baseDs: PlantDataset | null,
  baseCfg: SolverConfig
): number {
  if (!ds || !baseDs) return 0;
  let diffs = 0;

  const diffByKey = <T,>(curr: T[], base: T[], getKey: (item: T) => string) => {
    const bMap = new Map(base.map((item) => [getKey(item), JSON.stringify(item)]));
    const cMap = new Map(curr.map((item) => [getKey(item), JSON.stringify(item)]));
    for (const [k, v] of cMap.entries()) {
      if (bMap.get(k) !== v) diffs += 1;
    }
    for (const k of bMap.keys()) {
      if (!cMap.has(k)) diffs += 1;
    }
  };

  diffByKey(ds.presses, baseDs.presses, (p) => p.machine_id);
  diffByKey(ds.molds, baseDs.molds, (m) => m.mold_id);
  diffByKey(ds.resins, baseDs.resins, (r) => r.resin_code);
  diffByKey(ds.orders, baseDs.orders, (o) => o.order_id);
  diffByKey(ds.workers ?? [], baseDs.workers ?? [], (w) => w.worker_id);

  (Object.keys(DEFAULT_PHYSICS) as (keyof PlantPhysicsConfig)[]).forEach((k) => {
    if (cfg.physics[k] !== baseCfg.physics[k]) diffs += 1;
  });
  if (cfg.fx_egp_per_sar !== baseCfg.fx_egp_per_sar) diffs += 1;

  return diffs;
}

function computeProductionSignature(ds: PlantDataset | null, cfg: SolverConfig): string {
  if (!ds) return "";
  return JSON.stringify({
    presses: ds.presses,
    molds: ds.molds,
    resins: ds.resins,
    orders: ds.orders,
    w_changeover_scrap: cfg.w_changeover_scrap,
    w_otif: cfg.w_otif,
    w_energy_cost: cfg.w_energy_cost,
    w_working_capital: cfg.w_working_capital,
    avoid_peak_tariff_hrs: Boolean(cfg.avoid_peak_tariff_hrs),
    ramadan_shift_mode: Boolean(cfg.ramadan_shift_mode),
    autonomous_pm_window: Boolean(cfg.autonomous_pm_window),
    container_sync_enabled: Boolean(cfg.container_sync_enabled ?? true),
    physics: cfg.physics,
    scenarios: cfg.scenarios,
  });
}

function computeFullSignature(ds: PlantDataset | null, cfg: SolverConfig): string {
  if (!ds) return "";
  return JSON.stringify({
    prod: computeProductionSignature(ds, cfg),
    workers: ds.workers ?? [],
    workforce: cfg.workforce,
  });
}

function buildAppliedScenarioDelta(
  beforeRes: SolveResult | null,
  afterRes: SolveResult,
  beforeDs: PlantDataset | null,
  afterDs: PlantDataset | null,
  afterCfg: SolverConfig,
  prompt?: string
): AppliedScenarioDelta {
  const beforeRiskScore = beforeRes?.risk_radar?.overall_risk_score ?? 0;
  const afterRiskScore = afterRes.risk_radar?.overall_risk_score ?? 0;
  const beforeExportsAtRisk = beforeRes?.risk_radar?.export_at_risk_count ?? 0;
  const afterExportsAtRisk = afterRes.risk_radar?.export_at_risk_count ?? 0;
  const beforeCoveragePct = beforeRes?.workforce?.optimized.kpis.coverage_pct ?? 100;
  const afterCoveragePct = afterRes.workforce?.optimized.kpis.coverage_pct ?? 100;
  const beforeUnderstaffedSlots = beforeRes?.workforce?.optimized.kpis.understaffed_slots ?? 0;
  const afterUnderstaffedSlots = afterRes.workforce?.optimized.kpis.understaffed_slots ?? 0;
  const beforeWorkersCount = beforeDs?.workers?.length ?? 0;
  const afterWorkersCount = afterDs?.workers?.length ?? beforeWorkersCount;
  const beforeScrapKg = beforeRes?.optimized.kpis.purge_scrap_kg ?? 0;
  const afterScrapKg = afterRes.optimized.kpis.purge_scrap_kg ?? 0;
  const beforeExposure = beforeRes?.risk_radar?.total_financial_exposure ?? 0;
  const afterExposure = afterRes.risk_radar?.total_financial_exposure ?? 0;

  let ceilingNoteEn: string | null = null;
  let ceilingNoteAr: string | null = null;

  if (afterUnderstaffedSlots > 0 && afterCfg.workforce.w_coverage >= 80) {
    ceilingNoteEn =
      "Max coverage weight reached — physical headcount ceiling under 48h weekly cap & 11h rest rules. Add relief staff or increase overtime limit to close the remaining gap.";
    ceilingNoteAr =
      "تم الوصول لأقصى وزن تغطية — سقف عدد العمال الحالي وصل للحد الفيزيائي ضمن سقف 48 ساعة وقواعد الراحة. أضف عمالة احتياطية أو ارفع حد الساعات الإضافية لإغلاق الفجوة المتبقية.";
  } else if (afterRes.optimized.kpis.unscheduled_orders > 0) {
    ceilingNoteEn =
      "Physical virgin resin silo ceiling reached — replenish virgin resin stock or increase non-food regrind override to schedule remaining orders.";
    ceilingNoteAr =
      "تم الوصول للسقف الفيزيائي لمخزون الخام البكر — عزّز مخزون الصوامع أو ارفع نسبة الريجريند الصناعي لجدولة الأوامر المتبقية.";
  } else if (afterExportsAtRisk > 0 && afterCfg.w_otif >= 75 && afterExportsAtRisk >= beforeExportsAtRisk) {
    ceilingNoteEn =
      "On-time delivery is already at its highest priority. The remaining tight exports are physically constrained by single-mold exclusivity or pre-drying lead times.";
    ceilingNoteAr =
      "أولوية التسليم في الموعد في أعلى مستوى بالفعل. أوامر التصدير المتبقية مقيدة فيزيائياً بحصرية القالب أو ساعات تجفيف الخام.";
  }

  return {
    id: `delta_${Date.now()}`,
    appliedAt: new Date().toISOString(),
    prompt,
    beforeRiskScore,
    afterRiskScore,
    beforeExportsAtRisk,
    afterExportsAtRisk,
    beforeCoveragePct,
    afterCoveragePct,
    beforeUnderstaffedSlots,
    afterUnderstaffedSlots,
    beforeWorkersCount,
    afterWorkersCount,
    workersAdded: Math.max(0, afterWorkersCount - beforeWorkersCount),
    beforeScrapKg,
    afterScrapKg,
    beforeExposure,
    afterExposure,
    currency: afterRes.currency,
    fxEgpPerSar: afterRes.fx_egp_per_sar ?? 13.0,
    ceilingNoteEn,
    ceilingNoteAr,
  };
}

interface AppState {
  lang: Lang;
  setLang: (l: Lang) => void;
  currency: Currency;
  setCurrency: (c: Currency) => void;
  activeView: ViewTab;
  setActiveView: (v: ViewTab) => void;
  dataset: PlantDataset | null;
  validation: ValidationReport | null;
  config: SolverConfig;
  setConfig: React.Dispatch<React.SetStateAction<SolverConfig>>;
  result: SolveResult | null;
  setResult: React.Dispatch<React.SetStateAction<SolveResult | null>>;
  setValidation: React.Dispatch<React.SetStateAction<ValidationReport | null>>;
  auditRuns: AuditLogItem[];
  refreshAudit: () => Promise<void>;
  loading: boolean;
  exporting: boolean;
  error: string | null;
  clearError: () => void;
  copilotOpen: boolean;
  setCopilotOpen: (open: boolean) => void;
  copilotDraftPrompt: string | null;
  setCopilotDraftPrompt: (prompt: string | null) => void;
  openCopilotWithPrompt: (prompt: string) => void;
  copilotMode: AskMode;
  setCopilotMode: (mode: AskMode) => void;
  openAdvisor: () => void;
  /** Open the Ask drawer on the What-if tab (scenario composer, trade-off weights, rush-order quote). */
  openWhatIf: () => void;
  plantSettingsOpen: boolean;
  setPlantSettingsOpen: (open: boolean) => void;
  tourOpen: boolean;
  startTour: () => void;
  closeTour: () => void;
  dismissedReplanRuns: string[];
  dismissReplanWarning: (runId: string) => void;
  modifiedCount: number;
  loadDemo: (autoSolve?: boolean) => Promise<void>;
  uploadWorkbook: (file: File) => Promise<void>;
  runSolve: (overrideConfig?: SolverConfig, overrideDataset?: PlantDataset | null) => Promise<SolveResult | null>;
  validateAndSolveToView: (targetView?: ViewTab) => Promise<void>;
  toggleRamadanMode: () => Promise<void>;
  togglePeakTariffMode: () => Promise<void>;
  toggleAutonomousPmMode: () => Promise<void>;
  toggleContainerSyncMode: () => Promise<void>;
  // v1.3 Modals & Decision Intelligence state
  backtestModalOpen: boolean;
  setBacktestModalOpen: (open: boolean) => void;
  backtestReport: BacktestReplayReport | null;
  setBacktestReport: React.Dispatch<React.SetStateAction<BacktestReplayReport | null>>;
  onboardingModalOpen: boolean;
  setOnboardingModalOpen: (open: boolean) => void;
  readinessChecklist: ReadinessChecklistItem[] | null;
  applyGuidedWorkspace: (res: GuidedSetupResponse) => void;
  addBreakdown: (bd: MachineBreakdown) => void;
  removeBreakdown: (idx: number) => void;
  addResinShortage: (rs: ResinShortage) => void;
  removeResinShortage: (idx: number) => void;
  addMoldPmLock: (lk: MoldPmLock) => void;
  removeMoldPmLock: (idx: number) => void;
  addRushOrder: (ro: ProductionOrder) => void;
  removeRushOrder: (idx: number) => void;
  setRegrindOverride: (pct: number | null) => void;
  clearAllScenarios: () => Promise<void>;
  applyCopilotScenario: (
    nextCfg: SolverConfig,
    nextRes?: SolveResult | null,
    nextDataset?: PlantDataset | null,
    prompt?: string
  ) => void;
  appliedDelta: AppliedScenarioDelta | null;
  clearAppliedDelta: () => void;
  exportExecutiveBrief: () => Promise<void>;
  exportStudioDataset: () => Promise<void>;
  loadAuditRunById: (runId: string) => Promise<void>;
  // Workspaces & Hub actions
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string;
  loadWorkspaces: () => Promise<void>;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  saveCurrentWorkspaceAs: (name: string) => Promise<void>;
  deleteWorkspace: (workspaceId: string) => Promise<void>;
  createNewBlankPlant: () => void;
  resetCurrentPlantToDemo: () => Promise<void>;
  resetMoldShots: (moldId: string) => void;
  // In-Dashboard Executive Brief Modal
  briefModalOpen: boolean;
  setBriefModalOpen: (open: boolean) => void;
  // Quick-Add / Quick-Edit Modal state
  activeQuickModal: QuickModalType | null;
  quickModalItem: any;
  openQuickModal: (type: QuickModalType, item?: any) => void;
  closeQuickModal: () => void;
  // Studio Sub-Tab navigation
  studioSubTab: StudioSubTab;
  setStudioSubTab: (tab: StudioSubTab) => void;
  navigateToStudioSubTab: (tab: StudioSubTab) => void;
  // Studio CRUD & Profile actions
  upsertPress: (press: PressMachine, originalId?: string) => void;
  deletePress: (machineId: string) => void;
  upsertMold: (mold: Mold, originalId?: string) => void;
  deleteMold: (moldId: string) => void;
  upsertResin: (resin: ResinStock, originalCode?: string) => void;
  deleteResin: (resinCode: ResinCode) => void;
  upsertOrder: (order: ProductionOrder, originalId?: string) => void;
  deleteOrder: (orderId: string) => void;
  updatePhysics: (patch: Partial<PlantPhysicsConfig>) => void;
  importStudioProfile: (profile: { dataset: PlantDataset; config?: Partial<SolverConfig> }) => Promise<void>;
  // Tab 6 Workforce & Shifts actions
  workforceLoading: boolean;
  upsertWorker: (worker: FactoryWorker, originalId?: string) => void;
  deleteWorker: (workerId: string) => void;
  duplicateWorker: (workerId: string) => void;
  toggleWorkerSick: (workerId: string) => void;
  toggleWorkerLeaveDay: (workerId: string, day: number) => void;
  updateWorkforceConfig: (patch: Partial<WorkforceConfig>) => void;
  reOptimizeShifts: (overrideConfig?: SolverConfig, overrideDataset?: PlantDataset | null) => Promise<void>;
  // Part 1: Boardroom Pin & Compare (A / B / C)
  pinnedScenarios: PinnedScenario[];
  pinScenario: (opts?: {
    label?: string;
    replaceSlot?: PinnedSlotId;
    config?: SolverConfig;
    result?: SolveResult;
    dataset?: PlantDataset;
  }) => PinnedSlotId | null;
  renamePinnedScenario: (slot: PinnedSlotId, label: string) => void;
  removePinnedScenario: (slot: PinnedSlotId) => void;
  clearPinnedScenarios: () => void;
  promotePinnedScenario: (slot: PinnedSlotId) => void;
  // Part 2: Hosted Demo Auth Gate & Session Sandbox
  auth: AuthStatus;
  authChecked: boolean;
  sessionExpired: boolean;
  loginWithPasscode: (passcode: string) => Promise<void>;
  loginInstantDemo: () => Promise<void>;
  logout: () => Promise<void>;
  resetHostedSandbox: () => Promise<void>;
  // Pilot workspaces (persistent per access code; never auto-saved)
  pilotWorkspaces: PilotWorkspaceSummary[];
  pilotMaxWorkspaces: number;
  activePilotId: string | null;
  refreshPilotWorkspaces: () => Promise<void>;
  loadPilotWorkspace: (workspaceId: string) => Promise<void>;
  activatePilotPayload: (payload: {
    workspace: PilotWorkspaceSummary;
    dataset: PlantDataset;
    config: SolverConfig;
  }) => Promise<void>;
  savePilotWorkspaceAs: (name: string) => Promise<PilotWorkspaceSummary>;
  renamePilotWorkspace: (workspaceId: string, name: string) => Promise<void>;
  deletePilotWorkspace: (workspaceId: string) => Promise<void>;
  resetToDefaultPlant: () => Promise<void>;
  // Walkthrough vs Brand-New Project
  workspaceMode: WorkspaceMode;
  projectView: ProjectView;
  isSharedDemo: boolean;
  pilotListStatus: PilotListStatus;
  optimizeFailed: boolean;
  solveBlocked: boolean;
  optimizeError: string | null;
  wizardDraftSaveFailed: boolean;
  unsavedProject: boolean;
  retryOptimize: () => Promise<void>;
  retryProspectBootstrap: () => Promise<void>;
  enterWalkthrough: () => Promise<void>;
  startNewProject: () => void;
  openWizard: () => void;
  closeWizard: () => void;
  wizardDraft: WizardDraft | null;
  updateWizardDraft: (fn: (d: WizardDraft) => WizardDraft) => void;
  discardWizardDraft: () => void;
  wizardPhase: "idle" | "saving" | "optimizing";
  completeWizard: (payload: {
    name: string;
    dataset: PlantDataset;
    config: SolverConfig;
  }) => Promise<{ ok: boolean; message?: string }>;
  // v1.4 Decision Checkpoints, CTP Rush-Order Quoter, Executive PDF & WhatsApp Dispatch
  checkpoints: DecisionCheckpoint[];
  storageBackend: "postgres" | "sqlite_fallback";
  checkpointsDrawerOpen: boolean;
  setCheckpointsDrawerOpen: (open: boolean) => void;
  checkpointToast: string | null;
  clearCheckpointToast: () => void;
  refreshCheckpoints: (seedIfEmpty?: boolean) => Promise<void>;
  saveManualCheckpoint: () => Promise<void>;
  restoreCheckpoint: (checkpointId: string) => Promise<void>;
  ctpModalOpen: boolean;
  setCtpModalOpen: (open: boolean) => void;
  commitCtpOrderToSchedule: (candidateOrder: ProductionOrder) => Promise<void>;
  whatsappModalOpen: boolean;
  setWhatsappModalOpen: (open: boolean) => void;
  printReportMode: "brief_owner" | "brief_manager" | "backtest" | null;
  setPrintReportMode: (mode: "brief_owner" | "brief_manager" | "backtest" | null) => void;
  triggerExecutivePdfPrint: (mode: "brief_owner" | "brief_manager" | "backtest") => void;
  // v1.8 Admin Live Solver Engine Switcher
  activeEngine: EngineMode;
  envDefaultEngine: EngineMode;
  isEngineOverride: boolean;
  diStandards: string[];
  engineSwitching: boolean;
  adminPanelOpen: boolean;
  setAdminPanelOpen: (open: boolean) => void;
  switchOptimizationEngine: (target: EngineOverrideInput) => Promise<void>;
  // Tiered CP-SAT solve budget (Deep Optimal 25s / Fast Demo 5s)
  solveMode: SolveMode;
  setSolveMode: (mode: SolveMode) => void;
  // v1.9 Visual Decision Intelligence Blueprint & Causal Trace Inspector
  diBlueprintModalOpen: boolean;
  setDiBlueprintModalOpen: (open: boolean) => void;
  diBlueprintTab: DIBlueprintTab;
  setDiBlueprintTab: (tab: DIBlueprintTab) => void;
  openDiBlueprintInspector: (tab?: DIBlueprintTab) => void;
  diBlueprintData: DIBlueprintResponse | null;
  diBlueprintLoading: boolean;
  diBlueprintError: string | null;
  diBlueprintStale: boolean;
  refreshDiBlueprint: (force?: boolean) => Promise<void>;
}

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, l);
    } catch {
      // Non-fatal
    }
  }, []);
  const [currency, setCurrencyState] = useState<Currency>("SAR");
  const [activeView, setActiveView] = useState<ViewTab>("scope");
  const [dataset, setDataset] = useState<PlantDataset | null>(null);
  const [validation, setValidation] = useState<ValidationReport | null>(null);
  const [config, setConfig] = useState<SolverConfig>(DEFAULT_CONFIG);
  const [result, setResult] = useState<SolveResult | null>(null);
  const [auditRuns, setAuditRuns] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [workforceLoading, setWorkforceLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotDraftPrompt, setCopilotDraftPrompt] = useState<string | null>(null);
  const [appliedDelta, setAppliedDelta] = useState<AppliedScenarioDelta | null>(null);
  const clearAppliedDelta = useCallback(() => setAppliedDelta(null), []);
  const openCopilotWithPrompt = useCallback((prompt: string) => {
    setCopilotDraftPrompt(prompt);
    setCopilotOpen(true);
  }, []);
  const [copilotMode, setCopilotMode] = useState<AskMode>("copilot");
  const openAdvisor = useCallback(() => {
    setCopilotMode("advisor");
    setCopilotOpen(true);
  }, []);
  const openWhatIf = useCallback(() => {
    setCopilotMode("whatif");
    setCopilotOpen(true);
  }, []);
  const [plantSettingsOpen, setPlantSettingsOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const startTour = useCallback(() => setTourOpen(true), []);
  const closeTour = useCallback(() => setTourOpen(false), []);
  const [dismissedReplanRuns, setDismissedReplanRuns] = useState<string[]>([]);
  const dismissReplanWarning = useCallback((runId: string) => {
    setDismissedReplanRuns((prev) => (prev.includes(runId) ? prev : [...prev, runId]));
  }, []);
  const [baselineSnapshot, setBaselineSnapshot] = useState<{
    dataset: PlantDataset | null;
    config: SolverConfig;
  }>({ dataset: null, config: DEFAULT_CONFIG });

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([
    {
      workspace_id: "default",
      name: "Delta & Riyadh Polymer Packaging Plant",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>("default");
  const [pilotWorkspaces, setPilotWorkspaces] = useState<PilotWorkspaceSummary[]>([]);
  const [pilotMaxWorkspaces, setPilotMaxWorkspaces] = useState<number>(10);
  const [activePilotId, setActivePilotId] = useState<string | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("walkthrough");
  const [projectView, setProjectView] = useState<ProjectView>("dashboard");
  const [pilotListStatus, setPilotListStatus] = useState<PilotListStatus>("idle");
  const [optimizeFailed, setOptimizeFailed] = useState(false);
  const [solveBlocked, setSolveBlocked] = useState(false);
  const [optimizeError, setOptimizeError] = useState<string | null>(null);
  const [wizardDraftSaveFailed, setWizardDraftSaveFailed] = useState(false);
  const [unsavedProject, setUnsavedProject] = useState(false);
  const [wizardDraft, setWizardDraft] = useState<WizardDraft | null>(null);
  const [wizardPhase, setWizardPhase] = useState<"idle" | "saving" | "optimizing">("idle");
  const labelKindRef = useRef<LabelKind>("admin");
  const wizardDraftRef = useRef<WizardDraft | null>(null);
  const workspaceModeRef = useRef<WorkspaceMode>("walkthrough");
  const [briefModalOpen, setBriefModalOpen] = useState(false);
  const [backtestModalOpen, setBacktestModalOpen] = useState(false);
  const [backtestReport, setBacktestReport] = useState<BacktestReplayReport | null>(null);
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [readinessChecklist, setReadinessChecklist] = useState<ReadinessChecklistItem[] | null>(null);
  const [activeQuickModal, setActiveQuickModal] = useState<QuickModalType | null>(null);
  const [quickModalItem, setQuickModalItem] = useState<any>(null);
  const [studioSubTab, setStudioSubTab] = useState<StudioSubTab>("presses");
  const [pinnedScenarios, setPinnedScenarios] = useState<PinnedScenario[]>([]);
  const [checkpoints, setCheckpoints] = useState<DecisionCheckpoint[]>([]);
  const [storageBackend, setStorageBackend] = useState<"postgres" | "sqlite_fallback">("sqlite_fallback");
  const [checkpointsDrawerOpen, setCheckpointsDrawerOpen] = useState(false);
  const [checkpointToast, setCheckpointToast] = useState<string | null>(null);
  const clearCheckpointToast = useCallback(() => setCheckpointToast(null), []);
  const [ctpModalOpen, setCtpModalOpen] = useState(false);
  const [whatsappModalOpen, setWhatsappModalOpen] = useState(false);
  const [printReportMode, setPrintReportMode] = useState<"brief_owner" | "brief_manager" | "backtest" | null>(null);
  const [activeEngine, setActiveEngine] = useState<EngineMode>("legacy_cpsat_v1");
  const [envDefaultEngine, setEnvDefaultEngine] = useState<EngineMode>("legacy_cpsat_v1");
  const [isEngineOverride, setIsEngineOverride] = useState<boolean>(false);
  const [diStandards, setDiStandards] = useState<string[]>([
    "BusinessOntology",
    "ArchValidation",
    "DMN",
    "BPMN",
    "DI_CDD",
  ]);
  const [engineSwitching, setEngineSwitching] = useState<boolean>(false);
  const [adminPanelOpen, setAdminPanelOpen] = useState<boolean>(false);
  const [diBlueprintModalOpen, setDiBlueprintModalOpen] = useState<boolean>(false);
  const [diBlueprintTab, setDiBlueprintTab] = useState<DIBlueprintTab>("causal");
  const [diBlueprintData, setDiBlueprintData] = useState<DIBlueprintResponse | null>(null);
  const [diBlueprintLoading, setDiBlueprintLoading] = useState<boolean>(false);
  const [diBlueprintError, setDiBlueprintError] = useState<string | null>(null);
  const [diBlueprintStale, setDiBlueprintStale] = useState<boolean>(true);

  const triggerExecutivePdfPrint = useCallback(
    (mode: "brief_owner" | "brief_manager" | "backtest") => {
      setPrintReportMode(mode);
    },
    []
  );
  const [auth, setAuth] = useState<AuthStatus>({
    auth_enabled: false,
    authenticated: false,
    client_label: null,
    session_id: null,
    instant_demo_enabled: false,
    is_admin: false,
  });
  const [authChecked, setAuthChecked] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const sessionExpiredRef = useRef(false);
  const clientLabelRef = useRef<string | null>(null);
  const isSharedDemo = isSharedDemoLabel(auth.client_label);
  const langRef = useRef<Lang>("en");

  const initializedRef = useRef(false);
  const readyForPersistRef = useRef(false);
  const workspaceSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const draftKey = useCallback(
    () => draftStorageKey(STUDIO_STORAGE_KEY, sessionIdRef.current, clientLabelRef.current),
    []
  );
  const datasetRef = useRef<PlantDataset | null>(null);
  const configRef = useRef<SolverConfig>(DEFAULT_CONFIG);
  const resultRef = useRef<SolveResult | null>(null);
  const lastFullSigRef = useRef<string>("");
  const lastProdSigRef = useRef<string>("");
  const solveSeqRef = useRef<number>(0);
  const [solveMode, setSolveModeState] = useState<SolveMode>("deep_optimal");
  const solveModeRef = useRef<SolveMode>("deep_optimal");
  const setSolveMode = useCallback((mode: SolveMode) => {
    const next: SolveMode = mode === "fast" ? "fast" : "deep_optimal";
    solveModeRef.current = next;
    setSolveModeState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(SOLVE_MODE_STORAGE_KEY, next);
      } catch {
        // Non-fatal (private mode / storage quota)
      }
    }
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const savedLang = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (savedLang === "en" || savedLang === "ar") setLangState(savedLang);
      else {
        const guessed = guessBrowserLang();
        if (guessed) setLangState(guessed);
      }
    } catch {
      // Non-fatal
    }
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(SOLVE_MODE_STORAGE_KEY);
      if (saved === "fast" || saved === "deep_optimal") {
        solveModeRef.current = saved;
        setSolveModeState(saved);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    datasetRef.current = dataset;
  }, [dataset]);
  useEffect(() => {
    configRef.current = config;
  }, [config]);
  useEffect(() => {
    workspaceModeRef.current = workspaceMode;
  }, [workspaceMode]);
  useEffect(() => {
    wizardDraftRef.current = wizardDraft;
  }, [wizardDraft]);

  const flushWizardDraft = useCallback(() => {
    if (typeof window === "undefined") return;
    const label = clientLabelRef.current;
    const d = wizardDraftRef.current;
    if (!label || !d || isSharedDemoLabel(label)) return;
    try {
      window.localStorage.setItem(wizardDraftStorageKey(label), JSON.stringify(d));
      setWizardDraftSaveFailed(false);
    } catch {
      setWizardDraftSaveFailed(true);
    }
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onHide = () => {
      if (document.visibilityState === "hidden") flushWizardDraft();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flushWizardDraft);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flushWizardDraft);
    };
  }, [flushWizardDraft]);

  // Debounced wizard draft autosave (own key per client label; never cleared by logout/401/walkthrough)
  useEffect(() => {
    if (!wizardDraft || typeof window === "undefined") return;
    const label = clientLabelRef.current;
    if (!label || isSharedDemoLabel(label)) return;
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(wizardDraftStorageKey(label), JSON.stringify(wizardDraft));
        setWizardDraftSaveFailed(false);
      } catch {
        setWizardDraftSaveFailed(true);
      }
    }, 400);
    return () => clearTimeout(timer);
    // auth.client_label: a draft edited before the label was known is saved once it is.
  }, [wizardDraft, auth.client_label]);

  useEffect(() => {
    resultRef.current = result;
    if (result?.active_engine) {
      setActiveEngine(result.active_engine);
    }
    if (result) {
      setDiBlueprintStale(true);
    }
  }, [result]);

  const refreshDiBlueprint = useCallback(
    async (force = true) => {
      if (!force && diBlueprintData && !diBlueprintStale) return;
      setDiBlueprintLoading(true);
      setDiBlueprintError(null);
      try {
        const bp = await fetchDiBlueprintJsonApi({
          includeSolvedCausal: false,
          workspaceId: activeWorkspaceId || "default",
        });
        setDiBlueprintData(bp);
        if (bp.optimization_engine) {
          setActiveEngine(bp.optimization_engine);
        }
        setDiBlueprintStale(false);
      } catch (err) {
        setDiBlueprintError(
          err instanceof Error ? err.message : "Failed to load Decision Intelligence blueprint"
        );
      } finally {
        setDiBlueprintLoading(false);
      }
    },
    [activeWorkspaceId, diBlueprintData, diBlueprintStale]
  );

  const openDiBlueprintInspector = useCallback((tab?: DIBlueprintTab) => {
    if (tab) {
      setDiBlueprintTab(tab);
    }
    setDiBlueprintModalOpen(true);
  }, []);

  useEffect(() => {
    if (diBlueprintModalOpen && (diBlueprintStale || !diBlueprintData)) {
      void refreshDiBlueprint(true);
    }
  }, [diBlueprintModalOpen, diBlueprintStale, diBlueprintData, refreshDiBlueprint]);

  const syncEngineStatusFromAuth = useCallback(async (status: AuthStatus) => {
    if (status.active_engine) setActiveEngine(status.active_engine);
    if (status.env_default_engine) setEnvDefaultEngine(status.env_default_engine);
    if (status.is_engine_override !== undefined) setIsEngineOverride(status.is_engine_override);
    const isAdminUser = Boolean(
      status.is_admin ||
        !status.auth_enabled ||
        (status.client_label && status.client_label.toLowerCase() === "admin")
    );
    if (isAdminUser && (!status.auth_enabled || status.authenticated)) {
      try {
        const meta = await fetchAdminEngineModeApi();
        setActiveEngine(meta.active_engine);
        setEnvDefaultEngine(meta.env_default_engine);
        setIsEngineOverride(meta.is_override);
        if (meta.di_standards?.length) setDiStandards(meta.di_standards);
      } catch {
        // Non-fatal
      }
    }
  }, []);

  const markSolvedSignature = useCallback((ds: PlantDataset | null, cfg: SolverConfig) => {
    lastFullSigRef.current = computeFullSignature(ds, cfg);
    lastProdSigRef.current = computeProductionSignature(ds, cfg);
  }, []);

  const setCurrency = useCallback((nextCur: Currency) => {
    setCurrencyState(nextCur);
    setConfig((prev) => ({ ...prev, currency: nextCur }));
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(CURRENCY_PREF_STORAGE_KEY, nextCur);
    } catch {
      // Non-fatal
    }
  }, []);

  // First visit to the demo plant from Egypt: show money in EGP until the visitor picks a currency.
  const currencyGuessDoneRef = useRef(false);
  useEffect(() => {
    if (currencyGuessDoneRef.current || !dataset || workspaceMode !== "walkthrough") return;
    currencyGuessDoneRef.current = true;
    if (typeof window === "undefined") return;
    try {
      if (window.localStorage.getItem(CURRENCY_PREF_STORAGE_KEY)) return;
    } catch {
      return;
    }
    if (currency === "SAR" && browserLooksEgyptian()) {
      setCurrencyState("EGP");
      setConfig((prev) => ({ ...prev, currency: "EGP" }));
    }
  }, [dataset, workspaceMode, currency]);

  useEffect(() => {
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = lang;
  }, [lang]);

  const refreshAudit = useCallback(async () => {
    try {
      const runs = await fetchAuditLog(15);
      setAuditRuns(runs);
    } catch {
      // Non-fatal while backend warms up
    }
  }, []);

  const refreshCheckpoints = useCallback(async (seedIfEmpty = true) => {
    try {
      const res = await fetchCheckpointsApi(seedIfEmpty);
      setCheckpoints(res.checkpoints);
      setStorageBackend(res.storage_backend);
    } catch {
      // Non-fatal while backend warms up
    }
  }, []);

  const scheduleWorkspaceAutoSave = useCallback(
    (nextDs: PlantDataset, nextCfg: SolverConfig) => {
      if (!readyForPersistRef.current) return;
      if (labelKindRef.current === "shared") return;
      if (workspaceSaveTimerRef.current) {
        clearTimeout(workspaceSaveTimerRef.current);
      }
      const wsId = activeWorkspaceId || "default";
      workspaceSaveTimerRef.current = setTimeout(() => {
        void saveWorkspaceApi({
          workspace_id: wsId,
          name: nextDs.name,
          dataset: nextDs,
          config: nextCfg,
        }).catch(() => {
          // Non-fatal; localStorage already holds the latest state
        });
      }, 800);
    },
    [activeWorkspaceId]
  );

  useEffect(() => {
    return () => {
      if (workspaceSaveTimerRef.current) clearTimeout(workspaceSaveTimerRef.current);
    };
  }, []);

  const runSolve = useCallback(
    async (overrideConfig?: SolverConfig, overrideDataset?: PlantDataset | null): Promise<SolveResult | null> => {
      const cfg = normalizeConfig({ ...(overrideConfig ?? configRef.current), currency });
      const ds = overrideDataset !== undefined ? overrideDataset : datasetRef.current;
      if (!ds) return null;
      const seq = ++solveSeqRef.current;
      markSolvedSignature(ds, cfg);
      setLoading(true);
      setError(null);
      try {
        const res = await solvePlantScheduleApi(ds, cfg, solveModeRef.current);
        if (seq === solveSeqRef.current) {
          setResult(res);
          setValidation(res.validation);
        }
        await refreshAudit();
        return res;
      } catch (err) {
        if (seq === solveSeqRef.current) {
          setError(err instanceof Error ? err.message : "The plan could not be updated");
        }
        return null;
      } finally {
        if (seq === solveSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [currency, markSolvedSignature, refreshAudit]
  );

  const loadDemo = useCallback(
    async (autoSolve = true) => {
      const seq = ++solveSeqRef.current;
      const stale = () => seq !== solveSeqRef.current;
      setLoading(true);
      setError(null);
      workspaceModeRef.current = "walkthrough";
      setWorkspaceMode("walkthrough");
      setProjectView("dashboard");
      setOptimizeFailed(false);
      setSolveBlocked(false);
      setUnsavedProject(false);
      try {
        // A prospect's own Studio draft must survive a visit to the sample walkthrough.
        if (typeof window !== "undefined" && labelKindRef.current !== "prospect") {
          window.localStorage.removeItem(draftKey());
        }
        const { dataset: demoDs, default_config } = await fetchDemoData();
        if (stale()) return;
        const nextCfg = normalizeConfig({ ...default_config, currency });
        setDataset(demoDs);
        setConfig(nextCfg);
        setBaselineSnapshot({ dataset: demoDs, config: nextCfg });
        setAppliedDelta(null);
        if (autoSolve) {
          markSolvedSignature(demoDs, nextCfg);
          const solved = await solvePlantScheduleApi(demoDs, nextCfg, solveModeRef.current);
          if (stale()) return;
          setResult(solved);
          setValidation(solved.validation);
        } else {
          const { report } = await validatePlantJson(demoDs, nextCfg);
          if (stale()) return;
          setValidation(report);
        }
        readyForPersistRef.current = true;
        await refreshAudit();
        void loadWorkspaces();
        void refreshCheckpoints(true);
      } catch (err) {
        if (!stale()) setError(err instanceof Error ? err.message : "Failed to load demo plant dataset");
      } finally {
        if (!stale()) setLoading(false);
      }
    },
    [currency, draftKey, markSolvedSignature, refreshAudit]
  );

  const prospectBootstrapRef = useRef<() => Promise<void>>(async () => {});

  const bootstrapSessionData = useCallback(
    async (sid: string | null) => {
      sessionIdRef.current = sid;
      setActivePilotId(null);
      setOptimizeFailed(false);
      setWizardDraft(loadWizardDraftFromStorage(clientLabelRef.current));

      // Restore pinned scenarios for this session
      if (typeof window !== "undefined") {
        try {
          const rawPinned = window.localStorage.getItem(storageKeyForSession(PINNED_STORAGE_KEY, sid));
          if (rawPinned) {
            const parsedPinned = JSON.parse(rawPinned);
            if (Array.isArray(parsedPinned)) {
              setPinnedScenarios(parsedPinned.slice(0, 3) as PinnedScenario[]);
            }
          } else {
            setPinnedScenarios([]);
          }
        } catch {
          setPinnedScenarios([]);
        }
      }

      const restoredAfterExpiry = sessionExpiredRef.current;
      sessionExpiredRef.current = false;
      setSessionExpired(false);

      if (labelKindRef.current === "prospect") {
        // Prospect: never auto-load the sample plant. Saved plants, else the Brand-New Project hub.
        setWorkspaceMode("project");
        setProjectView("hub");
        setPilotListStatus("idle");
        setDataset(null);
        setResult(null);
        setValidation(null);
        await prospectBootstrapRef.current();
        return;
      }
      if (labelKindRef.current === "shared") {
        // Shared demo always lands on the System Walkthrough (no per-visitor draft restore).
        await loadDemo(true);
        return;
      }
      let saved: { dataset: PlantDataset; config: SolverConfig } | null = null;
      if (typeof window !== "undefined") {
        try {
          const raw = window.localStorage.getItem(draftKey());
          if (raw) {
            const parsed = JSON.parse(raw);
            const savedAtMs = typeof parsed?.savedAt === "number" ? parsed.savedAt : null;
            const stale = savedAtMs !== null && Date.now() - savedAtMs > DRAFT_MAX_AGE_MS;
            const labelOk =
              parsed?.clientLabel === undefined ||
              parsed.clientLabel === null ||
              parsed.clientLabel === clientLabelRef.current;
            if (
              !stale &&
              labelOk &&
              parsed?.dataset?.presses && parsed?.dataset?.molds && parsed?.dataset?.resins && parsed?.dataset?.orders
            ) {
              saved = {
                dataset: parsed.dataset as PlantDataset,
                config: normalizeConfig(parsed.config),
              };
            }
          }
        } catch {
          saved = null;
        }
      }

      if (!saved) {
        await loadDemo(true);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        let restoredDs = saved.dataset;
        try {
          const { dataset: demoDs, default_config } = await fetchDemoData();
          setBaselineSnapshot({ dataset: demoDs, config: normalizeConfig(default_config) });
          if (restoredDs.workers === undefined && restoredDs.name === demoDs.name && demoDs.workers) {
            restoredDs = { ...restoredDs, workers: demoDs.workers };
          }
        } catch {
          // Non-fatal
        }

        setDataset(restoredDs);
        setConfig(saved.config);
        setCurrencyState(saved.config.currency);
        const { report } = await validatePlantJson(restoredDs, saved.config);
        setValidation(report);
        if (report.ready) {
          markSolvedSignature(restoredDs, saved.config);
          const solved = await solvePlantScheduleApi(restoredDs, saved.config, solveModeRef.current);
          setResult(solved);
          setValidation(solved.validation);
        }
        readyForPersistRef.current = true;
        if (restoredAfterExpiry) {
          setCheckpointToast(langRef.current === "ar" ? "تمت استعادة المسودة" : "Draft restored");
          setTimeout(() => setCheckpointToast(null), 3000);
        }
        await refreshAudit();
        void loadWorkspaces();
        void refreshCheckpoints(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to restore saved Studio plant state");
      } finally {
        setLoading(false);
      }
    },
    [draftKey, loadDemo, markSolvedSignature, refreshAudit]
  );

  // Initial mount: check auth status first, then bootstrap workspace if authorized
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const init = async () => {
      try {
        const status = await fetchAuthMe();
        clientLabelRef.current = status.client_label;
        labelKindRef.current = computeLabelKind(status);
        setAuth(status);
        setAuthChecked(true);
        void syncEngineStatusFromAuth(status);
        if (!status.auth_enabled || status.authenticated) {
          await bootstrapSessionData(status.session_id);
        }
      } catch {
        // Backend warming up or unreachable in local dev; fallback to open bootstrap
        clientLabelRef.current = "Local Plant";
        labelKindRef.current = "admin";
        setAuth({
          auth_enabled: false,
          authenticated: true,
          client_label: "Local Plant",
          session_id: "local",
          instant_demo_enabled: false,
          is_admin: true,
        });
        setAuthChecked(true);
        await bootstrapSessionData("local");
      }
    };

    void init();
  }, [bootstrapSessionData, syncEngineStatusFromAuth]);

  // Persist Studio edits to localStorage (scoped per session)
  useEffect(() => {
    if (!readyForPersistRef.current || !dataset || typeof window === "undefined") return;
    if (sessionExpiredRef.current) return;
    // Walkthrough what-ifs for a prospect are in-memory only (never overwrite their own project draft).
    if (labelKindRef.current === "prospect" && workspaceMode === "walkthrough") return;
    try {
      window.localStorage.setItem(
        draftKey(),
        JSON.stringify({
          dataset,
          config,
          savedAt: Date.now(),
          clientLabel: clientLabelRef.current,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [dataset, config, draftKey, workspaceMode]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  // Central 401 handling: return to the Login Gate without clearing any local draft.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      flushWizardDraft();
      readyForPersistRef.current = false;
      sessionExpiredRef.current = true;
      setSessionExpired(true);
      setAuth((prev) => ({ ...prev, authenticated: false, is_admin: false }));
      setLoading(false);
      setError(null);
    });
    return () => setUnauthorizedHandler(null);
  }, [flushWizardDraft]);

  // Persist pinned scenarios to localStorage (scoped per session)
  useEffect(() => {
    if (!authChecked || typeof window === "undefined") return;
    if (auth.auth_enabled && !auth.authenticated) return;
    try {
      window.localStorage.setItem(
        storageKeyForSession(PINNED_STORAGE_KEY, sessionIdRef.current),
        JSON.stringify(pinnedScenarios)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [pinnedScenarios, authChecked, auth.auth_enabled, auth.authenticated]);

  // Debounced live pre-solve validation whenever Studio dataset or physics/config changes
  useEffect(() => {
    if (!readyForPersistRef.current || !dataset) return;
    const timer = setTimeout(() => {
      void validatePlantJson(dataset, config)
        .then(({ report }) => setValidation(report))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [dataset, config]);

  const validateAndSolveToView = useCallback(
    async (targetView: ViewTab = "gantt") => {
      if (!dataset) return;
      setLoading(true);
      setError(null);
      try {
        const cfg = normalizeConfig({ ...config, currency });
        const { report } = await validatePlantJson(dataset, cfg);
        setValidation(report);
        if (!report.ready) {
          setError(
            lang === "ar"
              ? `يوجد ${report.error_count} خطأ يمنع التشغيل — راجع شريط التشخيص أدناه.`
              : `Pre-solve validation found ${report.error_count} blocking error(s). Fix them before solving.`
          );
          return;
        }
        markSolvedSignature(dataset, cfg);
        const res = await solvePlantScheduleApi(dataset, cfg, solveModeRef.current);
        setResult(res);
        setValidation(res.validation);
        setActiveView(targetView);
        await refreshAudit();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Validation / Optimization failed");
      } finally {
        setLoading(false);
      }
    },
    [config, currency, dataset, lang, markSolvedSignature, refreshAudit]
  );

  const uploadWorkbook = useCallback(
    async (file: File) => {
      setLoading(true);
      setError(null);
      try {
        const { dataset: parsed, report } = await validateExcelFile(file, config);
        setDataset(parsed);
        setBaselineSnapshot({ dataset: parsed, config });
        setValidation(report);
        setResult(null);
        readyForPersistRef.current = true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Excel workbook validation failed");
      } finally {
        setLoading(false);
      }
    },
    [config]
  );

  const toggleRamadanMode = useCallback(async () => {
    const nextCfg: SolverConfig = { ...config, ramadan_shift_mode: !config.ramadan_shift_mode };
    setConfig(nextCfg);
    if (dataset) {
      await runSolve(nextCfg, dataset);
    }
  }, [config, dataset, runSolve]);

  const togglePeakTariffMode = useCallback(async () => {
    const nextCfg: SolverConfig = { ...config, avoid_peak_tariff_hrs: !config.avoid_peak_tariff_hrs };
    setConfig(nextCfg);
    if (dataset) {
      await runSolve(nextCfg, dataset);
    }
  }, [config, dataset, runSolve]);

  const toggleAutonomousPmMode = useCallback(async () => {
    const nextCfg: SolverConfig = { ...config, autonomous_pm_window: !config.autonomous_pm_window };
    setConfig(nextCfg);
    if (dataset) {
      await runSolve(nextCfg, dataset);
    }
  }, [config, dataset, runSolve]);

  const toggleContainerSyncMode = useCallback(async () => {
    const nextCfg: SolverConfig = {
      ...config,
      container_sync_enabled: !(config.container_sync_enabled ?? true),
    };
    setConfig(nextCfg);
    if (dataset) {
      await runSolve(nextCfg, dataset);
    }
  }, [config, dataset, runSolve]);

  const addBreakdown = useCallback((bd: MachineBreakdown) => {
    setConfig((prev) => ({
      ...prev,
      scenarios: {
        ...prev.scenarios,
        machine_breakdowns: [...prev.scenarios.machine_breakdowns, bd],
      },
    }));
  }, []);

  const removeBreakdown = useCallback((idx: number) => {
    setConfig((prev) => ({
      ...prev,
      scenarios: {
        ...prev.scenarios,
        machine_breakdowns: prev.scenarios.machine_breakdowns.filter((_, i) => i !== idx),
      },
    }));
  }, []);

  const addResinShortage = useCallback((rs: ResinShortage) => {
    setConfig((prev) => ({
      ...prev,
      scenarios: {
        ...prev.scenarios,
        resin_shortages: [
          ...prev.scenarios.resin_shortages.filter((x) => x.resin_code !== rs.resin_code),
          rs,
        ],
      },
    }));
  }, []);

  const removeResinShortage = useCallback((idx: number) => {
    setConfig((prev) => ({
      ...prev,
      scenarios: {
        ...prev.scenarios,
        resin_shortages: prev.scenarios.resin_shortages.filter((_, i) => i !== idx),
      },
    }));
  }, []);

  const addMoldPmLock = useCallback((lk: MoldPmLock) => {
    setConfig((prev) => ({
      ...prev,
      scenarios: {
        ...prev.scenarios,
        mold_pm_locks: [
          ...prev.scenarios.mold_pm_locks.filter((x) => x.mold_id !== lk.mold_id),
          lk,
        ],
      },
    }));
  }, []);

  const removeMoldPmLock = useCallback((idx: number) => {
    setConfig((prev) => ({
      ...prev,
      scenarios: {
        ...prev.scenarios,
        mold_pm_locks: prev.scenarios.mold_pm_locks.filter((_, i) => i !== idx),
      },
    }));
  }, []);

  const addRushOrder = useCallback((ro: ProductionOrder) => {
    setConfig((prev) => ({
      ...prev,
      scenarios: {
        ...prev.scenarios,
        rush_orders: [...prev.scenarios.rush_orders, ro],
      },
    }));
  }, []);

  const removeRushOrder = useCallback((idx: number) => {
    setConfig((prev) => ({
      ...prev,
      scenarios: {
        ...prev.scenarios,
        rush_orders: prev.scenarios.rush_orders.filter((_, i) => i !== idx),
      },
    }));
  }, []);

  const setRegrindOverride = useCallback((pct: number | null) => {
    setConfig((prev) => ({
      ...prev,
      scenarios: {
        ...prev.scenarios,
        allow_regrind_override_pct: pct,
      },
    }));
  }, []);

  const clearAllScenarios = useCallback(async () => {
    const nextCfg: SolverConfig = { ...config, scenarios: EMPTY_SCENARIOS };
    setConfig(nextCfg);
    if (dataset) {
      await runSolve(nextCfg, dataset);
    }
  }, [config, dataset, runSolve]);

  const applyCopilotScenario = useCallback(
    (
      nextCfg: SolverConfig,
      nextRes?: SolveResult | null,
      nextDataset?: PlantDataset | null,
      prompt?: string
    ) => {
      const beforeRes = resultRef.current;
      const beforeDs = datasetRef.current;
      const effectiveDataset = nextDataset ?? beforeDs;
      const normalized = normalizeConfig({ ...nextCfg, currency });

      if (effectiveDataset) {
        markSolvedSignature(effectiveDataset, normalized);
      }
      if (nextDataset) {
        setDataset(nextDataset);
      }
      setConfig(normalized);

      if (nextRes) {
        setResult(nextRes);
        setValidation(nextRes.validation);
        const delta = buildAppliedScenarioDelta(
          beforeRes,
          nextRes,
          beforeDs,
          effectiveDataset,
          normalized,
          prompt
        );
        setAppliedDelta(delta);
        if (effectiveDataset) {
          scheduleWorkspaceAutoSave(effectiveDataset, normalized);
          void createCheckpointApi({
            trigger_source: "copilot",
            title_en: prompt ? `Copilot Applied: ${prompt.slice(0, 72)}` : "Copilot Scenario Applied",
            title_ar: prompt ? `تطبيق المساعد: ${prompt.slice(0, 72)}` : "تطبيق سيناريو مساعد العمليات",
            dataset: effectiveDataset,
            config: normalized,
            result: nextRes,
          })
            .then((cpRes) => {
              setCheckpoints(cpRes.checkpoints);
              setStorageBackend(cpRes.storage_backend);
            })
            .catch(() => {});
        }
        void refreshAudit();
      } else {
        void runSolve(normalized, effectiveDataset).then((solved) => {
          if (solved) {
            const delta = buildAppliedScenarioDelta(
              beforeRes,
              solved,
              beforeDs,
              effectiveDataset,
              normalized,
              prompt
            );
            setAppliedDelta(delta);
          }
        });
      }
    },
    [currency, markSolvedSignature, refreshAudit, runSolve, scheduleWorkspaceAutoSave]
  );

  const exportExecutiveBrief = useCallback(async () => {
    if (!result) return;
    setExporting(true);
    setError(null);
    try {
      const blob = await exportBriefExcel(result.run_id, currency, result, dataset, { ...config, currency });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mini_dios_plastics_brief_${result.run_id}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to export executive brief");
    } finally {
      setExporting(false);
    }
  }, [config, currency, dataset, result]);

  const exportStudioDataset = useCallback(async () => {
    if (!dataset) return;
    setExporting(true);
    setError(null);
    try {
      const blob = await exportDatasetExcel(dataset);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mini_dios_plastics_plant_data.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to export dataset workbook");
    } finally {
      setExporting(false);
    }
  }, [dataset]);

  const loadAuditRunById = useCallback(async (runId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAuditRun(runId);
      const nextCfg = normalizeConfig(res.audit.config);
      markSolvedSignature(datasetRef.current, nextCfg);
      setResult(res);
      setConfig(nextCfg);
      setValidation(res.validation);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit run");
    } finally {
      setLoading(false);
    }
  }, [markSolvedSignature]);

  // ---- Studio CRUD Operations -----------------------------------------------------------
  const upsertPress = useCallback((press: PressMachine, originalId?: string) => {
    setDataset((prev) => {
      if (!prev) return prev;
      const targetKey = originalId ?? press.machine_id;
      const exists = prev.presses.some((p) => p.machine_id === targetKey);
      const presses = exists
        ? prev.presses.map((p) => (p.machine_id === targetKey ? press : p))
        : [...prev.presses, press];
      const molds =
        originalId && originalId !== press.machine_id
          ? prev.molds.map((m) => ({
              ...m,
              compatible_machines: m.compatible_machines.map((mid) =>
                mid === originalId ? press.machine_id : mid
              ),
            }))
          : prev.molds;
      return { ...prev, presses, molds };
    });
  }, []);

  const deletePress = useCallback((machineId: string) => {
    setDataset((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        presses: prev.presses.filter((p) => p.machine_id !== machineId),
        molds: prev.molds.map((m) => ({
          ...m,
          compatible_machines: m.compatible_machines.filter((mid) => mid !== machineId),
        })),
      };
    });
  }, []);

  const upsertMold = useCallback((mold: Mold, originalId?: string) => {
    setDataset((prev) => {
      if (!prev) return prev;
      const targetKey = originalId ?? mold.mold_id;
      const exists = prev.molds.some((m) => m.mold_id === targetKey);
      const molds = exists
        ? prev.molds.map((m) => (m.mold_id === targetKey ? mold : m))
        : [...prev.molds, mold];
      const orders =
        originalId && originalId !== mold.mold_id
          ? prev.orders.map((o) => (o.mold_id === originalId ? { ...o, mold_id: mold.mold_id } : o))
          : prev.orders;
      return { ...prev, molds, orders };
    });
  }, []);

  const deleteMold = useCallback((moldId: string) => {
    setDataset((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        molds: prev.molds.filter((m) => m.mold_id !== moldId),
      };
    });
  }, []);

  const upsertResin = useCallback((resin: ResinStock, originalCode?: string) => {
    setDataset((prev) => {
      if (!prev) return prev;
      const targetKey = originalCode ?? resin.resin_code;
      const exists = prev.resins.some((r) => r.resin_code === targetKey);
      const resins = exists
        ? prev.resins.map((r) => (r.resin_code === targetKey ? resin : r))
        : [...prev.resins, resin];
      const orders =
        originalCode && originalCode !== resin.resin_code
          ? prev.orders.map((o) => (o.resin_code === originalCode ? { ...o, resin_code: resin.resin_code } : o))
          : prev.orders;
      return { ...prev, resins, orders };
    });
  }, []);

  const deleteResin = useCallback((resinCode: ResinCode) => {
    setDataset((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        resins: prev.resins.filter((r) => r.resin_code !== resinCode),
      };
    });
  }, []);

  const upsertOrder = useCallback((order: ProductionOrder, originalId?: string) => {
    setDataset((prev) => {
      if (!prev) return prev;
      const targetKey = originalId ?? order.order_id;
      const exists = prev.orders.some((o) => o.order_id === targetKey);
      const orders = exists
        ? prev.orders.map((o) => (o.order_id === targetKey ? order : o))
        : [...prev.orders, order];
      return { ...prev, orders };
    });
  }, []);

  const deleteOrder = useCallback((orderId: string) => {
    setDataset((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        orders: prev.orders.filter((o) => o.order_id !== orderId),
      };
    });
  }, []);

  const updatePhysics = useCallback((patch: Partial<PlantPhysicsConfig>) => {
    setConfig((prev) => {
      const nextPhysics: PlantPhysicsConfig = { ...prev.physics, ...patch };
      return {
        ...prev,
        energy_tariff_per_kwh: nextPhysics.energy_tariff_per_kwh,
        max_solve_seconds: nextPhysics.max_solve_seconds,
        physics: nextPhysics,
      };
    });
  }, []);

  // ---- Tab 6: Floor Workforce CRUD + Auto-Save to Active Workspace + Quick Re-Solve ------
  const upsertWorker = useCallback(
    (worker: FactoryWorker, originalId?: string) => {
      setDataset((prev) => {
        if (!prev) return prev;
        const curr = prev.workers ?? [];
        const targetKey = originalId ?? worker.worker_id;
        const exists = curr.some((w) => w.worker_id === targetKey);
        const workers = exists
          ? curr.map((w) => (w.worker_id === targetKey ? worker : w))
          : [...curr, worker];
        const nextDs = { ...prev, workers };
        scheduleWorkspaceAutoSave(nextDs, config);
        return nextDs;
      });
    },
    [config, scheduleWorkspaceAutoSave]
  );

  const deleteWorker = useCallback(
    (workerId: string) => {
      setDataset((prev) => {
        if (!prev) return prev;
        const workers = (prev.workers ?? []).filter((w) => w.worker_id !== workerId);
        const nextDs = { ...prev, workers };
        scheduleWorkspaceAutoSave(nextDs, config);
        return nextDs;
      });
    },
    [config, scheduleWorkspaceAutoSave]
  );

  const duplicateWorker = useCallback(
    (workerId: string) => {
      setDataset((prev) => {
        if (!prev) return prev;
        const curr = prev.workers ?? [];
        const src = curr.find((w) => w.worker_id === workerId);
        if (!src) return prev;
        const existingIds = new Set(curr.map((w) => w.worker_id));
        const prefix = src.worker_id.split("-")[0] || "WK";
        let n = curr.length + 1;
        let nextId = `${prefix}-${String(n).padStart(2, "0")}`;
        while (existingIds.has(nextId)) {
          n += 1;
          nextId = `${prefix}-${String(n).padStart(2, "0")}`;
        }
        const clone: FactoryWorker = {
          ...src,
          worker_id: nextId,
          name: `${src.name} (Copy)`,
          approved_leave_days: [...src.approved_leave_days],
          certified_machine_ids:
            src.certified_machine_ids === "ALL" ? "ALL" : [...src.certified_machine_ids],
        };
        const nextDs = { ...prev, workers: [...curr, clone] };
        scheduleWorkspaceAutoSave(nextDs, config);
        return nextDs;
      });
    },
    [config, scheduleWorkspaceAutoSave]
  );

  const toggleWorkerSick = useCallback(
    (workerId: string) => {
      setDataset((prev) => {
        if (!prev) return prev;
        const workers = (prev.workers ?? []).map((w) =>
          w.worker_id === workerId
            ? { ...w, status: (w.status === "sick" ? "active" : "sick") as FactoryWorker["status"] }
            : w
        );
        const nextDs = { ...prev, workers };
        scheduleWorkspaceAutoSave(nextDs, config);
        return nextDs;
      });
    },
    [config, scheduleWorkspaceAutoSave]
  );

  const toggleWorkerLeaveDay = useCallback(
    (workerId: string, day: number) => {
      setDataset((prev) => {
        if (!prev) return prev;
        const workers = (prev.workers ?? []).map((w) => {
          if (w.worker_id !== workerId) return w;
          const has = w.approved_leave_days.includes(day);
          const nextDays = has
            ? w.approved_leave_days.filter((d) => d !== day)
            : [...w.approved_leave_days, day].sort((a, b) => a - b);
          return { ...w, approved_leave_days: nextDays };
        });
        const nextDs = { ...prev, workers };
        scheduleWorkspaceAutoSave(nextDs, config);
        return nextDs;
      });
    },
    [config, scheduleWorkspaceAutoSave]
  );

  const updateWorkforceConfig = useCallback(
    (patch: Partial<WorkforceConfig>) => {
      setConfig((prev) => {
        const nextCfg: SolverConfig = {
          ...prev,
          workforce: { ...prev.workforce, ...patch },
        };
        if (dataset) {
          scheduleWorkspaceAutoSave(dataset, nextCfg);
        }
        return nextCfg;
      });
    },
    [dataset, scheduleWorkspaceAutoSave]
  );

  const reOptimizeShifts = useCallback(
    async (overrideConfig?: SolverConfig, overrideDataset?: PlantDataset | null) => {
      const ds = overrideDataset !== undefined ? overrideDataset : datasetRef.current;
      if (!ds) return;
      const cfg = normalizeConfig({ ...(overrideConfig ?? configRef.current), currency });
      const activeResult = resultRef.current;
      lastFullSigRef.current = computeFullSignature(ds, cfg);
      setWorkforceLoading(true);
      setError(null);
      try {
        if (!activeResult) {
          markSolvedSignature(ds, cfg);
          const solved = await solvePlantScheduleApi(ds, cfg, solveModeRef.current);
          setResult(solved);
          setValidation(solved.validation);
          return;
        }
        const { workforce, financials, risk_radar } = await solveWorkforceApi(ds, cfg, activeResult);
        setResult((prev) =>
          prev
            ? {
                ...prev,
                workforce,
                financials,
                ...(risk_radar !== undefined ? { risk_radar } : {}),
              }
            : prev
        );
        // Also refresh validation summary counts
        validatePlantJson(ds, cfg)
          .then(({ report }) => setValidation(report))
          .catch(() => {});
      } catch (err) {
        setError(err instanceof Error ? err.message : "Workforce shift optimization failed");
      } finally {
        setWorkforceLoading(false);
      }
    },
    [currency, markSolvedSignature]
  );

  // Automatic lockstep re-solve whenever dataset or config changes outside explicit runSolve/applyCopilotScenario
  useEffect(() => {
    if (!readyForPersistRef.current || !dataset) return;
    if (dataset.presses.length === 0 || dataset.orders.length === 0) return;

    const fullSig = computeFullSignature(dataset, config);
    if (fullSig === lastFullSigRef.current) return;

    const prodSig = computeProductionSignature(dataset, config);
    const isWorkforceOnlyChange = prodSig === lastProdSigRef.current && resultRef.current !== null;

    const timer = setTimeout(() => {
      if (isWorkforceOnlyChange) {
        void reOptimizeShifts(config, dataset);
      } else {
        void validatePlantJson(dataset, config)
          .then(({ report }) => {
            setValidation(report);
            if (report.ready) {
              void runSolve(config, dataset);
            }
          })
          .catch(() => {});
      }
    }, isWorkforceOnlyChange ? 250 : 350);

    return () => clearTimeout(timer);
  }, [dataset, config, reOptimizeShifts, runSolve]);

  const importStudioProfile = useCallback(
    async (profile: { dataset: PlantDataset; config?: Partial<SolverConfig> }) => {
      setLoading(true);
      setError(null);
      try {
        const nextCfg = normalizeConfig(profile.config ?? config);
        setDataset(profile.dataset);
        setConfig(nextCfg);
        setCurrencyState(nextCfg.currency);
        const { report } = await validatePlantJson(profile.dataset, nextCfg);
        setValidation(report);
        readyForPersistRef.current = true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to import Studio profile JSON");
      } finally {
        setLoading(false);
      }
    },
    [config]
  );

  const resetMoldShots = useCallback((moldId: string) => {
    setDataset((prev) => {
      if (!prev) return prev;
      const molds = prev.molds.map((m) =>
        m.mold_id === moldId ? { ...m, current_shots: 0 } : m
      );
      const nextDs = { ...prev, molds };
      validatePlantJson(nextDs, config)
        .then(({ report }) => setValidation(report))
        .catch(() => {});
      return nextDs;
    });
  }, [config]);

  const navigateToStudioSubTab = useCallback((sub: StudioSubTab) => {
    setStudioSubTab(sub);
    setActiveView("studio");
  }, []);

  const openQuickModal = useCallback((type: QuickModalType, item?: any) => {
    setActiveQuickModal(type);
    setQuickModalItem(item ?? null);
  }, []);

  const closeQuickModal = useCallback(() => {
    setActiveQuickModal(null);
    setQuickModalItem(null);
  }, []);

  const loadWorkspaces = useCallback(async () => {
    try {
      const list = await fetchWorkspaces();
      if (list && list.length > 0) {
        setWorkspaces(list);
      }
    } catch {
      // Backend warming up or offline
    }
  }, []);

  const applyGuidedWorkspace = useCallback(
    (res: GuidedSetupResponse) => {
      const nextCfg = normalizeConfig(res.config);
      markSolvedSignature(res.dataset, nextCfg);
      setDataset(res.dataset);
      setConfig(nextCfg);
      setCurrencyState(nextCfg.currency);
      setResult(res.result);
      setValidation(res.result.validation);
      setActiveWorkspaceId(res.workspace_id);
      setReadinessChecklist(res.readiness_checklist);
      setAppliedDelta(null);
      readyForPersistRef.current = true;
      void loadWorkspaces();
      void refreshAudit();
    },
    [loadWorkspaces, markSolvedSignature, refreshAudit]
  );

  const switchWorkspace = useCallback(
    async (wsId: string) => {
      setLoading(true);
      setError(null);
      try {
        const ws = await getWorkspaceApi(wsId);
        const nextCfg = normalizeConfig(ws.config);
        markSolvedSignature(ws.dataset, nextCfg);
        setDataset(ws.dataset);
        setConfig(nextCfg);
        setCurrencyState(nextCfg.currency);
        setActiveWorkspaceId(ws.workspace_id);
        setAppliedDelta(null);
        const { report } = await validatePlantJson(ws.dataset, nextCfg);
        setValidation(report);
        if (report.ready) {
          const solved = await solvePlantScheduleApi(ws.dataset, nextCfg, solveModeRef.current);
          setResult(solved);
          setValidation(solved.validation);
        } else {
          setResult(null);
        }
        readyForPersistRef.current = true;
        await refreshAudit();
      } catch (err) {
        setError(err instanceof Error ? err.message : `Failed to switch to workspace ${wsId}`);
      } finally {
        setLoading(false);
      }
    },
    [markSolvedSignature, refreshAudit]
  );

  // ---- Pilot workspaces (explicit save/load only; no auto-save) -------------------------------
  const friendlySolveError = useCallback(
    (err: unknown, fallback: string): string => {
      const msg = err instanceof Error ? err.message : fallback;
      if (/solver_busy|HTTP 429/i.test(msg)) return COPY[lang].solverBusyMsg;
      return msg;
    },
    [lang]
  );

  const refreshPilotWorkspaces = useCallback(async () => {
    // Shared demo labels can never own saved workspaces: skip the request the backend would 403.
    if (isSharedDemoLabel(clientLabelRef.current)) {
      setPilotWorkspaces([]);
      return;
    }
    try {
      const res = await listPilotWorkspacesApi();
      setPilotWorkspaces(res.workspaces ?? []);
      if (typeof res.max_workspaces === "number") setPilotMaxWorkspaces(res.max_workspaces);
    } catch {
      // Shared guided-demo label (403) or backend warming up: keep list empty
    }
  }, []);

  /** Loads a saved/created pilot plant, validates and solves it. Returns true when a plan was produced. */
  const activateInternal = useCallback(
    async (
      payload: { workspace: PilotWorkspaceSummary; dataset: PlantDataset; config: SolverConfig },
      quiet = false
    ): Promise<boolean> => {
      const seq = ++solveSeqRef.current;
      const stale = () => seq !== solveSeqRef.current;
      setLoading(true);
      setError(null);
      setOptimizeFailed(false);
      setSolveBlocked(false);
      setOptimizeError(null);
      setUnsavedProject(false);
      let loaded = false;
      let solvedOk = false;
      let attemptedAndThrew = false;
      let blocked = false;
      try {
        const nextCfg = normalizeConfig(payload.config);
        markSolvedSignature(payload.dataset, nextCfg);
        setDataset(payload.dataset);
        setConfig(nextCfg);
        setCurrencyState(nextCfg.currency);
        setActivePilotId(payload.workspace.workspace_id);
        setAppliedDelta(null);
        loaded = true;
        readyForPersistRef.current = true;
        if (typeof window !== "undefined" && payload.workspace.workspace_id !== "local-session") {
          try {
            window.localStorage.setItem(lastWorkspaceStorageKey(clientLabelRef.current), payload.workspace.workspace_id);
          } catch {
            // Non-fatal
          }
        }
        const { report } = await validatePlantJson(payload.dataset, nextCfg);
        if (stale()) return false;
        setValidation(report);
        if (report.ready) {
          try {
            const solved = await solvePlantScheduleApi(payload.dataset, nextCfg, solveModeRef.current);
            if (stale()) return false;
            setResult(solved);
            setValidation(solved.validation);
            solvedOk = true;
          } catch (solveErr) {
            attemptedAndThrew = true;
            throw solveErr;
          }
        } else {
          blocked = true;
          setResult(null);
        }
        await refreshAudit();
      } catch (err) {
        if (stale()) return false;
        if (!(err instanceof SessionExpiredError)) {
          const text = friendlySolveError(err, "Failed to load pilot workspace");
          if (!quiet) setError(text);
          setOptimizeError(text);
        }
      } finally {
        if (!stale()) {
          if (loaded) {
            workspaceModeRef.current = "project";
            setWorkspaceMode("project");
            setProjectView("dashboard");
            if (blocked) setSolveBlocked(true);
            else if (!solvedOk && attemptedAndThrew) setOptimizeFailed(true);
          }
          setLoading(false);
        }
      }
      return solvedOk;
    },
    [markSolvedSignature, refreshAudit, friendlySolveError]
  );

  const activatePilotPayload = useCallback(
    async (payload: { workspace: PilotWorkspaceSummary; dataset: PlantDataset; config: SolverConfig }) => {
      await activateInternal(payload);
    },
    [activateInternal]
  );

  const loadPilotWorkspace = useCallback(
    async (workspaceId: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await getPilotWorkspaceApi(workspaceId);
        await activatePilotPayload(res);
      } catch (err) {
        setError(friendlySolveError(err, "Failed to load pilot workspace"));
        setLoading(false);
      }
    },
    [activatePilotPayload, friendlySolveError]
  );

  const savePilotWorkspaceAs = useCallback(
    async (name: string): Promise<PilotWorkspaceSummary> => {
      if (!datasetRef.current) throw new Error("No dataset loaded");
      const summary = await savePilotWorkspaceApi({
        name: name.trim(),
        dataset: datasetRef.current,
        config: configRef.current,
      });
      setActivePilotId(summary.workspace_id);
      await refreshPilotWorkspaces();
      return summary;
    },
    [refreshPilotWorkspaces]
  );

  const renamePilotWorkspace = useCallback(
    async (workspaceId: string, name: string) => {
      await renamePilotWorkspaceApi(workspaceId, name.trim());
      await refreshPilotWorkspaces();
    },
    [refreshPilotWorkspaces]
  );

  const deletePilotWorkspace = useCallback(
    async (workspaceId: string) => {
      await deletePilotWorkspaceApi(workspaceId);
      setActivePilotId((cur) => (cur === workspaceId ? null : cur));
      await refreshPilotWorkspaces();
    },
    [refreshPilotWorkspaces]
  );

  // ---- Walkthrough / Brand-New Project / Pilot Input Wizard --------------------------------
  const prospectBootstrap = useCallback(async () => {
    setPilotListStatus("idle");
    let list: { workspaces: PilotWorkspaceSummary[]; max_workspaces: number } | null = null;
    let status: PilotListStatus = "unavailable";
    for (let attempt = 0; attempt < 2; attempt++) {
      if (isSharedDemoLabel(clientLabelRef.current)) {
        status = "forbidden";
        break;
      }
      try {
        list = await listPilotWorkspacesApi();
        status = "ok";
        break;
      } catch (err) {
        if (err instanceof SessionExpiredError) return;
        if (err instanceof PilotApiError && err.status === 403) {
          status = "forbidden";
          break;
        }
        if (attempt === 0) await new Promise((r) => setTimeout(r, 3000));
      }
    }
    setWorkspaceMode("project");
    const workspacesList = list?.workspaces ?? [];
    // Keep the list status "idle" (spinner only) while a returning prospect's saved plant loads,
    // so the Brand-New Project hub never flashes before their dashboard.
    const loadingSaved = status === "ok" && workspacesList.length > 0;
    if (!loadingSaved) setPilotListStatus(status);
    setPilotWorkspaces(workspacesList);
    if (list && typeof list.max_workspaces === "number") setPilotMaxWorkspaces(list.max_workspaces);
    if (status === "ok" && workspacesList.length > 0) {
      let targetId: string | null = null;
      try {
        const last = window.localStorage.getItem(lastWorkspaceStorageKey(clientLabelRef.current));
        if (last && workspacesList.some((w) => w.workspace_id === last)) targetId = last;
      } catch {
        targetId = null;
      }
      if (!targetId) {
        targetId = [...workspacesList].sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""))[0].workspace_id;
      }
      setLoading(true);
      try {
        const res = await getPilotWorkspaceApi(targetId);
        await activateInternal(res, true);
        setPilotListStatus("ok");
        return;
      } catch (err) {
        if (err instanceof SessionExpiredError) return;
        setPilotListStatus("unavailable");
      } finally {
        setLoading(false);
      }
    }
    // 0 saved plants (or unavailable): hub, no demo fetch, no solve.
    setProjectView("hub");
    setDataset(null);
    setResult(null);
    setValidation(null);
  }, [activateInternal]);

  useEffect(() => {
    prospectBootstrapRef.current = prospectBootstrap;
  }, [prospectBootstrap]);

  const retryProspectBootstrap = useCallback(async () => {
    await prospectBootstrap();
  }, [prospectBootstrap]);

  const enterWalkthrough = useCallback(async () => {
    workspaceModeRef.current = "walkthrough";
    setActivePilotId(null);
    setPinnedScenarios([]);
    setActiveView("scope");
    await loadDemo(true);
  }, [loadDemo]);

  const startNewProject = useCallback(() => {
    solveSeqRef.current += 1;
    readyForPersistRef.current = false;
    workspaceModeRef.current = "project";
    datasetRef.current = null;
    setWorkspaceMode("project");
    setProjectView("hub");
    setSolveBlocked(false);
    setOptimizeError(null);
    setUnsavedProject(false);
    setDataset(null);
    setResult(null);
    setValidation(null);
    setBaselineSnapshot({ dataset: null, config: DEFAULT_CONFIG });
    setConfig(normalizeConfig({ ...DEFAULT_CONFIG, currency }));
    setPinnedScenarios([]);
    setAppliedDelta(null);
    setActivePilotId(null);
    setOptimizeFailed(false);
    setError(null);
    setLoading(false);
    setActiveView("scope");
  }, [currency]);

  const openWizard = useCallback(() => {
    if (!wizardDraftRef.current) {
      const fresh: WizardDraft = { step: 1, maxStep: 1, data: defaultWizardData(), savedAt: Date.now() };
      wizardDraftRef.current = fresh;
      setWizardDraft(fresh);
    }
    if (workspaceModeRef.current !== "project" || datasetRef.current) {
      startNewProject();
    }
    setWorkspaceMode("project");
    setProjectView("wizard");
  }, [startNewProject]);

  const closeWizard = useCallback(() => {
    setProjectView("hub");
  }, []);

  const updateWizardDraft = useCallback((fn: (d: WizardDraft) => WizardDraft) => {
    setWizardDraft((prev) => {
      const base: WizardDraft = prev ?? { step: 1, maxStep: 1, data: defaultWizardData(), savedAt: Date.now() };
      const nextDraft = { ...fn(base), savedAt: Date.now() };
      wizardDraftRef.current = nextDraft;
      return nextDraft;
    });
  }, []);

  const clearWizardDraftStorage = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(wizardDraftStorageKey(clientLabelRef.current));
    } catch {
      // ignore
    }
  }, []);

  const discardWizardDraft = useCallback(() => {
    clearWizardDraftStorage();
    wizardDraftRef.current = null;
    setWizardDraft(null);
  }, [clearWizardDraftStorage]);

  const completeWizard = useCallback(
    async (payload: { name: string; dataset: PlantDataset; config: SolverConfig }) => {
      const t = COPY[langRef.current];
      const name = payload.name.trim().slice(0, 60);
      const localSummary = (): PilotWorkspaceSummary => {
        const now = new Date().toISOString();
        return {
          workspace_id: "local-session",
          name,
          currency: payload.config.currency,
          source: "wizard_local",
          row_counts: {
            presses: payload.dataset.presses.length,
            molds: payload.dataset.molds.length,
            orders: payload.dataset.orders.length,
          },
          created_at: now,
          updated_at: now,
        };
      };
      // Phase 1: save (never re-run on solve retry)
      setWizardPhase("saving");
      let summary: PilotWorkspaceSummary;
      let persisted = true;
      try {
        if (labelKindRef.current === "shared") {
          summary = localSummary();
          persisted = false;
        } else {
          summary = await savePilotWorkspaceApi({ name, dataset: payload.dataset, config: payload.config });
        }
      } catch (err) {
        if (err instanceof PilotApiError && err.status === 403) {
          summary = localSummary();
          persisted = false;
        } else {
          setWizardPhase("idle");
          let message: string;
          if (err instanceof SessionExpiredError) message = t.wizSaveSession;
          else if (err instanceof PilotApiError && err.status === 409) message = t.wsCapReached;
          else if (err instanceof PilotApiError && err.status === 413) message = t.wizSaveTooLarge;
          else if (err instanceof PilotApiError) message = err.message || t.wsLoadFailed;
          else message = t.wizSaveNetwork;
          return { ok: false, message };
        }
      }
      if (persisted) {
        discardWizardDraft();
        setPilotWorkspaces((prev) => [summary, ...prev.filter((w) => w.workspace_id !== summary.workspace_id)]);
        setPilotListStatus("ok");
        void refreshPilotWorkspaces();
      }
      // Phase 2: validate + real CP-SAT solve (failure lands in the dashboard with a retry banner)
      setWizardPhase("optimizing");
      try {
        const solved = await activateInternal({ workspace: summary, dataset: payload.dataset, config: payload.config }, true);
        if (!persisted) {
          // Not saved server-side: keep the draft until activation worked, then flag the session-only plant.
          if (solved) discardWizardDraft();
          if (workspaceModeRef.current === "project") setUnsavedProject(true);
        }
      } finally {
        setWizardPhase("idle");
      }
      return { ok: true };
    },
    [activateInternal, discardWizardDraft, refreshPilotWorkspaces]
  );

  const retryOptimize = useCallback(async () => {
    setOptimizeFailed(false);
    const r = await runSolve();
    if (!r) setOptimizeFailed(true);
    else setOptimizeError(null);
  }, [runSolve]);

  const saveCurrentWorkspaceAs = useCallback(
    async (name: string) => {
      if (!dataset) return;
      if (labelKindRef.current === "shared") {
        setError(COPY[langRef.current].wsSharedDemoNote);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const wsId = `ws-${Date.now()}`;
        await saveWorkspaceApi({
          workspace_id: wsId,
          name: name.trim() || `Custom Plant ${new Date().toLocaleDateString()}`,
          dataset,
          config,
        });
        setActiveWorkspaceId(wsId);
        await loadWorkspaces();
        await refreshCheckpoints(false);
      } catch (err) {
        if (err instanceof PilotApiError && err.status === 403) {
          setError(COPY[langRef.current].wsSharedDemoNote);
        } else {
          setError(err instanceof Error ? err.message : "Failed to save workspace");
        }
      } finally {
        setLoading(false);
      }
    },
    [dataset, config, loadWorkspaces]
  );

  const deleteWorkspace = useCallback(
    async (wsId: string) => {
      setLoading(true);
      setError(null);
      try {
        await deleteWorkspaceApi(wsId);
        if (activeWorkspaceId === wsId) {
          await switchWorkspace("default");
        }
        await loadWorkspaces();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to delete workspace");
      } finally {
        setLoading(false);
      }
    },
    [activeWorkspaceId, loadWorkspaces, switchWorkspace]
  );

  const createNewBlankPlant = useCallback(() => {
    const blankId = `blank-${Date.now()}`;
    const blankDs: PlantDataset = {
      name: "New Blank Plant",
      presses: [],
      molds: [],
      resins: [],
      orders: [],
      workers: [],
    };
    const nextCfg = normalizeConfig({ ...DEFAULT_CONFIG, currency });
    setDataset(blankDs);
    setConfig(nextCfg);
    setActiveWorkspaceId(blankId);
    setValidation({
      ready: false,
      error_count: 1,
      warning_count: 0,
      info_count: 0,
      issues: [
        {
          code: "V-BLANK",
          severity: "error",
          message: "No presses or molds configured yet. Use '+ Add Press' or '+ Add Mold' to start.",
          entity_type: "plant",
          entity_id: null,
        },
      ],
      summary: {
        dataset_name: blankDs.name,
        presses_total: 0,
        presses_active: 0,
        molds_total: 0,
        molds_needing_pm: 0,
        resins_total: 0,
        orders_total: 0,
        export_orders: 0,
        total_production_hrs: 0,
        available_press_hrs: 0,
        plant_load_pct: 0,
        resin_balance: [],
        mold_health: [],
        workers_total: 0,
        workers_active: 0,
        workers_sick: 0,
        workers_on_leave: 0,
      },
    });
    setResult(null);
    readyForPersistRef.current = true;
  }, [currency]);

  const resetCurrentPlantToDemo = useCallback(async () => {
    await loadDemo(true);
    setActiveWorkspaceId("default");
    await loadWorkspaces();
  }, [loadDemo, loadWorkspaces]);

  const resetToDefaultPlant = useCallback(async () => {
    setActivePilotId(null);
    await resetCurrentPlantToDemo();
  }, [resetCurrentPlantToDemo]);

  // ---- Part 1: Boardroom Pin & Compare (A / B / C) --------------------------------------
  const pinScenario = useCallback(
    (opts?: {
      label?: string;
      replaceSlot?: PinnedSlotId;
      config?: SolverConfig;
      result?: SolveResult;
      dataset?: PlantDataset;
    }): PinnedSlotId | null => {
      const targetResult = opts?.result ?? result;
      const targetDataset = opts?.dataset ?? dataset;
      const targetConfig = normalizeConfig(opts?.config ?? config);
      if (!targetResult || !targetDataset) return null;

      let chosenSlot: PinnedSlotId | null = opts?.replaceSlot ?? null;
      setPinnedScenarios((prev) => {
        const usedSlots = new Set(prev.map((p) => p.slot));
        const slot: PinnedSlotId =
          opts?.replaceSlot ?? PIN_SLOTS.find((s) => !usedSlots.has(s)) ?? "C";
        chosenSlot = slot;

        const cleanLabel = (opts?.label || deriveScenarioLabel(targetConfig, lang)).trim();
        const snapshot: PinnedScenario = {
          id: `pin_${slot}_${Date.now()}`,
          slot,
          label: cleanLabel || `Scenario ${slot}`,
          createdAt: new Date().toISOString(),
          dataset: JSON.parse(JSON.stringify(targetDataset)) as PlantDataset,
          solverConfig: JSON.parse(JSON.stringify(targetConfig)) as SolverConfig,
          result: JSON.parse(JSON.stringify(targetResult)) as SolveResult,
        };

        const filtered = prev.filter((p) => p.slot !== slot);
        return [...filtered, snapshot].sort(
          (a, b) => PIN_SLOTS.indexOf(a.slot) - PIN_SLOTS.indexOf(b.slot)
        );
      });
      return chosenSlot;
    },
    [config, dataset, lang, result]
  );

  const renamePinnedScenario = useCallback((slot: PinnedSlotId, label: string) => {
    const trimmed = label.trim();
    if (!trimmed) return;
    setPinnedScenarios((prev) =>
      prev.map((p) => (p.slot === slot ? { ...p, label: trimmed } : p))
    );
  }, []);

  const removePinnedScenario = useCallback((slot: PinnedSlotId) => {
    setPinnedScenarios((prev) => prev.filter((p) => p.slot !== slot));
  }, []);

  const clearPinnedScenarios = useCallback(() => {
    setPinnedScenarios([]);
  }, []);

  const promotePinnedScenario = useCallback(
    (slot: PinnedSlotId) => {
      const target = pinnedScenarios.find((p) => p.slot === slot);
      if (!target) return;
      const restoredDataset = JSON.parse(JSON.stringify(target.dataset)) as PlantDataset;
      const restoredConfig = normalizeConfig({
        ...(JSON.parse(JSON.stringify(target.solverConfig)) as SolverConfig),
        currency,
      });
      const restoredResult = JSON.parse(JSON.stringify(target.result)) as SolveResult;
      markSolvedSignature(restoredDataset, restoredConfig);
      setDataset(restoredDataset);
      setConfig(restoredConfig);
      setResult(restoredResult);
      setValidation(restoredResult.validation);
      setAppliedDelta(null);
      setError(null);
    },
    [currency, markSolvedSignature, pinnedScenarios]
  );

  // ---- Part 2: Hosted Demo Auth Gate & Session Sandbox ----------------------------------
  const loginWithPasscode = useCallback(
    async (passcode: string) => {
      const status = await loginWithPasscodeApi(passcode);
      resetUnauthorizedLatch();
      clientLabelRef.current = status.client_label;
      labelKindRef.current = computeLabelKind(status);
      setAuth(status);
      setAuthChecked(true);
      readyForPersistRef.current = false;
      void syncEngineStatusFromAuth(status);
      await bootstrapSessionData(status.session_id);
    },
    [bootstrapSessionData, syncEngineStatusFromAuth]
  );

  const loginInstantDemo = useCallback(async () => {
    const status = await loginInstantDemoApi();
    resetUnauthorizedLatch();
    clientLabelRef.current = status.client_label;
    labelKindRef.current = computeLabelKind(status);
    setAuth(status);
    setAuthChecked(true);
    readyForPersistRef.current = false;
    void syncEngineStatusFromAuth(status);
    await bootstrapSessionData(status.session_id);
  }, [bootstrapSessionData, syncEngineStatusFromAuth]);

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } catch {
      // Clear local client state regardless
    }
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(draftKey());
      } catch {
        // ignore
      }
    }
    // Flush the wizard draft (kept in storage across sign-out) before the label is cleared.
    if (typeof window !== "undefined" && wizardDraftRef.current && clientLabelRef.current) {
      try {
        window.localStorage.setItem(
          wizardDraftStorageKey(clientLabelRef.current),
          JSON.stringify(wizardDraftRef.current)
        );
      } catch {
        // ignore
      }
    }
    readyForPersistRef.current = false;
    sessionExpiredRef.current = false;
    setSessionExpired(false);
    clientLabelRef.current = null;
    labelKindRef.current = "admin";
    sessionIdRef.current = null;
    wizardDraftRef.current = null;
    setWizardDraft(null);
    setWorkspaceMode("walkthrough");
    setProjectView("dashboard");
    setPilotListStatus("idle");
    setPilotWorkspaces([]);
    setActivePilotId(null);
    setOptimizeFailed(false);
    setDataset(null);
    setResult(null);
    setValidation(null);
    setPinnedScenarios([]);
    setCopilotOpen(false);
    setTourOpen(false);
    setBriefModalOpen(false);
    setAdminPanelOpen(false);
    setDiBlueprintModalOpen(false);
    setDiBlueprintData(null);
    setDiBlueprintStale(true);
    setActiveView("scope");
    setAuth((prev) => ({
      ...prev,
      authenticated: false,
      client_label: null,
      session_id: null,
      is_admin: false,
    }));
  }, [draftKey]);

  const resetHostedSandbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await resetSandboxApi();
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(draftKey());
        window.localStorage.removeItem(storageKeyForSession(PINNED_STORAGE_KEY, sessionIdRef.current));
      }
      setPinnedScenarios([]);
      const nextCfg = normalizeConfig({ ...res.default_config, currency });
      markSolvedSignature(res.dataset, nextCfg);
      setDataset(res.dataset);
      setConfig(nextCfg);
      setBaselineSnapshot({ dataset: res.dataset, config: nextCfg });
      setActiveWorkspaceId("default");
      setAppliedDelta(null);
      const solved = await solvePlantScheduleApi(res.dataset, nextCfg, solveModeRef.current);
      setResult(solved);
      setValidation(solved.validation);
      readyForPersistRef.current = true;
      await refreshAudit();
      await loadWorkspaces();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset demo sandbox");
    } finally {
      setLoading(false);
    }
  }, [currency, draftKey, loadWorkspaces, markSolvedSignature, refreshAudit]);

  const saveManualCheckpoint = useCallback(async () => {
    const ds = datasetRef.current;
    const cfg = configRef.current;
    const res = resultRef.current;
    if (!ds) return;
    try {
      const labelEn = `Manual Snapshot: ${ds.name} (${deriveScenarioLabel(cfg, "en")})`;
      const labelAr = `نقطة قرار يدوية: ${ds.name} (${deriveScenarioLabel(cfg, "ar")})`;
      const created = await createCheckpointApi({
        trigger_source: "manual",
        title_en: labelEn,
        title_ar: labelAr,
        dataset: ds,
        config: cfg,
        result: res,
      });
      setCheckpoints(created.checkpoints);
      setStorageBackend(created.storage_backend);
      setCheckpointToast(
        lang === "ar"
          ? "تم حفظ نقطة القرار في السجل الدائم."
          : "Decision checkpoint saved to persistent audit history."
      );
      setTimeout(() => setCheckpointToast(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save decision checkpoint");
    }
  }, [lang]);

  const restoreCheckpoint = useCallback(
    async (checkpointId: string) => {
      setLoading(true);
      setError(null);
      try {
        const restored = await restoreCheckpointApi(checkpointId);
        const nextCfg = normalizeConfig({ ...restored.config, currency: restored.config.currency });
        markSolvedSignature(restored.dataset, nextCfg);
        setDataset(restored.dataset);
        setConfig(nextCfg);
        setCurrencyState(nextCfg.currency);
        setResult(restored.result);
        setValidation(restored.validation);
        setAppliedDelta(null);
        setStorageBackend(restored.storage_backend);
        setCheckpointToast(
          lang === "ar"
            ? `تم استرجاع نقطة القرار (${restored.checkpoint.title_ar || restored.checkpoint.title_en}) ومزامنة اللوحة بالكامل.`
            : `Restored checkpoint (${restored.checkpoint.title_en}) — full dashboard synchronized.`
        );
        setTimeout(() => setCheckpointToast(null), 4500);
        await refreshAudit();
        await loadWorkspaces();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to restore decision checkpoint");
      } finally {
        setLoading(false);
      }
    },
    [lang, loadWorkspaces, markSolvedSignature, refreshAudit]
  );

  const commitCtpOrderToSchedule = useCallback(
    async (candidateOrder: ProductionOrder) => {
      setLoading(true);
      setError(null);
      try {
        const committed = await commitCtpRushOrderApi({
          candidate_order: candidateOrder,
          dataset: datasetRef.current,
          config: configRef.current,
          workspace_id: activeWorkspaceId || "default",
        });
        const nextCfg = normalizeConfig({ ...committed.config, currency });
        markSolvedSignature(committed.dataset, nextCfg);
        setDataset(committed.dataset);
        setConfig(nextCfg);
        setResult(committed.result);
        setValidation(committed.validation);
        setCheckpointToast(
          lang === "ar"
            ? `تم اعتماد الأمر العاجل ${committed.order_id} في الجدول النشط وحفظ نقطة قرار مرجعية.`
            : `Committed rush order ${committed.order_id} to live schedule & saved decision checkpoint.`
        );
        setTimeout(() => setCheckpointToast(null), 4500);
        await refreshCheckpoints(false);
        await refreshAudit();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to commit CTP rush order");
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [activeWorkspaceId, currency, lang, markSolvedSignature, refreshAudit, refreshCheckpoints]
  );

  const switchOptimizationEngine = useCallback(
    async (target: EngineOverrideInput) => {
      setEngineSwitching(true);
      setLoading(true);
      setError(null);
      try {
        const switched = await switchAdminEngineModeApi({
          engine: target,
          dataset: datasetRef.current,
          config: configRef.current,
          workspace_id: activeWorkspaceId || "default",
          solve_mode: solveModeRef.current,
        });
        setActiveEngine(switched.active_engine);
        setEnvDefaultEngine(switched.env_default_engine);
        setIsEngineOverride(switched.is_override);
        if (switched.di_standards?.length) {
          setDiStandards(switched.di_standards);
        }
        const nextCfg = normalizeConfig({ ...switched.config, currency });
        markSolvedSignature(switched.dataset, nextCfg);
        setDataset(switched.dataset);
        setConfig(nextCfg);
        setResult(switched.result);
        setValidation(switched.validation);
        const engLabelEn =
          switched.active_engine === "uem_di_v1"
            ? "UEM + 5-Layer DI (uem_di_v1)"
            : "Legacy CP-SAT (legacy_cpsat_v1)";
        const engLabelAr =
          switched.active_engine === "uem_di_v1"
            ? "UEM + ذكاء القرار 5 طبقات (uem_di_v1)"
            : "CP-SAT الكلاسيكي (legacy_cpsat_v1)";
        const savingsFmt = Math.round(switched.switch_delta.weekly_savings).toLocaleString();
        setCheckpointToast(
          lang === "ar"
            ? `تم التبديل إلى محرك ${engLabelAr} • زمن الحل ${switched.switch_delta.solve_time_ms} مللي ثانية • الوفر الأسبوعي ${savingsFmt} ${switched.result.currency}`
            : `Active Engine: ${engLabelEn} • Solved in ${switched.switch_delta.solve_time_ms} ms • Weekly Savings: ${switched.result.currency} ${savingsFmt}`
        );
        setTimeout(() => setCheckpointToast(null), 5000);
        await refreshAudit();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to switch optimization engine");
      } finally {
        setEngineSwitching(false);
        setLoading(false);
      }
    },
    [activeWorkspaceId, currency, lang, markSolvedSignature, refreshAudit]
  );

  const modifiedCount = useMemo(
    () => countDatasetAndPhysicsDiffs(dataset, config, baselineSnapshot.dataset, baselineSnapshot.config),
    [dataset, config, baselineSnapshot]
  );

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        currency,
        setCurrency,
        activeView,
        setActiveView,
        dataset,
        validation,
        config,
        setConfig,
        result,
        setResult,
        setValidation,
        auditRuns,
        refreshAudit,
        loading,
        exporting,
        error,
        clearError: () => setError(null),
        copilotOpen,
        setCopilotOpen,
        copilotDraftPrompt,
        setCopilotDraftPrompt,
        openCopilotWithPrompt,
        copilotMode,
        setCopilotMode,
        openAdvisor,
        openWhatIf,
        plantSettingsOpen,
        setPlantSettingsOpen,
        tourOpen,
        startTour,
        closeTour,
        dismissedReplanRuns,
        dismissReplanWarning,
        modifiedCount,
        loadDemo,
        uploadWorkbook,
        runSolve,
        validateAndSolveToView,
        toggleRamadanMode,
        togglePeakTariffMode,
        toggleAutonomousPmMode,
        toggleContainerSyncMode,
        backtestModalOpen,
        setBacktestModalOpen,
        backtestReport,
        setBacktestReport,
        onboardingModalOpen,
        setOnboardingModalOpen,
        readinessChecklist,
        applyGuidedWorkspace,
        addBreakdown,
        removeBreakdown,
        addResinShortage,
        removeResinShortage,
        addMoldPmLock,
        removeMoldPmLock,
        addRushOrder,
        removeRushOrder,
        setRegrindOverride,
        clearAllScenarios,
        applyCopilotScenario,
        appliedDelta,
        clearAppliedDelta,
        exportExecutiveBrief,
        exportStudioDataset,
        loadAuditRunById,
        workspaces,
        activeWorkspaceId,
        loadWorkspaces,
        switchWorkspace,
        saveCurrentWorkspaceAs,
        deleteWorkspace,
        createNewBlankPlant,
        resetCurrentPlantToDemo,
        resetMoldShots,
        briefModalOpen,
        setBriefModalOpen,
        activeQuickModal,
        quickModalItem,
        openQuickModal,
        closeQuickModal,
        studioSubTab,
        setStudioSubTab,
        navigateToStudioSubTab,
        upsertPress,
        deletePress,
        upsertMold,
        deleteMold,
        upsertResin,
        deleteResin,
        upsertOrder,
        deleteOrder,
        updatePhysics,
        importStudioProfile,
        workforceLoading,
        upsertWorker,
        deleteWorker,
        duplicateWorker,
        toggleWorkerSick,
        toggleWorkerLeaveDay,
        updateWorkforceConfig,
        reOptimizeShifts,
        pinnedScenarios,
        pinScenario,
        renamePinnedScenario,
        removePinnedScenario,
        clearPinnedScenarios,
        promotePinnedScenario,
        auth,
        authChecked,
        loginWithPasscode,
        loginInstantDemo,
        logout,
        sessionExpired,
        resetHostedSandbox,
        pilotWorkspaces,
        pilotMaxWorkspaces,
        activePilotId,
        refreshPilotWorkspaces,
        loadPilotWorkspace,
        activatePilotPayload,
        savePilotWorkspaceAs,
        renamePilotWorkspace,
        deletePilotWorkspace,
        resetToDefaultPlant,
        workspaceMode,
        projectView,
        isSharedDemo,
        pilotListStatus,
        optimizeFailed,
        solveBlocked,
        optimizeError,
        wizardDraftSaveFailed,
        unsavedProject,
        retryOptimize,
        retryProspectBootstrap,
        enterWalkthrough,
        startNewProject,
        openWizard,
        closeWizard,
        wizardDraft,
        updateWizardDraft,
        discardWizardDraft,
        wizardPhase,
        completeWizard,
        checkpoints,
        storageBackend,
        checkpointsDrawerOpen,
        setCheckpointsDrawerOpen,
        checkpointToast,
        clearCheckpointToast,
        refreshCheckpoints,
        saveManualCheckpoint,
        restoreCheckpoint,
        ctpModalOpen,
        setCtpModalOpen,
        commitCtpOrderToSchedule,
        whatsappModalOpen,
        setWhatsappModalOpen,
        printReportMode,
        setPrintReportMode,
        triggerExecutivePdfPrint,
        activeEngine,
        envDefaultEngine,
        isEngineOverride,
        diStandards,
        engineSwitching,
        adminPanelOpen,
        setAdminPanelOpen,
        switchOptimizationEngine,
        solveMode,
        setSolveMode,
        diBlueprintModalOpen,
        setDiBlueprintModalOpen,
        diBlueprintTab,
        setDiBlueprintTab,
        openDiBlueprintInspector,
        diBlueprintData,
        diBlueprintLoading,
        diBlueprintError,
        diBlueprintStale,
        refreshDiBlueprint,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
