"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { daysInMonth, dow, DOW_LETTER, prettyDate } from "@/lib/dates";
import {
  bpLabel, brandsOf, evaluateCover, rankCoverCandidates, requiredStaff, RosterState, shiftSpanHours, TIER_LABEL,
} from "@/lib/engine/core";
import { suggestFixes } from "@/lib/engine/validate";
import { useCurrent } from "@/lib/hooks";
import { useStore } from "@/lib/store";
import type { BrandProcess, CellStatus, Employee, ISODate, Issue, LeaveType, Suggestion } from "@/lib/types";
import { Badge, Button, cellClass, cellText, cx, Drawer, Empty, inputBase, inputCls, SEVERITY_TONE } from "./ui";

// ─── Day header ─────────────────────────────────────────────────────────────

function DayHead({ d, holidays, gapCount }: { d: ISODate; holidays: Map<string, string>; gapCount?: number }) {
  const w = dow(d);
  const hol = holidays.get(d);
  return (
    <th title={hol ?? prettyDate(d)} className={cx("min-w-[30px] px-0 py-1 text-center text-[10px] font-medium", hol ? "!bg-violet-50 text-violet-700" : w === 0 || w === 6 ? "!bg-slate-100 text-slate-600" : "text-slate-500")}>
      <div>{DOW_LETTER[w]}</div>
      <div className="text-[11px] font-semibold text-slate-700">{+d.slice(8)}</div>
      {gapCount !== undefined && (
        <div className={cx("mx-auto mt-0.5 h-1.5 w-1.5 rounded-full", gapCount > 0 ? "bg-red-500" : "bg-emerald-400")} title={gapCount ? `${gapCount} gap(s)` : "All covered"} />
      )}
    </th>
  );
}

// ─── Employee roster grid (company / pod / brand member views) ───────────────

export function RosterGrid({ employees, groupByPod = true, compact }: { employees: Employee[]; groupByPod?: boolean; compact?: boolean }) {
  const { roster, validation, ctx, month } = useCurrent();
  const [sel, setSel] = useState<{ empId: string; date: ISODate } | null>(null);
  const days = daysInMonth(month);

  const st = useMemo(() => (roster ? RosterState.from(roster) : null), [roster]);
  const issueKeys = useMemo(() => {
    const s = new Map<string, Issue[]>();
    for (const i of validation?.issues ?? []) {
      if (i.employeeId && i.date && i.severity === "error") {
        const k = `${i.employeeId}|${i.date}`;
        s.set(k, [...(s.get(k) ?? []), i]);
      }
    }
    return s;
  }, [validation]);
  const gapsByDay = useMemo(() => {
    const bpIds = new Set(employees.flatMap((e) => ctx.empPrimary.get(e.id) ?? []));
    const m = new Map<string, number>();
    for (const i of validation?.issues ?? []) {
      if (i.code === "COVERAGE_GAP" && i.date && bpIds.has(i.brandProcessId!)) m.set(i.date, (m.get(i.date) ?? 0) + 1);
    }
    return m;
  }, [validation, employees, ctx]);

  if (!roster || !st) return <Empty>Generate a roster to see this view.</Empty>;

  const groups = groupByPod
    ? ctx.ds.pods.map((p) => ({ key: p.id, label: p.name, color: p.color, lead: p.leadId, rows: employees.filter((e) => e.podId === p.id) })).filter((g) => g.rows.length)
    : [{ key: "all", label: "", color: "", lead: null as string | null, rows: employees }];

  const shiftLetter = (empId: string, d: ISODate) => {
    const duties = st.duties(ctx, empId, d);
    const shifts = [...new Set(duties.map((id) => ctx.bp.get(id)!.shiftId))];
    if (!shifts.length) return "W";
    return shifts.map((s) => ctx.shift.get(s)?.name[0] ?? "W").join("");
  };

  return (
    <>
      <div className="overflow-auto rounded-xl border border-slate-200 bg-white" style={{ maxHeight: compact ? 480 : "calc(100vh - 220px)" }}>
        <table className="grid-table sticky-head w-max min-w-full text-xs">
          <thead>
            <tr>
              <th className="sticky-col min-w-[210px] px-3 py-2 text-left text-[11px] font-semibold text-slate-600">Employee</th>
              {days.map((d) => <DayHead key={d} d={d} holidays={ctx.holidays} gapCount={gapsByDay.get(d) ?? 0} />)}
              <th className="px-2 text-[10px] font-semibold text-slate-500" title="Working / Weekly off / Leave+comp-off">W/O/L</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <GroupRows key={g.key} label={g.label} color={g.color} cols={days.length + 2} show={groupByPod}>
                {g.rows.map((e) => {
                  const row = roster.cells[e.id] ?? {};
                  const own = ctx.empPrimary.get(e.id) ?? [];
                  const brandNames = [...brandsOf(ctx, own)].map((b) => ctx.brand.get(b)?.name).join(", ");
                  let w = 0, o = 0, l = 0;
                  for (const d of days) {
                    const s = row[d]?.status;
                    if (s === "W") w++; else if (s === "WO") o++; else if (s === "L" || s === "CO") l++;
                  }
                  return (
                    <tr key={e.id} className="hover:bg-indigo-50/30">
                      <td className="sticky-col px-3 py-1">
                        <div className="flex items-center gap-1.5">
                          <Link href={`/employees?id=${e.id}`} className="font-medium text-slate-800 hover:text-indigo-600">{e.name}</Link>
                          {e.role === "lead" && <Badge tone="indigo">Lead</Badge>}
                        </div>
                        <div className="max-w-[200px] truncate text-[10px] text-slate-500" title={brandNames}>{brandNames || "Backup / floater"}</div>
                      </td>
                      {days.map((d) => {
                        const c = row[d];
                        const covers = st.coversBy(e.id, d);
                        const errs = issueKeys.get(`${e.id}|${d}`);
                        return (
                          <td key={d} className="p-0">
                            <button onClick={() => setSel({ empId: e.id, date: d })}
                              title={`${e.name} · ${prettyDate(d)}${covers.length ? `\nCovering: ${covers.map((x) => bpLabel(ctx, x.brandProcessId)).join(", ")}` : ""}${errs ? `\n⚠ ${errs.map((x) => x.title).join("\n⚠ ")}` : ""}`}
                              className={cx("relative flex h-8 w-full min-w-[30px] items-center justify-center text-[10px] font-semibold",
                                cellClass(c), c?.status === "WO" && c.reason === "closed" && "hatch",
                                covers.length > 0 && "!bg-emerald-50 !text-emerald-700",
                                errs && "ring-2 ring-inset ring-red-500",
                                sel?.empId === e.id && sel.date === d && "outline outline-2 outline-indigo-500")}>
                              {c?.status === "W" ? shiftLetter(e.id, d) : cellText(c)}
                              {covers.length > 0 && <span className="absolute right-0.5 top-0 text-[9px]">+</span>}
                              {c?.locked && <span className="absolute bottom-0 left-0.5 text-[7px]">🔒</span>}
                            </button>
                          </td>
                        );
                      })}
                      <td className="whitespace-nowrap px-2 text-center text-[10px] text-slate-500 tabular-nums">{w}/{o}/{l}</td>
                    </tr>
                  );
                })}
              </GroupRows>
            ))}
          </tbody>
        </table>
      </div>
      {sel && <CellDrawer empId={sel.empId} date={sel.date} onClose={() => setSel(null)} />}
    </>
  );
}

function GroupRows({ label, color, cols, show, children }: { label: string; color: string; cols: number; show: boolean; children: React.ReactNode }) {
  return (
    <>
      {show && (
        <tr>
          <td colSpan={cols} className="sticky-col bg-slate-50 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
            <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: color }} />{label}
          </td>
        </tr>
      )}
      {children}
    </>
  );
}

// ─── Coverage grid (brand-wise / process-wise) ──────────────────────────────

export function CoverageGrid({ groups }: { groups: { key: string; label: React.ReactNode; color?: string; bps: BrandProcess[] }[] }) {
  const { roster, validation, ctx, month } = useCurrent();
  const [sel, setSel] = useState<{ bpId: string; date: ISODate } | null>(null);
  const days = daysInMonth(month);
  if (!roster || !validation) return <Empty>Generate a roster to see coverage.</Empty>;

  return (
    <>
      <div className="overflow-auto rounded-xl border border-slate-200 bg-white" style={{ maxHeight: "calc(100vh - 220px)" }}>
        <table className="grid-table sticky-head w-max min-w-full text-xs">
          <thead>
            <tr>
              <th className="sticky-col min-w-[260px] px-3 py-2 text-left text-[11px] font-semibold text-slate-600">Brand · process (shift, calendar)</th>
              {days.map((d) => <DayHead key={d} d={d} holidays={ctx.holidays} />)}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <GroupRows key={g.key} label={g.label as string} color={g.color ?? "#94a3b8"} cols={days.length + 1} show>
                {g.bps.map((bp) => {
                  const prim = ctx.primaries.get(bp.id) ?? [];
                  const cal = bp.calendar.workingDays.length === 7 ? (bp.calendar.worksOnPublicHolidays ? "365" : "Daily, PH off") : bp.calendar.workingDays.length === 6 && !bp.calendar.workingDays.includes(0) ? "Mon–Sat" : bp.calendar.workingDays.length === 5 ? "Mon–Fri" : "Custom";
                  return (
                    <tr key={bp.id}>
                      <td className="sticky-col px-3 py-1">
                        <div className="font-medium text-slate-800">{bpLabel(ctx, bp.id)}</div>
                        <div className="text-[10px] text-slate-500">
                          {ctx.shift.get(bp.shiftId)?.name} · {cal} · min {bp.minStaff} · {prim.map((p) => ctx.emp.get(p)?.name.split(" ")[0]).join(", ") || "—"}
                        </div>
                      </td>
                      {days.map((d) => {
                        const c = validation.coverage[bp.id]?.[d];
                        if (!c) return <td key={d} />;
                        const closed = c.required === 0;
                        const short = c.staffed < c.required;
                        const viaCover = c.people.some((p) => p.via === "cover");
                        return (
                          <td key={d} className="p-0">
                            <button onClick={() => setSel({ bpId: bp.id, date: d })}
                              title={`${prettyDate(d)} — needs ${c.required}, has ${c.staffed}\n${c.people.map((p) => `${ctx.emp.get(p.empId)?.name}${p.via === "cover" ? " (cover)" : ""}`).join(", ")}`}
                              className={cx("flex h-8 w-full min-w-[30px] items-center justify-center text-[10px] font-semibold",
                                closed ? "hatch bg-slate-50 text-slate-300" : short ? "bg-red-500 text-white" : viaCover ? "bg-emerald-100 text-emerald-800" : "bg-emerald-50 text-emerald-700",
                                sel?.bpId === bp.id && sel.date === d && "outline outline-2 outline-indigo-500")}>
                              {closed ? "–" : `${c.staffed}/${c.required}`}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </GroupRows>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-600">
        <span><span className="mr-1 inline-block rounded bg-emerald-50 px-1 font-semibold text-emerald-700">1/1</span>covered by assigned staff</span>
        <span><span className="mr-1 inline-block rounded bg-emerald-100 px-1 font-semibold text-emerald-800">1/1</span>covered with a backup</span>
        <span><span className="mr-1 inline-block rounded bg-red-500 px-1 font-semibold text-white">0/1</span>gap — click for fixes</span>
        <span><span className="hatch mr-1 inline-block rounded bg-slate-50 px-1 text-slate-400">–</span>not operating</span>
      </div>
      {sel && <CoverageDrawer bpId={sel.bpId} date={sel.date} onClose={() => setSel(null)} />}
    </>
  );
}

// ─── Suggestion list ────────────────────────────────────────────────────────

export function SuggestionList({ suggestions, onApplied }: { suggestions: Suggestion[]; onApplied?: () => void }) {
  const apply = useStore((s) => s.applySuggestion);
  const toast = useStore((s) => s.toast);
  if (!suggestions.length) return null;
  return (
    <ul className="space-y-1.5">
      {suggestions.map((s, i) => (
        <li key={i} className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
          <span className="flex items-center gap-1.5">
            <Badge tone={s.kind === "swap_off" ? "violet" : s.kind === "cover" ? "green" : s.kind === "call_in" ? "amber" : "slate"}>
              {s.kind === "swap_off" ? "Swap" : s.kind === "cover" ? "Cover" : s.kind === "call_in" ? "Call-in" : "Setup"}
            </Badge>
            {s.label}
          </span>
          {s.action && (
            <Button size="sm" variant="primary" onClick={() => { apply(s); toast("Applied — re-validated."); onApplied?.(); }}>Apply</Button>
          )}
        </li>
      ))}
    </ul>
  );
}

// ─── Drawer: one brand-process on one day ───────────────────────────────────

export function CoverageDrawer({ bpId, date, onClose }: { bpId: string; date: ISODate; onClose: () => void }) {
  const { roster, validation, ctx } = useCurrent();
  const removeCover = useStore((s) => s.removeCover);
  if (!roster || !validation) return null;
  const st = RosterState.from(roster);
  const bp = ctx.bp.get(bpId)!;
  const c = validation.coverage[bpId]?.[date];
  const override = bp.dateOverrides.find((o) => o.date === date);
  const fixes = c && c.staffed < c.required ? suggestFixes(ctx, st, bpId, date, 5) : [];
  const alternatives = rankCoverCandidates(ctx, st, bpId, date, 6).slice(0, 8);

  return (
    <Drawer open onClose={onClose} title={`${bpLabel(ctx, bpId)} — ${prettyDate(date)}`}>
      {!c || c.required === 0 ? (
        <p className="text-sm text-slate-600">Not operating on this day ({ctx.holidays.get(date) ?? "outside the brand's operating calendar"}).</p>
      ) : (
        <div className="space-y-5 text-sm">
          <div className={cx("rounded-lg px-3 py-2 font-medium", c.staffed < c.required ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800")}>
            {c.staffed}/{c.required} staffed {override && <span className="font-normal">· {override.note ?? "date override"}</span>}
          </div>
          <div>
            <h3 className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Working</h3>
            {c.people.length === 0 && <p className="text-slate-500">Nobody.</p>}
            <ul className="space-y-1">
              {c.people.map((p) => {
                const cover = st.coversFor(bpId, date).find((x) => x.employeeId === p.empId);
                return (
                  <li key={p.empId} className="flex items-center justify-between">
                    <span>{ctx.emp.get(p.empId)?.name} {p.via === "cover" && <Badge tone="green">cover · {cover?.source}</Badge>}</span>
                    {cover && <Button size="sm" variant="ghost" onClick={() => removeCover(cover.id)}>Remove</Button>}
                  </li>
                );
              })}
            </ul>
            {st.coversFor(bpId, date).filter((x) => !c.people.some((p) => p.empId === x.employeeId)).map((x) => (
              <div key={x.id} className="mt-1 flex items-center justify-between text-red-700">
                <span>{ctx.emp.get(x.employeeId)?.name} assigned as cover but not working</span>
                <Button size="sm" variant="ghost" onClick={() => removeCover(x.id)}>Remove</Button>
              </div>
            ))}
          </div>
          {c.away.length > 0 && (
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Assigned but unavailable</h3>
              <ul className="space-y-1">{c.away.map((a) => <li key={a.empId}>{ctx.emp.get(a.empId)?.name} <Badge>{a.status}</Badge></li>)}</ul>
            </div>
          )}
          {fixes.length > 0 && (
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase text-red-600">Ways to close the gap (best first)</h3>
              <SuggestionList suggestions={fixes} />
            </div>
          )}
          <div>
            <h3 className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Who else could cover this day</h3>
            {alternatives.length === 0 ? <p className="text-slate-500">No one working that day is eligible (load / shift limits).</p> : (
              <ul className="space-y-1 text-xs">
                {alternatives.map((a) => (
                  <li key={a.empId} className="flex justify-between">
                    <span>{ctx.emp.get(a.empId)?.name} <span className="text-slate-400">· {TIER_LABEL[a.tier]}</span></span>
                    <span className="text-slate-500">{a.load} brand(s), {a.span.toFixed(1)}h span</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

// ─── Drawer: one employee on one day ────────────────────────────────────────

export function CellDrawer({ empId, date, onClose }: { empId: string; date: ISODate; onClose: () => void }) {
  const { roster, validation, ctx } = useCurrent();
  const setCell = useStore((s) => s.setCell);
  const unlock = useStore((s) => s.unlockCell);
  const addCover = useStore((s) => s.addCover);
  const removeCover = useStore((s) => s.removeCover);
  const addLeave = useStore((s) => s.addLeave);
  const toast = useStore((s) => s.toast);
  const [coverBp, setCoverBp] = useState("");
  const [leaveType, setLeaveType] = useState<LeaveType>("SL");
  if (!roster || !validation) return null;
  const st = RosterState.from(roster);
  const e = ctx.emp.get(empId)!;
  const cell = st.cell(empId, date);
  const duties = st.duties(ctx, empId, date);
  const covers = st.coversBy(empId, date);
  const issues = validation.issues.filter((i) => i.employeeId === empId && i.date === date);

  // Impact preview: what would going off do?
  const impact = cell?.status === "W"
    ? duties.filter((bpId) => st.staffed(ctx, bpId, date) - 1 < requiredStaff(ctx, ctx.bp.get(bpId)!, date))
    : [];

  // Gaps that day this person could fill
  const gapsToday = validation.issues.filter((i) => i.code === "COVERAGE_GAP" && i.date === date).map((i) => i.brandProcessId!);
  const coverOptions = ctx.activeBps
    .filter((bp) => !(ctx.primaries.get(bp.id) ?? []).includes(empId) && requiredStaff(ctx, bp, date) > 0)
    .map((bp) => ({ bp, ev: evaluateCover(ctx, st, empId, bp.id, date), gap: gapsToday.includes(bp.id) }))
    .sort((a, b) => Number(b.gap) - Number(a.gap) || a.ev.tier - b.ev.tier);

  const set = (s: CellStatus) => { setCell(empId, date, s); toast(`${e.name}: ${prettyDate(date)} set to ${s}. Re-validated.`); };

  return (
    <Drawer open onClose={onClose} title={`${e.name} — ${prettyDate(date)}`}>
      <div className="space-y-5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cx("rounded border border-slate-200 px-2 py-1 text-xs font-semibold", cellClass(cell))}>{cell?.status}{cell?.reason ? ` · ${cell.reason}` : ""}</span>
          {ctx.holidays.get(date) && <Badge tone="violet">{ctx.holidays.get(date)}</Badge>}
          {cell?.locked && <Badge>🔒 manual — kept on re-plan <button className="ml-1 underline" onClick={() => unlock(empId, date)}>unlock</button></Badge>}
        </div>

        {issues.length > 0 && (
          <div className="space-y-1">
            {issues.map((i) => <div key={i.id} className="rounded-md bg-red-50 px-2.5 py-1.5 text-xs text-red-800"><b>{i.title}.</b> {i.detail}</div>)}
          </div>
        )}

        <div>
          <h3 className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Responsibilities this day</h3>
          {duties.length === 0 ? <p className="text-slate-500">None of their processes operate (or they are off).</p> : (
            <ul className="space-y-1">
              {duties.map((id) => {
                const cv = covers.find((x) => x.brandProcessId === id);
                return (
                  <li key={id} className="flex items-center justify-between">
                    <span>{bpLabel(ctx, id)} <span className="text-xs text-slate-400">{ctx.shift.get(ctx.bp.get(id)!.shiftId)?.name}</span> {cv && <Badge tone="green">cover</Badge>}</span>
                    {cv && <Button size="sm" variant="ghost" onClick={() => removeCover(cv.id)}>Remove</Button>}
                  </li>
                );
              })}
            </ul>
          )}
          {duties.length > 0 && <p className="mt-1 text-xs text-slate-500">{brandsOf(ctx, duties).size} brand(s) · {shiftSpanHours(ctx, duties).toFixed(1)}h shift span</p>}
        </div>

        <div>
          <h3 className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Change status</h3>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={cell?.status === "W"} onClick={() => set("W")}>Working</Button>
            <Button size="sm" disabled={cell?.status === "WO"} onClick={() => set("WO")}>Weekly off</Button>
          </div>
          {impact.length > 0 && (
            <p className="mt-2 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
              Taking this person off would leave <b>{impact.map((id) => bpLabel(ctx, id)).join(", ")}</b> below minimum. You&apos;ll get fix suggestions after the change.
            </p>
          )}
          <div className="mt-3 flex items-center gap-2">
            <select className={cx(inputBase, "w-auto")} value={leaveType} onChange={(ev) => setLeaveType(ev.target.value as LeaveType)}>
              <option value="SL">Sick leave</option><option value="PL">Planned leave</option><option value="UA">Unavailable</option><option value="CO">Comp-off</option>
            </select>
            <Button size="sm" variant="danger" onClick={() => { addLeave({ employeeId: empId, start: date, end: date, type: leaveType, status: "approved", note: "Recorded from roster" }); toast("Leave recorded and applied. Check Conflicts for any gaps."); }}>Record for this day</Button>
          </div>
        </div>

        {cell?.status === "W" && (
          <div>
            <h3 className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Assign as cover</h3>
            <div className="flex gap-2">
              <select className={inputCls} value={coverBp} onChange={(ev) => setCoverBp(ev.target.value)}>
                <option value="">Choose a brand-process…</option>
                {coverOptions.map(({ bp, ev, gap }) => (
                  <option key={bp.id} value={bp.id}>
                    {gap ? "⚠ GAP · " : ""}{bpLabel(ctx, bp.id)} — {ev.ok ? TIER_LABEL[ev.tier] : `✕ ${ev.reason}`}
                  </option>
                ))}
              </select>
              <Button size="sm" variant="primary" disabled={!coverBp} onClick={() => { addCover(empId, coverBp, date); setCoverBp(""); toast("Cover added — re-validated."); }}>Add</Button>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">Options marked ✕ can still be added; the validator will flag the clash.</p>
          </div>
        )}
      </div>
    </Drawer>
  );
}

export function IssueCard({ issue }: { issue: Issue }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={SEVERITY_TONE[issue.severity]}>{issue.severity}</Badge>
        <Badge>{issue.constraint}</Badge>
        <span className="text-sm font-medium text-slate-800">{issue.title}</span>
      </div>
      <p className="mt-1 text-xs text-slate-600">{issue.detail}</p>
      {issue.suggestions.length > 0 && <div className="mt-2"><SuggestionList suggestions={issue.suggestions} /></div>}
    </div>
  );
}
