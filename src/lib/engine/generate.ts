import { daysInMonth, dow, weeksOfMonth } from "../dates";
import type { Dataset, Employee, ISODate, MonthKey, Roster, RosterCell, StrategyId } from "../types";
import {
  autoCoverMaxTier, bpLabel, buildCtx, Ctx, empName, hash, isDutyDay, leaveOn, rankCoverCandidates,
  requiredStaff, RosterState, weeklyOffNeed,
} from "./core";

// ─────────────────────────────────────────────────────────────────────────────
// Roster generator
//
// A deterministic constructive heuristic (greedy + most-constrained-first):
//
//  1. Fixed layer — approved leave / comp-off, public holidays and "closed" days
//     (none of the person's processes operate) are set first. These never move.
//  2. Leave gaps — any brand-process now below its minimum gets an automatic cover
//     from the ranked candidate list (designated backup → same-brand colleague → pod lead).
//  3. Weekly offs — week by week, the person with the FEWEST feasible off-days is
//     placed first. A day is feasible only if every brand-process they are responsible
//     for still meets its minimum (directly, or via an eligible cover). Among feasible
//     days we pick the lowest-cost one: fixed/preferred day, fewer covers, weekend
//     fairness, spacing between offs, not overlapping teammates.
//  4. If no feasible day exists, the configured policy decides (protect coverage and
//     credit a comp-off, or give the off and flag the gap). Nothing is hidden: the
//     validator reports every unmet constraint.
//
// Hard (mandatory) constraints: approved leave, minimum coverage, max brands/day,
// shift compatibility. Soft: fixed/preferred off days, fairness, spacing.
// ─────────────────────────────────────────────────────────────────────────────

export const STRATEGIES: Record<StrategyId, { label: string; description: string; w: Weights }> = {
  balanced: {
    label: "Balanced",
    description: "Honours preferences while keeping covers and weekend offs fair.",
    w: { fixed: 100, pref: 30, cover: 35, weekend: 1, spacing: 1, team: 15 },
  },
  preference_first: {
    label: "Preference-first",
    description: "Prioritises employees' fixed and preferred offs, accepting more covers.",
    w: { fixed: 160, pref: 70, cover: 10, weekend: 0.5, spacing: 0.5, team: 10 },
  },
  min_covers: {
    label: "Minimise covers",
    description: "Keeps people on their own brands; preferences bend first.",
    w: { fixed: 50, pref: 12, cover: 140, weekend: 1, spacing: 1, team: 20 },
  },
};

interface Weights { fixed: number; pref: number; cover: number; weekend: number; spacing: number; team: number }

export interface GenerateOptions {
  strategy?: StrategyId;
  /** Existing roster: cells before fromDate and locked cells are preserved. */
  base?: Roster;
  fromDate?: ISODate;
}

export interface GenerateResult {
  roster: Roster;
  notes: string[];
}

export function initialCell(ctx: Ctx, empId: string, date: ISODate): RosterCell {
  const leave = leaveOn(ctx, empId, date);
  if (leave) return { status: leave.type === "CO" ? "CO" : "L" };
  if (!isDutyDay(ctx, empId, date)) {
    return ctx.holidays.has(date) ? { status: "PH" } : { status: "WO", reason: "closed" };
  }
  return { status: "W" };
}

export function generateRoster(ds: Dataset, month: MonthKey, opts: GenerateOptions = {}): GenerateResult {
  const ctx = buildCtx(ds);
  const strategy = opts.strategy ?? opts.base?.strategy ?? "balanced";
  const W = STRATEGIES[strategy].w;
  const days = daysInMonth(month);
  const from = opts.fromDate ?? days[0];
  const inScope = (d: ISODate) => d >= from;
  const base = opts.base;
  const notes: string[] = [];

  // ── 1. Fixed layer
  const cells: Roster["cells"] = {};
  for (const e of ctx.activeEmployees) {
    cells[e.id] = {};
    for (const d of days) {
      const prev = base?.cells[e.id]?.[d];
      cells[e.id][d] = prev && (!inScope(d) || prev.locked) ? { ...prev } : initialCell(ctx, e.id, d);
    }
  }
  const keptCovers = (base?.covers ?? []).filter((c) => !inScope(c.date) || c.source === "manual");
  const st = new RosterState(cells, structuredClone(keptCovers));
  const scopeDays = days.filter(inScope);

  // ── 2. Gaps created by leave / special-day requirements
  if (ds.settings.autoAssignCovers) fillGaps(ctx, st, scopeDays, notes);

  // ── 3. Weekly offs
  for (const week of weeksOfMonth(month)) placeWeeklyOffs(ctx, st, week, inScope, W, notes);

  // ── 4. Anything still open (e.g. protect_weekly_off policy)
  if (ds.settings.autoAssignCovers) fillGaps(ctx, st, scopeDays, notes);

  const roster: Roster = {
    month,
    status: base?.status ?? "draft",
    generatedAt: new Date().toISOString(),
    publishedAt: base?.publishedAt,
    strategy,
    cells: st.cells,
    covers: st.covers,
    changeLog: base?.changeLog ?? [],
    publishedSnapshot: base?.publishedSnapshot,
  };
  return { roster, notes };
}

/** Add automatic covers wherever a brand-process is below minimum. Scarcest gaps first. */
export function fillGaps(ctx: Ctx, st: RosterState, days: ISODate[], notes: string[], maxTier = autoCoverMaxTier(ctx)): number {
  let added = 0;
  for (const d of days) {
    const gaps: { bpId: string; short: number; options: number }[] = [];
    for (const bp of ctx.activeBps) {
      const req = requiredStaff(ctx, bp, d);
      if (req === 0) continue;
      const short = req - st.staffed(ctx, bp.id, d);
      if (short > 0) gaps.push({ bpId: bp.id, short, options: rankCoverCandidates(ctx, st, bp.id, d, maxTier).length });
    }
    gaps.sort((a, b) => a.options - b.options);
    for (const g of gaps) {
      for (let i = 0; i < g.short; i++) {
        const cand = rankCoverCandidates(ctx, st, g.bpId, d, maxTier)[0];
        if (!cand) break;
        st.addCover({ date: d, employeeId: cand.empId, brandProcessId: g.bpId, source: "auto", reason: gapReason(ctx, st, g.bpId, d) });
        notes.push(`${d}: ${empName(ctx, cand.empId)} covers ${bpLabel(ctx, g.bpId)}`);
        added++;
      }
    }
  }
  return added;
}

const STATUS_WORD: Record<string, string> = { WO: "weekly off", L: "on leave", CO: "on comp-off", PH: "holiday" };

export function gapReason(ctx: Ctx, st: RosterState, bpId: string, date: ISODate): string {
  const away = (ctx.primaries.get(bpId) ?? [])
    .filter((e) => !st.isWorking(e, date))
    .map((e) => `${empName(ctx, e)} ${STATUS_WORD[st.cell(e, date)?.status ?? ""] ?? "off"}`);
  const bp = ctx.bp.get(bpId)!;
  const req = requiredStaff(ctx, bp, date);
  const override = bp.dateOverrides.find((o) => o.date === date);
  const parts = [];
  if (away.length) parts.push(away.join(", "));
  if (override && req > (ctx.primaries.get(bpId)?.length ?? 0)) parts.push(`${override.note ?? "special day"} needs ${req}`);
  else if (req > 1) parts.push(`needs ${req}`);
  return parts.join("; ") || "below minimum";
}

interface OffOption { date: ISODate; score: number; covers: { bpId: string; empId: string }[]; why: string[] }

function placeWeeklyOffs(ctx: Ctx, st: RosterState, week: ISODate[], inScope: (d: ISODate) => boolean, W: Weights, notes: string[]) {
  const pending: { e: Employee; remaining: number; hard: number }[] = [];
  for (const e of ctx.activeEmployees) {
    const { required, target, have } = weeklyOffNeed(ctx, st, e.id, week);
    if (target > have) pending.push({ e, remaining: target - have, hard: required - have });
  }

  while (pending.length) {
    // Most-constrained first: whoever has the fewest feasible days goes next.
    const evaluated = pending.map((p) => ({ p, opts: offOptions(ctx, st, p.e, week, inScope, W, true) }));
    evaluated.sort((a, b) => a.opts.length - b.opts.length || b.p.hard - a.p.hard || a.p.e.id.localeCompare(b.p.e.id));
    const { p, opts } = evaluated[0];

    if (opts.length > 0) {
      const best = opts.reduce((a, b) => (b.score < a.score ? b : a));
      applyOff(ctx, st, p.e, best);
    } else if (p.hard <= 0) {
      // Month-boundary stub week: the off can fall in the neighbouring month instead.
    } else if (ctx.ds.settings.infeasiblePolicy === "protect_weekly_off") {
      const forced = offOptions(ctx, st, p.e, week, inScope, W, false);
      if (forced.length) {
        const best = forced.reduce((a, b) => (b.score < a.score ? b : a));
        applyOff(ctx, st, p.e, best);
        notes.push(`${p.e.name}: weekly off on ${best.date} forced — leaves a coverage gap`);
      }
    } else {
      notes.push(`${p.e.name}: no weekly off possible in week of ${week[0]} without breaking coverage — comp-off credited`);
    }
    p.remaining--;
    p.hard--;
    if (p.remaining <= 0) pending.splice(pending.indexOf(p), 1);
  }
}

function applyOff(ctx: Ctx, st: RosterState, e: Employee, o: OffOption) {
  for (const c of st.coversBy(e.id, o.date)) st.removeCover(c.id);
  st.cells[e.id][o.date] = { status: "WO", reason: e.fixedOffDay === dow(o.date) ? "fixed" : "rotation" };
  for (const c of o.covers) {
    st.addCover({ date: o.date, employeeId: c.empId, brandProcessId: c.bpId, source: "auto", reason: gapReason(ctx, st, c.bpId, o.date) });
  }
}

/** Candidate off-days for an employee in a week, with cost. requireCoverage=false ignores gaps (forced placement). */
export function offOptions(ctx: Ctx, st: RosterState, e: Employee, week: ISODate[], inScope: (d: ISODate) => boolean, W: Weights, requireCoverage: boolean): OffOption[] {
  const out: OffOption[] = [];
  const maxTier = autoCoverMaxTier(ctx);
  const maxConsec = ctx.ds.settings.maxConsecutiveWorkDays;
  for (const d of week) {
    if (!inScope(d)) continue;
    const cell = st.cell(e.id, d);
    if (!cell || cell.status !== "W" || cell.locked) continue;
    // Manual covers are commitments; auto covers can be handed to someone else.
    if (st.coversBy(e.id, d).some((c) => c.source === "manual")) continue;

    // Coverage check: who replaces this person on each process they own that day?
    const covers: { bpId: string; empId: string }[] = [];
    let feasible = true;
    if (requireCoverage) {
      // Simulate the covers on the live state so a backup taking two processes of the
      // same brand is checked against load/shift limits with both, then roll back.
      const temp: string[] = [];
      for (const bpId of st.duties(ctx, e.id, d)) {
        const req = requiredStaff(ctx, ctx.bp.get(bpId)!, d);
        if (st.staffed(ctx, bpId, d) - 1 >= req) continue;
        if (!ctx.ds.settings.autoAssignCovers) { feasible = false; break; }
        const cand = rankCoverCandidates(ctx, st, bpId, d, maxTier, [e.id])[0];
        if (!cand) { feasible = false; break; }
        covers.push({ bpId, empId: cand.empId });
        temp.push(st.addCover({ date: d, employeeId: cand.empId, brandProcessId: bpId, source: "auto" }).id);
      }
      temp.forEach((id) => st.removeCover(id));
      if (!feasible) continue;
    }

    // Cost
    const why: string[] = [];
    let score = 0;
    const wd = dow(d);
    if (e.fixedOffDay !== null) {
      if (wd === e.fixedOffDay) { score -= W.fixed; why.push("fixed off day"); } else score += W.fixed * 0.6;
    } else if (e.preferredOffDays.includes(wd)) { score -= W.pref; why.push("preferred day"); }
    score += covers.length * W.cover;
    if (covers.length) why.push(`${covers.length} cover(s)`);
    if ((wd === 0 || wd === 6) && e.fixedOffDay === null) score += W.weekend * (12 * weekendOffs(st, e.id) - 10);
    const since = workStreakBefore(st, e.id, d);
    // Exceeding the consecutive-day rule should outweigh a mere preference.
    score += W.spacing * (Math.max(0, since - maxConsec) * 80 + Math.abs(since - 6) * 2);
    for (const bpId of ctx.empPrimary.get(e.id) ?? []) {
      for (const mate of ctx.primaries.get(bpId) ?? []) {
        if (mate !== e.id && !st.isWorking(mate, d)) score += W.team;
      }
    }
    score += hash(e.id + d) * 2;
    out.push({ date: d, score, covers, why });
  }
  return out;
}

function weekendOffs(st: RosterState, empId: string): number {
  let n = 0;
  for (const [d, c] of Object.entries(st.cells[empId] ?? {})) {
    const wd = dow(d);
    if ((wd === 0 || wd === 6) && c.status === "WO" && c.reason !== "closed") n++;
  }
  return n;
}

function workStreakBefore(st: RosterState, empId: string, date: ISODate): number {
  const row = st.cells[empId] ?? {};
  const keys = Object.keys(row).sort();
  let i = keys.indexOf(date) - 1;
  let n = 0;
  while (i >= 0 && row[keys[i]].status === "W") { n++; i--; }
  return n;
}
