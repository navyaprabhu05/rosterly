"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { CellDrawer, IssueCard } from "@/components/roster";
import { Badge, Card, cellClass, cx, Empty, inputCls, Stat, STATUS_META } from "@/components/ui";
import { daysInMonth, dow, DOW_SHORT, prettyDate, weeksOfMonth } from "@/lib/dates";
import { bpLabel, RosterState } from "@/lib/engine/core";
import { useCurrent } from "@/lib/hooks";
import type { ISODate } from "@/lib/types";

export default function EmployeesPage() {
  return <Suspense><Employees /></Suspense>;
}

function Employees() {
  const { ctx, validation } = useCurrent();
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState("");
  const id = params.get("id") ?? ctx.activeEmployees[0]?.id;
  const list = ctx.activeEmployees.filter((e) => e.name.toLowerCase().includes(q.toLowerCase()));
  const issueCount = (eid: string) => (validation?.issues ?? []).filter((i) => i.employeeId === eid && i.severity !== "info").length;

  return (
    <div className="flex flex-col gap-4 lg:flex-row">
      <aside className="w-full shrink-0 lg:w-64">
        <input className={inputCls} placeholder="Search people…" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="mt-2 max-h-[calc(100vh-180px)] space-y-0.5 overflow-y-auto">
          {list.map((e) => (
            <li key={e.id}>
              <button onClick={() => router.push(`/employees?id=${e.id}`)}
                className={cx("flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm", e.id === id ? "bg-indigo-50 text-indigo-700" : "hover:bg-white")}>
                <span>{e.name} {e.role === "lead" && <span className="text-[10px] text-indigo-500">LEAD</span>}</span>
                {issueCount(e.id) > 0 && <Badge tone="amber">{issueCount(e.id)}</Badge>}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <div className="min-w-0 flex-1">{id && <EmployeeDetail id={id} />}</div>
    </div>
  );
}

function EmployeeDetail({ id }: { id: string }) {
  const { ctx, roster, validation, month, dataset } = useCurrent();
  const [sel, setSel] = useState<ISODate | null>(null);
  const e = ctx.emp.get(id);
  if (!e) return <Empty>Unknown employee.</Empty>;
  const pod = ctx.pod.get(e.podId);
  const primary = ctx.empPrimary.get(id) ?? [];
  const backup = ctx.empBackup.get(id) ?? [];
  const days = daysInMonth(month);
  const st = roster ? RosterState.from(roster) : null;
  const co = validation?.compOff[id];
  const issues = (validation?.issues ?? []).filter((i) => i.employeeId === id);
  const leaves = dataset.leaves.filter((l) => l.employeeId === id);
  const count = (s: string) => days.filter((d) => roster?.cells[id]?.[d]?.status === s).length;
  const coverDays = roster?.covers.filter((c) => c.employeeId === id) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">{e.name} {e.role === "lead" && <Badge tone="indigo">Pod lead</Badge>}</h1>
          <p className="text-xs text-slate-500">
            {pod?.name} · {e.weeklyOffsPerWeek === 2 ? "5-day week" : "6-day week"} ·{" "}
            {e.fixedOffDay !== null ? `fixed off ${DOW_SHORT[e.fixedOffDay]}` : e.preferredOffDays.length ? `prefers ${e.preferredOffDays.map((d) => DOW_SHORT[d]).join("/")} off` : "rotating offs, no preference"}
          </p>
        </div>
        <Link href="/setup?tab=employees" className="text-xs text-indigo-600">Edit in Setup →</Link>
      </div>

      {roster && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Stat label="Working days" value={count("W")} />
          <Stat label="Weekly offs" value={count("WO")} hint="incl. brand-closed days" />
          <Stat label="Leave / comp-off" value={count("L") + count("CO")} />
          <Stat label="Covering others" value={coverDays.length} hint="brand-process days" />
          <Stat label="Comp-off balance" value={co?.balance ?? 0} hint={co ? `${co.opening} open + ${co.earnedHoliday + co.earnedMissedOff} earned − ${co.used} used` : ""} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Assignments">
          <div className="space-y-2 text-sm">
            {primary.length === 0 && <p className="text-xs text-slate-500">No primary work — available as backup/floater (Mon–Sat).</p>}
            {primary.map((bp) => <div key={bp} className="flex justify-between"><span>{bpLabel(ctx, bp)}</span><Badge tone="indigo">primary</Badge></div>)}
            {backup.map((bp) => <div key={bp} className="flex justify-between text-slate-600"><span>{bpLabel(ctx, bp)}</span><Badge>backup</Badge></div>)}
          </div>
        </Card>
        <Card title="Leave & requests">
          {leaves.length === 0 ? <p className="text-xs text-slate-500">None.</p> : (
            <ul className="space-y-1 text-xs">
              {leaves.map((l) => (
                <li key={l.id} className="flex justify-between gap-2">
                  <span>{l.type} · {prettyDate(l.start)}{l.end !== l.start ? ` → ${prettyDate(l.end)}` : ""}</span>
                  <Badge tone={l.status === "approved" ? "green" : "amber"}>{l.status}</Badge>
                </li>
              ))}
            </ul>
          )}
          <Link href="/changes" className="mt-2 block text-xs text-indigo-600">Record a change →</Link>
        </Card>
        <Card title="Issues">
          {issues.length === 0 ? <p className="text-xs text-emerald-700">No issues this month.</p> : (
            <ul className="space-y-1 text-xs">{issues.map((i) => <li key={i.id}><Badge tone={i.severity === "error" ? "red" : i.severity === "warning" ? "amber" : "sky"}>{i.severity}</Badge> {i.title}</li>)}</ul>
          )}
        </Card>
      </div>

      <Card title="Month calendar" subtitle="Click a day to edit">
        {!roster || !st ? <Empty>Generate a roster first.</Empty> : (
          <div className="grid grid-cols-7 gap-1.5">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className="text-center text-[11px] font-medium text-slate-500">{DOW_SHORT[d]}</div>)}
            {weeksOfMonth(month).map((week, wi) => {
              const pad = wi === 0 ? (dow(week[0]) + 6) % 7 : 0;
              return [
                ...Array.from({ length: pad }, (_, i) => <div key={`p${wi}${i}`} />),
                ...week.map((d) => {
                  const c = roster.cells[id]?.[d];
                  const duties = st.duties(ctx, id, d);
                  const covers = st.coversBy(id, d);
                  return (
                    <button key={d} onClick={() => setSel(d)} className={cx("min-h-20 rounded-lg border border-slate-200 p-1.5 text-left text-[10px] hover:border-indigo-400", cellClass(c), covers.length > 0 && "!bg-emerald-50")}>
                      <div className="flex justify-between">
                        <b className="text-xs">{+d.slice(8)}</b>
                        <span className="font-semibold">{c?.status === "WO" && c.reason === "closed" ? "closed" : c?.status}</span>
                      </div>
                      {ctx.holidays.get(d) && <div className="text-violet-700">{ctx.holidays.get(d)}</div>}
                      {c?.status === "W" && duties.map((bp) => (
                        <div key={bp} className={cx("truncate", covers.some((x) => x.brandProcessId === bp) ? "font-semibold text-emerald-700" : "text-slate-600")}>
                          {covers.some((x) => x.brandProcessId === bp) ? "+ " : ""}{bpLabel(ctx, bp)}
                        </div>
                      ))}
                      {c?.status && c.status !== "W" && !(c.status === "WO" && c.reason === "closed") && <div className="text-slate-500">{STATUS_META[c.status].label}{c.reason && c.reason !== "rotation" ? ` (${c.reason})` : ""}</div>}
                    </button>
                  );
                }),
              ];
            })}
          </div>
        )}
      </Card>

      {issues.filter((i) => i.severity !== "info").length > 0 && (
        <div className="space-y-2">{issues.filter((i) => i.severity !== "info").map((i) => <IssueCard key={i.id} issue={i} />)}</div>
      )}
      {sel && <CellDrawer empId={id} date={sel} onClose={() => setSel(null)} />}
    </div>
  );
}
