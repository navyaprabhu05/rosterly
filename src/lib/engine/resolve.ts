import { daysInMonth, inRange, prettyDate } from "../dates";
import type { CellStatus, Cover, Dataset, ISODate, Leave, Roster, Suggestion } from "../types";
import { bpLabel, buildCtx, empName, requiredStaff, RosterState } from "./core";
import { gapReason } from "./generate";
import { suggestFixes, validate } from "./validate";

// ─────────────────────────────────────────────────────────────────────────────
// Change handling. Every function is pure: (dataset, roster, change) → new roster
// + a human-readable account of what changed, so the store can log it and the UI
// can show impact before/after.
// ─────────────────────────────────────────────────────────────────────────────

export interface ChangeResult {
  roster: Roster;
  details: string[];
  affected: string[];
}

function wrap(roster: Roster, st: RosterState): Roster {
  return { ...roster, cells: st.cells, covers: st.covers };
}

/** Apply an approved leave to an existing roster without regenerating it. */
export function applyLeave(ds: Dataset, roster: Roster, leave: Leave): ChangeResult {
  const ctx = buildCtx(ds);
  const st = RosterState.from(roster);
  const details: string[] = [];
  const affected = new Set<string>([leave.employeeId]);
  for (const d of daysInMonth(roster.month)) {
    if (!inRange(d, leave.start, leave.end) || !st.cells[leave.employeeId]) continue;
    const status: CellStatus = leave.type === "CO" ? "CO" : "L";
    st.cells[leave.employeeId][d] = { status };
    for (const c of st.coversBy(leave.employeeId, d)) {
      st.removeCover(c.id);
      details.push(`${prettyDate(d)}: ${empName(ctx, leave.employeeId)}'s cover of ${bpLabel(ctx, c.brandProcessId)} dropped`);
    }
  }
  details.unshift(`${empName(ctx, leave.employeeId)} marked ${leave.type} ${leave.start === leave.end ? prettyDate(leave.start) : `${prettyDate(leave.start)} → ${prettyDate(leave.end)}`}`);
  return { roster: wrap(roster, st), details, affected: [...affected] };
}

/** Manual cell edit. Locked so regeneration keeps it. Covers the person can no longer do are dropped. */
export function setCell(ds: Dataset, roster: Roster, empId: string, date: ISODate, status: CellStatus): ChangeResult {
  const ctx = buildCtx(ds);
  const st = RosterState.from(roster);
  const before = st.cell(empId, date)?.status;
  st.cells[empId][date] = { status, reason: "manual", locked: true };
  const details = [`${empName(ctx, empId)} on ${prettyDate(date)}: ${before} → ${status}`];
  if (status !== "W") {
    for (const c of st.coversBy(empId, date)) {
      st.removeCover(c.id);
      details.push(`Dropped cover of ${bpLabel(ctx, c.brandProcessId)}`);
    }
  }
  return { roster: wrap(roster, st), details, affected: [empId] };
}

export function unlockCell(roster: Roster, empId: string, date: ISODate): Roster {
  const cells = structuredClone(roster.cells);
  if (cells[empId]?.[date]) delete cells[empId][date].locked;
  return { ...roster, cells };
}

export function addCover(ds: Dataset, roster: Roster, empId: string, bpId: string, date: ISODate, source: Cover["source"] = "manual"): ChangeResult {
  const ctx = buildCtx(ds);
  const st = RosterState.from(roster);
  st.addCover({ date, employeeId: empId, brandProcessId: bpId, source, reason: gapReason(ctx, st, bpId, date) });
  return { roster: wrap(roster, st), details: [`${empName(ctx, empId)} covers ${bpLabel(ctx, bpId)} on ${prettyDate(date)}`], affected: [empId] };
}

export function removeCover(ds: Dataset, roster: Roster, coverId: string): ChangeResult {
  const ctx = buildCtx(ds);
  const c = roster.covers.find((x) => x.id === coverId);
  const st = RosterState.from(roster);
  st.removeCover(coverId);
  return {
    roster: wrap(roster, st),
    details: c ? [`Removed ${empName(ctx, c.employeeId)}'s cover of ${bpLabel(ctx, c.brandProcessId)} on ${prettyDate(c.date)}`] : [],
    affected: c ? [c.employeeId] : [],
  };
}

export function applySuggestion(ds: Dataset, roster: Roster, s: Suggestion): ChangeResult | null {
  const a = s.action;
  if (!a) return null;
  if (a.type === "add_cover") return addCover(ds, roster, a.employeeId, a.brandProcessId, a.date, "manual");
  if (a.type === "call_in") {
    const ctx = buildCtx(ds);
    const st = RosterState.from(roster);
    const was = st.cell(a.employeeId, a.date)?.status;
    st.cells[a.employeeId][a.date] = { status: "W", reason: "manual", locked: true };
    st.addCover({ date: a.date, employeeId: a.employeeId, brandProcessId: a.brandProcessId, source: "manual", reason: gapReason(ctx, st, a.brandProcessId, a.date) });
    return {
      roster: wrap(roster, st),
      details: [`${empName(ctx, a.employeeId)} called in on ${prettyDate(a.date)} (was ${was}) to cover ${bpLabel(ctx, a.brandProcessId)}`],
      affected: [a.employeeId],
    };
  }
  const ctx = buildCtx(ds);
  const st = RosterState.from(roster);
  st.cells[a.employeeId][a.fromDate] = { status: "W", reason: "swap", locked: true };
  st.cells[a.employeeId][a.toDate] = { status: "WO", reason: "swap", locked: true };
  return {
    roster: wrap(roster, st),
    details: [`${empName(ctx, a.employeeId)}'s weekly off moved ${prettyDate(a.fromDate)} → ${prettyDate(a.toDate)}`],
    affected: [a.employeeId],
  };
}

/**
 * Close as many coverage gaps as possible with the least disruptive fix:
 * weekly-off swap of a primary first, then the best-ranked cover up to "same pod".
 */
export function autoResolve(ds: Dataset, roster: Roster, dates?: ISODate[]): ChangeResult & { unresolved: number } {
  let current = roster;
  const details: string[] = [];
  const affected = new Set<string>();
  const tried = new Set<string>();
  for (let guard = 0; guard < 400; guard++) {
    const v = validate(ds, current);
    const gap = v.issues.find((i) => i.code === "COVERAGE_GAP" && !tried.has(i.id) && (!dates || dates.includes(i.date!)));
    if (!gap) {
      const unresolved = v.issues.filter((i) => i.code === "COVERAGE_GAP" && (!dates || dates.includes(i.date!))).length;
      return { roster: current, details, affected: [...affected], unresolved };
    }
    const ctx = buildCtx(ds);
    const st = RosterState.from(current);
    const fix = suggestFixes(ctx, st, gap.brandProcessId!, gap.date!, 6).find(
      (s) => s.kind === "swap_off" || (s.kind === "cover" && (s.score ?? 9) <= 5),
    );
    if (!fix) { tried.add(gap.id); continue; }
    const r = applySuggestion(ds, current, fix)!;
    current = r.roster;
    details.push(...r.details);
    r.affected.forEach((a) => affected.add(a));
  }
  return { roster: current, details, affected: [...affected], unresolved: -1 };
}

/** Diff a roster against its published snapshot — drives "roster changed" notifications. */
export function diffAgainstPublished(ds: Dataset, roster: Roster): { empId: string; date: ISODate; text: string }[] {
  const snap = roster.publishedSnapshot;
  if (!snap) return [];
  const ctx = buildCtx(ds);
  const out: { empId: string; date: ISODate; text: string }[] = [];
  for (const [empId, row] of Object.entries(roster.cells)) {
    for (const [d, c] of Object.entries(row)) {
      const prev = snap.cells[empId]?.[d];
      if (prev && prev.status !== c.status) out.push({ empId, date: d, text: `${prev.status} → ${c.status}` });
    }
  }
  const key = (c: Cover) => `${c.employeeId}|${c.brandProcessId}|${c.date}`;
  const before = new Set(snap.covers.map(key));
  const after = new Set(roster.covers.map(key));
  for (const c of roster.covers) if (!before.has(key(c))) out.push({ empId: c.employeeId, date: c.date, text: `now covering ${bpLabel(ctx, c.brandProcessId)}` });
  for (const c of snap.covers) if (!after.has(key(c))) out.push({ empId: c.employeeId, date: c.date, text: `no longer covering ${bpLabel(ctx, c.brandProcessId)}` });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function diffCells(a: Roster, b: Roster): { empId: string; date: ISODate; from: CellStatus; to: CellStatus }[] {
  const out: { empId: string; date: ISODate; from: CellStatus; to: CellStatus }[] = [];
  for (const [empId, row] of Object.entries(b.cells)) {
    for (const [d, c] of Object.entries(row)) {
      const prev = a.cells[empId]?.[d];
      if (prev && prev.status !== c.status) out.push({ empId, date: d, from: prev.status, to: c.status });
    }
  }
  return out;
}

/** Requirement check helper used by the brand-rule editor's "impact" preview. */
export function requirementOn(ds: Dataset, bpId: string, date: ISODate): number {
  const ctx = buildCtx(ds);
  const bp = ctx.bp.get(bpId);
  return bp ? requiredStaff(ctx, bp, date) : 0;
}
