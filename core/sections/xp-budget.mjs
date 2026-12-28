/*
 * What a FLOWER budget a day buys in XP — the PLAN page's "For leveling" slider.
 *
 * Every food the farm can make is a SOURCE: XP and FLOWER a day up to its cap, and FLOWER per XP.
 * A budget is spent from the cheapest source up, so the price of one more XP (`marginal`) is that of
 * the last source it reaches: aged fish while there is fish, salt and a free slot, then the dishes.
 *
 *  - Aged fish and the instant fish dishes (Crimstone Infused Fish Oil, …): what levelingPlan can
 *    make with today's reels, salt and slots. A fish costs its share of the cast (rod + worm), as
 *    everything caught is used — not the hunt for that one species.
 *  - A kitchen has one queue, so its dishes are not separate sources: from the cheapest per XP it
 *    can only move to a dish with more XP a day, and what the step adds is priced by itself.
 */
import { levelingPlan, defaultLevelingConfig, kitchenDishes, instantFishDishes, itemPrice, pointCost } from "./leveling.mjs";
import { LEVELING_ITEMS } from "../data/leveling-items.mjs";
import { ownedLevelingItems } from "../engine/leveling-whatif.mjs";

/** The steps of one queue from nothing up, each dearer per XP than the one before (the lower convex hull). */
export function queueSteps(dishes) {
  const steps = [];
  let at = { xp: 0, cost: 0 };
  for (;;) {
    let best = null, bp = Infinity;
    for (const d of dishes) {
      if (!(d.xp > at.xp + 1e-9)) continue;
      const p = (d.cost - at.cost) / (d.xp - at.xp);
      if (p < bp - 1e-15 || (p <= bp + 1e-15 && best && d.xp > best.xp)) { best = d; bp = p; }
    }
    if (!best) return steps;
    steps.push({ name: best.name, instead: at.name || null, xp: best.xp - at.xp, cost: Math.max(0, best.cost - at.cost) });
    at = best;
  }
}

/** Every source of XP on the farm with `ticked` items on top, cheapest per XP first. */
export function xpSources(farm, inputs, config, ticked = []) {
  const dishes = instantFishDishes(farm, inputs, ticked), kitchens = kitchenDishes(farm, inputs, config.restarts, ticked);
  const buildings = Object.fromEntries(Object.keys(config.buildings).map((k) => [k, { on: false, extras: dishes[k] || [] }]));
  const p = levelingPlan(farm, inputs, { ...config, ticked, buildings, fish: { ...config.fish, eatRaw: false, baits: false } });
  const fish = p.fish.fishPerCast > 0 ? p.fish.castCost / p.fish.fishPerCast : 0, out = [];
  for (const a of p.fish.agedBy) if (a.perDay > 1e-9) out.push({ name: `Aged ${a.fish}`, where: "Aging Shed", perDay: a.perDay, xp: a.perDay * a.xpEach, cost: a.perDay * (fish + a.salt * p.fish.saltUnit) });
  for (const b of p.buildings) for (const e of b.extras) if (e.xpPerDay > 0) out.push({ name: e.name, where: b.name, perDay: e.cooksPerDay, xp: e.xpPerDay, cost: e.costPerDay + e.fishPerDay * fish });
  for (const [where, list] of Object.entries(kitchens)) for (const s of queueSteps(list)) out.push({ ...s, where });
  for (const s of out) s.per = s.cost / s.xp;
  return { sources: out.sort((a, b) => a.per - b.per), needXp: p.needXp };
}

/** The budget spent from the cheapest source up → XP a day, the price of the next XP, what is eaten. */
export function spendOnXp(sources, budget) {
  let left = Math.max(0, budget), xp = 0, marginal = 0;
  const eat = [];
  for (const s of sources) {
    if (!(left > 1e-12)) break;
    const part = s.cost > 0 ? Math.min(1, left / s.cost) : 1;
    left -= s.cost * part; xp += s.xp * part; marginal = s.per;
    eat.push({ ...s, part, xp: s.xp * part, cost: s.cost * part });
  }
  return { xp, spent: Math.max(0, budget) - left, marginal, eat };
}
/** FLOWER a day the cheapest way to `xp` a day costs; beyond the last source, at that source's price. */
export function costOfXp(sources, xp) {
  let left = xp, cost = 0;
  for (const s of sources) {
    if (!(left > 0)) break;
    const part = Math.min(1, left / s.xp);
    left -= s.xp * part; cost += s.cost * part;
  }
  return left > 1e-6 && sources.length ? cost + left * sources[sources.length - 1].per : cost;
}

/**
 * The slider's answer. `budget` null = what the farm eats now (inputs.actualXpPerDay) at the cheapest
 * price. `better`: every item and next skill level the farm has not, with the same budget: the XP a
 * day it adds and the FLOWER a day it saves for the XP of today's budget.
 */
export function buildXpBudget(farm, inputs, budget = null) {
  const config = defaultLevelingConfig(farm, inputs), { sources, needXp } = xpSources(farm, inputs, config);
  const now = inputs.actualXpPerDay > 0 ? costOfXp(sources, inputs.actualXpPerDay) : 0;
  const max = sources.reduce((t, s) => t + s.cost, 0);
  const want = budget == null ? now : budget, s = spendOnXp(sources, want);
  const owned = ownedLevelingItems(farm), better = [], none = [], seen = new Set();
  for (const it of s.xp > 0 ? LEVELING_ITEMS : []) {
    // one row per skill: the next level only (the list has them in order)
    if (owned.has(it.name) || (it.skill && seen.has(it.skill))) continue;
    if (it.skill) seen.add(it.skill);
    const src = xpSources(farm, inputs, config, [it.name]).sources;
    const xp = spendOnXp(src, want).xp, saves = want - costOfXp(src, s.xp), p = itemPrice(it, inputs);
    if (!(xp > s.xp * (1 + 1e-6))) { none.push(it.name); continue; }
    better.push({ name: it.name, kind: it.kind, boost: it.boost, dXp: xp - s.xp, xpPerFlower: xp / want, saves, price: p.price, tradeable: it.tradeable,
      payback: p.price > 0 && saves > 0 ? p.price / saves : null, ...(it.kind === "skill" ? { points: pointCost(farm, it) } : {}) });
  }
  better.sort((a, b) => b.dXp - a.dXp);
  // costOf(xp): FLOWER a day for that much XP, for the planner (a function: it stays off the answer)
  return { costOf: (xp) => costOfXp(sources, xp), budget: want, now, auto: budget == null, max, spent: s.spent, xpPerDay: s.xp, marginal: s.marginal, eat: s.eat,
    cheapest: sources.slice(0, Math.max(12, s.eat.length + 2)), needXp, days: needXp <= 0 ? 0 : s.xp > 0 ? needXp / s.xp : null, better, none };
}
