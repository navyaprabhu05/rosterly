"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { daysInMonth, inRange } from "./dates";
import { buildCtx } from "./engine/core";
import { generateRoster, initialCell } from "./engine/generate";
import * as R from "./engine/resolve";
import type {
  Assignment, Brand, BrandProcess, CellStatus, ChangeLogEntry, Dataset, Employee, Holiday, ISODate, Leave,
  MonthKey, Pod, ProcessType, Roster, Settings, Shift, StrategyId, Suggestion,
} from "./types";
import { DEFAULT_MONTH, seedDataset } from "./seed";

export interface Toast { id: number; text: string; tone: "ok" | "warn" | "err" }

interface State {
  dataset: Dataset;
  rosters: Record<MonthKey, Roster>;
  month: MonthKey;
  toasts: Toast[];

  setMonth: (m: MonthKey) => void;
  toast: (text: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;

  // Roster lifecycle
  generate: (strategy?: StrategyId) => string[];
  adoptRoster: (r: Roster) => void;
  regenerateFrom: (from: ISODate) => void;
  publish: (note?: string) => void;
  reopen: () => void;
  approvePod: (podId: string) => void;
  discardRoster: () => void;

  // Roster edits (all validated live, all logged)
  setCell: (empId: string, date: ISODate, status: CellStatus) => void;
  unlockCell: (empId: string, date: ISODate) => void;
  addCover: (empId: string, bpId: string, date: ISODate) => void;
  removeCover: (coverId: string) => void;
  applySuggestion: (s: Suggestion) => void;
  autoResolve: (dates?: ISODate[]) => { fixed: number; unresolved: number };

  // Leaves (change handling)
  addLeave: (l: Omit<Leave, "id">, opts?: { autoResolve?: boolean }) => void;
  setLeaveStatus: (id: string, status: Leave["status"], opts?: { autoResolve?: boolean }) => void;
  deleteLeave: (id: string) => void;

  // Master data
  upsertEmployee: (e: Employee) => void;
  deleteEmployee: (id: string) => void;
  upsertPod: (p: Pod) => void;
  deletePod: (id: string) => void;
  upsertBrand: (b: Brand) => void;
  deleteBrand: (id: string) => void;
  upsertBrandProcess: (bp: BrandProcess) => void;
  deleteBrandProcess: (id: string) => void;
  setAssignments: (bpId: string, role: Assignment["role"], employeeIds: string[]) => void;
  upsertProcess: (p: ProcessType) => void;
  upsertShift: (s: Shift) => void;
  upsertHoliday: (h: Holiday) => void;
  deleteHoliday: (date: ISODate) => void;
  updateSettings: (s: Partial<Settings>) => void;
  replaceDataset: (ds: Dataset) => void;
  resetDemo: () => void;
}

let toastSeq = 1;
const uid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function logEntry(roster: Roster, summary: string, details: string[], affected: string[]): ChangeLogEntry {
  return {
    id: uid("log"),
    at: new Date().toISOString(),
    summary,
    details,
    afterPublish: roster.status === "published",
    affectedEmployeeIds: affected,
  };
}

/** Clear pod-lead approvals for pods whose people were affected by a change. */
function clearApprovals(ds: Dataset, roster: Roster, affected: string[]): Roster["podApprovals"] {
  if (!roster.podApprovals) return roster.podApprovals;
  const pods = new Set(affected.map((id) => ds.employees.find((e) => e.id === id)?.podId));
  return Object.fromEntries(Object.entries(roster.podApprovals).filter(([p]) => !pods.has(p)));
}

export const useStore = create<State>()(
  persist(
    (set, get) => {
      /** Apply a ChangeResult to the current month's roster and log it. */
      const commit = (res: R.ChangeResult | null, summary: string, month = get().month) => {
        if (!res) return;
        const { dataset, rosters } = get();
        const prev = rosters[month];
        if (!prev) return;
        const roster: Roster = {
          ...res.roster,
          changeLog: [logEntry(prev, summary, res.details, res.affected), ...prev.changeLog],
          podApprovals: clearApprovals(dataset, prev, res.affected),
        };
        set({ rosters: { ...rosters, [month]: roster } });
      };

      const monthsTouched = (start: ISODate, end: ISODate) =>
        Object.keys(get().rosters).filter((m) => daysInMonth(m).some((d) => inRange(d, start, end)));

      const setDataset = (fn: (ds: Dataset) => Dataset) => set({ dataset: fn(structuredClone(get().dataset)) });

      return {
        dataset: seedDataset(),
        rosters: {},
        month: DEFAULT_MONTH,
        toasts: [],

        setMonth: (month) => set({ month }),
        toast: (text, tone = "ok") => {
          const id = toastSeq++;
          set({ toasts: [...get().toasts, { id, text, tone }] });
          setTimeout(() => get().dismissToast(id), 4500);
        },
        dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

        generate: (strategy) => {
          const { dataset, month, rosters } = get();
          const { roster, notes } = generateRoster(dataset, month, { strategy });
          roster.changeLog = [logEntry(roster, `Roster generated (${strategy ?? "balanced"})`, [], []), ...(rosters[month]?.changeLog ?? [])];
          set({ rosters: { ...rosters, [month]: roster } });
          return notes;
        },
        adoptRoster: (r) => {
          const { rosters, month } = get();
          const roster = { ...r, changeLog: [logEntry(r, `Adopted "${r.strategy}" plan from comparison`, [], []), ...(rosters[month]?.changeLog ?? [])] };
          set({ rosters: { ...rosters, [month]: roster } });
        },
        regenerateFrom: (from) => {
          const { dataset, month, rosters } = get();
          const base = rosters[month];
          if (!base) return;
          const { roster } = generateRoster(dataset, month, { base, fromDate: from });
          const changed = R.diffCells(base, roster);
          roster.changeLog = [logEntry(base, `Re-planned from ${from} (locked & earlier days kept)`, [`${changed.length} cell(s) changed`], [...new Set(changed.map((c) => c.empId))]), ...base.changeLog];
          roster.podApprovals = clearApprovals(dataset, base, changed.map((c) => c.empId));
          set({ rosters: { ...rosters, [month]: roster } });
        },
        publish: (note) => {
          const { rosters, month } = get();
          const r = rosters[month];
          if (!r) return;
          const roster: Roster = {
            ...r,
            status: "published",
            publishedAt: new Date().toISOString(),
            publishedSnapshot: { cells: structuredClone(r.cells), covers: structuredClone(r.covers) },
            changeLog: [logEntry({ ...r, status: "draft" }, "Roster published", note ? [note] : [], []), ...r.changeLog],
          };
          set({ rosters: { ...rosters, [month]: roster } });
        },
        reopen: () => {
          const { rosters, month } = get();
          const r = rosters[month];
          if (!r) return;
          set({ rosters: { ...rosters, [month]: { ...r, status: "draft", changeLog: [logEntry(r, "Roster re-opened as draft", [], []), ...r.changeLog] } } });
        },
        approvePod: (podId) => {
          const { rosters, month, dataset } = get();
          const r = rosters[month];
          if (!r) return;
          const pod = dataset.pods.find((p) => p.id === podId);
          set({
            rosters: {
              ...rosters,
              [month]: {
                ...r,
                podApprovals: { ...(r.podApprovals ?? {}), [podId]: new Date().toISOString() },
                changeLog: [logEntry(r, `${pod?.name} approved by pod lead`, [], []), ...r.changeLog],
              },
            },
          });
        },
        discardRoster: () => {
          const { rosters, month } = get();
          const next = { ...rosters };
          delete next[month];
          set({ rosters: next });
        },

        setCell: (empId, date, status) => {
          const { dataset, rosters, month } = get();
          commit(R.setCell(dataset, rosters[month], empId, date, status), "Manual edit");
        },
        unlockCell: (empId, date) => {
          const { rosters, month } = get();
          set({ rosters: { ...rosters, [month]: R.unlockCell(rosters[month], empId, date) } });
        },
        addCover: (empId, bpId, date) => {
          const { dataset, rosters, month } = get();
          commit(R.addCover(dataset, rosters[month], empId, bpId, date), "Cover assigned");
        },
        removeCover: (id) => {
          const { dataset, rosters, month } = get();
          commit(R.removeCover(dataset, rosters[month], id), "Cover removed");
        },
        applySuggestion: (s) => {
          const { dataset, rosters, month } = get();
          commit(R.applySuggestion(dataset, rosters[month], s), "Resolution applied");
        },
        autoResolve: (dates) => {
          const { dataset, rosters, month } = get();
          const r = rosters[month];
          if (!r) return { fixed: 0, unresolved: 0 };
          const res = R.autoResolve(dataset, r, dates);
          if (res.details.length) commit(res, `Auto-resolved ${res.details.length} gap(s)`);
          return { fixed: res.details.length, unresolved: res.unresolved };
        },

        addLeave: (l, opts) => {
          const leave: Leave = { ...l, id: uid("lv") };
          set({ dataset: { ...get().dataset, leaves: [...get().dataset.leaves, leave] } });
          if (leave.status === "approved") applyLeaveToRosters(leave, opts?.autoResolve);
        },
        setLeaveStatus: (id, status, opts) => {
          const ds = get().dataset;
          const leave = ds.leaves.find((l) => l.id === id);
          if (!leave || leave.status === status) return;
          set({ dataset: { ...ds, leaves: ds.leaves.map((l) => (l.id === id ? { ...l, status } : l)) } });
          if (status === "approved") applyLeaveToRosters({ ...leave, status }, opts?.autoResolve);
          else restoreLeaveDays(leave);
        },
        deleteLeave: (id) => {
          const ds = get().dataset;
          const leave = ds.leaves.find((l) => l.id === id);
          set({ dataset: { ...ds, leaves: ds.leaves.filter((l) => l.id !== id) } });
          if (leave?.status === "approved") restoreLeaveDays(leave);
        },

        upsertEmployee: (e) => setDataset((ds) => ({ ...ds, employees: upsert(ds.employees, e) })),
        deleteEmployee: (id) =>
          setDataset((ds) => ({
            ...ds,
            employees: ds.employees.filter((e) => e.id !== id),
            assignments: ds.assignments.filter((a) => a.employeeId !== id),
            leaves: ds.leaves.filter((l) => l.employeeId !== id),
            pods: ds.pods.map((p) => (p.leadId === id ? { ...p, leadId: null } : p)),
          })),
        upsertPod: (p) => setDataset((ds) => ({ ...ds, pods: upsert(ds.pods, p) })),
        deletePod: (id) => setDataset((ds) => ({ ...ds, pods: ds.pods.filter((p) => p.id !== id) })),
        upsertBrand: (b) => setDataset((ds) => ({ ...ds, brands: upsert(ds.brands, b) })),
        deleteBrand: (id) =>
          setDataset((ds) => {
            const bpIds = ds.brandProcesses.filter((b) => b.brandId === id).map((b) => b.id);
            return {
              ...ds,
              brands: ds.brands.filter((b) => b.id !== id),
              brandProcesses: ds.brandProcesses.filter((b) => b.brandId !== id),
              assignments: ds.assignments.filter((a) => !bpIds.includes(a.brandProcessId)),
            };
          }),
        upsertBrandProcess: (bp) => setDataset((ds) => ({ ...ds, brandProcesses: upsert(ds.brandProcesses, bp) })),
        deleteBrandProcess: (id) =>
          setDataset((ds) => ({
            ...ds,
            brandProcesses: ds.brandProcesses.filter((b) => b.id !== id),
            assignments: ds.assignments.filter((a) => a.brandProcessId !== id),
          })),
        setAssignments: (bpId, role, ids) =>
          setDataset((ds) => {
            const keep = ds.assignments.filter((a) => !(a.brandProcessId === bpId && a.role === role));
            const other = role === "primary" ? "backup" : "primary";
            // someone can't be both primary and backup on the same brand-process
            const cleaned = keep.filter((a) => !(a.brandProcessId === bpId && a.role === other && ids.includes(a.employeeId)));
            return { ...ds, assignments: [...cleaned, ...ids.map((employeeId) => ({ id: uid("as"), employeeId, brandProcessId: bpId, role }))] };
          }),
        upsertProcess: (p) => setDataset((ds) => ({ ...ds, processes: upsert(ds.processes, p) })),
        upsertShift: (s) => setDataset((ds) => ({ ...ds, shifts: upsert(ds.shifts, s) })),
        upsertHoliday: (h) => setDataset((ds) => ({ ...ds, holidays: [...ds.holidays.filter((x) => x.date !== h.date), h].sort((a, b) => a.date.localeCompare(b.date)) })),
        deleteHoliday: (date) => setDataset((ds) => ({ ...ds, holidays: ds.holidays.filter((h) => h.date !== date) })),
        updateSettings: (s) => setDataset((ds) => ({ ...ds, settings: { ...ds.settings, ...s } })),
        replaceDataset: (ds) => set({ dataset: ds }),
        resetDemo: () => set({ dataset: seedDataset(), rosters: {}, month: DEFAULT_MONTH }),
      };

      function applyLeaveToRosters(leave: Leave, auto?: boolean) {
        for (const m of monthsTouched(leave.start, leave.end)) {
          const { dataset, rosters } = get();
          const res = R.applyLeave(dataset, rosters[m], leave);
          commit(res, `Leave applied: ${dataset.employees.find((e) => e.id === leave.employeeId)?.name}`, m);
          if (auto) {
            const after = R.autoResolve(get().dataset, get().rosters[m]);
            if (after.details.length) commit(after, `Auto-resolved ${after.details.length} gap(s) after leave`, m);
          }
        }
      }

      function restoreLeaveDays(leave: Leave) {
        for (const m of monthsTouched(leave.start, leave.end)) {
          const { dataset, rosters } = get();
          const ctx = buildCtx(dataset);
          const r = structuredClone(rosters[m]);
          const details: string[] = [];
          for (const d of daysInMonth(m)) {
            if (!inRange(d, leave.start, leave.end) || !r.cells[leave.employeeId]) continue;
            r.cells[leave.employeeId][d] = initialCell(ctx, leave.employeeId, d);
            details.push(`${d}: back to ${r.cells[leave.employeeId][d].status}`);
          }
          commit({ roster: r, details, affected: [leave.employeeId] }, `Leave withdrawn: ${ctx.emp.get(leave.employeeId)?.name}`, m);
        }
      }
    },
    {
      name: "roster-app-v1",
      partialize: (s) => ({ dataset: s.dataset, rosters: s.rosters, month: s.month }),
    },
  ),
);

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];
}

export function newId(prefix: string) {
  return uid(prefix);
}
