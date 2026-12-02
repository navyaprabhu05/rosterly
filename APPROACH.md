# Approach note — Rosterly

## The problem, restated
Every brand-process has its own **operating calendar** and **minimum staffing**. Every person has their own **working pattern** (5/6-day week, fixed or preferred off) and **availability** (leave, comp-offs, holidays). The roster has to reconcile the two so that every required brand-process-day is covered. When it can't, it should say exactly why and what would fix it, instead of producing a schedule that only looks valid.

## Key decisions

**1. Brand-process is the unit of coverage.** Clients define requirements per process, so calendars, shifts, minimums and date overrides live on `BrandProcess`. People attach to it through `Assignment(role: primary | backup)`. One model covers a single person owning a whole brand, one person per process, people sharing a process, and one person across several brands.

**2. Derive, don't duplicate.** A person's duty days are derived from the calendars of the processes they own. A Mon–Sat brand's Sunday becomes that person's weekly off automatically. A 365-day brand forces a rotating off plus a cover. Leave records are the source of truth; the roster is computed from them.

**3. Deterministic constructive scheduling, not a black box.** Fixed layer → fill leave gaps → place weekly offs *most-constrained-person-first*, only on days where coverage still holds (directly or via an eligible cover) → final gap fill. Soft goals (fixed/preferred day, fewer covers, weekend fairness, spacing, teammate overlap) are a weighted cost, and three strategies change the weights. It runs in ~200 ms, gives the same output for the same input, and every decision can be explained, which mattered more here than squeezing out the last few covers with a solver.

**4. An independent validator.** It doesn't trust the generator. It recomputes coverage and every rule on any roster: generated, hand-edited, changed after publishing, or imported. Issues are typed as **mandatory** (errors), **rules** (warnings) or **preferences** (info), and come with ranked one-click fixes: weekly-off swap → designated backup → same-brand colleague → pod lead → same pod/process → call-in.

**5. Changes are previews first.** Every change is a pure function, `(dataset, roster, change) → new roster + explanation`. That makes what-if previews, impact lists ("absorbed by the team" vs "gaps opened"), auto-resolve, re-planning from a date (keeping the past and 🔒 manual cells), the change log and post-publish notifications cheap and consistent.

**6. Humans keep the consequential calls.** Leave approval, calling someone in on an off day or holiday, widening who can be auto-assigned, publishing with open issues and pod-lead sign-off stay manual. The system automates the mechanical work and explains the trade-offs.

## Architecture
Next.js 15 + TypeScript + Tailwind, Zustand (persisted to localStorage). The scheduling engine (`src/lib/engine`) is pure TypeScript with no UI dependencies and 18 behavioural tests. It runs in the browser for zero-setup review and can move behind an API unchanged. There's no backend on purpose for this assessment: each reviewer gets an isolated sandbox with a reset button.

## Trade-offs I accepted
- A greedy heuristic can need a few more covers than an optimal solver. In exchange it's fast, deterministic and explainable. A local-search or CP-SAT pass is the first planned upgrade, and the validator would check it the same way.
- Cover eligibility is inferred from assignments (no skills matrix in the brief). Designated backups are the explicit control, and the auto-cover scope is configurable.
- Data is per-browser. Multi-user persistence and roles are the first step for a real deployment.
