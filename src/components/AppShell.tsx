"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { monthLabel, shiftMonth } from "@/lib/dates";
import { useCurrent } from "@/lib/hooks";
import { useStore } from "@/lib/store";
import { Badge, Button, cx, Modal, Toasts, inputCls } from "./ui";
import { STRATEGIES } from "@/lib/engine/generate";
import type { StrategyId } from "@/lib/types";

const NAV: { href: string; label: string; icon: string; group?: string }[] = [
  { href: "/", label: "Dashboard", icon: "◧" },
  { href: "/roster", label: "Company roster", icon: "▦", group: "Views" },
  { href: "/pods", label: "Pods", icon: "◎", group: "Views" },
  { href: "/brands", label: "Brands", icon: "◆", group: "Views" },
  { href: "/processes", label: "Processes", icon: "⚙", group: "Views" },
  { href: "/employees", label: "Employees", icon: "☺", group: "Views" },
  { href: "/issues", label: "Conflicts", icon: "⚠", group: "Plan" },
  { href: "/changes", label: "Changes & what-if", icon: "↻", group: "Plan" },
  { href: "/setup", label: "Setup", icon: "☰", group: "Configure" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) {
    return <div className="flex h-screen items-center justify-center text-sm text-slate-400">Loading roster…</div>;
  }
  return <Shell>{children}</Shell>;
}

function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { roster, validation, month } = useCurrent();
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  let lastGroup: string | undefined;

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-800">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">R</span>
            <div>
              <div className="text-sm font-semibold leading-tight">Rosterly</div>
              <div className="text-[11px] text-slate-500">Smart roster management</div>
            </div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4">
          {NAV.map((n) => {
            const header = n.group && n.group !== lastGroup ? n.group : null;
            lastGroup = n.group;
            const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
            return (
              <div key={n.href}>
                {header && <div className="mt-4 mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{header}</div>}
                <Link href={n.href}
                  className={cx("flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm",
                    active ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100")}>
                  <span className="w-4 text-center text-xs opacity-70">{n.icon}</span>
                  <span className="flex-1">{n.label}</span>
                  {n.href === "/issues" && validation && validation.counts.error > 0 && <Badge tone="red">{validation.counts.error}</Badge>}
                </Link>
              </div>
            );
          })}
        </nav>
        <div className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-400">
          Data is stored in this browser. Setup → Data to export or reset.
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <MobileNav path={path} />
        <main className="min-w-0 flex-1 p-4 md:p-6">
          {children}
        </main>
      </div>
      <Toasts toasts={toasts} dismiss={dismiss} />
      {!roster && path !== "/setup" && path !== "/" && (
        <div className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs text-white shadow-lg">
          No roster for {monthLabel(month)} yet — use <b>Generate roster</b> at the top.
        </div>
      )}
    </div>
  );
}

function MobileNav({ path }: { path: string }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 md:hidden">
      {NAV.map((n) => (
        <Link key={n.href} href={n.href} className={cx("whitespace-nowrap rounded px-2 py-1 text-xs", (n.href === "/" ? path === "/" : path.startsWith(n.href)) ? "bg-indigo-50 text-indigo-700" : "text-slate-600")}>{n.label}</Link>
      ))}
    </div>
  );
}

function TopBar() {
  const { roster, validation, month, dataset } = useCurrent();
  const setMonth = useStore((s) => s.setMonth);
  const generate = useStore((s) => s.generate);
  const toast = useStore((s) => s.toast);
  const [genOpen, setGenOpen] = useState(false);
  const [pubOpen, setPubOpen] = useState(false);

  const runGenerate = (strategy: StrategyId) => {
    const t = performance.now();
    generate(strategy);
    const ms = Math.round(performance.now() - t);
    const r = useStore.getState().rosters[useStore.getState().month];
    toast(`Roster generated in ${ms} ms · ${r?.covers.length ?? 0} backup covers assigned automatically`);
    setGenOpen(false);
  };

  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur md:px-6">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" onClick={() => setMonth(shiftMonth(month, -1))} title="Previous month">‹</Button>
        <div className="min-w-32 text-center text-sm font-semibold">{monthLabel(month)}</div>
        <Button variant="ghost" size="sm" onClick={() => setMonth(shiftMonth(month, 1))} title="Next month">›</Button>
      </div>
      {roster ? (
        <Badge tone={roster.status === "published" ? "green" : "slate"}>{roster.status === "published" ? "Published" : "Draft"}</Badge>
      ) : (
        <Badge>No roster</Badge>
      )}
      {validation && (
        <Link href="/issues" className="flex items-center gap-1.5">
          <Badge tone={validation.counts.error ? "red" : "green"}>{validation.counts.error} errors</Badge>
          <Badge tone={validation.counts.warning ? "amber" : "slate"}>{validation.counts.warning} warnings</Badge>
        </Link>
      )}
      <div className="ml-auto flex items-center gap-2">
        <Button variant={roster ? "secondary" : "primary"} onClick={() => (roster ? setGenOpen(true) : runGenerate("balanced"))}>
          {roster ? "Regenerate…" : "⚡ Generate roster"}
        </Button>
        {roster && roster.status === "draft" && <Button variant="success" onClick={() => setPubOpen(true)}>Publish</Button>}
      </div>

      <Modal open={genOpen} onClose={() => setGenOpen(false)} title={`Regenerate ${monthLabel(month)}`}>
        <p className="mb-4 text-sm text-slate-600">
          Full regeneration rebuilds every day from scratch and discards manual edits. To keep edits and past days,
          use <Link className="text-indigo-600 underline" href="/changes" onClick={() => setGenOpen(false)}>Changes → Re-plan from a date</Link>.
          To compare strategies side by side, use the Dashboard.
        </p>
        <div className="space-y-2">
          {(Object.keys(STRATEGIES) as StrategyId[]).map((s) => (
            <button key={s} onClick={() => runGenerate(s)} className="w-full rounded-lg border border-slate-200 px-4 py-3 text-left hover:border-indigo-300 hover:bg-indigo-50">
              <div className="text-sm font-medium">{STRATEGIES[s].label}</div>
              <div className="text-xs text-slate-500">{STRATEGIES[s].description}</div>
            </button>
          ))}
        </div>
      </Modal>
      {roster && validation && (
        <PublishModal open={pubOpen} onClose={() => setPubOpen(false)} errors={validation.counts.error}
          approvals={Object.keys(roster.podApprovals ?? {}).length} pods={dataset.pods.length} />
      )}
    </header>
  );
}

function PublishModal({ open, onClose, errors, approvals, pods }: { open: boolean; onClose: () => void; errors: number; approvals: number; pods: number }) {
  const publish = useStore((s) => s.publish);
  const toast = useStore((s) => s.toast);
  const [ack, setAck] = useState(false);
  const [note, setNote] = useState("");
  const blocked = errors > 0 && !ack;
  return (
    <Modal open={open} onClose={onClose} title="Publish roster">
      <div className="space-y-3 text-sm">
        <div className={cx("rounded-lg px-3 py-2", errors ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800")}>
          {errors ? `${errors} mandatory constraint violation(s) are still open.` : "No mandatory violations — every required brand-process day is covered."}
        </div>
        <div className={cx("rounded-lg px-3 py-2", approvals < pods ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800")}>
          Pod lead approvals: {approvals}/{pods}{approvals < pods && " — pending pods can still be approved after publishing."}
        </div>
        {errors > 0 && (
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" />
            <span>I understand and want to publish with open violations (they stay visible under Conflicts).</span>
          </label>
        )}
        <textarea className={inputCls} rows={2} placeholder="Note for the team (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="success" disabled={blocked} onClick={() => { publish(note || undefined); toast("Roster published. Later changes will be tracked and notified."); onClose(); }}>Publish</Button>
        </div>
      </div>
    </Modal>
  );
}
