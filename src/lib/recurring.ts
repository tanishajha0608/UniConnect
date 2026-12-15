import { pacificToDate } from "./time";

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** How far ahead recurring trips are posted, so they can be matched before the day. */
export const RECURRING_HORIZON_DAYS = 8;
export const MAX_ACTIVE_SERIES = 3;

/** Riverside calendar date (YYYY-MM-DD) and weekday (0 = Sunday) for an instant. */
export function pacificDay(at: Date): { date: string; weekday: number } {
  const date = at.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const [y, m, d] = date.split("-").map(Number);
  return { date, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export type SeriesRule = { weekdays: number[]; from: string; to: string; until?: Date | null };

/**
 * Departure windows for a weekly series from now through the horizon, skipping
 * windows that have already ended and any after the series' end date.
 */
export function upcomingWindows(rule: SeriesRule, now = new Date(), horizonDays = RECURRING_HORIZON_DAYS): { start: Date; end: Date }[] {
  const today = pacificDay(now);
  const out: { start: Date; end: Date }[] = [];
  for (let i = 0; i < horizonDays; i++) {
    const date = addDays(today.date, i);
    const weekday = (today.weekday + i) % 7;
    if (!rule.weekdays.includes(weekday)) continue;
    const start = pacificToDate(date, rule.from);
    const end = pacificToDate(date, rule.to);
    if (end <= now) continue;
    if (rule.until && start > rule.until) continue;
    out.push({ start, end });
  }
  return out;
}

export function describeWeekdays(days: number[]): string {
  const sorted = [...days].sort();
  if (sorted.join() === "1,2,3,4,5") return "Weekdays";
  if (sorted.length === 7) return "Every day";
  return sorted.map((d) => WEEKDAYS[d]).join(", ");
}
