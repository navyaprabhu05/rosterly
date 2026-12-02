import { daysInMonth } from "./dates";
import { bpLabel, Ctx, RosterState } from "./engine/core";
import type { Validation } from "./engine/validate";
import type { Roster } from "./types";

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows: (string | number)[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

export function rosterCsv(ctx: Ctx, roster: Roster): string {
  const days = daysInMonth(roster.month);
  const st = RosterState.from(roster);
  const rows: (string | number)[][] = [["Employee", "Pod", "Role", "Brands", ...days]];
  for (const e of ctx.activeEmployees) {
    const brands = [...new Set((ctx.empPrimary.get(e.id) ?? []).map((id) => ctx.brand.get(ctx.bp.get(id)!.brandId)?.name))].join(" / ");
    rows.push([
      e.name, ctx.pod.get(e.podId)?.name ?? "", e.role, brands,
      ...days.map((d) => {
        const c = roster.cells[e.id]?.[d];
        const covers = st.coversBy(e.id, d).map((x) => bpLabel(ctx, x.brandProcessId));
        return (c?.status ?? "") + (covers.length ? ` +${covers.join(" +")}` : "");
      }),
    ]);
  }
  return toCsv(rows);
}

export function coverageCsv(ctx: Ctx, roster: Roster, v: Validation): string {
  const days = daysInMonth(roster.month);
  const rows: (string | number)[][] = [["Brand", "Process", "Pod", ...days]];
  for (const bp of ctx.activeBps) {
    const brand = ctx.brand.get(bp.brandId)!;
    rows.push([
      brand.name, ctx.proc.get(bp.processId)?.code ?? bp.processId, ctx.pod.get(brand.podId)?.name ?? "",
      ...days.map((d) => {
        const c = v.coverage[bp.id]?.[d];
        return !c || c.required === 0 ? "-" : `${c.staffed}/${c.required}`;
      }),
    ]);
  }
  return toCsv(rows);
}

export function download(filename: string, content: string, type = "text/csv") {
  const blob = new Blob([content], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
