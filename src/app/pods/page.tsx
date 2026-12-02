"use client";

import { useState } from "react";
import { RosterGrid } from "@/components/roster";
import { Badge, Button, Card, cx, Legend } from "@/components/ui";
import { useCurrent } from "@/lib/hooks";
import { useStore } from "@/lib/store";

export default function PodsPage() {
  const { ctx, roster, validation } = useCurrent();
  const approve = useStore((s) => s.approvePod);
  const toast = useStore((s) => s.toast);
  const [podId, setPodId] = useState(ctx.ds.pods[0]?.id ?? "");
  const pod = ctx.pod.get(podId);
  if (!pod) return null;

  const members = ctx.activeEmployees.filter((e) => e.podId === pod.id).sort((a, b) => (a.role === "lead" ? -1 : b.role === "lead" ? 1 : a.name.localeCompare(b.name)));
  const brands = ctx.ds.brands.filter((b) => b.podId === pod.id && b.active);
  const brandIds = new Set(brands.map((b) => b.id));
  const podIssues = (validation?.issues ?? []).filter((i) => (i.brandId && brandIds.has(i.brandId)) || (i.employeeId && ctx.emp.get(i.employeeId)?.podId === pod.id));
  const errors = podIssues.filter((i) => i.severity === "error").length;
  const covers = roster?.covers.filter((c) => brandIds.has(ctx.bp.get(c.brandProcessId)?.brandId ?? "")).length ?? 0;
  const approvedAt = roster?.podApprovals?.[pod.id];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Pod view</h1>
        <p className="text-xs text-slate-500">Each pod lead reviews and signs off their team&apos;s schedule. Any later change to the pod clears the sign-off.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {ctx.ds.pods.map((p) => (
          <button key={p.id} onClick={() => setPodId(p.id)}
            className={cx("flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm", p.id === podId ? "border-indigo-400 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
            <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}
            {roster?.podApprovals?.[p.id] && <span className="text-emerald-600">✓</span>}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={<span><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: pod.color }} />{pod.name}</span>}
          subtitle={`Lead: ${ctx.emp.get(pod.leadId ?? "")?.name ?? "— none —"} · ${members.length} people · ${brands.length} brands`}
          actions={roster && (approvedAt
            ? <Badge tone="green">Approved {new Date(approvedAt).toLocaleDateString()}</Badge>
            : <Button size="sm" variant="success" onClick={() => { approve(pod.id); toast(`${pod.name} approved`); }} title={errors ? "Pod still has open errors" : ""}>Approve as pod lead{errors ? ` (${errors} open)` : ""}</Button>)}>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg bg-slate-50 py-2"><div className={cx("text-lg font-semibold", errors ? "text-red-600" : "text-emerald-600")}>{errors}</div>errors</div>
            <div className="rounded-lg bg-slate-50 py-2"><div className="text-lg font-semibold">{podIssues.filter((i) => i.severity === "warning").length}</div>warnings</div>
            <div className="rounded-lg bg-slate-50 py-2"><div className="text-lg font-semibold">{covers}</div>covers</div>
          </div>
        </Card>
        <Card className="lg:col-span-2" title="Brands & who owns what">
          <div className="grid gap-2 sm:grid-cols-2">
            {brands.map((b) => {
              const bps = ctx.activeBps.filter((x) => x.brandId === b.id);
              return (
                <div key={b.id} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                  <div className="mb-1 font-medium text-slate-800">{b.name}</div>
                  {bps.map((bp) => (
                    <div key={bp.id} className="flex justify-between gap-2 text-slate-600">
                      <span>{ctx.proc.get(bp.processId)?.code}</span>
                      <span className="text-right">
                        {(ctx.primaries.get(bp.id) ?? []).map((id) => ctx.emp.get(id)?.name.split(" ")[0]).join(", ") || <span className="text-red-600">unassigned</span>}
                        {(ctx.backups.get(bp.id) ?? []).length > 0 && <span className="text-slate-400"> · backup {(ctx.backups.get(bp.id) ?? []).map((id) => ctx.emp.get(id)?.name.split(" ")[0]).join(", ")}</span>}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {podIssues.filter((i) => i.severity === "error").length > 0 && (
        <Card title="Open errors in this pod">
          <ul className="space-y-1 text-xs text-red-700">{podIssues.filter((i) => i.severity === "error").map((i) => <li key={i.id}>• {i.title}</li>)}</ul>
        </Card>
      )}

      <Legend />
      <RosterGrid employees={members} groupByPod={false} />
      <p className="text-[11px] text-slate-400">People from other pods covering this pod&apos;s brands show on their own rows in the company roster.</p>
    </div>
  );
}
