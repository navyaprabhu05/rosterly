import { dow, inRange, timeToMinutes } from "../dates";
import type {
  Brand, BrandProcess, Cover, Dataset, Employee, ISODate, Leave, Pod, ProcessType, Roster, RosterCell, Shift,
} from "../types";

// ─────────────────────────────────────────────────────────────────────────────
// Context: indexed, read-only view of the dataset used by every engine module.
// ─────────────────────────────────────────────────────────────────────────────

export interface Ctx {
  ds: Dataset;
  holidays: Map<ISODate, string>;
  emp: Map<string, Employee>;
  bp: Map<string, BrandProcess>;
  brand: Map<string, Brand>;
  pod: Map<string, Pod>;
  shift: Map<string, Shift>;
  proc: Map<string, ProcessType>;
  activeEmployees: Employee[];
  activeBps: BrandProcess[];
  primaries: Map<string, string[]>; // bpId -> employeeIds
  backups: Map<string, string[]>; // bpId -> employeeIds
  empPrimary: Map<string, string[]>; // employeeId -> bpIds
  empBackup: Map<string, string[]>; // employeeId -> bpIds
  leavesByEmp: Map<string, Leave[]>;
}

export function buildCtx(ds: Dataset): Ctx {
  const brand = new Map(ds.brands.map((b) => [b.id, b]));
  const activeEmployees = ds.employees.filter((e) => e.active);
  const activeEmpIds = new Set(activeEmployees.map((e) => e.id));
  const activeBps = ds.brandProcesses.filter((b) => b.active && brand.get(b.brandId)?.active);
  const activeBpIds = new Set(activeBps.map((b) => b.id));
  const primaries = new Map<string, string[]>();
  const backups = new Map<string, string[]>();
  const empPrimary = new Map<string, string[]>();
  const empBackup = new Map<string, string[]>();
  for (const b of activeBps) {
    primaries.set(b.id, []);
    backups.set(b.id, []);
  }
  for (const e of activeEmployees) {
    empPrimary.set(e.id, []);
    empBackup.set(e.id, []);
  }
  for (const a of ds.assignments) {
    if (!activeEmpIds.has(a.employeeId) || !activeBpIds.has(a.brandProcessId)) continue;
    const [byBp, byEmp] = a.role === "primary" ? [primaries, empPrimary] : [backups, empBackup];
    const list = byBp.get(a.brandProcessId)!;
    if (!list.includes(a.employeeId)) list.push(a.employeeId);
    const el = byEmp.get(a.employeeId)!;
    if (!el.includes(a.brandProcessId)) el.push(a.brandProcessId);
  }
  const leavesByEmp = new Map<string, Leave[]>();
  for (const l of ds.leaves) {
    if (!leavesByEmp.has(l.employeeId)) leavesByEmp.set(l.employeeId, []);
    leavesByEmp.get(l.employeeId)!.push(l);
  }
  return {
    ds,
    holidays: new Map(ds.holidays.map((h) => [h.date, h.name])),
    emp: new Map(ds.employees.map((e) => [e.id, e])),
    bp: new Map(ds.brandProcesses.map((b) => [b.id, b])),
    brand,
    pod: new Map(ds.pods.map((p) => [p.id, p])),
    shift: new Map(ds.shifts.map((s) => [s.id, s])),
    proc: new Map(ds.processes.map((p) => [p.id, p])),
    activeEmployees,
    activeBps,
    primaries,
    backups,
    empPrimary,
    empBackup,
    leavesByEmp,
  };
}

/** Minimum staff a brand-process needs on a date (0 = not operating). */
export function requiredStaff(ctx: Ctx, bp: BrandProcess, date: ISODate): number {
  const override = bp.dateOverrides.find((o) => o.date === date);
  if (override) return override.minStaff;
  const isHoliday = ctx.holidays.has(date);
  if (isHoliday && !bp.calendar.worksOnPublicHolidays) return 0;
  const d = dow(date);
  if (!bp.calendar.workingDays.includes(d)) return 0;
  return bp.minStaffByDow[d] ?? bp.minStaff;
}

/** Baseline calendar for people with no primary work (pod leads, floaters): Mon–Sat, holidays off. */
const BASELINE_DAYS = [1, 2, 3, 4, 5, 6];

/** Does any of the employee's own (primary) processes operate on this date? */
export function isDutyDay(ctx: Ctx, empId: string, date: ISODate): boolean {
  const bps = ctx.empPrimary.get(empId) ?? [];
  if (bps.length === 0) return !ctx.holidays.has(date) && BASELINE_DAYS.includes(dow(date));
  return bps.some((id) => requiredStaff(ctx, ctx.bp.get(id)!, date) > 0);
}

export function leaveOn(ctx: Ctx, empId: string, date: ISODate, status: "approved" | "pending" = "approved"): Leave | undefined {
  return (ctx.leavesByEmp.get(empId) ?? []).find((l) => l.status === status && inRange(date, l.start, l.end));
}

// ─────────────────────────────────────────────────────────────────────────────
// Mutable roster state with indexes, shared by generator / resolver / validator.
// ─────────────────────────────────────────────────────────────────────────────

export class RosterState {
  cells: Record<string, Record<ISODate, RosterCell>>;
  private _covers: Cover[];
  private byDate = new Map<ISODate, Cover[]>();
  private seq = 0;

  constructor(cells: Roster["cells"], covers: Cover[]) {
    this.cells = cells;
    this._covers = covers;
    for (const c of covers) this.index(c);
  }

  static from(roster: Roster): RosterState {
    return new RosterState(structuredClone(roster.cells), structuredClone(roster.covers));
  }

  get covers(): Cover[] {
    return this._covers;
  }

  private index(c: Cover) {
    if (!this.byDate.has(c.date)) this.byDate.set(c.date, []);
    this.byDate.get(c.date)!.push(c);
  }

  cell(empId: string, date: ISODate): RosterCell | undefined {
    return this.cells[empId]?.[date];
  }

  isWorking(empId: string, date: ISODate): boolean {
    return this.cells[empId]?.[date]?.status === "W";
  }

  coversOn(date: ISODate): Cover[] {
    return this.byDate.get(date) ?? [];
  }

  coversFor(bpId: string, date: ISODate): Cover[] {
    return this.coversOn(date).filter((c) => c.brandProcessId === bpId);
  }

  coversBy(empId: string, date: ISODate): Cover[] {
    return this.coversOn(date).filter((c) => c.employeeId === empId);
  }

  addCover(c: Omit<Cover, "id">): Cover {
    const cover = { ...c, id: `cv-${Date.now().toString(36)}-${(this.seq++).toString(36)}` };
    this._covers.push(cover);
    this.index(cover);
    return cover;
  }

  removeCover(id: string) {
    const c = this._covers.find((x) => x.id === id);
    if (!c) return;
    this._covers = this._covers.filter((x) => x.id !== id);
    this.byDate.set(c.date, (this.byDate.get(c.date) ?? []).filter((x) => x.id !== id));
  }

  /** People actually staffing a brand-process on a date. */
  staffing(ctx: Ctx, bpId: string, date: ISODate): { empId: string; via: "primary" | "cover" }[] {
    const out: { empId: string; via: "primary" | "cover" }[] = [];
    for (const e of ctx.primaries.get(bpId) ?? []) if (this.isWorking(e, date)) out.push({ empId: e, via: "primary" });
    for (const c of this.coversFor(bpId, date)) {
      if (this.isWorking(c.employeeId, date) && !out.some((o) => o.empId === c.employeeId)) {
        out.push({ empId: c.employeeId, via: "cover" });
      }
    }
    return out;
  }

  staffed(ctx: Ctx, bpId: string, date: ISODate): number {
    return this.staffing(ctx, bpId, date).length;
  }

  /** Brand-processes an employee is responsible for on a date (own operating processes + covers). */
  duties(ctx: Ctx, empId: string, date: ISODate): string[] {
    const own = (ctx.empPrimary.get(empId) ?? []).filter((id) => requiredStaff(ctx, ctx.bp.get(id)!, date) > 0);
    const cov = this.coversBy(empId, date).map((c) => c.brandProcessId);
    return [...new Set([...own, ...cov])];
  }
}

// ─── Load & shift compatibility ─────────────────────────────────────────────

export function brandsOf(ctx: Ctx, bpIds: string[]): Set<string> {
  return new Set(bpIds.map((id) => ctx.bp.get(id)!.brandId));
}

export function shiftSpanHours(ctx: Ctx, bpIds: string[]): number {
  if (bpIds.length === 0) return 0;
  let start = Infinity;
  let end = -Infinity;
  for (const id of bpIds) {
    const s = ctx.shift.get(ctx.bp.get(id)!.shiftId);
    if (!s) continue;
    start = Math.min(start, timeToMinutes(s.start));
    end = Math.max(end, timeToMinutes(s.end));
  }
  return end > start ? (end - start) / 60 : 0;
}

// ─── Cover candidates ───────────────────────────────────────────────────────

export const TIER_LABEL: Record<number, string> = {
  1: "Designated backup",
  2: "Works on same brand",
  3: "Pod lead",
  4: "Same pod, same process",
  5: "Same pod",
  6: "Other pod, same process",
  7: "Other",
};

export function coverTier(ctx: Ctx, empId: string, bpId: string): number {
  const bp = ctx.bp.get(bpId)!;
  const brand = ctx.brand.get(bp.brandId)!;
  const e = ctx.emp.get(empId)!;
  if ((ctx.backups.get(bpId) ?? []).includes(empId)) return 1;
  const own = ctx.empPrimary.get(empId) ?? [];
  if (own.some((id) => ctx.bp.get(id)!.brandId === bp.brandId)) return 2;
  if (ctx.pod.get(brand.podId)?.leadId === empId) return 3;
  const sameProcess = own.some((id) => ctx.bp.get(id)!.processId === bp.processId);
  if (e.podId === brand.podId && sameProcess) return 4;
  if (e.podId === brand.podId) return 5;
  if (sameProcess) return 6;
  return 7;
}

export interface CoverCandidate {
  empId: string;
  tier: number;
  load: number; // brands after taking the cover
  span: number; // shift span after taking the cover
  ok: boolean;
  reason?: string;
}

export function evaluateCover(ctx: Ctx, st: RosterState, empId: string, bpId: string, date: ISODate): CoverCandidate {
  const tier = coverTier(ctx, empId, bpId);
  const base = { empId, tier, load: 0, span: 0 };
  if (!st.isWorking(empId, date)) return { ...base, ok: false, reason: "Not working that day" };
  if ((ctx.primaries.get(bpId) ?? []).includes(empId)) return { ...base, ok: false, reason: "Already primary" };
  if (st.coversBy(empId, date).some((c) => c.brandProcessId === bpId)) return { ...base, ok: false, reason: "Already covering" };
  const duties = [...st.duties(ctx, empId, date), bpId];
  const load = brandsOf(ctx, duties).size;
  const span = shiftSpanHours(ctx, duties);
  if (load > ctx.ds.settings.maxBrandsPerDay) return { ...base, load, span, ok: false, reason: `Would handle ${load} brands (max ${ctx.ds.settings.maxBrandsPerDay})` };
  if (span > ctx.ds.settings.maxShiftSpanHours) return { ...base, load, span, ok: false, reason: `Shift clash (${span.toFixed(1)}h span)` };
  return { ...base, load, span, ok: true };
}

// Tier is static for a dataset, so candidate lists per brand-process are computed once.
const tierCache = new WeakMap<Ctx, Map<string, { empId: string; tier: number }[]>>();
function tierList(ctx: Ctx, bpId: string) {
  let m = tierCache.get(ctx);
  if (!m) tierCache.set(ctx, (m = new Map()));
  let list = m.get(bpId);
  if (!list) {
    list = ctx.activeEmployees
      .filter((e) => !(ctx.primaries.get(bpId) ?? []).includes(e.id))
      .map((e) => ({ empId: e.id, tier: coverTier(ctx, e.id, bpId) }))
      .sort((a, b) => a.tier - b.tier);
    m.set(bpId, list);
  }
  return list;
}

/** Ranked list of people who could cover bp on date. */
export function rankCoverCandidates(ctx: Ctx, st: RosterState, bpId: string, date: ISODate, maxTier = 7, exclude: string[] = []): CoverCandidate[] {
  return tierList(ctx, bpId)
    .filter((t) => t.tier <= maxTier && !exclude.includes(t.empId))
    .map((t) => evaluateCover(ctx, st, t.empId, bpId, date))
    .filter((c) => c.ok)
    .sort((a, b) => a.tier - b.tier || a.load - b.load || a.span - b.span || a.empId.localeCompare(b.empId));
}

export function autoCoverMaxTier(ctx: Ctx): number {
  return ctx.ds.settings.autoCoverScope === "pod" ? 4 : 3;
}

export function empName(ctx: Ctx, id: string): string {
  return ctx.emp.get(id)?.name ?? id;
}

export function bpLabel(ctx: Ctx, bpId: string): string {
  const bp = ctx.bp.get(bpId);
  if (!bp) return bpId;
  return `${ctx.brand.get(bp.brandId)?.name ?? bp.brandId} · ${ctx.proc.get(bp.processId)?.code ?? bp.processId}`;
}

/**
 * Weekly offs owed in a Mon–Sun week, given the month segment of that week.
 *
 * Offs are pro-rated by days the person is actually available (leave & public holidays
 * excluded), so a week mostly on leave doesn't demand an extra off.
 *
 * For a stub week at a month boundary, the out-of-month days are judged from the
 * calendar: days when none of their processes run already count as offs, and days
 * when they would work are "flexible" — the off can legitimately land there in the
 * neighbouring month's roster.
 *   required = offs that MUST fall inside this month (hard rule, validated)
 *   target   = offs the generator should try to place inside this month (soft)
 */
export function weeklyOffNeed(ctx: Ctx, st: RosterState, empId: string, segment: ISODate[]): { required: number; target: number; have: number } {
  const e = ctx.emp.get(empId)!;
  let avail = 0;
  let have = 0;
  for (const d of segment) {
    const s = st.cell(empId, d)?.status;
    if (s === "W" || s === "WO") avail++;
    if (s === "WO") have++;
  }
  if (segment.length === 7) {
    const need = Math.round((e.weeklyOffsPerWeek * avail) / 7);
    return { required: need, target: need, have };
  }
  const first = segment[0];
  const w = new Date(first + "T00:00:00Z").getUTCDay();
  const monday = new Date(first + "T00:00:00Z");
  monday.setUTCDate(monday.getUTCDate() + (w === 0 ? -6 : 1 - w));
  let outClosed = 0;
  let flexible = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setUTCDate(d.getUTCDate() + i);
    const iso = d.toISOString().slice(0, 10);
    if (segment.includes(iso)) continue;
    if (ctx.holidays.has(iso) && !isDutyDay(ctx, empId, iso)) continue;
    if (isDutyDay(ctx, empId, iso)) flexible++; else outClosed++;
  }
  const needFull = Math.round((e.weeklyOffsPerWeek * (avail + outClosed + flexible)) / 7);
  const owed = Math.max(0, needFull - have - outClosed);
  const required = have + Math.max(0, owed - flexible);
  const target = segment.length >= 4 ? have + owed : required;
  return { required, target, have };
}

/** Small deterministic hash for stable tie-breaking. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}
