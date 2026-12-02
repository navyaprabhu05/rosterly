import type {
  Assignment, Brand, BrandProcess, Dataset, DOW, Employee, Holiday, Leave, OperatingCalendar, Pod,
  ProcessType, Shift,
} from "./types";

// ─────────────────────────────────────────────────────────────────────────────
// Sample dataset — fictional CX/ops company serving 25 D2C brands.
//   • 37 people (32 agents + 5 pod leads) in 5 pods
//   • 25 brands: 20 single-resource (80%), 5 multi-resource (2–3 people each)
//   • 5 process types, 3 shifts, 4 operating-calendar presets
// ─────────────────────────────────────────────────────────────────────────────

export const CALENDAR_PRESETS: Record<string, { label: string; cal: OperatingCalendar }> = {
  ALL: { label: "365 days (incl. Sundays & public holidays)", cal: { workingDays: [0, 1, 2, 3, 4, 5, 6], worksOnPublicHolidays: true } },
  DAILY_NO_PH: { label: "Daily, public holidays off", cal: { workingDays: [0, 1, 2, 3, 4, 5, 6], worksOnPublicHolidays: false } },
  MON_SAT: { label: "Mon–Sat (Sundays & public holidays off)", cal: { workingDays: [1, 2, 3, 4, 5, 6], worksOnPublicHolidays: false } },
  MON_FRI: { label: "Mon–Fri (weekends & public holidays off)", cal: { workingDays: [1, 2, 3, 4, 5], worksOnPublicHolidays: false } },
};

const processes: ProcessType[] = [
  { id: "CS", code: "CS", name: "Customer Support" },
  { id: "ACC", code: "ACC", name: "Abandoned Cart Conversion" },
  { id: "NDR", code: "NDR", name: "NDR Management" },
  { id: "RET", code: "RET", name: "Retention" },
  { id: "SOC", code: "SOC", name: "Social & Reviews" },
];

const shifts: Shift[] = [
  { id: "MOR", name: "Morning", start: "08:00", end: "17:00" },
  { id: "GEN", name: "General", start: "09:30", end: "18:30" },
  { id: "EVE", name: "Evening", start: "12:00", end: "21:00" },
];

const pods: Pod[] = [
  { id: "aurora", name: "Pod Aurora", leadId: "neha", color: "#6366f1" },
  { id: "bolt", name: "Pod Bolt", leadId: "arjun", color: "#f59e0b" },
  { id: "cedar", name: "Pod Cedar", leadId: "farah", color: "#10b981" },
  { id: "delta", name: "Pod Delta", leadId: "vikram", color: "#0ea5e9" },
  { id: "ember", name: "Pod Ember", leadId: "sneha", color: "#ef4444" },
];

type EmpSeed = [id: string, name: string, pod: string, opts?: Partial<Employee>];
const emp = ([id, name, podId, opts]: EmpSeed): Employee => ({
  id, name, podId, role: "agent", weeklyOffsPerWeek: 1, fixedOffDay: null, preferredOffDays: [],
  compOffOpening: 0, active: true, ...opts,
});
const lead = { role: "lead" as const, fixedOffDay: 0 as DOW };

const employees: Employee[] = ([
  // Pod Aurora
  ["neha", "Neha Kapoor", "aurora", lead],
  ["aman", "Aman Verma", "aurora", { fixedOffDay: 3 }],
  ["riya", "Riya Desai", "aurora", { preferredOffDays: [0] }],
  ["kabir", "Kabir Sethi", "aurora", { preferredOffDays: [1, 2] }],
  ["tanvi", "Tanvi Shah", "aurora", { preferredOffDays: [4] }],
  ["rohan", "Rohan Gupta", "aurora"],
  ["ishita", "Ishita Bose", "aurora", { preferredOffDays: [6] }],
  ["dev", "Dev Nair", "aurora"],
  // Pod Bolt
  ["arjun", "Arjun Malhotra", "bolt", lead],
  ["sameer", "Sameer Khan", "bolt", { fixedOffDay: 2 }],
  ["pooja", "Pooja Menon", "bolt", { preferredOffDays: [5] }],
  ["nikhil", "Nikhil Joshi", "bolt"],
  ["ananya", "Ananya Rao", "bolt", { preferredOffDays: [0, 6] }],
  ["harsh", "Harsh Vora", "bolt", { weeklyOffsPerWeek: 2 }],
  ["meera", "Meera Pillai", "bolt", { preferredOffDays: [1] }],
  // Pod Cedar
  ["farah", "Farah Sheikh", "cedar", lead],
  ["karan", "Karan Mehra", "cedar", { fixedOffDay: 4 }],
  ["sanya", "Sanya Arora", "cedar", { preferredOffDays: [0] }],
  ["yash", "Yash Patil", "cedar", { compOffOpening: 2 }],
  ["aditi", "Aditi Kulkarni", "cedar", { preferredOffDays: [2] }],
  ["rahul", "Rahul Shetty", "cedar"],
  ["zoya", "Zoya Qureshi", "cedar", { preferredOffDays: [3] }],
  ["varun", "Varun Chawla", "cedar"],
  // Pod Delta
  ["vikram", "Vikram Rao", "delta", lead],
  ["priya", "Priya Nambiar", "delta", { preferredOffDays: [0] }],
  ["omkar", "Omkar Jadhav", "delta", { fixedOffDay: 1 }],
  ["gaurav", "Gaurav Singh", "delta", { preferredOffDays: [3] }],
  ["kavya", "Kavya Reddy", "delta", { weeklyOffsPerWeek: 2 }],
  ["siddharth", "Siddharth Bhat", "delta", { preferredOffDays: [5], compOffOpening: 1 }],
  ["isha", "Isha Malik", "delta"],
  // Pod Ember
  ["sneha", "Sneha Iyer", "ember", lead],
  ["tara", "Tara Fernandes", "ember", { preferredOffDays: [0] }],
  ["ali", "Ali Hussain", "ember", { fixedOffDay: 5 }],
  ["nisha", "Nisha Agarwal", "ember", { preferredOffDays: [2] }],
  ["manav", "Manav Thakur", "ember"],
  ["ritika", "Ritika Saxena", "ember", { preferredOffDays: [1] }],
  ["deepak", "Deepak Yadav", "ember", { preferredOffDays: [3] }],
] as EmpSeed[]).map(emp);

// Brand definitions: [id, name, pod, color, processes: [processId, calendarPreset, shift, minStaff, minStaffByDow?]]
type BPSeed = [proc: string, cal: keyof typeof CALENDAR_PRESETS, shift: string, min: number, byDow?: Partial<Record<DOW, number>>];
const brandSeeds: [string, string, string, string, BPSeed[]][] = [
  // Pod Aurora
  ["glownest", "GlowNest Skincare", "aurora", "#ec4899", [["CS", "ALL", "GEN", 1, { 6: 2 }], ["ACC", "DAILY_NO_PH", "EVE", 1], ["NDR", "MON_SAT", "GEN", 1], ["RET", "MON_SAT", "EVE", 1]]],
  ["kaapi", "Kaapi Collective", "aurora", "#92400e", [["CS", "ALL", "GEN", 1], ["ACC", "MON_SAT", "GEN", 1]]],
  ["loomlace", "Loom & Lace", "aurora", "#a855f7", [["CS", "MON_SAT", "GEN", 1], ["NDR", "MON_SAT", "GEN", 1]]],
  ["petpantry", "PetPantry", "aurora", "#f97316", [["CS", "DAILY_NO_PH", "MOR", 1], ["ACC", "DAILY_NO_PH", "MOR", 1]]],
  ["urbankettle", "Urban Kettle", "aurora", "#64748b", [["CS", "MON_SAT", "GEN", 1], ["SOC", "MON_FRI", "GEN", 1]]],
  // Pod Bolt
  ["fitfuel", "FitFuel Nutrition", "bolt", "#22c55e", [["CS", "ALL", "MOR", 1], ["ACC", "ALL", "MOR", 1], ["NDR", "DAILY_NO_PH", "MOR", 1]]],
  ["brewhaus", "Brewhaus Coffee", "bolt", "#78350f", [["CS", "MON_SAT", "GEN", 1], ["ACC", "MON_SAT", "GEN", 1]]],
  ["sprouts", "Little Sprouts", "bolt", "#84cc16", [["CS", "ALL", "GEN", 1]]],
  ["trailmate", "TrailMate Outdoors", "bolt", "#15803d", [["CS", "MON_FRI", "GEN", 1], ["NDR", "MON_FRI", "GEN", 1]]],
  ["spiceroute", "Spice Route Foods", "bolt", "#dc2626", [["CS", "DAILY_NO_PH", "EVE", 1], ["RET", "MON_SAT", "EVE", 1]]],
  // Pod Cedar
  ["homehearth", "HomeHearth Decor", "cedar", "#b45309", [["CS", "ALL", "GEN", 1, { 1: 2 }], ["ACC", "DAILY_NO_PH", "GEN", 1], ["NDR", "MON_SAT", "GEN", 1], ["RET", "MON_FRI", "GEN", 1]]],
  ["velvet", "Velvet Vogue", "cedar", "#be185d", [["CS", "ALL", "EVE", 1], ["ACC", "ALL", "EVE", 1]]],
  ["greenleaf", "GreenLeaf Organics", "cedar", "#16a34a", [["CS", "MON_SAT", "GEN", 1], ["NDR", "MON_SAT", "GEN", 1]]],
  ["pixel", "Pixel Gadgets", "cedar", "#2563eb", [["CS", "DAILY_NO_PH", "GEN", 1], ["NDR", "MON_SAT", "GEN", 1]]],
  ["mosaic", "Mosaic Home", "cedar", "#0d9488", [["CS", "MON_SAT", "GEN", 1]]],
  ["aroma", "Aroma Bliss Candles", "cedar", "#d97706", [["CS", "MON_FRI", "GEN", 1]]],
  // Pod Delta
  ["zenith", "Zenith Wearables", "delta", "#0f172a", [["CS", "ALL", "GEN", 1], ["ACC", "MON_SAT", "GEN", 1], ["NDR", "MON_SAT", "GEN", 1]]],
  ["brightsmile", "BrightSmile Oral Care", "delta", "#06b6d4", [["CS", "DAILY_NO_PH", "MOR", 1], ["ACC", "MON_SAT", "MOR", 1]]],
  ["nutribowl", "NutriBowl", "delta", "#65a30d", [["CS", "MON_SAT", "MOR", 1], ["RET", "MON_FRI", "MOR", 1]]],
  ["toytrunk", "ToyTrunk", "delta", "#e11d48", [["CS", "ALL", "GEN", 1]]],
  ["creme", "Crème Bakehouse", "delta", "#c084fc", [["CS", "MON_SAT", "GEN", 1]]],
  // Pod Ember
  ["bloom", "Bloom Botanics", "ember", "#4ade80", [["CS", "ALL", "MOR", 1, { 6: 2 }], ["ACC", "ALL", "MOR", 1], ["NDR", "DAILY_NO_PH", "MOR", 1], ["RET", "MON_SAT", "MOR", 1]]],
  ["craftcrate", "CraftCrate", "ember", "#a16207", [["CS", "MON_SAT", "GEN", 1], ["ACC", "MON_SAT", "GEN", 1]]],
  ["aquapure", "AquaPure Bottles", "ember", "#0284c7", [["CS", "DAILY_NO_PH", "EVE", 1]]],
  ["solestory", "Sole Story Footwear", "ember", "#7c3aed", [["CS", "ALL", "EVE", 1], ["NDR", "MON_SAT", "EVE", 1]]],
];

const brands: Brand[] = brandSeeds.map(([id, name, podId, color]) => ({ id, name, podId, color, active: true }));

const brandProcesses: BrandProcess[] = brandSeeds.flatMap(([brandId, , , , bps]) =>
  bps.map(([proc, cal, shift, min, byDow]) => ({
    id: `${brandId}-${proc.toLowerCase()}`,
    brandId,
    processId: proc,
    shiftId: shift,
    calendar: { ...CALENDAR_PRESETS[cal].cal, workingDays: [...CALENDAR_PRESETS[cal].cal.workingDays] },
    minStaff: min,
    minStaffByDow: byDow ?? {},
    dateOverrides: [],
    active: true,
  })),
);

// Specific-date staffing requirements (sale days)
const toytrunkCs = brandProcesses.find((b) => b.id === "toytrunk-cs")!;
toytrunkCs.dateOverrides.push({ date: "2026-12-24", minStaff: 2, note: "Christmas Eve sale" });
const glownestCs = brandProcesses.find((b) => b.id === "glownest-cs")!;
glownestCs.dateOverrides.push({ date: "2026-12-31", minStaff: 2, note: "Year-end sale" });

// Assignments: [employee, brandProcess, role]
const A: [string, string, "primary" | "backup"][] = [
  // ── Pod Aurora
  // GlowNest (3 people, separate + shared processes)
  ["aman", "glownest-cs", "primary"],
  ["riya", "glownest-cs", "primary"], ["riya", "glownest-ndr", "primary"],
  ["kabir", "glownest-acc", "primary"], ["kabir", "glownest-ret", "primary"],
  ["aman", "glownest-ndr", "backup"], ["neha", "glownest-acc", "backup"], ["neha", "glownest-ret", "backup"],
  // Single-resource brands
  ["tanvi", "kaapi-cs", "primary"], ["tanvi", "kaapi-acc", "primary"],
  ["dev", "kaapi-cs", "backup"], ["dev", "kaapi-acc", "backup"],
  ["rohan", "loomlace-cs", "primary"], ["rohan", "loomlace-ndr", "primary"],
  ["ishita", "petpantry-cs", "primary"], ["ishita", "petpantry-acc", "primary"],
  ["rohan", "petpantry-cs", "backup"], ["rohan", "petpantry-acc", "backup"],
  ["dev", "urbankettle-cs", "primary"], ["dev", "urbankettle-soc", "primary"],
  // ── Pod Bolt
  // FitFuel (2 people, overlapping on CS)
  ["sameer", "fitfuel-cs", "primary"], ["sameer", "fitfuel-ndr", "primary"],
  ["pooja", "fitfuel-acc", "primary"], ["pooja", "fitfuel-cs", "primary"],
  ["sameer", "fitfuel-acc", "backup"], ["pooja", "fitfuel-ndr", "backup"],
  ["nikhil", "brewhaus-cs", "primary"], ["nikhil", "brewhaus-acc", "primary"],
  ["ananya", "sprouts-cs", "primary"], ["arjun", "sprouts-cs", "backup"], ["nikhil", "sprouts-cs", "backup"],
  ["harsh", "trailmate-cs", "primary"], ["harsh", "trailmate-ndr", "primary"],
  ["meera", "spiceroute-cs", "primary"], ["meera", "spiceroute-ret", "primary"],
  // ── Pod Cedar
  // HomeHearth (3 people)
  ["karan", "homehearth-cs", "primary"],
  ["sanya", "homehearth-cs", "primary"], ["sanya", "homehearth-ret", "primary"],
  ["yash", "homehearth-acc", "primary"], ["yash", "homehearth-ndr", "primary"],
  ["karan", "homehearth-ndr", "backup"], ["sanya", "homehearth-acc", "backup"],
  ["aditi", "velvet-cs", "primary"], ["aditi", "velvet-acc", "primary"],
  ["farah", "velvet-cs", "backup"], ["farah", "velvet-acc", "backup"],
  ["rahul", "greenleaf-cs", "primary"], ["rahul", "greenleaf-ndr", "primary"],
  ["zoya", "pixel-cs", "primary"], ["zoya", "pixel-ndr", "primary"],
  ["rahul", "pixel-cs", "backup"], ["rahul", "pixel-ndr", "backup"],
  ["varun", "mosaic-cs", "primary"], ["varun", "aroma-cs", "primary"],
  // ── Pod Delta
  // Zenith (2 people sharing CS, separate ACC/NDR)
  ["priya", "zenith-cs", "primary"], ["priya", "zenith-ndr", "primary"],
  ["omkar", "zenith-cs", "primary"], ["omkar", "zenith-acc", "primary"],
  ["omkar", "zenith-ndr", "backup"], ["priya", "zenith-acc", "backup"],
  ["gaurav", "brightsmile-cs", "primary"], ["gaurav", "brightsmile-acc", "primary"],
  ["kavya", "brightsmile-cs", "backup"], ["kavya", "brightsmile-acc", "backup"],
  ["kavya", "nutribowl-cs", "primary"], ["kavya", "nutribowl-ret", "primary"],
  ["siddharth", "toytrunk-cs", "primary"], ["vikram", "toytrunk-cs", "backup"], ["isha", "toytrunk-cs", "backup"],
  ["isha", "creme-cs", "primary"],
  // ── Pod Ember
  // Bloom Botanics (3 people)
  ["tara", "bloom-cs", "primary"],
  ["ali", "bloom-cs", "primary"], ["ali", "bloom-acc", "primary"],
  ["nisha", "bloom-ndr", "primary"], ["nisha", "bloom-ret", "primary"],
  ["tara", "bloom-ndr", "backup"], ["tara", "bloom-acc", "backup"], ["nisha", "bloom-cs", "backup"],
  ["manav", "craftcrate-cs", "primary"], ["manav", "craftcrate-acc", "primary"],
  ["ritika", "aquapure-cs", "primary"],
  ["deepak", "solestory-cs", "primary"], ["deepak", "solestory-ndr", "primary"],
  ["ritika", "solestory-cs", "backup"], ["ritika", "solestory-ndr", "backup"],
];
const assignments: Assignment[] = A.map(([employeeId, brandProcessId, role], i) => ({
  id: `as-${i + 1}`, employeeId, brandProcessId, role,
}));

const holidays: Holiday[] = [
  { date: "2026-12-25", name: "Christmas" },
  { date: "2027-01-01", name: "New Year's Day" },
  { date: "2027-01-26", name: "Republic Day" },
];

const leaves: Leave[] = [
  { id: "lv-1", employeeId: "tanvi", start: "2026-12-14", end: "2026-12-16", type: "PL", status: "approved", note: "Family function" },
  { id: "lv-2", employeeId: "aman", start: "2026-12-03", end: "2026-12-03", type: "SL", status: "approved" },
  { id: "lv-3", employeeId: "ananya", start: "2026-12-21", end: "2026-12-24", type: "PL", status: "approved", note: "Travel" },
  { id: "lv-4", employeeId: "yash", start: "2026-12-11", end: "2026-12-11", type: "CO", status: "approved", note: "Comp-off for Diwali shift" },
  { id: "lv-5", employeeId: "zoya", start: "2026-12-08", end: "2026-12-08", type: "UA", status: "approved", note: "Product training" },
  { id: "lv-6", employeeId: "deepak", start: "2026-12-07", end: "2026-12-08", type: "PL", status: "approved" },
  { id: "lv-7", employeeId: "priya", start: "2026-12-28", end: "2026-12-31", type: "PL", status: "approved", note: "Year-end vacation" },
  { id: "lv-8", employeeId: "siddharth", start: "2026-12-24", end: "2026-12-25", type: "PL", status: "pending", note: "Requested — clashes with ToyTrunk sale" },
  { id: "lv-9", employeeId: "omkar", start: "2026-12-30", end: "2026-12-31", type: "PL", status: "pending", note: "Requested — Priya also away" },
  { id: "lv-10", employeeId: "meera", start: "2026-12-18", end: "2026-12-19", type: "PL", status: "approved" },
];

export function seedDataset(): Dataset {
  return structuredClone({
    pods, employees, processes, shifts, brands, brandProcesses, assignments, holidays, leaves,
    settings: {
      maxConsecutiveWorkDays: 6,
      maxBrandsPerDay: 3,
      maxShiftSpanHours: 11,
      infeasiblePolicy: "protect_coverage",
      autoAssignCovers: true,
      autoCoverScope: "backups",
    },
  } satisfies Dataset);
}

export const DEFAULT_MONTH = "2026-12";
