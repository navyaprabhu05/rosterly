# Rosterly — Smart Roster Management System

A browser-based tool for an operations manager to **plan, generate, validate and change** monthly rosters for a CX/ops team spread across many D2C brands, processes and pods.

> **Live app:** `https://rosterly-neon.vercel.app` · **Demo video:** `https://drive.google.com/file/d/1wCfUeC2AII1WWs0omzZMbQP33QC5AnR3/view?usp=sharing` · **Approach note:** [APPROACH.md](APPROACH.md)

The focus is the scheduling problem, not the calendar UI: a deterministic constraint-aware generator, an **independent validator** that re-checks every rule on any roster (generated or hand-edited), ranked fixes for every conflict, and a change workflow that previews impact before anything is committed.

---

## What it does

| Area | What you can do |
|---|---|
| **Master data** | Employees, pods & leads, brands, process types, shifts, brand-process rules, primary/backup assignments, holidays, leaves & comp-offs — all editable in **Setup**, no code changes. |
| **Client rules** | Per brand-process operating calendar (365 days / daily except holidays / Mon–Sat / Mon–Fri / custom days), shift, min staff, min staff by weekday, and specific-date requirements (sale days). |
| **People rules** | 5- or 6-day week, fixed (contractual) weekly-off day, preferred off days, opening comp-off balance, active/inactive. |
| **Generate** | One click for the month. Three strategies (Balanced / Preference-first / Minimise covers) and a **side-by-side plan comparison**. ~200 ms for 37 people × 52 brand-processes. |
| **Views** | Company roster, Pod (with lead sign-off), Brand (coverage grid + team), Process (daily totals across brands), Employee (calendar, comp-off balance, issues), Day snapshot on the dashboard. |
| **Validate** | 15 issue types split into *mandatory* (errors), *rules* (warnings) and *preferences* (info), each with an explanation and ranked, one-click fixes. |
| **Edit** | Click any cell: set working/off, record leave, assign/remove covers. Edits are locked (🔒) and validated instantly; impact is shown before you take someone off. |
| **Change** | What-if for unavailability and for new brand requirements, pending-leave risk checks, approve-with-auto-resolve, re-plan from a date (keeps the past and locked cells), change log, post-publish notifications. |
| **Export** | Roster CSV, coverage CSV, full JSON export/import. |

## Run it locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # 18 engine tests (vitest)
npm run build      # production build
```

No environment variables, database or API keys are needed (see `.env.example`). Data lives in the browser's localStorage, so every reviewer gets their own sandbox; **Setup → Data → Reset** restores the sample data.

**Deploy:** push to GitHub → import the repo in Vercel → Deploy (framework auto-detected, no settings).

## Sample data

Fictional company, December 2026 (the app opens on that month):

- **37 people** (32 agents + 5 pod leads) in **5 pods**
- **25 brands → 52 brand-processes** across 5 process types (CS, ACC, NDR, RET, SOC) and 3 shifts
- **20 of 25 brands (80%) are single-resource**; 5 have 2–3 people, covering both patterns: separate processes per person (HomeHearth), shared processes (Zenith, FitFuel share CS), and minimum-2 days (GlowNest & Bloom on Saturdays, HomeHearth on Mondays)
- Calendars mix 365-day, daily-except-holidays, Mon–Sat and Mon–Fri processes — sometimes inside the same brand
- Christmas as a public holiday, sale-day overrides (ToyTrunk Christmas Eve, GlowNest year-end), 8 approved leaves/comp-offs and **2 pending leaves that would break coverage** if approved
- Two deliberate weak spots (Spice Route and AquaPure run 7 days with one person and no designated backup) so setup-health warnings are visible

## Architecture

```
src/lib/
  types.ts            domain model
  seed.ts             sample dataset + calendar presets
  engine/
    core.ts           indexed context, requirement resolution, roster state, cover ranking, weekly-off accounting
    generate.ts       roster generator (strategies, gap filling, weekly-off placement)
    validate.ts       independent validator + setup health + fix suggestions
    resolve.ts        change operations: leave, manual edit, covers, swaps, call-ins, auto-resolve, diffs
    metrics.ts        plan KPIs and strategy comparison
    engine.test.ts    behavioural tests
  store.ts            Zustand store (persisted), change log, approvals, notifications
src/app/              Next.js pages (dashboard, roster, pods, brands, processes, employees, issues, changes, setup)
src/components/       grids, drawers, UI kit
```

- **Next.js 15 + TypeScript + Tailwind**, **Zustand** for state. The engine is pure TypeScript with no UI dependencies, so it can move behind an API unchanged.
- All engine functions are pure (`dataset, roster, change → new roster + explanation`), which makes the change log, what-if previews and tests straightforward.

---

## Tell us how you think

### 1. How did you model employees, brands, processes, pods and their relationships?

The key decision was making **`BrandProcess` (brand × process type) the unit of coverage**. Clients specify requirements per process ("CS 7 days, NDR Mon–Sat"), so that's where the operating calendar, shift, minimum staff, weekday minimums and date overrides live.

- `Pod 1─* Employee`, `Pod 1─1 lead (an Employee)`, `Pod 1─* Brand`, `Brand 1─* BrandProcess`, `ProcessType 1─* BrandProcess`.
- `Employee *─* BrandProcess` through `Assignment` with a **role**: `primary` (owns the work) or `backup` (trained to step in). This one join table covers every staffing pattern: one person owning every process of a brand, one person per process, several people sharing a process, and one person across several brands.
- **Brand calendar ≠ employee schedule.** The brand-process carries the *operating calendar*; the employee carries a *working pattern* (offs per week, fixed/preferred off day). A person's "duty days" are derived from the calendars of the processes they own, so a Mon–Sat brand's Sunday is automatically that person's weekly off, while a 365-day brand forces a rotating off plus a cover.
- **Leave** records are the source of truth for availability (approved/pending, PL/SL/UA/comp-off). The roster is derived from them, never the other way round.
- The **roster** is `cells[employee][date] = {status, reason, locked}` plus a list of **covers** (an employee temporarily staffing a brand-process they don't own, on one date). Covers are separate from assignments because they're day-level decisions, not standing ownership.

### 2. How does the system generate a roster and determine whether it satisfies the constraints?

Generation is a **deterministic constructive heuristic**, run in four passes:

1. **Fixed layer.** Approved leave/comp-off, public holidays and "closed" days (none of the person's processes operate) are placed first and never moved.
2. **Leave gaps.** Any brand-process now below its minimum gets a cover from a ranked candidate list: designated backup → colleague on the same brand → pod lead (→ optionally pod members on the same process). Every candidate is checked against hard limits: they must be working, stay within the max brands per day, and have compatible shifts (span ≤ 11h).
3. **Weekly offs, most constrained first.** Week by week, the person with the **fewest feasible off-days** is placed next. A day is feasible only if every process they're responsible for still meets its minimum, directly or through an eligible cover (simulated on the live state). Among feasible days the lowest-cost one wins. The cost combines a fixed or preferred day, fewer covers, rotation of weekend offs, spacing from the last off (avoiding >6-day streaks) and not overlapping teammates on the same process. Strategy weights change the trade-off.
4. **Final gap fill** for anything left open.

The output is never trusted on its own. A separate **validator** recomputes coverage for every brand-process-day and every rule from scratch and returns typed issues:

- **Mandatory (errors):** coverage gaps, rostered on approved leave, covers by someone not working, overload (> max brands/day), incompatible shifts, processes with nobody assigned.
- **Rules (warnings):** missed weekly off, > N consecutive days, comp-off overdrawn, pending leave that would open gaps, single points of failure.
- **Preferences (info):** fixed off-day overridden by mandatory coverage, holiday worked (comp-off credited).

Because the validator is independent of the generator, the same checks apply to hand edits, post-publish changes and imported data. Unit tests assert the important properties: 0 errors and 100% coverage on the sample data, no one rostered on leave, determinism, and conflicts flagged rather than hidden.

### 3. How did you handle the difference between single-resource brands and brands with multiple employees?

The same model and algorithm handle both. The difference shows up in feasibility:

- **Single-resource brand:** every day that person is away needs someone else. On a Mon–Sat brand their Sunday is naturally off. On a 365-day brand, each weekly off is placed only on a day when an eligible backup can cover (e.g. Tanvi's Kaapi Collective is covered by her designated backup Dev on her off day). Placing these people first (most-constrained-first) stops scarce backups from being used up by easier cases.
- **Multi-employee brand:** teammates absorb each other's offs. The team-overlap penalty staggers offs so people sharing a process aren't off together. Minimum-staff rules ("2 on Saturdays") are hard, so both work that day. Where people own different processes (HomeHearth: CS vs ACC/NDR), each process is checked separately, so one person's off can still need a backup for *their* process even though the brand has three people.
- The what-if screen makes this visible: it lists what the **remaining team absorbed** separately from the **gaps it couldn't absorb**.

### 4. What happens when an employee who manages all processes for a brand is unavailable on a required day?

When the leave is recorded (or previewed in *Changes → Someone becomes unavailable*):

1. Their cells become L/CO and any covers *they* were doing elsewhere are dropped. Knock-on gaps in other brands appear too ("changes to an employee's schedule creating gaps across multiple brands").
2. The validator raises one **coverage gap per process per day** ("Kaapi Collective · CS uncovered on Fri 11 Dec — needs 1, has 0, Tanvi Shah (L)").
3. Each gap carries **ranked fixes**: move a primary's weekly off within the week (if there's a co-owner), cover by a designated backup, then a same-brand colleague, the pod lead, same pod & process, and so on. Each fix shows the candidate's resulting load. If nobody working is eligible, it proposes **calling someone in** from their weekly off/holiday, which credits a comp-off.
4. The manager can apply one fix, **auto-resolve** (swaps and covers only), or preview everything first and choose *Apply & auto-resolve*, *Apply, I'll resolve* or *Save as pending*.

### 5. How does the system handle conflicting requirements or insufficient staffing?

- **Priority is explicit:** mandatory client coverage > working rules > preferences. A fixed weekly-off day gives way to required coverage, and that's recorded as an *info* issue, so the preference violation stays visible.
- **When coverage and a weekly off truly can't both be met** (no eligible backup at all), a configurable policy decides: *protect coverage* (the person works, the missed off is flagged and a comp-off credited) or *protect the weekly off* (the off is given and the coverage gap is flagged as an error). Either way the roster is **never silently invalid**. A test removes Kaapi's backups and asserts the conflict is reported under both policies.
- **Capacity and shift limits are hard**, so the generator won't "solve" a gap by giving someone a fourth brand or a 08:00–21:00 day. If no candidate passes, the gap stays open with an explanation.
- **Risk is surfaced before it happens:** pending leave is simulated and flagged if approving it would open gaps. Setup health flags single points of failure (a 7-day process with one person and no backup).
- **Publishing with open errors** requires an explicit acknowledgement.

### 6. What is automated and what is left under human control? Why?

**Automated:** the bulk, repetitive and mechanical work, where a deterministic rule is better than a tired human. That covers deriving duty days from brand calendars, placing ~120 rotating weekly offs a month, assigning backup covers within the configured scope, validating every rule after every change, ranking fixes, simulating what-ifs, and diffing against the published roster to build notifications.

**Human:** decisions with people or client consequences, or that need context the system doesn't have:
- approving/rejecting leave (the system only shows impact)
- **calling someone in** on their off or a holiday (offered, never auto-applied)
- widening who may be auto-assigned as cover (Setup → Rules)
- publishing with open issues
- pod-lead sign-off (cleared automatically if their pod changes afterwards)
- manual edits, which are locked so regeneration never overwrites a human decision

Auto-resolve is limited to low-disruption fixes (weekly-off swaps, and covers by backups, colleagues and the same pod) for the same reason.

### 7. If the company doubled its team and brand count, what would you change?

- **Move state to a database** (Postgres/Supabase) with multi-user auth, roles (ops manager, pod lead, agent) and optimistic locking. Today it's per-browser by design, so reviewers can't break each other's data.
- **Run the engine server-side** as an API/worker. It's already pure TS, so this is a move, not a rewrite. Rosters would be generated per pod in parallel, since pods are mostly independent, with cross-pod covers as a second pass.
- **Upgrade the solver** for the hard core: keep the greedy pass for speed and explainability, but add a local-search/repair phase (swap offs between people to cut covers and improve fairness). Or formulate weekly-off placement as a CP-SAT model (OR-Tools) with the same hard/soft split. The validator stays unchanged and keeps both honest.
- **Performance:** incremental validation (re-check only affected days and people) and virtualised grids (rows × 31 columns get heavy past ~150 people).
- **Skills matrix** instead of inferring cover eligibility from assignments, plus shift preferences and headcount forecasting per brand.

### 8. With one more week, what would I improve first?

1. **Optimisation pass** (local search / CP-SAT) on top of the greedy result to cut backup covers further and even out weekend offs. The comparison screen already shows where the strategies differ, so the gains are measurable.
2. **Persistence and roles:** a Supabase backend, pod-lead logins scoped to their pod, and agents seeing only their own schedule with real notifications (email/Slack) instead of the computed list.
3. **Cross-month continuity:** carry streaks and offs over month boundaries (the engine already treats boundary weeks correctly but doesn't read the previous month's actual roster).
4. **AI-assisted explanations:** a natural-language summary of the conflict list ("3 gaps on the 24th all trace back to Siddharth's leave; approving Isha as cover fixes 2"), generated from the structured issues so it can't invent facts.

---

## Assumptions

- A **week** runs Mon–Sun. Weekly offs are pro-rated for partial weeks and for weeks with leave/holidays. At month boundaries, an off can fall in the neighbouring month if the person would otherwise work there.
- A **"closed" day** (none of a person's processes operate, e.g. Sunday for a Mon–Sat brand) counts as their weekly off. Public holidays don't count as a weekly off.
- People with **no primary work** (pod leads, floaters) follow a Mon–Sat baseline and act as backups.
- A working person covers **all** their own processes that operate that day. Load is measured in **distinct brands per day** (default max 3). Shifts on one day are compatible if their combined span is ≤ 11 h.
- **Working a public holiday** or **missing a weekly off** each earn one comp-off. Taking a comp-off is recorded as a leave of type CO.
- Cover eligibility is inferred from assignments (backup, same brand, pod lead, same process in the pod) because the brief has no skills matrix. Designated backups are the explicit control.
- Sample holidays and leaves are illustrative and fully editable.

## Tests

```bash
npm test
```

18 behavioural tests cover dataset shape (30+ people, ~80% single-resource), zero-error generation with 100% coverage, weekly offs for everyone, no one on leave, backup on single-resource offs, staggering on shared processes, brand-closed days as offs, fixed-day honouring, determinism, infeasible-case flagging under both policies, manual-edit violations (leave, shift clash), pending-leave risk, post-generation leave with auto-resolve, knock-on gaps when a cover goes on leave, call-in suggestions, re-planning with locks, and month-boundary weekly-off accounting.
