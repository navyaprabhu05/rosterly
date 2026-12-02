import { addDays, daysInMonth, dow, DOW_SHORT, inRange, prettyDate, weeksOfMonth } from "../dates";
import type { CellStatus, Dataset, ISODate, Issue, Roster, Suggestion } from "../types";
import {
  bpLabel, brandsOf, buildCtx, Ctx, empName, evaluateCover, leaveOn, rankCoverCandidates, requiredStaff,
  RosterState, shiftSpanHours, TIER_LABEL, weeklyOffNeed,
} from "./core";

// ─────────────────────────────────────────────────────────────────────────────
// Validator — independent of the generator. It re-checks every constraint on
// whatever roster it is given (generated, hand-edited, or changed after publish),
// so manual edits can never silently produce an invalid roster.
// ─────────────────────────────────────────────────────────────────────────────

export interface CoverageCell {
  required: number;
  staffed: number;
  people: { empId: string; via: "primary" | "cover" }[];
  away: { empId: string; status: CellStatus }[];
}

export interface CompOff {
  opening: number;
  earnedHoliday: number;
  earnedMissedOff: number;
  used: number;
  balance: number;
}

export interface Validation {
  issues: Issue[];
  coverage: Record<string, Record<ISODate, CoverageCell>>;
  compOff: Record<string, CompOff>;
  counts: { error: number; warning: number; info: number };
}

export function validate(ds: Dataset, roster: Roster): Validation {
  const ctx = buildCtx(ds);
  const st = RosterState.from(roster);
  const days = daysInMonth(roster.month);
  const issues: Issue[] = [...configIssues(ctx)];
  const coverage: Validation["coverage"] = {};
  const compOff: Validation["compOff"] = {};
  const S = ds.settings;

  // ── Coverage per brand-process per day (mandatory)
  for (const bp of ctx.activeBps) {
    coverage[bp.id] = {};
    for (const d of days) {
      const required = requiredStaff(ctx, bp, d);
      const people = st.staffing(ctx, bp.id, d);
      const away = (ctx.primaries.get(bp.id) ?? [])
        .filter((e) => !st.isWorking(e, d))
        .map((e) => ({ empId: e, status: st.cell(e, d)?.status ?? "WO" }));
      coverage[bp.id][d] = { required, staffed: people.length, people, away };
      if (required > 0 && people.length < required) {
        const awayTxt = away.length ? away.map((a) => `${empName(ctx, a.empId)} (${a.status})`).join(", ") : "no primary assigned";
        issues.push({
          id: `gap:${bp.id}:${d}`,
          code: "COVERAGE_GAP",
          severity: "error",
          constraint: "mandatory",
          date: d,
          brandProcessId: bp.id,
          brandId: bp.brandId,
          title: `${bpLabel(ctx, bp.id)} uncovered on ${prettyDate(d)}`,
          detail: `Needs ${required}, has ${people.length}. Unavailable: ${awayTxt}.`,
          suggestions: suggestFixes(ctx, st, bp.id, d),
        });
      }
    }
  }

  // ── Per employee checks
  const weeks = weeksOfMonth(roster.month);
  for (const e of ctx.activeEmployees) {
    const row = st.cells[e.id] ?? {};
    let earnedHoliday = 0;
    let earnedMissedOff = 0;
    let used = 0;
    let streak: ISODate[] = [];
    const flushStreak = () => {
      if (streak.length > S.maxConsecutiveWorkDays) {
        issues.push({
          id: `consec:${e.id}:${streak[0]}`,
          code: "CONSECUTIVE_DAYS",
          severity: "warning",
          constraint: "rule",
          date: streak[0],
          employeeId: e.id,
          title: `${e.name} works ${streak.length} days in a row`,
          detail: `${prettyDate(streak[0])} → ${prettyDate(streak[streak.length - 1])} exceeds the ${S.maxConsecutiveWorkDays}-day limit.`,
          suggestions: [],
        });
      }
      streak = [];
    };

    for (const d of days) {
      const cell = row[d];
      if (!cell) continue;
      if (cell.status === "W") streak.push(d); else flushStreak();
      if (cell.status === "CO") used++;

      const leave = leaveOn(ctx, e.id, d);
      if (leave && cell.status === "W") {
        issues.push({
          id: `onleave:${e.id}:${d}`, code: "WORKING_ON_LEAVE", severity: "error", constraint: "mandatory",
          date: d, employeeId: e.id,
          title: `${e.name} rostered on approved leave`,
          detail: `${prettyDate(d)} falls in approved ${leave.type} (${leave.start} → ${leave.end}).`,
          suggestions: [],
        });
      }

      // Covers assigned to someone who isn't working
      for (const c of st.coversBy(e.id, d)) {
        if (cell.status !== "W") {
          issues.push({
            id: `coverna:${c.id}`, code: "COVER_NOT_AVAILABLE", severity: "error", constraint: "mandatory",
            date: d, employeeId: e.id, brandProcessId: c.brandProcessId,
            title: `${e.name} is covering ${bpLabel(ctx, c.brandProcessId)} but is ${cell.status}`,
            detail: `Cover on ${prettyDate(d)} can't be honoured.`,
            suggestions: [],
          });
        }
      }

      if (cell.status === "W") {
        const duties = st.duties(ctx, e.id, d);
        const brands = brandsOf(ctx, duties);
        if (brands.size > S.maxBrandsPerDay) {
          issues.push({
            id: `overload:${e.id}:${d}`, code: "OVERLOAD", severity: "error", constraint: "mandatory",
            date: d, employeeId: e.id,
            title: `${e.name} handles ${brands.size} brands on ${prettyDate(d)}`,
            detail: `Max is ${S.maxBrandsPerDay}. Brands: ${[...brands].map((b) => ctx.brand.get(b)?.name).join(", ")}.`,
            suggestions: [],
          });
        }
        const span = shiftSpanHours(ctx, duties);
        if (span > S.maxShiftSpanHours) {
          const shifts = [...new Set(duties.map((id) => ctx.bp.get(id)!.shiftId))].map((s) => ctx.shift.get(s)?.name).join(" + ");
          issues.push({
            id: `shift:${e.id}:${d}`, code: "SHIFT_CONFLICT", severity: "error", constraint: "mandatory",
            date: d, employeeId: e.id,
            title: `${e.name} has incompatible shifts on ${prettyDate(d)}`,
            detail: `${shifts} spans ${span.toFixed(1)}h (max ${S.maxShiftSpanHours}h).`,
            suggestions: [],
          });
        }
        if (ctx.holidays.has(d)) {
          earnedHoliday++;
          issues.push({
            id: `ph:${e.id}:${d}`, code: "HOLIDAY_WORKED", severity: "info", constraint: "rule",
            date: d, employeeId: e.id,
            title: `${e.name} works on ${ctx.holidays.get(d)}`,
            detail: `A 365-day process requires coverage. 1 comp-off credited.`,
            suggestions: [],
          });
        }
      }
    }
    flushStreak();

    // Weekly offs owed
    for (const week of weeks) {
      const { required: need, have } = weeklyOffNeed(ctx, st, e.id, week);
      if (have < need) {
        earnedMissedOff += need - have;
        issues.push({
          id: `wo:${e.id}:${week[0]}`, code: "WEEKLY_OFF_MISSED", severity: "warning", constraint: "rule",
          date: week[0], employeeId: e.id,
          title: `${e.name} has no weekly off in week of ${prettyDate(week[0])}`,
          detail: `Coverage could not be kept without them and no eligible backup was free. ${need - have} comp-off credited — consider adding a backup.`,
          suggestions: [],
        });
      }
      // Fixed off day not honoured (preference / contract)
      if (e.fixedOffDay !== null) {
        const fixedDate = week.find((d) => dow(d) === e.fixedOffDay);
        const c = fixedDate ? row[fixedDate] : undefined;
        if (fixedDate && c && c.status === "W") {
          issues.push({
            id: `fixed:${e.id}:${fixedDate}`, code: "PREFERENCE_NOT_MET", severity: "info", constraint: "preference",
            date: fixedDate, employeeId: e.id,
            title: `${e.name} works on fixed off day (${DOW_SHORT[e.fixedOffDay]} ${prettyDate(fixedDate)})`,
            detail: `Mandatory coverage took priority over the fixed weekly-off day.`,
            suggestions: [],
          });
        }
      }
    }

    const balance = e.compOffOpening + earnedHoliday + earnedMissedOff - used;
    compOff[e.id] = { opening: e.compOffOpening, earnedHoliday, earnedMissedOff, used, balance };
    if (balance < 0) {
      issues.push({
        id: `cobal:${e.id}`, code: "COMP_OFF_BALANCE", severity: "warning", constraint: "rule",
        employeeId: e.id,
        title: `${e.name} has used more comp-offs than earned`,
        detail: `Opening ${e.compOffOpening} + earned ${earnedHoliday + earnedMissedOff} − used ${used} = ${balance}.`,
        suggestions: [],
      });
    }
  }

  // ── Pending leave: what would break if approved
  for (const l of ds.leaves.filter((x) => x.status === "pending")) {
    const hit: string[] = [];
    for (const d of days) {
      if (!inRange(d, l.start, l.end) || !st.isWorking(l.employeeId, d)) continue;
      for (const bpId of st.duties(ctx, l.employeeId, d)) {
        const req = requiredStaff(ctx, ctx.bp.get(bpId)!, d);
        if (st.staffed(ctx, bpId, d) - 1 < req) hit.push(`${bpLabel(ctx, bpId)} on ${prettyDate(d)}`);
      }
    }
    if (hit.length) {
      issues.push({
        id: `pending:${l.id}`, code: "PENDING_LEAVE_RISK", severity: "warning", constraint: "rule",
        date: l.start, employeeId: l.employeeId,
        title: `Approving ${empName(ctx, l.employeeId)}'s leave would open ${hit.length} gap(s)`,
        detail: hit.join("; ") + ". Use Changes → What-if to preview and line up cover first.",
        suggestions: [],
      });
    }
  }

  const counts = { error: 0, warning: 0, info: 0 };
  for (const i of issues) counts[i.severity]++;
  const order = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || (a.date ?? "").localeCompare(b.date ?? ""));
  return { issues, coverage, compOff, counts };
}

// ─── Setup-level health checks (independent of the month) ────────────────────

export function configIssues(ctx: Ctx): Issue[] {
  const out: Issue[] = [];
  for (const bp of ctx.activeBps) {
    const prim = ctx.primaries.get(bp.id) ?? [];
    const back = ctx.backups.get(bp.id) ?? [];
    if (prim.length === 0) {
      out.push({
        id: `noprim:${bp.id}`, code: "NO_PRIMARY_ASSIGNED", severity: "error", constraint: "config",
        brandProcessId: bp.id, brandId: bp.brandId,
        title: `${bpLabel(ctx, bp.id)} has nobody assigned`,
        detail: `Assign a primary in Setup → Assignments.`,
        suggestions: [{ kind: "config", label: "Add a primary assignment" }],
      });
    } else if (prim.length === 1 && back.length === 0 && bp.calendar.workingDays.length === 7) {
      out.push({
        id: `spof:${bp.id}`, code: "SINGLE_POINT_OF_FAILURE", severity: "warning", constraint: "config",
        brandProcessId: bp.id, brandId: bp.brandId,
        title: `${bpLabel(ctx, bp.id)} runs 7 days with one person and no backup`,
        detail: `${empName(ctx, prim[0])}'s every weekly off depends on the pod lead. Designate a backup.`,
        suggestions: [{ kind: "config", label: "Add a backup assignment" }],
      });
    }
  }
  for (const p of ctx.ds.pods) {
    if (!p.leadId || !ctx.emp.get(p.leadId)?.active) {
      out.push({
        id: `nolead:${p.id}`, code: "POD_WITHOUT_LEAD", severity: "warning", constraint: "config",
        title: `${p.name} has no active pod lead`, detail: "Set a lead in Setup → Pods.", suggestions: [],
      });
    }
  }
  for (const e of ctx.activeEmployees) {
    if (e.role === "agent" && (ctx.empPrimary.get(e.id) ?? []).length === 0) {
      out.push({
        id: `unassigned:${e.id}`, code: "UNASSIGNED_EMPLOYEE", severity: "info", constraint: "config",
        employeeId: e.id,
        title: `${e.name} has no primary assignment`, detail: "They are treated as a Mon–Sat floater.", suggestions: [],
      });
    }
  }
  return out;
}

// ─── Resolution suggestions for a gap ───────────────────────────────────────

export function suggestFixes(ctx: Ctx, st: RosterState, bpId: string, date: ISODate, limit = 4): Suggestion[] {
  const out: Suggestion[] = [];
  // 1. Move a primary's weekly off to another day in the same week
  for (const p of ctx.primaries.get(bpId) ?? []) {
    const c = st.cell(p, date);
    if (!c || c.status !== "WO" || c.reason === "closed" || c.locked) continue;
    const alt = findSwapDay(ctx, st, p, date);
    if (alt) {
      out.push({
        kind: "swap_off",
        label: `Move ${empName(ctx, p)}'s weekly off from ${prettyDate(date)} to ${prettyDate(alt)}`,
        action: { type: "swap_off", employeeId: p, fromDate: date, toDate: alt },
        score: 0,
      });
    }
  }
  // 2. Covers, best first
  for (const c of rankCoverCandidates(ctx, st, bpId, date, 6).slice(0, limit)) {
    out.push({
      kind: "cover",
      label: `${empName(ctx, c.empId)} covers — ${TIER_LABEL[c.tier]}, ${c.load} brand(s) that day`,
      action: { type: "add_cover", employeeId: c.empId, brandProcessId: bpId, date },
      score: c.tier,
    });
  }
  // 3. Nobody working is eligible → call in someone who is off (not on leave); earns a comp-off.
  if (!out.some((s) => s.kind === "cover")) {
    const callIns = ctx.activeEmployees
      .filter((e) => ["WO", "PH"].includes(st.cell(e.id, date)?.status ?? "") && !(ctx.primaries.get(bpId) ?? []).includes(e.id))
      .map((e) => {
        const sim = new RosterState({ ...st.cells, [e.id]: { ...st.cells[e.id], [date]: { status: "W" } } }, [...st.covers]);
        return { e, c: evaluateCover(ctx, sim, e.id, bpId, date), was: st.cell(e.id, date)!.status };
      })
      .filter((x) => x.c.ok && x.c.tier <= 5)
      .sort((a, b) => a.c.tier - b.c.tier || a.c.load - b.c.load)
      .slice(0, 2);
    for (const { e, c, was } of callIns) {
      out.push({
        kind: "call_in",
        label: `Call in ${e.name} from ${was === "PH" ? "holiday" : "weekly off"} — ${TIER_LABEL[c.tier]} (earns comp-off)`,
        action: { type: "call_in", employeeId: e.id, brandProcessId: bpId, date },
        score: 10 + c.tier,
      });
    }
  }
  if (out.length === 0) {
    out.push({ kind: "config", label: "Nobody eligible is free or on-call — add a backup, deny/reschedule leave, or lower the requirement." });
  }
  return out.slice(0, limit + 2);
}

/** A day in the same Mon–Sun week where the person can take their off instead without opening a gap. */
export function findSwapDay(ctx: Ctx, st: RosterState, empId: string, fromDate: ISODate): ISODate | null {
  const w = dow(fromDate);
  const monday = addDays(fromDate, w === 0 ? -6 : 1 - w);
  const candidates = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
    .filter((d) => d !== fromDate && st.cells[empId]?.[d])
    .sort((a, b) => Math.abs(+a.slice(8) - +fromDate.slice(8)) - Math.abs(+b.slice(8) - +fromDate.slice(8)));
  for (const d of candidates) {
    const c = st.cell(empId, d)!;
    if (c.status !== "W" || c.locked || st.coversBy(empId, d).length) continue;
    const ok = st.duties(ctx, empId, d).every((bpId) => st.staffed(ctx, bpId, d) - 1 >= requiredStaff(ctx, ctx.bp.get(bpId)!, d));
    if (ok) return d;
  }
  return null;
}
