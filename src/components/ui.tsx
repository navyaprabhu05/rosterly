"use client";

import { ReactNode, useEffect } from "react";
import type { CellStatus, RosterCell, Severity } from "@/lib/types";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Button({
  children, onClick, variant = "secondary", size = "md", disabled, title, type = "button", className,
}: {
  children: ReactNode; onClick?: () => void; variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
  size?: "sm" | "md"; disabled?: boolean; title?: string; type?: "button" | "submit"; className?: string;
}) {
  const v = {
    primary: "bg-indigo-600 text-white hover:bg-indigo-700 border-indigo-600",
    secondary: "bg-white text-slate-700 hover:bg-slate-50 border-slate-300",
    ghost: "bg-transparent text-slate-600 hover:bg-slate-100 border-transparent",
    danger: "bg-white text-red-600 hover:bg-red-50 border-red-200",
    success: "bg-emerald-600 text-white hover:bg-emerald-700 border-emerald-600",
  }[variant];
  const s = size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm";
  return (
    <button type={type} title={title} disabled={disabled} onClick={onClick}
      className={cx("inline-flex items-center gap-1.5 rounded-md border font-medium transition disabled:opacity-40 disabled:cursor-not-allowed", v, s, className)}>
      {children}
    </button>
  );
}

export function Card({ children, className, title, actions, subtitle }: { children: ReactNode; className?: string; title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cx("rounded-xl border border-slate-200 bg-white", className)}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div>
            {title && <h2 className="text-sm font-semibold text-slate-800">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Badge({ children, tone = "slate", className, title }: { children: ReactNode; tone?: "slate" | "red" | "amber" | "green" | "indigo" | "sky" | "violet"; className?: string; title?: string }) {
  const t = {
    slate: "bg-slate-100 text-slate-700",
    red: "bg-red-100 text-red-700",
    amber: "bg-amber-100 text-amber-800",
    green: "bg-emerald-100 text-emerald-700",
    indigo: "bg-indigo-100 text-indigo-700",
    sky: "bg-sky-100 text-sky-700",
    violet: "bg-violet-100 text-violet-700",
  }[tone];
  return <span title={title} className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap", t, className)}>{children}</span>;
}

export const SEVERITY_TONE: Record<Severity, "red" | "amber" | "sky"> = { error: "red", warning: "amber", info: "sky" };

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "red" | "green" | "amber" }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={cx("mt-1 text-2xl font-semibold tabular-nums", tone === "red" ? "text-red-600" : tone === "green" ? "text-emerald-600" : tone === "amber" ? "text-amber-600" : "text-slate-900")}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function Drawer({ open, onClose, title, children, width = "w-[460px]" }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: string }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/20" onClick={onClose} />
      <aside className={cx("relative h-full max-w-full overflow-y-auto bg-white shadow-xl", width)}>
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
          <div className="text-sm font-semibold text-slate-800">{title}</div>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">✕</button>
        </header>
        <div className="p-5">{children}</div>
      </aside>
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 p-6">
      <div className={cx("mt-10 w-full rounded-xl bg-white shadow-2xl", wide ? "max-w-5xl" : "max-w-lg")}>
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div className="text-sm font-semibold text-slate-800">{title}</div>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label="Close">✕</button>
        </header>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

export const inputBase = "rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100";
export const inputCls = `w-full ${inputBase}`;

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">{children}</div>;
}

// ─── Roster cell rendering ──────────────────────────────────────────────────

export const STATUS_META: Record<CellStatus, { label: string; cls: string }> = {
  W: { label: "Working", cls: "bg-white text-slate-700" },
  WO: { label: "Weekly off", cls: "bg-slate-200 text-slate-600" },
  PH: { label: "Public holiday", cls: "bg-violet-100 text-violet-700" },
  L: { label: "Leave", cls: "bg-amber-100 text-amber-800" },
  CO: { label: "Comp-off", cls: "bg-sky-100 text-sky-700" },
};

export function cellText(c: RosterCell | undefined, shiftLetter?: string): string {
  if (!c) return "";
  if (c.status === "W") return shiftLetter ?? "W";
  if (c.status === "WO" && c.reason === "closed") return "·";
  return c.status;
}

export function cellClass(c: RosterCell | undefined): string {
  if (!c) return "bg-slate-50";
  if (c.status === "WO" && c.reason === "closed") return "bg-slate-100 text-slate-400";
  return STATUS_META[c.status].cls;
}

export function Legend() {
  const items: [string, string, string][] = [
    ["M/G/E", "bg-white border border-slate-200 text-slate-700", "Working (Morning/General/Evening shift)"],
    ["+", "bg-emerald-50 text-emerald-700 border border-emerald-200", "Covering another brand"],
    ["WO", STATUS_META.WO.cls, "Weekly off"],
    ["·", "bg-slate-100 text-slate-400", "Brand closed (counts as off)"],
    ["PH", STATUS_META.PH.cls, "Public holiday"],
    ["L", STATUS_META.L.cls, "Leave"],
    ["CO", STATUS_META.CO.cls, "Comp-off"],
    ["🔒", "bg-white border border-slate-200", "Manually set (kept on re-plan)"],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600">
      {items.map(([t, cls, label]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <span className={cx("inline-flex h-5 min-w-5 items-center justify-center rounded px-1 text-[10px] font-semibold", cls)}>{t}</span>
          {label}
        </span>
      ))}
    </div>
  );
}

export function Toasts({ toasts, dismiss }: { toasts: { id: number; text: string; tone: "ok" | "warn" | "err" }[]; dismiss: (id: number) => void }) {
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} onClick={() => dismiss(t.id)}
          className={cx("cursor-pointer rounded-lg border px-4 py-3 text-sm shadow-lg",
            t.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : t.tone === "warn" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-red-200 bg-red-50 text-red-800")}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
