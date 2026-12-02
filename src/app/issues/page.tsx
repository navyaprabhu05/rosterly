"use client";

import { useState } from "react";
import { IssueCard } from "@/components/roster";
import { Badge, Button, Card, cx, Empty } from "@/components/ui";
import { useCurrent } from "@/lib/hooks";
import { useStore } from "@/lib/store";
import type { IssueCode, Severity } from "@/lib/types";

const CODE_LABEL: Record<IssueCode, string> = {
  COVERAGE_GAP: "Coverage gap",
  NO_PRIMARY_ASSIGNED: "No one assigned",
  WORKING_ON_LEAVE: "Rostered on leave",
  COVER_NOT_AVAILABLE: "Cover unavailable",
  SHIFT_CONFLICT: "Incompatible shifts",
  OVERLOAD: "Too many brands",
  WEEKLY_OFF_MISSED: "Weekly off missed",
  CONSECUTIVE_DAYS: "Too many days in a row",
  PREFERENCE_NOT_MET: "Fixed off-day overridden",
  HOLIDAY_WORKED: "Holiday worked",
  COMP_OFF_BALANCE: "Comp-off overdrawn",
  PENDING_LEAVE_RISK: "Pending leave risk",
  SINGLE_POINT_OF_FAILURE: "Single point of failure",
  POD_WITHOUT_LEAD: "Pod without lead",
  UNASSIGNED_EMPLOYEE: "Unassigned employee",
};

export default function IssuesPage() {
  const { validation, roster } = useCurrent();
  const autoResolve = useStore((s) => s.autoResolve);
  const toast = useStore((s) => s.toast);
  const [sev, setSev] = useState<Severity | "">("");
  const [code, setCode] = useState<IssueCode | "">("");
  const [limit, setLimit] = useState(60);

  if (!validation || !roster) return <Empty>Generate a roster to validate it.</Empty>;
  const byCode = new Map<IssueCode, number>();
  for (const i of validation.issues) byCode.set(i.code, (byCode.get(i.code) ?? 0) + 1);
  const list = validation.issues.filter((i) => (!sev || i.severity === sev) && (!code || i.code === code));
  const gaps = byCode.get("COVERAGE_GAP") ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Conflicts & validation</h1>
          <p className="max-w-3xl text-xs text-slate-500">
            <b className="text-red-600">Errors</b> break a mandatory constraint (client coverage, approved leave, capacity, shift compatibility) and should be fixed before publishing.
            <b className="text-amber-600"> Warnings</b> break a working rule or flag a risk. <b className="text-sky-600">Info</b> records where a preference gave way to a mandatory rule.
          </p>
        </div>
        <Button variant="primary" disabled={!gaps} onClick={() => {
          const r = autoResolve();
          toast(r.unresolved ? `Fixed ${r.fixed}; ${r.unresolved} gap(s) need a manager decision` : `Fixed ${r.fixed} gap(s)`, r.unresolved ? "warn" : "ok");
        }}>Auto-resolve {gaps} gap(s)</Button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {(["error", "warning", "info"] as Severity[]).map((s) => (
          <button key={s} onClick={() => setSev(sev === s ? "" : s)}
            className={cx("rounded-xl border bg-white px-4 py-3 text-left", sev === s ? "border-indigo-400 ring-2 ring-indigo-100" : "border-slate-200")}>
            <div className="text-xs capitalize text-slate-500">{s}s</div>
            <div className={cx("text-2xl font-semibold", s === "error" ? "text-red-600" : s === "warning" ? "text-amber-600" : "text-sky-600")}>{validation.counts[s]}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[...byCode.entries()].map(([c, n]) => (
          <button key={c} onClick={() => setCode(code === c ? "" : c)}>
            <Badge tone={code === c ? "indigo" : "slate"}>{CODE_LABEL[c]} · {n}</Badge>
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <Card><p className="text-sm text-emerald-700">Nothing here — the roster satisfies these rules.</p></Card>
      ) : (
        <div className="space-y-2">
          {list.slice(0, limit).map((i) => <IssueCard key={i.id} issue={i} />)}
          {list.length > limit && <Button onClick={() => setLimit(limit + 60)}>Show more ({list.length - limit})</Button>}
        </div>
      )}
    </div>
  );
}
