"use client";

import { useMemo, useState } from "react";
import { RosterGrid } from "@/components/roster";
import { Button, inputBase, Legend } from "@/components/ui";
import { rosterCsv, coverageCsv, download } from "@/lib/export";
import { useCurrent } from "@/lib/hooks";

export default function RosterPage() {
  const { ctx, roster, validation, month } = useCurrent();
  const [pod, setPod] = useState("");
  const [brand, setBrand] = useState("");
  const [proc, setProc] = useState("");
  const [q, setQ] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);

  const employees = useMemo(() => {
    const withIssues = new Set((validation?.issues ?? []).filter((i) => i.severity !== "info").map((i) => i.employeeId));
    return ctx.activeEmployees.filter((e) => {
      const bps = [...(ctx.empPrimary.get(e.id) ?? []), ...(ctx.empBackup.get(e.id) ?? [])].map((id) => ctx.bp.get(id)!);
      if (pod && e.podId !== pod) return false;
      if (brand && !bps.some((b) => b.brandId === brand)) return false;
      if (proc && !bps.some((b) => b.processId === proc)) return false;
      if (q && !e.name.toLowerCase().includes(q.toLowerCase())) return false;
      if (onlyIssues && !withIssues.has(e.id)) return false;
      return true;
    }).sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "lead" ? -1 : 1));
  }, [ctx, pod, brand, proc, q, onlyIssues, validation]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Company roster</h1>
          <p className="text-xs text-slate-500">Every person, every day. Click any cell to edit — changes are validated instantly. Red dots in the header mark days with a coverage gap.</p>
        </div>
        {roster && validation && (
          <div className="flex gap-2">
            <Button size="sm" onClick={() => download(`roster-${month}.csv`, rosterCsv(ctx, roster))}>⬇ Roster CSV</Button>
            <Button size="sm" onClick={() => download(`coverage-${month}.csv`, coverageCsv(ctx, roster, validation))}>⬇ Coverage CSV</Button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className={`${inputBase} w-auto`} value={pod} onChange={(e) => setPod(e.target.value)}>
          <option value="">All pods</option>
          {ctx.ds.pods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className={`${inputBase} w-auto`} value={brand} onChange={(e) => setBrand(e.target.value)}>
          <option value="">All brands</option>
          {ctx.ds.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select className={`${inputBase} w-auto`} value={proc} onChange={(e) => setProc(e.target.value)}>
          <option value="">All processes</option>
          {ctx.ds.processes.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
        </select>
        <input className={`${inputBase} w-48`} placeholder="Search name…" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} />Only people with issues</label>
        <span className="text-xs text-slate-400">{employees.length} people</span>
      </div>
      <Legend />
      <RosterGrid employees={employees} groupByPod />
    </div>
  );
}
