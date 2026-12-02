import { describe, expect, it } from "vitest";
import { seedDataset } from "../seed";
import { daysInMonth, dow, weeksOfMonth } from "../dates";
import type { Dataset, Leave } from "../types";
import { generateRoster } from "./generate";
import { validate } from "./validate";
import { applyLeave, applySuggestion, autoResolve, setCell, addCover } from "./resolve";
import { computeMetrics } from "./metrics";

const MONTH = "2026-12";
const gen = (ds: Dataset) => generateRoster(ds, MONTH).roster;
const codes = (ds: Dataset, r: ReturnType<typeof gen>) => validate(ds, r).issues.map((i) => i.code);

describe("generation on the sample dataset", () => {
  const ds = seedDataset();
  const roster = gen(ds);
  const v = validate(ds, roster);

  it("has 30+ people and ~80% single-resource brands", () => {
    expect(ds.employees.length).toBeGreaterThanOrEqual(30);
    const perBrand = ds.brands.map((b) => {
      const bps = ds.brandProcesses.filter((x) => x.brandId === b.id).map((x) => x.id);
      return new Set(ds.assignments.filter((a) => a.role === "primary" && bps.includes(a.brandProcessId)).map((a) => a.employeeId)).size;
    });
    expect(perBrand.filter((n) => n === 1).length / perBrand.length).toBeCloseTo(0.8, 1);
    expect(perBrand.every((n) => n >= 1 && n <= 3)).toBe(true);
  });

  it("produces a roster with no mandatory violations and full coverage", () => {
    expect(v.counts.error).toBe(0);
    expect(computeMetrics(ds, roster, v).coveragePct).toBe(100);
  });

  it("gives every person their weekly off", () => {
    expect(v.issues.filter((i) => i.code === "WEEKLY_OFF_MISSED")).toHaveLength(0);
  });

  it("never rosters anyone on approved leave", () => {
    for (const l of ds.leaves.filter((x) => x.status === "approved")) {
      for (const d of daysInMonth(MONTH)) {
        if (d >= l.start && d <= l.end) expect(roster.cells[l.employeeId][d].status).not.toBe("W");
      }
    }
  });

  it("covers a single-resource 365-day brand on its owner's weekly off with the designated backup", () => {
    const tanviOffs = daysInMonth(MONTH).filter((d) => roster.cells.tanvi[d].status === "WO");
    expect(tanviOffs.length).toBeGreaterThanOrEqual(4);
    for (const d of tanviOffs) {
      const cover = roster.covers.find((c) => c.date === d && c.brandProcessId === "kaapi-cs");
      expect(cover?.employeeId).toBe("dev");
    }
  });

  it("staggers teammates sharing a process so both are never off when 1 is needed", () => {
    for (const d of daysInMonth(MONTH)) {
      const c = v.coverage["glownest-cs"][d];
      expect(c.staffed).toBeGreaterThanOrEqual(c.required);
    }
    // Saturday needs 2 on GlowNest CS → both Aman and Riya work every Saturday
    for (const d of daysInMonth(MONTH).filter((x) => dow(x) === 6)) {
      expect(v.coverage["glownest-cs"][d].required).toBe(2);
      expect(v.coverage["glownest-cs"][d].staffed).toBe(2);
    }
  });

  it("treats a Mon–Sat brand's Sunday as the owner's weekly off (brand calendar ≠ employee schedule)", () => {
    for (const d of daysInMonth(MONTH).filter((x) => dow(x) === 0)) {
      expect(roster.cells.rohan[d]).toMatchObject({ status: "WO", reason: "closed" });
    }
  });

  it("honours fixed weekly-off days when coverage allows", () => {
    expect(computeMetrics(ds, roster, v).fixedHonoredPct).toBe(100);
  });

  it("is deterministic", () => {
    const again = gen(ds);
    expect(again.cells).toEqual(roster.cells);
  });
});

describe("conflict detection", () => {
  it("flags an infeasible single-resource brand instead of silently producing an invalid roster", () => {
    const ds = seedDataset();
    // Kaapi CS: remove Dev as backup and remove the pod lead → no one can cover Tanvi.
    ds.assignments = ds.assignments.filter((a) => !(a.brandProcessId.startsWith("kaapi") && a.role === "backup"));
    ds.pods.find((p) => p.id === "aurora")!.leadId = null;
    const roster = gen(ds);
    const v = validate(ds, roster);
    expect(v.issues.some((i) => i.code === "WEEKLY_OFF_MISSED" && i.employeeId === "tanvi")).toBe(true);
    expect(v.compOff.tanvi.earnedMissedOff).toBeGreaterThan(0);

    ds.settings.infeasiblePolicy = "protect_weekly_off";
    const r2 = gen(ds);
    const gaps = validate(ds, r2).issues.filter((i) => i.code === "COVERAGE_GAP" && i.brandProcessId === "kaapi-cs");
    expect(gaps.length).toBeGreaterThan(0);
  });

  it("flags manual edits that break mandatory rules", () => {
    const ds = seedDataset();
    let r = gen(ds);
    r = setCell(ds, r, "tanvi", "2026-12-15", "W").roster; // Tanvi is on approved leave
    expect(codes(ds, r)).toContain("WORKING_ON_LEAVE");

    // Kabir (Evening shift) covering a Morning-shift brand → shift clash
    const day = daysInMonth(MONTH).find((d) => r.cells.kabir[d].status === "W")!;
    r = addCover(ds, r, "kabir", "petpantry-cs", day).roster;
    expect(codes(ds, r)).toContain("SHIFT_CONFLICT");
  });

  it("warns before approving a pending leave that would open gaps", () => {
    const ds = seedDataset();
    const issues = validate(ds, gen(ds)).issues;
    expect(issues.find((i) => i.code === "PENDING_LEAVE_RISK" && i.employeeId === "siddharth")).toBeTruthy();
  });
});

describe("handling changes after generation", () => {
  it("one of three people on a brand goes on leave → remaining team absorbs it or a fix is proposed", () => {
    const ds = seedDataset();
    const before = gen(ds);
    const workDays = daysInMonth(MONTH).filter((d) => before.cells.kabir[d].status === "W" && d > "2026-12-08");
    const leave: Leave = { id: "x", employeeId: "kabir", start: workDays[0], end: workDays[1], type: "SL", status: "approved" };
    ds.leaves.push(leave);
    const { roster } = applyLeave(ds, before, leave);
    const gaps = validate(ds, roster).issues.filter((i) => i.code === "COVERAGE_GAP");
    expect(gaps.length).toBeGreaterThan(0); // Kabir is sole primary on GlowNest ACC/RET
    expect(gaps.every((g) => g.suggestions.some((s) => s.action))).toBe(true);
    const fixed = autoResolve(ds, roster);
    expect(fixed.unresolved).toBe(0);
    expect(validate(ds, fixed.roster).counts.error).toBe(0);
  });

  it("dropping someone who was covering another brand re-opens that brand's gap", () => {
    const ds = seedDataset();
    const r = gen(ds);
    const cover = r.covers.find((c) => c.employeeId === "dev")!;
    const leave: Leave = { id: "y", employeeId: "dev", start: cover.date, end: cover.date, type: "SL", status: "approved" };
    ds.leaves.push(leave);
    const after = applyLeave(ds, r, leave).roster;
    const gapBps = validate(ds, after).issues.filter((i) => i.code === "COVERAGE_GAP" && i.date === cover.date).map((i) => i.brandProcessId);
    expect(gapBps).toContain(cover.brandProcessId);
  });

  it("approving the Christmas leave opens a gap with an actionable fix", () => {
    const ds = seedDataset();
    const leave = ds.leaves.find((l) => l.id === "lv-8")!; // Siddharth, ToyTrunk, 24–25 Dec
    leave.status = "approved";
    const r = applyLeave(ds, gen(ds), leave).roster;
    const xmas = validate(ds, r).issues.find((i) => i.code === "COVERAGE_GAP" && i.date === "2026-12-25")!;
    expect(xmas.suggestions[0].action).toBeTruthy();
    expect(autoResolve(ds, r).unresolved).toBe(0);
  });

  it("when nobody working can take more load, it proposes calling someone in from their off", () => {
    const ds = seedDataset();
    const leave = ds.leaves.find((l) => l.id === "lv-8")!;
    leave.status = "approved";
    const r = applyLeave(ds, gen(ds), leave).roster;
    ds.settings.maxBrandsPerDay = 1; // everyone working is at capacity
    const xmas = validate(ds, r).issues.find((i) => i.code === "COVERAGE_GAP" && i.date === "2026-12-25")!;
    expect(xmas.suggestions.some((s) => s.kind === "cover")).toBe(false);
    const callIn = xmas.suggestions.find((s) => s.kind === "call_in");
    expect(callIn).toBeTruthy();
    const after = applySuggestion(ds, r, callIn!)!.roster;
    expect(validate(ds, after).issues.some((i) => i.id === xmas.id)).toBe(false);
  });

  it("regenerating from a date keeps earlier days and locked edits", () => {
    const ds = seedDataset();
    let r = gen(ds);
    r = setCell(ds, r, "rohan", "2026-12-22", "WO").roster;
    const { roster } = generateRoster(ds, MONTH, { base: r, fromDate: "2026-12-16" });
    for (const d of daysInMonth(MONTH).filter((x) => x < "2026-12-16")) {
      for (const e of ds.employees) expect(roster.cells[e.id][d]).toEqual(r.cells[e.id][d]);
    }
    expect(roster.cells.rohan["2026-12-22"]).toMatchObject({ status: "WO", locked: true });
  });
});

describe("weekly-off accounting", () => {
  it("does not demand an extra off in a month-end stub week when the off falls next month", () => {
    const ds = seedDataset();
    const v = validate(ds, gen(ds));
    const lastWeek = weeksOfMonth(MONTH).at(-1)!;
    expect(v.issues.filter((i) => i.code === "WEEKLY_OFF_MISSED" && i.date === lastWeek[0])).toHaveLength(0);
  });
});
