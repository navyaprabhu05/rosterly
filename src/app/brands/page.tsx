"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { CoverageGrid, RosterGrid } from "@/components/roster";
import { Badge, Card, inputBase, Legend } from "@/components/ui";
import { DOW_SHORT } from "@/lib/dates";
import { useCurrent } from "@/lib/hooks";

export default function BrandsPage() {
  return <Suspense><Brands /></Suspense>;
}

function Brands() {
  const { ctx, validation } = useCurrent();
  const params = useSearchParams();
  const router = useRouter();
  const brandId = params.get("brand") ?? "";
  const [pod, setPod] = useState("");
  const [onlyGaps, setOnlyGaps] = useState(false);
  const gapBrands = new Set((validation?.issues ?? []).filter((i) => i.code === "COVERAGE_GAP").map((i) => i.brandId));

  const brands = ctx.ds.brands.filter((b) => b.active && (!brandId || b.id === brandId) && (!pod || b.podId === pod) && (!onlyGaps || gapBrands.has(b.id)));
  const groups = brands.map((b) => ({ key: b.id, label: `${b.name} · ${ctx.pod.get(b.podId)?.name}`, color: b.color, bps: ctx.activeBps.filter((bp) => bp.brandId === b.id) }));
  const brand = brandId ? ctx.brand.get(brandId) : null;
  const team = brand ? ctx.activeEmployees.filter((e) => ctx.activeBps.some((bp) => bp.brandId === brand.id && [...(ctx.primaries.get(bp.id) ?? []), ...(ctx.backups.get(bp.id) ?? [])].includes(e.id))) : [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Brand view</h1>
        <p className="text-xs text-slate-500">Each brand&apos;s operating calendar vs. who actually covers it. A cell shows staffed/required. Click a cell to see who is on, who is away, and ranked fixes.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className={`${inputBase} w-auto`} value={brandId} onChange={(e) => router.push(e.target.value ? `/brands?brand=${e.target.value}` : "/brands")}>
          <option value="">All brands</option>
          {ctx.ds.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        {!brandId && (
          <>
            <select className={`${inputBase} w-auto`} value={pod} onChange={(e) => setPod(e.target.value)}>
              <option value="">All pods</option>
              {ctx.ds.pods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={onlyGaps} onChange={(e) => setOnlyGaps(e.target.checked)} />Only brands with gaps</label>
          </>
        )}
      </div>

      {brand && (
        <Card title={brand.name} subtitle={`${ctx.pod.get(brand.podId)?.name} · ${new Set(ctx.activeBps.filter((b) => b.brandId === brand.id).flatMap((b) => ctx.primaries.get(b.id) ?? [])).size === 1 ? "Single-resource brand" : "Multi-resource brand"}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500"><th className="py-1 pr-4 font-medium">Process</th><th className="pr-4 font-medium">Operates</th><th className="pr-4 font-medium">Shift</th><th className="pr-4 font-medium">Min staff</th><th className="pr-4 font-medium">Primary</th><th className="font-medium">Backup</th></tr></thead>
              <tbody>
                {ctx.activeBps.filter((bp) => bp.brandId === brand.id).map((bp) => (
                  <tr key={bp.id} className="border-t border-slate-100">
                    <td className="py-1.5 pr-4 font-medium">{ctx.proc.get(bp.processId)?.name}</td>
                    <td className="pr-4 text-xs">{bp.calendar.workingDays.map((d) => DOW_SHORT[d]).join(" ")} {bp.calendar.worksOnPublicHolidays ? <Badge tone="violet">+ holidays</Badge> : <Badge>holidays off</Badge>}</td>
                    <td className="pr-4 text-xs">{ctx.shift.get(bp.shiftId)?.name} ({ctx.shift.get(bp.shiftId)?.start}–{ctx.shift.get(bp.shiftId)?.end})</td>
                    <td className="pr-4 text-xs">
                      {bp.minStaff}
                      {Object.entries(bp.minStaffByDow).map(([d, n]) => <span key={d} className="ml-1 text-slate-500">· {DOW_SHORT[+d]} {n}</span>)}
                      {bp.dateOverrides.map((o) => <span key={o.date} className="ml-1 text-slate-500">· {o.date.slice(5)}: {o.minStaff}</span>)}
                    </td>
                    <td className="pr-4 text-xs">{(ctx.primaries.get(bp.id) ?? []).map((id) => ctx.emp.get(id)?.name).join(", ") || <span className="text-red-600">none</span>}</td>
                    <td className="text-xs text-slate-500">{(ctx.backups.get(bp.id) ?? []).map((id) => ctx.emp.get(id)?.name).join(", ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <CoverageGrid groups={groups} />

      {brand && team.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">Team schedule (primaries & backups)</h2>
          <Legend />
          <RosterGrid employees={team} groupByPod={false} compact />
        </div>
      )}
    </div>
  );
}
