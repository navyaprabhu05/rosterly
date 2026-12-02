"use client";

import { useMemo, useState } from "react";
import { Badge, Button, Card, cx, Empty, Field, inputCls } from "@/components/ui";
import { addDays, daysInMonth, inRange, prettyDate } from "@/lib/dates";
import { bpLabel, buildCtx, RosterState } from "@/lib/engine/core";
import { applyLeave, autoResolve, diffAgainstPublished } from "@/lib/engine/resolve";
import { validate } from "@/lib/engine/validate";
import { useCurrent } from "@/lib/hooks";
import { useStore } from "@/lib/store";
import type { BrandProcess, Dataset, Issue, Leave, LeaveType, Roster } from "@/lib/types";

export default function ChangesPage() {
  const { roster } = useCurrent();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Changes & what-if</h1>
        <p className="text-xs text-slate-500">Rosters change after they are made. Preview the impact of a change before committing it, fix only what broke, and keep everyone informed.</p>
      </div>
      {!roster ? <Empty>Generate a roster first — changes are applied on top of it.</Empty> : (
        <>
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <AvailabilityWhatIf />
            <div className="space-y-6">
              <PendingRequests />
              <RequirementWhatIf />
              <Replan />
            </div>
          </div>
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <Notifications />
            <ChangeLog />
          </div>
        </>
      )}
    </div>
  );
}

// ─── Impact computation shared by the what-ifs ──────────────────────────────

interface Impact {
  newIssues: Issue[];
  absorbed: { label: string; date: string; by: string[] }[];
  resolvedPreview: { details: string[]; unresolved: number };
}

function impactOfLeave(ds: Dataset, roster: Roster, leave: Leave): Impact {
  const before = new Set(validate(ds, roster).issues.map((i) => i.id));
  const tempDs: Dataset = { ...ds, leaves: [...ds.leaves.filter((l) => l.id !== leave.id), { ...leave, status: "approved" }] };
  const after = applyLeave(tempDs, roster, { ...leave, status: "approved" }).roster;
  const va = validate(tempDs, after);
  const ctx = buildCtx(tempDs);
  const stBefore = RosterState.from(roster);
  const absorbed: Impact["absorbed"] = [];
  for (const d of daysInMonth(roster.month)) {
    if (!inRange(d, leave.start, leave.end) || !stBefore.isWorking(leave.employeeId, d)) continue;
    for (const bpId of stBefore.duties(ctx, leave.employeeId, d)) {
      const c = va.coverage[bpId]?.[d];
      if (c && c.required > 0 && c.staffed >= c.required) {
        absorbed.push({ label: bpLabel(ctx, bpId), date: d, by: c.people.map((p) => ctx.emp.get(p.empId)?.name ?? p.empId) });
      }
    }
  }
  const r = autoResolve(tempDs, after);
  return {
    newIssues: va.issues.filter((i) => !before.has(i.id) && i.severity !== "info"),
    absorbed,
    resolvedPreview: { details: r.details, unresolved: r.unresolved },
  };
}

function ImpactView({ impact }: { impact: Impact }) {
  const gaps = impact.newIssues.filter((i) => i.code === "COVERAGE_GAP");
  const brands = new Set(gaps.map((g) => g.brandId));
  return (
    <div className="space-y-3 text-sm">
      <div className={cx("rounded-lg px-3 py-2", gaps.length ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800")}>
        {gaps.length ? <>Opens <b>{gaps.length} coverage gap(s)</b> across <b>{brands.size} brand(s)</b>.</> : "No coverage gaps — the change can be absorbed."}
        {impact.newIssues.length > gaps.length && <> Plus {impact.newIssues.length - gaps.length} other new warning(s).</>}
      </div>
      {impact.absorbed.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold uppercase text-slate-500">Absorbed by the remaining team</div>
          <ul className="space-y-0.5 text-xs text-slate-700">
            {impact.absorbed.slice(0, 8).map((a, i) => <li key={i}>✓ {a.label} on {prettyDate(a.date)} — {a.by.join(", ")}</li>)}
            {impact.absorbed.length > 8 && <li className="text-slate-400">…and {impact.absorbed.length - 8} more</li>}
          </ul>
        </div>
      )}
      {gaps.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold uppercase text-red-600">Gaps it would open</div>
          <ul className="space-y-0.5 text-xs text-slate-700">
            {gaps.slice(0, 10).map((g) => <li key={g.id}>✕ {g.title} — best fix: {g.suggestions[0]?.label ?? "none"}</li>)}
            {gaps.length > 10 && <li className="text-slate-400">…and {gaps.length - 10} more</li>}
          </ul>
        </div>
      )}
      {impact.newIssues.filter((i) => i.code !== "COVERAGE_GAP").length > 0 && (
        <ul className="space-y-0.5 text-xs text-amber-800">
          {impact.newIssues.filter((i) => i.code !== "COVERAGE_GAP").slice(0, 5).map((i) => <li key={i.id}>⚠ {i.title}</li>)}
        </ul>
      )}
      {gaps.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <b>Auto-resolve would:</b>
          <ul className="mt-1 space-y-0.5">{impact.resolvedPreview.details.slice(0, 8).map((d, i) => <li key={i}>→ {d}</li>)}</ul>
          {impact.resolvedPreview.unresolved > 0 && <p className="mt-1 text-red-700">{impact.resolvedPreview.unresolved} gap(s) still need a manager decision (call-in, deny leave, or add a backup).</p>}
        </div>
      )}
    </div>
  );
}

// ─── A. Availability / leave what-if ────────────────────────────────────────

function AvailabilityWhatIf() {
  const { ctx, roster, dataset, month } = useCurrent();
  const addLeave = useStore((s) => s.addLeave);
  const toast = useStore((s) => s.toast);
  const days = daysInMonth(month);
  const [emp, setEmp] = useState("tanvi");
  const [start, setStart] = useState(days[9]);
  const [end, setEnd] = useState(days[10]);
  const [type, setType] = useState<LeaveType>("SL");
  const [impact, setImpact] = useState<Impact | null>(null);
  const leave: Leave = { id: "whatif", employeeId: emp, start, end: end < start ? start : end, type, status: "approved", note: "Recorded via what-if" };

  const preview = () => setImpact(impactOfLeave(dataset, roster!, leave));
  const commit = (mode: "auto" | "manual" | "pending") => {
    const { id: _id, ...rest } = leave;
    void _id;
    addLeave({ ...rest, status: mode === "pending" ? "pending" : "approved" }, { autoResolve: mode === "auto" });
    toast(mode === "pending" ? "Saved as a pending request" : mode === "auto" ? "Change applied and gaps auto-resolved" : "Change applied — resolve gaps from Conflicts", mode === "manual" ? "warn" : "ok");
    setImpact(null);
  };

  return (
    <Card title="Someone becomes unavailable" subtitle="Sick leave, planned leave, training, or a comp-off — see exactly what breaks before applying it">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Employee">
          <select className={inputCls} value={emp} onChange={(e) => { setEmp(e.target.value); setImpact(null); }}>
            {ctx.activeEmployees.map((e) => {
              const n = new Set((ctx.empPrimary.get(e.id) ?? []).map((b) => ctx.bp.get(b)!.brandId)).size;
              return <option key={e.id} value={e.id}>{e.name} — {n ? `${n} brand(s)` : "lead/floater"}</option>;
            })}
          </select>
        </Field>
        <Field label="Type">
          <select className={inputCls} value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
            <option value="SL">Sick leave</option><option value="PL">Planned leave</option><option value="UA">Unavailable (training etc.)</option><option value="CO">Comp-off</option>
          </select>
        </Field>
        <Field label="From"><input type="date" className={inputCls} value={start} min={days[0]} max={days.at(-1)} onChange={(e) => { setStart(e.target.value); setImpact(null); }} /></Field>
        <Field label="To"><input type="date" className={inputCls} value={end} min={start} max={addDays(days.at(-1)!, 0)} onChange={(e) => { setEnd(e.target.value); setImpact(null); }} /></Field>
      </div>
      <div className="mt-2 text-xs text-slate-500">
        Responsibilities: {(ctx.empPrimary.get(emp) ?? []).map((b) => bpLabel(ctx, b)).join(", ") || "none (backup only)"}
        {(ctx.empBackup.get(emp) ?? []).length > 0 && <> · backup for {(ctx.empBackup.get(emp) ?? []).map((b) => bpLabel(ctx, b)).join(", ")}</>}
      </div>
      <div className="mt-3 flex gap-2"><Button variant="primary" onClick={preview}>Preview impact</Button></div>
      {impact && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <ImpactView impact={impact} />
          <div className="flex flex-wrap gap-2">
            <Button variant="success" onClick={() => commit("auto")}>Apply & auto-resolve</Button>
            <Button onClick={() => commit("manual")}>Apply, I&apos;ll resolve</Button>
            <Button variant="ghost" onClick={() => commit("pending")}>Save as pending request</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ─── B. Pending leave requests ──────────────────────────────────────────────

function PendingRequests() {
  const { ctx, dataset, roster } = useCurrent();
  const setStatus = useStore((s) => s.setLeaveStatus);
  const del = useStore((s) => s.deleteLeave);
  const toast = useStore((s) => s.toast);
  const [open, setOpen] = useState<string | null>(null);
  const pending = dataset.leaves.filter((l) => l.status === "pending");
  const impact = useMemo(() => {
    const l = pending.find((x) => x.id === open);
    return l && roster ? impactOfLeave(dataset, roster, l) : null;
  }, [open, pending, dataset, roster]);

  return (
    <Card title="Pending leave requests" subtitle="Check coverage before approving">
      {pending.length === 0 ? <p className="text-sm text-slate-500">No pending requests.</p> : (
        <ul className="space-y-2">
          {pending.map((l) => (
            <li key={l.id} className="rounded-lg border border-slate-200 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><b>{ctx.emp.get(l.employeeId)?.name}</b> · {l.type} · {prettyDate(l.start)}{l.end !== l.start && ` → ${prettyDate(l.end)}`}{l.note && <span className="text-xs text-slate-500"> — {l.note}</span>}</span>
                <span className="flex gap-1.5">
                  <Button size="sm" onClick={() => setOpen(open === l.id ? null : l.id)}>{open === l.id ? "Hide" : "Check impact"}</Button>
                  <Button size="sm" variant="success" onClick={() => { setStatus(l.id, "approved", { autoResolve: true }); toast("Approved — gaps auto-resolved where possible"); setOpen(null); }}>Approve</Button>
                  <Button size="sm" variant="danger" onClick={() => { del(l.id); toast("Request rejected"); }}>Reject</Button>
                </span>
              </div>
              {open === l.id && impact && <div className="mt-3 border-t border-slate-100 pt-3"><ImpactView impact={impact} /></div>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ─── C. Brand requirement change ────────────────────────────────────────────

function RequirementWhatIf() {
  const { ctx, dataset, roster, month } = useCurrent();
  const upsertBp = useStore((s) => s.upsertBrandProcess);
  const autoRes = useStore((s) => s.autoResolve);
  const toast = useStore((s) => s.toast);
  const days = daysInMonth(month);
  const [bpId, setBpId] = useState("kaapi-cs");
  const [date, setDate] = useState(days[11]);
  const [min, setMin] = useState(2);
  const [note, setNote] = useState("Flash sale");
  const [preview, setPreview] = useState<Issue[] | null>(null);
  const bp = ctx.bp.get(bpId);

  const nextBp = (): BrandProcess | null => bp ? { ...bp, dateOverrides: [...bp.dateOverrides.filter((o) => o.date !== date), { date, minStaff: min, note }] } : null;
  const run = () => {
    const nb = nextBp();
    if (!nb || !roster) return;
    const ds2: Dataset = { ...dataset, brandProcesses: dataset.brandProcesses.map((b) => (b.id === nb.id ? nb : b)) };
    const before = new Set(validate(dataset, roster).issues.map((i) => i.id));
    setPreview(validate(ds2, roster).issues.filter((i) => !before.has(i.id) && i.severity !== "info"));
  };

  return (
    <Card title="Brand requirement changes" subtitle="e.g. a client asks for extra cover on a sale day">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Brand · process">
          <select className={inputCls} value={bpId} onChange={(e) => { setBpId(e.target.value); setPreview(null); }}>
            {ctx.activeBps.map((b) => <option key={b.id} value={b.id}>{bpLabel(ctx, b.id)}</option>)}
          </select>
        </Field>
        <Field label="Date"><input type="date" className={inputCls} value={date} min={days[0]} max={days.at(-1)} onChange={(e) => { setDate(e.target.value); setPreview(null); }} /></Field>
        <Field label="Minimum staff that day"><input type="number" min={0} max={5} className={inputCls} value={min} onChange={(e) => { setMin(+e.target.value); setPreview(null); }} /></Field>
        <Field label="Reason"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <div className="mt-3 flex gap-2"><Button variant="primary" onClick={run}>Preview impact</Button></div>
      {preview && (
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-sm">
          {preview.length === 0 ? <p className="text-emerald-700">Already satisfiable with current staffing.</p> : (
            <ul className="space-y-1 text-xs">{preview.map((i) => <li key={i.id} className="text-red-700">✕ {i.title} — best fix: {i.suggestions[0]?.label}</li>)}</ul>
          )}
          <div className="flex gap-2">
            <Button variant="success" onClick={() => {
              upsertBp(nextBp()!);
              setTimeout(() => { const r = autoRes([date]); toast(`Requirement saved · ${r.fixed} fix(es) applied${r.unresolved ? ` · ${r.unresolved} need a decision` : ""}`, r.unresolved ? "warn" : "ok"); }, 0);
              setPreview(null);
            }}>Save & auto-resolve</Button>
            <Button onClick={() => { upsertBp(nextBp()!); toast("Requirement saved — see Conflicts", "warn"); setPreview(null); }}>Save only</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ─── D. Re-plan from a date ─────────────────────────────────────────────────

function Replan() {
  const { month } = useCurrent();
  const regen = useStore((s) => s.regenerateFrom);
  const toast = useStore((s) => s.toast);
  const days = daysInMonth(month);
  const [from, setFrom] = useState(days[14]);
  return (
    <Card title="Re-plan the rest of the month" subtitle="After a big change (new hire, brand onboarded, assignment changes)">
      <p className="mb-3 text-xs text-slate-600">Days before the chosen date and every manually locked cell (🔒) are kept exactly as they are. Everything from the date onward is regenerated against the current setup.</p>
      <div className="flex items-end gap-2">
        <Field label="Re-plan from"><input type="date" className={inputCls} value={from} min={days[0]} max={days.at(-1)} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Button variant="primary" onClick={() => { regen(from); toast(`Re-planned from ${prettyDate(from)}`); }}>Re-plan</Button>
      </div>
    </Card>
  );
}

// ─── E. Notifications ───────────────────────────────────────────────────────

function Notifications() {
  const { roster, dataset, ctx } = useCurrent();
  const diff = useMemo(() => (roster ? diffAgainstPublished(dataset, roster) : []), [roster, dataset]);
  if (!roster) return null;
  const byEmp = new Map<string, typeof diff>();
  for (const d of diff) byEmp.set(d.empId, [...(byEmp.get(d.empId) ?? []), d]);
  return (
    <Card title="Notifications to send" subtitle={roster.status === "published" ? "People whose schedule changed since the roster was published" : "Available once the roster is published"}>
      {roster.status !== "published" ? <p className="text-sm text-slate-500">Publish the roster to start tracking changes against it.</p>
        : byEmp.size === 0 ? <p className="text-sm text-emerald-700">No changes since publishing.</p> : (
          <ul className="space-y-2">
            {[...byEmp.entries()].map(([emp, items]) => (
              <li key={emp} className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs">
                <div className="mb-1 flex items-center gap-2 font-medium text-slate-800">🔔 {ctx.emp.get(emp)?.name} <Badge tone="amber">{items.length} change(s)</Badge></div>
                <ul className="space-y-0.5 text-slate-700">{items.map((it, i) => <li key={i}>{prettyDate(it.date)}: {it.text}</li>)}</ul>
              </li>
            ))}
          </ul>
        )}
    </Card>
  );
}

// ─── F. Change log ──────────────────────────────────────────────────────────

function ChangeLog() {
  const { roster } = useCurrent();
  if (!roster) return null;
  return (
    <Card title="Change log" subtitle="Every generation, edit and resolution, newest first">
      <ul className="max-h-[480px] space-y-2 overflow-y-auto">
        {roster.changeLog.map((c) => (
          <li key={c.id} className="border-b border-slate-100 pb-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-400">{new Date(c.at).toLocaleString()}</span>
              <span className="font-medium text-slate-800">{c.summary}</span>
              {c.afterPublish && <Badge tone="amber">after publish</Badge>}
            </div>
            {c.details && c.details.length > 0 && <ul className="mt-0.5 pl-3 text-slate-600">{c.details.slice(0, 6).map((d, i) => <li key={i}>• {d}</li>)}{c.details.length > 6 && <li className="text-slate-400">…{c.details.length - 6} more</li>}</ul>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
