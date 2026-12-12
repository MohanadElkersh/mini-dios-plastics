import type { Lang, PressSummary, ScheduledJob, SchedulePlan } from "./types";
import { DAY_NAMES_I18N } from "./i18n";

/** Plan time (minutes from the plan start) as a short day + clock label, e.g. "Tue 14:30". */
export function planClock(min: number, lang: Lang): string {
  const days = DAY_NAMES_I18N[lang];
  const m = Math.max(0, Math.round(min));
  const day = Math.floor(m / 1440);
  const hh = String(Math.floor((m % 1440) / 60)).padStart(2, "0");
  const mm = String(m % 60).padStart(2, "0");
  return `${days[day % 7]} ${hh}:${mm}`;
}

export interface PressQueueEntry {
  job: ScheduledJob;
  /** True when this job needs a different mold from the job before it on the same press. */
  moldChange: boolean;
}

export interface PressQueue {
  press: PressSummary;
  entries: PressQueueEntry[];
}

/** Each press with its jobs in running order, so Today and the phone schedule can show what runs first and next. */
export function pressQueues(plan: SchedulePlan | null | undefined): PressQueue[] {
  if (!plan) return [];
  const jobs = (plan.jobs ?? []).filter((j) => j.scheduled);
  return (plan.press_summaries ?? []).map((press) => {
    const own = jobs.filter((j) => j.machine_id === press.machine_id).sort((a, b) => a.start_min - b.start_min);
    const entries = own.map((job, i) => ({ job, moldChange: i > 0 && own[i - 1].mold_id !== job.mold_id }));
    return { press, entries };
  });
}
