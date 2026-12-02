"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, Button, Card, cx, Stat } from "@/components/ui";
import { daysInMonth, dow, monthLabel, prettyDate } from "@/lib/dates";
import { requiredStaff } from "@/lib/engine/core";
import { STRATEGIES } from "@/lib/engine/generate";
import { comparePlans, computeMetrics, Metrics } from "@/lib/engine/metrics";
import { useCurrent } from "@/lib/hooks";
import { useStore } from "@/lib/store";
import type { Roster, StrategyId } from "@/lib/types";

export default function Dashboard() {
  const { roster, validation, dataset, ctx, month } = useCurrent();
  const generate = useStore((s) => s.generate);

  const singleBrands = dataset.brands.filter((b) => {
    const people = new Set(ctx.activeBps.filter((bp) => bp.brandId === b.id).flatMap((bp) => ctx.primaries.get(bp.id) ?? []));
    return people.size === 1;
  }).length;

  if (!roster || !validation) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50 to-white p-8">
          <h1 className="text-2xl font-semibold text-slate-900">Plan the {monthLabel(month)} roster</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            {ctx.activeEmployees.length} people in {dataset.pods.length} pods serve {dataset.brands.length} brands across {ctx.activeBps.length} brand-processes
            ({singleBrands} single-resource brands). The generator respects every brand&apos;s operating calendar, leave and holidays, places weekly offs
            without breaking coverage, assigns backups where needed, and flags anything it cannot satisfy.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="primary" onClick={() => generate("balanced")}>⚡ Generate roster</Button>
            <Link href="/setup"><Button>Review setup first</Button></Link>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-4">
          {[
            ["1. Fixed layer", "Approved leave, comp-offs, public holidays and days when a person's brands are closed."],
            ["2. Leave gaps", "Brand-processes left below minimum get a cover: designated backup → same-brand colleague → pod lead."],
            ["3. Weekly offs", "Most-constrained person first; only days where coverage still holds. Preferences, fairness and spacing break ties."],
            ["4. Validate", "An independent validator re-checks every rule and explains each conflict with ranked fixes."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-sm font-semibold">{t}</div>
              <p className="mt-1 text-xs text-slate-600">{d}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return <Overview roster={roster} />;
}

function Overview({ roster }: { roster: Roster }) {
  const { validation, dataset, ctx, month } = useCurrent();
  const v = validation!;
  const m = useMemo(() => computeMetrics(dataset, roster, v), [dataset, roster, v]);
  const days = daysInMonth(month);
  const [day, setDay] = useState(days.find((d) => v.issues.some((i) => i.code === "COVERAGE_GAP" && i.date === d)) ?? days[0]);
  const compOffCredited = Object.values(v.compOff).reduce((s, c) => s + c.earnedHoliday + c.earnedMissedOff, 0);

  const gapsByBrand = new Map<string, number>();
  for (const i of v.issues) if (i.code === "COVERAGE_GAP") gapsByBrand.set(i.brandId!, (gapsByBrand.get(i.brandId!) ?? 0) + 1);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Coverage" value={`${m.coveragePct.toFixed(1)}%`} hint={`${m.metSlots}/${m.requiredSlots} required person-days`} tone={m.coveragePct < 100 ? "red" : "green"} />
        <Stat label="Coverage gaps" value={m.gaps} hint="mandatory — must fix" tone={m.gaps ? "red" : "green"} />
        <Stat label="Other warnings" value={v.counts.warning} hint="rules & risks" tone={v.counts.warning ? "amber" : undefined} />
        <Stat label="Backup covers" value={m.covers} hint={`${m.autoCovers} auto · ${m.manualCovers} manual`} />
        <Stat label="Weekly offs" value={m.missedOffs ? `${m.missedOffs} missed` : "All given"} hint={`fixed days honoured ${m.fixedHonoredPct.toFixed(0)}%`} tone={m.missedOffs ? "amber" : "green"} />
        <Stat label="Preferences met" value={`${m.prefHonoredPct.toFixed(0)}%`} hint={`${compOffCredited} comp-off(s) credited`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Day snapshot" subtitle="Who is working and whether every brand's requirement is met"
          actions={
            <select className="rounded-md border border-slate-300 px-2 py-1 text-sm" value={day} onChange={(e) => setDay(e.target.value)}>
              {days.map((d) => <option key={d} value={d}>{prettyDate(d)}{ctx.holidays.get(d) ? ` · ${ctx.holidays.get(d)}` : ""}</option>)}
            </select>
          }>
          <DaySnapshot day={day} />
        </Card>

        <div className="space-y-6">
          <Card title="Needs attention" actions={<Link href="/issues" className="text-xs text-indigo-600">All conflicts →</Link>}>
            {v.issues.filter((i) => i.severity !== "info").length === 0 ? (
              <p className="text-sm text-emerald-700">Nothing open. Roster satisfies every mandatory rule.</p>
            ) : (
              <ul className="space-y-2">
                {v.issues.filter((i) => i.severity !== "info").slice(0, 6).map((i) => (
                  <li key={i.id} className="flex items-start gap-2 text-xs">
                    <Badge tone={i.severity === "error" ? "red" : "amber"}>{i.severity}</Badge>
                    <span className="text-slate-700">{i.title}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Pod lead sign-off" subtitle={roster.status === "published" ? "Published" : "Draft — pods approve on the Pods page"}>
            <ul className="space-y-1.5 text-sm">
              {dataset.pods.map((p) => (
                <li key={p.id} className="flex items-center justify-between">
                  <span><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name} <span className="text-xs text-slate-400">· {ctx.emp.get(p.leadId ?? "")?.name}</span></span>
                  {roster.podApprovals?.[p.id] ? <Badge tone="green">Approved</Badge> : <Badge>Pending</Badge>}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <ComparePlans />

      <Card title="Brand health this month" subtitle="Gap days per brand (0 = every required day covered)">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {dataset.brands.filter((b) => b.active).map((b) => {
            const g = gapsByBrand.get(b.id) ?? 0;
            const team = new Set(ctx.activeBps.filter((bp) => bp.brandId === b.id).flatMap((bp) => ctx.primaries.get(bp.id) ?? []));
            return (
              <Link key={b.id} href={`/brands?brand=${b.id}`} className={cx("rounded-lg border px-3 py-2 text-xs hover:border-indigo-300", g ? "border-red-200 bg-red-50" : "border-slate-200 bg-white")}>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-800">{b.name}</span>
                  {g ? <Badge tone="red">{g} gap</Badge> : <span className="text-emerald-600">✓</span>}
                </div>
                <div className="text-slate-500">{team.size === 1 ? "Single resource" : `${team.size} people`} · {ctx.pod.get(b.podId)?.name.replace("Pod ", "")}</div>
              </Link>
            );
          })}
        </div>
      </Card>

      <Card title="Recent changes" actions={<Link href="/changes" className="text-xs text-indigo-600">Change centre →</Link>}>
        <ul className="space-y-1.5 text-xs">
          {roster.changeLog.slice(0, 6).map((c) => (
            <li key={c.id} className="flex gap-3">
              <span className="w-32 shrink-0 text-slate-400">{new Date(c.at).toLocaleString()}</span>
              <span className="text-slate-700">{c.summary}{c.details?.length ? ` — ${c.details.slice(0, 2).join("; ")}${c.details.length > 2 ? "…" : ""}` : ""}</span>
              {c.afterPublish && <Badge tone="amber">after publish</Badge>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function DaySnapshot({ day }: { day: string }) {
  const { roster, validation, ctx } = useCurrent();
  if (!roster || !validation) return null;
  const isHoliday = ctx.holidays.get(day);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-xs">
        {isHoliday && <Badge tone="violet">Public holiday: {isHoliday}</Badge>}
        {dow(day) === 0 && <Badge>Sunday</Badge>}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {ctx.ds.pods.map((p) => {
          const people = ctx.activeEmployees.filter((e) => e.podId === p.id);
          const working = people.filter((e) => roster.cells[e.id]?.[day]?.status === "W");
          const brands = ctx.ds.brands.filter((b) => b.podId === p.id && b.active);
          return (
            <div key={p.id} className="rounded-lg border border-slate-200 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-semibold"><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}</span>
                <span className="text-xs text-slate-500">{working.length}/{people.length} working</span>
              </div>
              <ul className="space-y-1 text-xs">
                {brands.map((b) => {
                  const bps = ctx.activeBps.filter((x) => x.brandId === b.id && requiredStaff(ctx, x, day) > 0);
                  if (!bps.length) return <li key={b.id} className="text-slate-400">{b.name} — closed</li>;
                  const short = bps.filter((x) => validation.coverage[x.id][day].staffed < validation.coverage[x.id][day].required);
                  const via = new Map<string, boolean>(); // empId → only covering?
                  for (const x of bps) for (const pp of validation.coverage[x.id][day].people) via.set(pp.empId, (via.get(pp.empId) ?? true) && pp.via === "cover");
                  const names = [...via.entries()].map(([id, coverOnly]) => ctx.emp.get(id)?.name.split(" ")[0] + (coverOnly ? "⁺" : ""));
                  return (
                    <li key={b.id} className="flex items-start justify-between gap-2">
                      <span className={short.length ? "font-medium text-red-700" : "text-slate-700"}>{b.name}</span>
                      <span className="text-right text-slate-500">
                        {short.length ? <span className="text-red-600">gap: {short.map((x) => ctx.proc.get(x.processId)?.code).join(", ")} · </span> : null}
                        {names.join(", ") || "—"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-400">⁺ = covering as backup</p>
    </div>
  );
}

const METRIC_ROWS: [keyof Metrics, string, (n: number) => string, "low" | "high"][] = [
  ["gaps", "Coverage gaps", (n) => String(n), "low"],
  ["missedOffs", "Missed weekly offs", (n) => String(n), "low"],
  ["covers", "Backup covers needed", (n) => String(n), "low"],
  ["fixedHonoredPct", "Fixed off-days honoured", (n) => `${n.toFixed(0)}%`, "high"],
  ["prefHonoredPct", "Preferred off-days met", (n) => `${n.toFixed(0)}%`, "high"],
  ["consecutiveViolations", ">6-day streaks", (n) => String(n), "low"],
  ["weekendOffSpread", "Weekend-off spread (max−min)", (n) => String(n), "low"],
  ["holidayShifts", "Holiday shifts worked", (n) => String(n), "low"],
];

function ComparePlans() {
  const { dataset, month, roster } = useCurrent();
  const adopt = useStore((s) => s.adoptRoster);
  const toast = useStore((s) => s.toast);
  const [plans, setPlans] = useState<ReturnType<typeof comparePlans> | null>(null);
  const [busy, setBusy] = useState(false);
  const run = () => {
    setBusy(true);
    setTimeout(() => {
      setPlans(comparePlans(dataset, month, ["balanced", "preference_first", "min_covers"]));
      setBusy(false);
    }, 20);
  };
  return (
    <Card title="Compare alternative plans" subtitle="Regenerate the month under each strategy and compare outcomes before choosing one"
      actions={<Button onClick={run} disabled={busy}>{busy ? "Generating…" : plans ? "Re-run" : "Compare strategies"}</Button>}>
      {!plans ? (
        <p className="text-sm text-slate-500">All three plans satisfy the same mandatory rules; they differ in how they trade preferences, covers and fairness.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="py-2 pr-4 font-medium">Metric</th>
                {plans.map((p) => (
                  <th key={p.strategy} className="py-2 pr-4 font-medium">
                    {STRATEGIES[p.strategy as StrategyId].label}
                    {roster?.strategy === p.strategy && <Badge className="ml-1" tone="indigo">current</Badge>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {METRIC_ROWS.map(([k, label, f, better]) => {
                const vals = plans.map((p) => p.metrics[k] as number);
                const best = better === "low" ? Math.min(...vals) : Math.max(...vals);
                return (
                  <tr key={k} className="border-t border-slate-100">
                    <td className="py-1.5 pr-4 text-slate-600">{label}</td>
                    {vals.map((v, i) => <td key={i} className={cx("py-1.5 pr-4 tabular-nums", v === best && "font-semibold text-emerald-700")}>{f(v)}</td>)}
                  </tr>
                );
              })}
              <tr className="border-t border-slate-100">
                <td />
                {plans.map((p) => (
                  <td key={p.strategy} className="py-2 pr-4">
                    <Button size="sm" variant="primary" onClick={() => { adopt(p.roster); toast(`Switched to the ${STRATEGIES[p.strategy as StrategyId].label} plan`); }}>Use this plan</Button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-slate-500">Adopting a plan replaces the current draft (manual edits included).</p>
        </div>
      )}
    </Card>
  );
}
