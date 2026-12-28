// The PLAN page's leveling budget: sources cheapest first, what a budget buys, and what an XP item is worth.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { queueSteps, spendOnXp, costOfXp, buildXpBudget, xpSources } from "../../core/sections/xp-budget.mjs";
import { defaultLevelingConfig } from "../../core/sections/leveling.mjs";
import { sideValue } from "../../core/engine/side-values.mjs";
import { planRule } from "../../core/sections/plan.mjs";

const farm = JSON.parse(readFileSync(new URL("../fixtures/farm-155498.json", import.meta.url))).farm;
const S = [{ name: "fish", xp: 100, cost: 1, per: 0.01 }, { name: "dish", xp: 100, cost: 4, per: 0.04 }];

test("a queue climbs from its cheapest dish, never to a dearer dish with less XP", () => {
  const st = queueSteps([{ name: "cheap", xp: 10, cost: 1 }, { name: "fast", xp: 30, cost: 9 }, { name: "bad", xp: 20, cost: 8 }]);
  assert.deepEqual(st, [{ name: "cheap", instead: null, xp: 10, cost: 1 }, { name: "fast", instead: "cheap", xp: 20, cost: 8 }]);
});

test("the budget goes to the cheapest food first; the next XP costs what the last food reached does", () => {
  const small = spendOnXp(S, 0.5), big = spendOnXp(S, 3);
  assert.deepEqual([small.xp, small.marginal], [50, 0.01]);
  assert.deepEqual([big.xp, big.marginal], [150, 0.04]);
  assert.deepEqual([spendOnXp(S, 0).xp, spendOnXp(S, 0).marginal], [0, 0]);
  assert.equal(spendOnXp(S, 50).spent, 5, "no food left to buy");
  for (const b of [0.5, 3]) assert.ok(Math.abs(costOfXp(S, spendOnXp(S, b).xp) - b) < 1e-9);
});

const prices = { Tomato: 0.01, Wheat: 0.014, Milk: 0.05, Crimstone: 0.58, Salt: 0.0034, Earthworm: 0.02, Wood: 0.003, Stone: 0.03, Cheese: 0.18, Potato: 0.0003, Lemon: 0.01 };
const inputs = { prices, coinsPerSFL: 1000, floors: { Pan: 1000 }, now: Date.parse("2026-09-01T00:00:00Z"), actualXpPerDay: 20000 };

test("on a farm: aged fish and a pizza are both sources, ordered by price, and Pan gives more XP per FLOWER", () => {
  const { sources } = xpSources(farm, inputs, defaultLevelingConfig(farm, inputs));
  assert.ok(sources.some((s) => /^Aged /.test(s.name)), "aged fish");
  assert.ok(sources.some((s) => s.where === "Fire Pit"), "a dish");
  assert.ok(sources.every((s, i) => !i || s.per >= sources[i - 1].per));
  const auto = buildXpBudget(farm, inputs), five = buildXpBudget(farm, inputs, 5);
  assert.ok(auto.auto && Math.abs(auto.xpPerDay - 20000) < 1, `${auto.xpPerDay}`);
  assert.ok(five.xpPerDay > auto.xpPerDay);
  const pan = five.better.find((r) => r.name === "Pan");
  assert.ok(pan.xpPerFlower > five.xpPerDay / 5 && pan.saves > 0 && Math.abs(pan.payback - 1000 / pan.saves) < 1e-6);
  const zero = buildXpBudget(farm, inputs, 0);
  assert.deepEqual([zero.xpPerDay, zero.marginal, zero.better.length], [0, 0, 0]);
});

test("aged fish the budget does not eat adds nothing: Astrolabe is worth less on a small budget, 0 on none", () => {
  const ctx = (xpEaten, sflPerXP = 4e-5) => ({ farm, prices: {}, isActive: () => false, coinsPerSFL: 1000, fishXpBoost: 2, sflPerXP, xpEaten,
    activity: { aged: { "Hammerhead shark": 10 }, prime: {}, racks: {}, fed: {}, composters: {} } });
  const v = (c) => sideValue("Astrolabe", c).perDay;
  const all = v(ctx(null));
  assert.ok(all > 0);
  assert.equal(v(ctx(1e9)), all);
  assert.ok(v(ctx(1000)) > 0 && v(ctx(1000)) < all / 10);
  assert.equal(v(ctx(0, 0)), 0);
});

test("the plan rule carries the leveling money", () => assert.equal(planRule(0.5, 0, 7).leveling, 7));

test("PLAN values an XP item at the food it saves, dearest first, not at the dearest food's price for every XP", () => {
  // 150 XP a day for 3 FLOWER: 100 at 0.01, 50 at 0.04
  const ctx = { farm, prices: {}, isActive: () => false, coinsPerSFL: 1000, sflPerXP: 0.04, xpEaten: 150, xpCost: (xp) => costOfXp(S, xp), activity: { fed: { "Mashed Potato": 1 } } };
  const pan = sideValue("Pan", ctx).perDay;
  assert.ok(Math.abs(pan - (3 - costOfXp(S, 150 / 1.25))) < 1e-9, `${pan}`);
  // a flat price has nothing dearer to save first: aged fish keep their value
  const aged = { ...ctx, sflPerXP: 4e-5, xpEaten: 1e6, fishXpBoost: 2, activity: { aged: { "Hammerhead shark": 10 }, prime: {}, racks: {}, fed: {}, composters: {} } };
  const flat = sideValue("Astrolabe", { ...aged, xpCost: (xp) => xp * 4e-5 }).perDay, old = sideValue("Astrolabe", { ...aged, xpCost: null }).perDay;
  assert.ok(old > 0 && Math.abs(flat - old) < old * 0.06, `${flat} ${old}`);
  const b = buildXpBudget(farm, inputs, 5);
  assert.ok(Math.abs(b.costOf(b.xpPerDay) - b.spent) < 1e-6);
  assert.ok(!("costOf" in JSON.parse(JSON.stringify(b))));
});
