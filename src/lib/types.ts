// ─────────────────────────────────────────────────────────────────────────────
// Domain model
//
//   Pod 1─* Employee            (an employee belongs to exactly one pod)
//   Pod 1─1 Employee (lead)     (pod lead is an employee with role "lead")
//   Pod 1─* Brand               (a brand is owned by one pod)
//   Brand 1─* BrandProcess      (the unit of coverage: brand × process type)
//   ProcessType 1─* BrandProcess
//   Employee *─* BrandProcess   via Assignment (role: primary | backup)
//
// A BrandProcess carries the *operating calendar* (which days the client needs
// coverage) and the *staffing requirement* (min people per day). An Employee
// carries their own *working pattern* (offs per week, fixed / preferred offs).
// The roster reconciles the two.
// ─────────────────────────────────────────────────────────────────────────────

export type ISODate = string; // "YYYY-MM-DD"
export type MonthKey = string; // "YYYY-MM"
export type DOW = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday

export interface Pod {
  id: string;
  name: string;
  leadId: string | null;
  color: string;
}

export interface Employee {
  id: string;
  name: string;
  podId: string;
  role: "agent" | "lead";
  /** Number of weekly offs owed per full week (1 = 6-day week, 2 = 5-day week). */
  weeklyOffsPerWeek: number;
  /** Contractual / fixed weekly-off day. Honoured unless a mandatory coverage rule prevents it. */
  fixedOffDay: DOW | null;
  /** Soft preference for rotating employees. */
  preferredOffDays: DOW[];
  /** Comp-off balance carried into the planning period. */
  compOffOpening: number;
  active: boolean;
}

export interface ProcessType {
  id: string;
  code: string; // CS, ACC, NDR...
  name: string;
}

export interface Shift {
  id: string;
  name: string;
  start: string; // "HH:MM"
  end: string; // "HH:MM"
}

/** Operating calendar of a brand-process. */
export interface OperatingCalendar {
  /** Days of week on which the client needs coverage. */
  workingDays: DOW[];
  /** Whether the process runs on public holidays. */
  worksOnPublicHolidays: boolean;
}

export interface BrandProcess {
  id: string;
  brandId: string;
  processId: string;
  shiftId: string;
  calendar: OperatingCalendar;
  /** Default minimum number of people required on each operating day. */
  minStaff: number;
  /** Per-day-of-week override of minStaff (e.g. 2 on Saturdays). */
  minStaffByDow: Partial<Record<DOW, number>>;
  /** Specific-date override (sale days, launches). 0 = not needed that day. */
  dateOverrides: { date: ISODate; minStaff: number; note?: string }[];
  active: boolean;
}

export interface Brand {
  id: string;
  name: string;
  podId: string;
  color: string;
  active: boolean;
}

export interface Assignment {
  id: string;
  employeeId: string;
  brandProcessId: string;
  /** primary = owns the work; backup = trained to step in when primaries are off. */
  role: "primary" | "backup";
}

export interface Holiday {
  date: ISODate;
  name: string;
}

export type LeaveType = "PL" | "SL" | "CO" | "UA"; // planned, sick, comp-off, unavailable (training etc.)
export type LeaveStatus = "approved" | "pending";

export interface Leave {
  id: string;
  employeeId: string;
  start: ISODate;
  end: ISODate;
  type: LeaveType;
  status: LeaveStatus;
  note?: string;
}

export interface Settings {
  maxConsecutiveWorkDays: number;
  /** Max distinct brands one person can handle in a day (own + covers). */
  maxBrandsPerDay: number;
  /** If responsibilities on one day span more than this many hours, the shifts are incompatible. */
  maxShiftSpanHours: number;
  /**
   * What the generator does when an employee's weekly off cannot be placed without
   * breaking mandatory coverage and no backup is available.
   *  - protect_coverage: employee works, weekly off is missed and a comp-off is credited (flagged).
   *  - protect_weekly_off: employee takes the off, coverage gap is flagged.
   */
  infeasiblePolicy: "protect_coverage" | "protect_weekly_off";
  /** Whether the generator may auto-assign backup covers. */
  autoAssignCovers: boolean;
  /**
   * Who the generator may auto-assign as cover.
   *  - backups: explicit backups, colleagues on the same brand, the pod lead
   *  - pod: the above + pod members who work the same process type on another brand
   */
  autoCoverScope: "backups" | "pod";
}

// ─── Roster ─────────────────────────────────────────────────────────────────

/**
 * W  = working
 * WO = weekly off (reason "rotation" | "fixed" | "closed" — closed means none of their processes operate)
 * PH = public holiday off
 * L  = approved leave (PL/SL/UA)
 * CO = comp-off taken
 */
export type CellStatus = "W" | "WO" | "PH" | "L" | "CO";

export interface RosterCell {
  status: CellStatus;
  reason?: "rotation" | "fixed" | "closed" | "missed" | "manual" | "swap";
  /** Manually set / locked cells are preserved on regeneration. */
  locked?: boolean;
}

/** An employee temporarily covering a brand-process they are not primary on. */
export interface Cover {
  id: string;
  date: ISODate;
  employeeId: string;
  brandProcessId: string;
  source: "auto" | "manual";
  reason?: string;
}

export interface ChangeLogEntry {
  id: string;
  at: string; // ISO timestamp
  summary: string;
  details?: string[];
  afterPublish: boolean;
  affectedEmployeeIds: string[];
}

export interface Roster {
  month: MonthKey;
  status: "draft" | "published";
  generatedAt: string;
  publishedAt?: string;
  strategy: StrategyId;
  /** cells[employeeId][date] */
  cells: Record<string, Record<ISODate, RosterCell>>;
  covers: Cover[];
  changeLog: ChangeLogEntry[];
  /** Snapshot of cells/covers at publish time — used to diff and notify. */
  publishedSnapshot?: { cells: Roster["cells"]; covers: Cover[] };
  /** Pod-lead sign-off: podId → ISO timestamp. Cleared for a pod when its roster changes. */
  podApprovals?: Record<string, string>;
}

export type StrategyId = "balanced" | "preference_first" | "min_covers";

export interface Dataset {
  pods: Pod[];
  employees: Employee[];
  processes: ProcessType[];
  shifts: Shift[];
  brands: Brand[];
  brandProcesses: BrandProcess[];
  assignments: Assignment[];
  holidays: Holiday[];
  leaves: Leave[];
  settings: Settings;
}

// ─── Validation ─────────────────────────────────────────────────────────────

export type Severity = "error" | "warning" | "info";

export type IssueCode =
  | "COVERAGE_GAP"
  | "NO_PRIMARY_ASSIGNED"
  | "WORKING_ON_LEAVE"
  | "COVER_NOT_AVAILABLE"
  | "SHIFT_CONFLICT"
  | "OVERLOAD"
  | "WEEKLY_OFF_MISSED"
  | "CONSECUTIVE_DAYS"
  | "PREFERENCE_NOT_MET"
  | "HOLIDAY_WORKED"
  | "COMP_OFF_BALANCE"
  | "PENDING_LEAVE_RISK"
  | "SINGLE_POINT_OF_FAILURE"
  | "POD_WITHOUT_LEAD"
  | "UNASSIGNED_EMPLOYEE";

export interface Suggestion {
  kind: "cover" | "swap_off" | "call_in" | "config";
  label: string;
  /** Machine-applicable action. */
  action?:
    | { type: "add_cover"; employeeId: string; brandProcessId: string; date: ISODate }
    | { type: "swap_off"; employeeId: string; fromDate: ISODate; toDate: ISODate }
    | { type: "call_in"; employeeId: string; brandProcessId: string; date: ISODate };
  score?: number;
}

export interface Issue {
  id: string;
  code: IssueCode;
  severity: Severity;
  /** Mandatory constraints are errors; rule/preference violations are warnings/info. */
  constraint: "mandatory" | "rule" | "preference" | "config";
  date?: ISODate;
  employeeId?: string;
  brandProcessId?: string;
  brandId?: string;
  title: string;
  detail: string;
  suggestions: Suggestion[];
}
