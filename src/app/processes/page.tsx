"use client";

import { useState } from "react";
import { CoverageGrid } from "@/components/roster";
import { Card, cx } from "@/components/ui";
import { daysInMonth, dow, DOW_LETTER, prettyDate } from "@/lib/dates";
import { useCurrent } from "@/lib/hooks";

export default function ProcessesPage() {
  const { ctx, validation, month } = useCurrent();
  const [procId, setProcId] = useState(ctx.ds.processes[0]?.id ?? "");
  const proc = ctx.proc.get(procId);
  const bps = ctx.activeBps.filter((b) => b.processId === procId);
  const days = daysInMonth(month);
  const people = new Set(bps.flatMap((b) => ctx.primaries.get(b.id) ?? []));
  const groups = ctx.ds.pods
    .map((p) => ({ key: p.id, label: p.name, color: p.color, bps: bps.filter((b) => ctx.brand.get(b.brandId)?.podId === p.id) }))
    .filter((g) => g.bps.length);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Process view</h1>
        <p className="text-xs text-slate-500">Staffing for one process type across every brand that runs it.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {ctx.ds.processes.map((p) => {
          const n = ctx.activeBps.filter((b) => b.processId === p.id).length;
          return (
            <button key={p.id} onClick={() => setProcId(p.id)}
              className={cx("rounded-lg border px-3 py-1.5 text-sm", p.id === procId ? "border-indigo-400 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
              <b>{p.code}</b> {p.name} <span className="text-xs text-slate-400">({n})</span>
            </button>
          );
        })}
      </div>

      {proc && validation && (
        <Card title={`${proc.name} — daily totals`} subtitle={`${bps.length} brand(s) · ${people.size} primary staff`}>
          <div className="overflow-x-auto">
            <table className="grid-table text-xs">
              <thead>
                <tr>
                  <th className="px-2 py-1 text-left font-medium text-slate-500">Day</th>
                  {days.map((d) => (
                    <th key={d} title={prettyDate(d)} className={cx("min-w-[30px] px-0 py-1 text-center text-[10px] font-medium", ctx.holidays.has(d) ? "bg-violet-50 text-violet-700" : dow(d) === 0 || dow(d) === 6 ? "bg-slate-100" : "")}>
                      {DOW_LETTER[dow(d)]}<br /><b>{+d.slice(8)}</b>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  ["Required", (d: string) => bps.reduce((s, b) => s + (validation.coverage[b.id]?.[d]?.required ?? 0), 0)],
                  ["Staffed", (d: string) => bps.reduce((s, b) => s + Math.min(validation.coverage[b.id]?.[d]?.staffed ?? 0, validation.coverage[b.id]?.[d]?.required ?? 0), 0)],
                  ["Brands short", (d: string) => bps.filter((b) => { const c = validation.coverage[b.id]?.[d]; return c && c.staffed < c.required; }).length],
                  ["Via backup", (d: string) => bps.reduce((s, b) => s + (validation.coverage[b.id]?.[d]?.people.filter((p) => p.via === "cover").length ?? 0), 0)],
                ].map(([label, f]) => (
                  <tr key={label as string}>
                    <td className="whitespace-nowrap px-2 py-1 font-medium text-slate-600">{label as string}</td>
                    {days.map((d) => {
                      const v = (f as (d: string) => number)(d);
                      return <td key={d} className={cx("text-center tabular-nums", label === "Brands short" && v > 0 && "bg-red-500 font-semibold text-white")}>{v}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <CoverageGrid groups={groups} />
    </div>
  );
}
