import type { DOW, ISODate, MonthKey } from "./types";

// All date math is done in UTC on "YYYY-MM-DD" strings so there are no timezone surprises.

export const DOW_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const DOW_LETTER = ["S", "M", "T", "W", "T", "F", "S"] as const;
export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function toDate(d: ISODate): Date {
  return new Date(d + "T00:00:00Z");
}

export function fmt(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  const x = toDate(d);
  x.setUTCDate(x.getUTCDate() + n);
  return fmt(x);
}

export function dow(d: ISODate): DOW {
  return toDate(d).getUTCDay() as DOW;
}

export function daysInMonth(month: MonthKey): ISODate[] {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

export function monthLabel(month: MonthKey): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return fmt(d).slice(0, 7);
}

/** Monday of the ISO week containing d. */
export function weekStart(d: ISODate): ISODate {
  const w = dow(d);
  return addDays(d, w === 0 ? -6 : 1 - w);
}

/** Group the month's days into Mon–Sun week segments (first/last may be partial). */
export function weeksOfMonth(month: MonthKey): ISODate[][] {
  const weeks: ISODate[][] = [];
  let current: ISODate[] = [];
  let currentKey = "";
  for (const d of daysInMonth(month)) {
    const k = weekStart(d);
    if (k !== currentKey && current.length) {
      weeks.push(current);
      current = [];
    }
    currentKey = k;
    current.push(d);
  }
  if (current.length) weeks.push(current);
  return weeks;
}

export function inRange(d: ISODate, start: ISODate, end: ISODate): boolean {
  return d >= start && d <= end;
}

export function prettyDate(d: ISODate): string {
  const x = toDate(d);
  return `${DOW_SHORT[x.getUTCDay()]} ${x.getUTCDate()} ${MONTH_NAMES[x.getUTCMonth()].slice(0, 3)}`;
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}
