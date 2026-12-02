import { daysInMonth, dow, weeksOfMonth } from "../dates";
import type { Dataset, Roster, StrategyId } from "../types";
import { buildCtx } from "./core";
import { generateRoster } from "./generate";
import { validate, Validation } from "./validate";

export interface Metrics {
  requiredSlots: number;
  metSlots: number;
  coveragePct: number;
  gaps: number;
  covers: number;
  autoCovers: number;
  manualCovers: number;
  missedOffs: number;
  fixedHonoredPct: number;
  prefHonoredPct: number;
  weekendOffSpread: number; // max-min weekend offs among rotating 7-day staff
  consecutiveViolations: number;
  holidayShifts: number;
  errors: number;
  warnings: number;
}

export function computeMetrics(ds: Dataset, roster: Roster, v: Validation = validate(ds, roster)): Metrics {
  const ctx = buildCtx(ds);
  const days = daysInMonth(roster.month);
  let requiredSlots = 0;
  let metSlots = 0;
  for (const row of Object.values(v.coverage)) {
    for (const c of Object.values(row)) {
      if (c.required > 0) {
        requiredSlots += c.required;
        metSlots += Math.min(c.required, c.staffed);
      }
    }
  }

  let fixedTotal = 0, fixedMet = 0, prefTotal = 0, prefMet = 0;
  const weekendCounts: number[] = [];
  for (const e of ctx.activeEmployees) {
    const row = roster.cells[e.id] ?? {};
    if (e.fixedOffDay !== null) {
      for (const week of weeksOfMonth(roster.month)) {
        const d = week.find((x) => dow(x) === e.fixedOffDay);
        if (!d || !row[d] || ["L", "CO", "PH"].includes(row[d].status)) continue;
        fixedTotal++;
        if (row[d].status === "WO") fixedMet++;
      }
    } else if (e.preferredOffDays.length) {
      for (const d of days) {
        const c = row[d];
        if (c?.status === "WO" && c.reason !== "closed") {
          prefTotal++;
          if (e.preferredOffDays.includes(dow(d))) prefMet++;
        }
      }
    }
    const rotates7 = (ctx.empPrimary.get(e.id) ?? []).some((id) => ctx.bp.get(id)!.calendar.workingDays.length === 7);
    if (rotates7 && e.fixedOffDay === null) {
      weekendCounts.push(days.filter((d) => [0, 6].includes(dow(d)) && row[d]?.status === "WO").length);
    }
  }

  const count = (code: string) => v.issues.filter((i) => i.code === code).length;
  return {
    requiredSlots,
    metSlots,
    coveragePct: requiredSlots ? (100 * metSlots) / requiredSlots : 100,
    gaps: count("COVERAGE_GAP"),
    covers: roster.covers.length,
    autoCovers: roster.covers.filter((c) => c.source === "auto").length,
    manualCovers: roster.covers.filter((c) => c.source === "manual").length,
    missedOffs: count("WEEKLY_OFF_MISSED"),
    fixedHonoredPct: fixedTotal ? (100 * fixedMet) / fixedTotal : 100,
    prefHonoredPct: prefTotal ? (100 * prefMet) / prefTotal : 100,
    weekendOffSpread: weekendCounts.length ? Math.max(...weekendCounts) - Math.min(...weekendCounts) : 0,
    consecutiveViolations: count("CONSECUTIVE_DAYS"),
    holidayShifts: count("HOLIDAY_WORKED"),
    errors: v.counts.error,
    warnings: v.counts.warning,
  };
}

/** Generate the month with every strategy and score each — "compare alternative plans". */
export function comparePlans(ds: Dataset, month: string, strategies: StrategyId[]) {
  return strategies.map((s) => {
    const { roster } = generateRoster(ds, month, { strategy: s });
    return { strategy: s, roster, metrics: computeMetrics(ds, roster) };
  });
}
