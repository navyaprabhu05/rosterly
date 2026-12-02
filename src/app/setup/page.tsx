"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { Badge, Button, Card, cx, Field, inputBase, inputCls, Modal } from "@/components/ui";
import { DOW_SHORT, prettyDate } from "@/lib/dates";
import { configIssues } from "@/lib/engine/validate";
import { useCurrent } from "@/lib/hooks";
import { CALENDAR_PRESETS } from "@/lib/seed";
import { newId, useStore } from "@/lib/store";
import type { Brand, BrandProcess, Dataset, DOW, Employee, LeaveType, Pod } from "@/lib/types";

const TABS = [
  ["employees", "Employees"], ["pods", "Pods"], ["brands", "Brands, processes & assignments"], ["leaves", "Leaves & comp-offs"],
  ["holidays", "Public holidays"], ["rules", "Scheduling rules"], ["catalog", "Process types & shifts"], ["data", "Data"],
] as const;

export default function SetupPage() {
  return <Suspense><Setup /></Suspense>;
}

function Setup() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get("tab") ?? "employees";
  const { ctx } = useCurrent();
  const health = configIssues(ctx).filter((i) => i.severity !== "info");
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Setup</h1>
        <p className="text-xs text-slate-500">Everything the scheduler uses is configurable here — no code changes needed. Edits take effect on the next validation instantly; use Changes → Re-plan to rebuild days.</p>
      </div>
      {health.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <b>Setup health:</b> {health.map((h) => h.title).join(" · ")}
        </div>
      )}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {TABS.map(([k, label]) => (
          <button key={k} onClick={() => router.push(`/setup?tab=${k}`)}
            className={cx("-mb-px border-b-2 px-3 py-2 text-sm", tab === k ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800")}>
            {label}
          </button>
        ))}
      </div>
      {tab === "employees" && <EmployeesTab />}
      {tab === "pods" && <PodsTab />}
      {tab === "brands" && <BrandsTab />}
      {tab === "leaves" && <LeavesTab />}
      {tab === "holidays" && <HolidaysTab />}
      {tab === "rules" && <RulesTab />}
      {tab === "catalog" && <CatalogTab />}
      {tab === "data" && <DataTab />}
    </div>
  );
}

function DayChips({ value, onChange }: { value: DOW[]; onChange: (v: DOW[]) => void }) {
  return (
    <div className="flex gap-0.5">
      {([1, 2, 3, 4, 5, 6, 0] as DOW[]).map((d) => (
        <button key={d} type="button" onClick={() => onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d].sort() as DOW[])}
          className={cx("h-6 w-8 rounded text-[10px] font-medium", value.includes(d) ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200")}>
          {DOW_SHORT[d]}
        </button>
      ))}
    </div>
  );
}

// ─── Employees ──────────────────────────────────────────────────────────────

function EmployeesTab() {
  const { dataset, ctx } = useCurrent();
  const upsert = useStore((s) => s.upsertEmployee);
  const del = useStore((s) => s.deleteEmployee);
  const [q, setQ] = useState("");
  const add = () => upsert({ id: newId("emp"), name: "New employee", podId: dataset.pods[0]?.id ?? "", role: "agent", weeklyOffsPerWeek: 1, fixedOffDay: null, preferredOffDays: [], compOffOpening: 0, active: true });
  const list = dataset.employees.filter((e) => e.name.toLowerCase().includes(q.toLowerCase()));
  const set = (e: Employee, patch: Partial<Employee>) => upsert({ ...e, ...patch });
  return (
    <Card title={`Employees (${dataset.employees.length})`} actions={<><input className={`${inputBase} w-48`} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /><Button variant="primary" onClick={add}>+ Add employee</Button></>}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500">
            <th className="py-2 pr-3 font-medium">Name</th><th className="pr-3 font-medium">Pod</th><th className="pr-3 font-medium">Role</th>
            <th className="pr-3 font-medium">Week</th><th className="pr-3 font-medium">Fixed off</th><th className="pr-3 font-medium">Preferred offs</th>
            <th className="pr-3 font-medium">Comp-off open</th><th className="pr-3 font-medium">Primary work</th><th className="pr-3 font-medium">Active</th><th />
          </tr></thead>
          <tbody>
            {list.map((e) => (
              <tr key={e.id} className={cx("border-t border-slate-100", !e.active && "opacity-50")}>
                <td className="py-1.5 pr-3"><input className={inputCls} value={e.name} onChange={(ev) => set(e, { name: ev.target.value })} /></td>
                <td className="pr-3"><select className={inputCls} value={e.podId} onChange={(ev) => set(e, { podId: ev.target.value })}>{dataset.pods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
                <td className="pr-3"><select className={inputCls} value={e.role} onChange={(ev) => set(e, { role: ev.target.value as Employee["role"] })}><option value="agent">Agent</option><option value="lead">Lead</option></select></td>
                <td className="pr-3"><select className={inputCls} value={e.weeklyOffsPerWeek} onChange={(ev) => set(e, { weeklyOffsPerWeek: +ev.target.value })}><option value={1}>6-day</option><option value={2}>5-day</option></select></td>
                <td className="pr-3"><select className={inputCls} value={e.fixedOffDay ?? ""} onChange={(ev) => set(e, { fixedOffDay: ev.target.value === "" ? null : (+ev.target.value as DOW) })}><option value="">Rotating</option>{[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{DOW_SHORT[d]}</option>)}</select></td>
                <td className="pr-3">{e.fixedOffDay === null ? <DayChips value={e.preferredOffDays} onChange={(v) => set(e, { preferredOffDays: v })} /> : <span className="text-xs text-slate-400">n/a</span>}</td>
                <td className="pr-3"><input type="number" min={0} className={`${inputBase} w-16`} value={e.compOffOpening} onChange={(ev) => set(e, { compOffOpening: +ev.target.value })} /></td>
                <td className="pr-3 text-xs text-slate-500">{(ctx.empPrimary.get(e.id) ?? []).length || "—"} process(es)</td>
                <td className="pr-3"><input type="checkbox" checked={e.active} onChange={(ev) => set(e, { active: ev.target.checked })} /></td>
                <td><Button size="sm" variant="ghost" onClick={() => confirm(`Delete ${e.name}? Their assignments and leaves are removed too.`) && del(e.id)}>✕</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">Fixed off = contractual day honoured unless a mandatory coverage rule prevents it. Preferred offs are soft. Untick Active to model someone leaving without deleting history.</p>
    </Card>
  );
}

// ─── Pods ───────────────────────────────────────────────────────────────────

function PodsTab() {
  const { dataset } = useCurrent();
  const upsert = useStore((s) => s.upsertPod);
  const del = useStore((s) => s.deletePod);
  const add = () => upsert({ id: newId("pod"), name: "New pod", leadId: null, color: "#64748b" });
  return (
    <Card title="Pods" actions={<Button variant="primary" onClick={add}>+ Add pod</Button>}>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 pr-3 font-medium">Name</th><th className="pr-3 font-medium">Pod lead</th><th className="pr-3 font-medium">Colour</th><th className="pr-3 font-medium">People</th><th className="pr-3 font-medium">Brands</th><th /></tr></thead>
        <tbody>
          {dataset.pods.map((p) => {
            const members = dataset.employees.filter((e) => e.podId === p.id);
            const brands = dataset.brands.filter((b) => b.podId === p.id);
            const set = (patch: Partial<Pod>) => upsert({ ...p, ...patch });
            return (
              <tr key={p.id} className="border-t border-slate-100">
                <td className="py-1.5 pr-3"><input className={inputCls} value={p.name} onChange={(e) => set({ name: e.target.value })} /></td>
                <td className="pr-3"><select className={inputCls} value={p.leadId ?? ""} onChange={(e) => set({ leadId: e.target.value || null })}><option value="">— none —</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></td>
                <td className="pr-3"><input type="color" value={p.color} onChange={(e) => set({ color: e.target.value })} /></td>
                <td className="pr-3">{members.length}</td>
                <td className="pr-3">{brands.length}</td>
                <td><Button size="sm" variant="ghost" disabled={members.length + brands.length > 0} title="Move people and brands out first" onClick={() => del(p.id)}>✕</Button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

// ─── Brands, processes, assignments ─────────────────────────────────────────

function BrandsTab() {
  const { dataset, ctx } = useCurrent();
  const upsertBrand = useStore((s) => s.upsertBrand);
  const delBrand = useStore((s) => s.deleteBrand);
  const upsertBp = useStore((s) => s.upsertBrandProcess);
  const delBp = useStore((s) => s.deleteBrandProcess);
  const setAssign = useStore((s) => s.setAssignments);
  const [sel, setSel] = useState(dataset.brands[0]?.id ?? "");
  const brand = dataset.brands.find((b) => b.id === sel);
  const bps = dataset.brandProcesses.filter((b) => b.brandId === sel);

  const addBrand = () => {
    const id = newId("brand");
    upsertBrand({ id, name: "New brand", podId: dataset.pods[0]?.id ?? "", color: "#64748b", active: true });
    setSel(id);
  };
  const addBp = (processId: string) => {
    if (!brand) return;
    upsertBp({ id: `${brand.id}-${processId.toLowerCase()}-${Math.random().toString(36).slice(2, 5)}`, brandId: brand.id, processId, shiftId: dataset.shifts[0]?.id ?? "", calendar: { ...CALENDAR_PRESETS.MON_SAT.cal }, minStaff: 1, minStaffByDow: {}, dateOverrides: [], active: true });
  };

  return (
    <div className="flex flex-col gap-4 lg:flex-row">
      <aside className="w-full shrink-0 lg:w-60">
        <Button variant="primary" onClick={addBrand} className="mb-2 w-full justify-center">+ Add brand</Button>
        <ul className="max-h-[70vh] space-y-0.5 overflow-y-auto">
          {dataset.pods.map((p) => (
            <li key={p.id}>
              <div className="mt-2 px-2 text-[10px] font-semibold uppercase text-slate-400">{p.name}</div>
              {dataset.brands.filter((b) => b.podId === p.id).map((b) => {
                const n = new Set(dataset.brandProcesses.filter((x) => x.brandId === b.id).flatMap((x) => ctx.primaries.get(x.id) ?? [])).size;
                return (
                  <button key={b.id} onClick={() => setSel(b.id)} className={cx("flex w-full justify-between rounded-md px-2 py-1 text-left text-sm", sel === b.id ? "bg-indigo-50 text-indigo-700" : "hover:bg-white", !b.active && "opacity-50")}>
                    <span>{b.name}</span><span className="text-xs text-slate-400">{n}👤</span>
                  </button>
                );
              })}
            </li>
          ))}
        </ul>
      </aside>
      {brand && (
        <div className="min-w-0 flex-1 space-y-4">
          <Card title="Brand" actions={<Button size="sm" variant="danger" onClick={() => { if (confirm(`Delete ${brand.name} and its processes?`)) { delBrand(brand.id); setSel(dataset.brands[0]?.id ?? ""); } }}>Delete brand</Button>}>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Name"><input className={inputCls} value={brand.name} onChange={(e) => upsertBrand({ ...brand, name: e.target.value })} /></Field>
              <Field label="Pod"><select className={inputCls} value={brand.podId} onChange={(e) => upsertBrand({ ...brand, podId: e.target.value })}>{dataset.pods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              <Field label="Colour"><input type="color" value={brand.color} onChange={(e) => upsertBrand({ ...brand, color: e.target.value })} /></Field>
              <Field label="Active"><input type="checkbox" checked={brand.active} onChange={(e) => upsertBrand({ ...brand, active: e.target.checked } as Brand)} /></Field>
            </div>
          </Card>
          {bps.map((bp) => (
            <BpEditor key={bp.id} bp={bp} ds={dataset} onChange={upsertBp} onDelete={() => delBp(bp.id)}
              primaries={ctx.primaries.get(bp.id) ?? dataset.assignments.filter((a) => a.brandProcessId === bp.id && a.role === "primary").map((a) => a.employeeId)}
              backups={ctx.backups.get(bp.id) ?? dataset.assignments.filter((a) => a.brandProcessId === bp.id && a.role === "backup").map((a) => a.employeeId)}
              setAssign={(role, ids) => setAssign(bp.id, role, ids)} />
          ))}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-500">Add process:</span>
            {dataset.processes.map((p) => <Button key={p.id} size="sm" onClick={() => addBp(p.id)}>+ {p.code}</Button>)}
          </div>
        </div>
      )}
    </div>
  );
}

function BpEditor({ bp, ds, onChange, onDelete, primaries, backups, setAssign }: {
  bp: BrandProcess; ds: Dataset; onChange: (b: BrandProcess) => void; onDelete: () => void;
  primaries: string[]; backups: string[]; setAssign: (role: "primary" | "backup", ids: string[]) => void;
}) {
  const [od, setOd] = useState({ date: "", minStaff: 2, note: "" });
  const proc = ds.processes.find((p) => p.id === bp.processId);
  const presetKey = Object.entries(CALENDAR_PRESETS).find(([, v]) => v.cal.worksOnPublicHolidays === bp.calendar.worksOnPublicHolidays && v.cal.workingDays.length === bp.calendar.workingDays.length && v.cal.workingDays.every((d) => bp.calendar.workingDays.includes(d)))?.[0] ?? "CUSTOM";
  const set = (patch: Partial<BrandProcess>) => onChange({ ...bp, ...patch });
  return (
    <Card title={<span>{proc?.name} <span className="text-slate-400">({proc?.code})</span></span>}
      actions={<><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={bp.active} onChange={(e) => set({ active: e.target.checked })} />Active</label><Button size="sm" variant="ghost" onClick={() => confirm("Remove this process from the brand?") && onDelete()}>✕</Button></>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <Field label="Operating calendar">
            <select className={inputCls} value={presetKey} onChange={(e) => e.target.value !== "CUSTOM" && set({ calendar: { ...CALENDAR_PRESETS[e.target.value].cal, workingDays: [...CALENDAR_PRESETS[e.target.value].cal.workingDays] } })}>
              {Object.entries(CALENDAR_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              <option value="CUSTOM">Custom…</option>
            </select>
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <DayChips value={bp.calendar.workingDays} onChange={(v) => set({ calendar: { ...bp.calendar, workingDays: v } })} />
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={bp.calendar.worksOnPublicHolidays} onChange={(e) => set({ calendar: { ...bp.calendar, worksOnPublicHolidays: e.target.checked } })} />Works public holidays</label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Shift"><select className={inputCls} value={bp.shiftId} onChange={(e) => set({ shiftId: e.target.value })}>{ds.shifts.map((s) => <option key={s.id} value={s.id}>{s.name} {s.start}–{s.end}</option>)}</select></Field>
            <Field label="Min staff (default)"><input type="number" min={0} className={inputCls} value={bp.minStaff} onChange={(e) => set({ minStaff: +e.target.value })} /></Field>
          </div>
          <Field label="Min staff by weekday (blank = default)">
            <div className="flex gap-1">
              {([1, 2, 3, 4, 5, 6, 0] as DOW[]).map((d) => (
                <div key={d} className="text-center">
                  <div className="text-[10px] text-slate-500">{DOW_SHORT[d]}</div>
                  <input className="w-10 rounded border border-slate-300 px-1 py-0.5 text-center text-xs" value={bp.minStaffByDow[d] ?? ""} placeholder={String(bp.minStaff)}
                    onChange={(e) => { const m = { ...bp.minStaffByDow }; if (e.target.value === "") delete m[d]; else m[d] = +e.target.value; set({ minStaffByDow: m }); }} />
                </div>
              ))}
            </div>
          </Field>
          <Field label="Specific-date requirements">
            <ul className="mb-1 space-y-0.5 text-xs">
              {bp.dateOverrides.map((o) => (
                <li key={o.date} className="flex items-center gap-2">{prettyDate(o.date)} → min {o.minStaff} {o.note && <span className="text-slate-400">({o.note})</span>}
                  <button className="text-red-500" onClick={() => set({ dateOverrides: bp.dateOverrides.filter((x) => x.date !== o.date) })}>✕</button></li>
              ))}
            </ul>
            <div className="flex gap-1">
              <input type="date" className={`${inputBase} w-36`} value={od.date} onChange={(e) => setOd({ ...od, date: e.target.value })} />
              <input type="number" min={0} className={`${inputBase} w-14`} value={od.minStaff} onChange={(e) => setOd({ ...od, minStaff: +e.target.value })} />
              <input className={inputCls} placeholder="note" value={od.note} onChange={(e) => setOd({ ...od, note: e.target.value })} />
              <Button size="sm" disabled={!od.date} onClick={() => { set({ dateOverrides: [...bp.dateOverrides.filter((x) => x.date !== od.date), { ...od }] }); setOd({ date: "", minStaff: 2, note: "" }); }}>Add</Button>
            </div>
          </Field>
        </div>
        <div className="space-y-3">
          <PeoplePicker label="Primary (owns the work)" ds={ds} selected={primaries} onChange={(ids) => setAssign("primary", ids)} tone="indigo" />
          <PeoplePicker label="Backup (trained to cover)" ds={ds} selected={backups} onChange={(ids) => setAssign("backup", ids)} tone="slate" />
        </div>
      </div>
    </Card>
  );
}

function PeoplePicker({ label, ds, selected, onChange, tone }: { label: string; ds: Dataset; selected: string[]; onChange: (ids: string[]) => void; tone: "indigo" | "slate" }) {
  const [adding, setAdding] = useState("");
  return (
    <Field label={label}>
      <div className="mb-1 flex flex-wrap gap-1">
        {selected.length === 0 && <span className="text-xs text-slate-400">none</span>}
        {selected.map((id) => (
          <Badge key={id} tone={tone}>{ds.employees.find((e) => e.id === id)?.name}
            <button onClick={() => onChange(selected.filter((x) => x !== id))} className="ml-0.5 opacity-60 hover:opacity-100">✕</button></Badge>
        ))}
      </div>
      <div className="flex gap-1">
        <select className={inputCls} value={adding} onChange={(e) => setAdding(e.target.value)}>
          <option value="">Add person…</option>
          {ds.pods.map((p) => (
            <optgroup key={p.id} label={p.name}>
              {ds.employees.filter((e) => e.podId === p.id && !selected.includes(e.id)).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </optgroup>
          ))}
        </select>
        <Button size="sm" disabled={!adding} onClick={() => { onChange([...selected, adding]); setAdding(""); }}>Add</Button>
      </div>
    </Field>
  );
}

// ─── Leaves ─────────────────────────────────────────────────────────────────

function LeavesTab() {
  const { dataset, ctx } = useCurrent();
  const addLeave = useStore((s) => s.addLeave);
  const setStatus = useStore((s) => s.setLeaveStatus);
  const del = useStore((s) => s.deleteLeave);
  const [f, setF] = useState({ employeeId: dataset.employees[0]?.id ?? "", start: "", end: "", type: "PL" as LeaveType, status: "approved" as "approved" | "pending", note: "" });
  const leaves = [...dataset.leaves].sort((a, b) => a.start.localeCompare(b.start));
  return (
    <div className="space-y-4">
      <Card title="Add leave / comp-off / unavailability" subtitle="Approved entries are applied to any existing roster immediately and logged. Pending ones are risk-checked only.">
        <div className="grid gap-3 sm:grid-cols-6">
          <Field label="Employee"><select className={inputCls} value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>{ctx.activeEmployees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
          <Field label="From"><input type="date" className={inputCls} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value, end: f.end || e.target.value })} /></Field>
          <Field label="To"><input type="date" className={inputCls} value={f.end} min={f.start} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
          <Field label="Type"><select className={inputCls} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as LeaveType })}><option value="PL">Planned leave</option><option value="SL">Sick leave</option><option value="CO">Comp-off</option><option value="UA">Unavailable</option></select></Field>
          <Field label="Status"><select className={inputCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as "approved" | "pending" })}><option value="approved">Approved</option><option value="pending">Pending</option></select></Field>
          <div className="flex items-end"><Button variant="primary" disabled={!f.start} onClick={() => { addLeave({ ...f, end: f.end || f.start }); setF({ ...f, start: "", end: "", note: "" }); }}>Add</Button></div>
        </div>
      </Card>
      <Card title={`All entries (${leaves.length})`}>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-2 pr-3 font-medium">Employee</th><th className="pr-3 font-medium">Dates</th><th className="pr-3 font-medium">Type</th><th className="pr-3 font-medium">Note</th><th className="pr-3 font-medium">Status</th><th /></tr></thead>
          <tbody>
            {leaves.map((l) => (
              <tr key={l.id} className="border-t border-slate-100">
                <td className="py-1.5 pr-3">{ctx.emp.get(l.employeeId)?.name}</td>
                <td className="pr-3 text-xs">{prettyDate(l.start)}{l.end !== l.start && ` → ${prettyDate(l.end)}`}</td>
                <td className="pr-3"><Badge>{l.type}</Badge></td>
                <td className="pr-3 text-xs text-slate-500">{l.note}</td>
                <td className="pr-3"><Badge tone={l.status === "approved" ? "green" : "amber"}>{l.status}</Badge></td>
                <td className="flex justify-end gap-1 py-1.5">
                  {l.status === "pending" && <Button size="sm" variant="success" onClick={() => setStatus(l.id, "approved", { autoResolve: true })}>Approve</Button>}
                  {l.status === "approved" && <Button size="sm" variant="ghost" onClick={() => setStatus(l.id, "pending")}>Revoke</Button>}
                  <Button size="sm" variant="ghost" onClick={() => del(l.id)}>✕</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

// ─── Holidays ───────────────────────────────────────────────────────────────

function HolidaysTab() {
  const { dataset } = useCurrent();
  const upsert = useStore((s) => s.upsertHoliday);
  const del = useStore((s) => s.deleteHoliday);
  const [h, setH] = useState({ date: "", name: "" });
  return (
    <Card title="Public holidays" subtitle="Processes set to 'works public holidays' still need cover; everyone else gets the day off. Working a holiday earns a comp-off.">
      <ul className="mb-3 space-y-1 text-sm">
        {dataset.holidays.map((x) => (
          <li key={x.date} className="flex items-center gap-3"><span className="w-32 text-slate-500">{prettyDate(x.date)} {x.date.slice(0, 4)}</span><span>{x.name}</span><button className="text-xs text-red-500" onClick={() => del(x.date)}>remove</button></li>
        ))}
      </ul>
      <div className="flex gap-2">
        <input type="date" className={`${inputBase} w-40`} value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} />
        <input className={`${inputBase} w-60`} placeholder="Name" value={h.name} onChange={(e) => setH({ ...h, name: e.target.value })} />
        <Button variant="primary" disabled={!h.date || !h.name} onClick={() => { upsert(h); setH({ date: "", name: "" }); }}>Add</Button>
      </div>
    </Card>
  );
}

// ─── Rules ──────────────────────────────────────────────────────────────────

function RulesTab() {
  const { dataset } = useCurrent();
  const update = useStore((s) => s.updateSettings);
  const s = dataset.settings;
  return (
    <Card title="Scheduling rules" subtitle="Mandatory limits are enforced by the generator and flagged as errors by the validator.">
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <Field label="Max brands one person handles per day" hint="Own brands + covers. Exceeding it is an error (overlapping responsibilities).">
          <input type="number" min={1} max={6} className={inputCls} value={s.maxBrandsPerDay} onChange={(e) => update({ maxBrandsPerDay: +e.target.value })} />
        </Field>
        <Field label="Max shift span (hours)" hint="If a person's processes on one day span more than this, the shifts are incompatible.">
          <input type="number" min={8} max={16} step={0.5} className={inputCls} value={s.maxShiftSpanHours} onChange={(e) => update({ maxShiftSpanHours: +e.target.value })} />
        </Field>
        <Field label="Max consecutive working days" hint="Warning when exceeded.">
          <input type="number" min={3} max={13} className={inputCls} value={s.maxConsecutiveWorkDays} onChange={(e) => update({ maxConsecutiveWorkDays: +e.target.value })} />
        </Field>
        <Field label="When a weekly off and client coverage can't both be met" hint="Either way the conflict is flagged — never silent.">
          <select className={inputCls} value={s.infeasiblePolicy} onChange={(e) => update({ infeasiblePolicy: e.target.value as typeof s.infeasiblePolicy })}>
            <option value="protect_coverage">Protect coverage — person works, comp-off credited</option>
            <option value="protect_weekly_off">Protect weekly off — give the off, flag the gap</option>
          </select>
        </Field>
        <Field label="Automatic backup covers">
          <select className={inputCls} value={s.autoAssignCovers ? "on" : "off"} onChange={(e) => update({ autoAssignCovers: e.target.value === "on" })}>
            <option value="on">Generator may assign covers</option><option value="off">Never — only flag gaps</option>
          </select>
        </Field>
        <Field label="Who may be auto-assigned as cover">
          <select className={inputCls} value={s.autoCoverScope} onChange={(e) => update({ autoCoverScope: e.target.value as typeof s.autoCoverScope })}>
            <option value="backups">Designated backups, same-brand colleagues, pod lead</option>
            <option value="pod">…plus pod members on the same process</option>
          </select>
        </Field>
      </div>
    </Card>
  );
}

// ─── Catalog ────────────────────────────────────────────────────────────────

function CatalogTab() {
  const { dataset } = useCurrent();
  const upP = useStore((s) => s.upsertProcess);
  const upS = useStore((s) => s.upsertShift);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Process types" actions={<Button size="sm" onClick={() => upP({ id: newId("proc"), code: "NEW", name: "New process" })}>+ Add</Button>}>
        {dataset.processes.map((p) => (
          <div key={p.id} className="mb-1.5 flex gap-2">
            <input className={`${inputBase} w-24`} value={p.code} onChange={(e) => upP({ ...p, code: e.target.value })} />
            <input className={inputCls} value={p.name} onChange={(e) => upP({ ...p, name: e.target.value })} />
          </div>
        ))}
      </Card>
      <Card title="Shifts" actions={<Button size="sm" onClick={() => upS({ id: newId("shift"), name: "New", start: "10:00", end: "19:00" })}>+ Add</Button>}>
        {dataset.shifts.map((s) => (
          <div key={s.id} className="mb-1.5 flex gap-2">
            <input className={inputCls} value={s.name} onChange={(e) => upS({ ...s, name: e.target.value })} />
            <input type="time" className={`${inputBase} w-28`} value={s.start} onChange={(e) => upS({ ...s, start: e.target.value })} />
            <input type="time" className={`${inputBase} w-28`} value={s.end} onChange={(e) => upS({ ...s, end: e.target.value })} />
          </div>
        ))}
      </Card>
    </div>
  );
}

// ─── Data ───────────────────────────────────────────────────────────────────

function DataTab() {
  const { dataset } = useCurrent();
  const rosters = useStore((s) => s.rosters);
  const replace = useStore((s) => s.replaceDataset);
  const reset = useStore((s) => s.resetDemo);
  const toast = useStore((s) => s.toast);
  const file = useRef<HTMLInputElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ dataset, rosters }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "rosterly-data.json";
    a.click();
  };
  return (
    <Card title="Data" subtitle="This demo keeps everything in your browser (localStorage), so reviewers can experiment freely.">
      <div className="flex flex-wrap gap-2">
        <Button onClick={exportJson}>⬇ Export JSON</Button>
        <Button onClick={() => file.current?.click()}>⬆ Import dataset JSON</Button>
        <input ref={file} type="file" accept="application/json" className="hidden" onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            const parsed = JSON.parse(await f.text());
            const ds = (parsed.dataset ?? parsed) as Dataset;
            if (!Array.isArray(ds.employees) || !Array.isArray(ds.brandProcesses)) throw new Error("Missing employees/brandProcesses");
            replace(ds);
            toast("Dataset imported");
          } catch (err) {
            toast(`Import failed: ${(err as Error).message}`, "err");
          }
        }} />
        <Button variant="danger" onClick={() => setConfirmReset(true)}>Reset to sample data</Button>
      </div>
      <Modal open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset to sample data?">
        <p className="text-sm text-slate-600">This removes every roster and edit in this browser and restores the sample dataset.</p>
        <div className="mt-4 flex justify-end gap-2"><Button onClick={() => setConfirmReset(false)}>Cancel</Button><Button variant="danger" onClick={() => { reset(); setConfirmReset(false); toast("Reset to sample data"); }}>Reset</Button></div>
      </Modal>
    </Card>
  );
}
