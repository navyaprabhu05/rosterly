"use client";

import { useMemo } from "react";
import { buildCtx, Ctx } from "./engine/core";
import { validate, Validation } from "./engine/validate";
import { useStore } from "./store";
import type { Dataset, Roster } from "./types";

// Validation is pure on (dataset, roster); cache the last result so every component shares it.
let last: { ds: Dataset; r: Roster; v: Validation } | null = null;
function cachedValidate(ds: Dataset, r: Roster): Validation {
  if (last && last.ds === ds && last.r === r) return last.v;
  const v = validate(ds, r);
  last = { ds, r, v };
  return v;
}

let lastCtx: { ds: Dataset; ctx: Ctx } | null = null;
export function cachedCtx(ds: Dataset): Ctx {
  if (lastCtx && lastCtx.ds === ds) return lastCtx.ctx;
  const ctx = buildCtx(ds);
  lastCtx = { ds, ctx };
  return ctx;
}

export function useCurrent() {
  const dataset = useStore((s) => s.dataset);
  const month = useStore((s) => s.month);
  const roster = useStore((s) => s.rosters[s.month]) as Roster | undefined;
  const validation = useMemo(() => (roster ? cachedValidate(dataset, roster) : null), [dataset, roster]);
  const ctx = useMemo(() => cachedCtx(dataset), [dataset]);
  return { dataset, month, roster, validation, ctx };
}
