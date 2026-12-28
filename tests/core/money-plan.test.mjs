// The PLAN page's money: planByWealth with a share taken out and a payback line, projectPlan, and
// buildPlanSection's split into plan / below the line / owned.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planByWealth } from "../../core/engine/wealth-plan.mjs";
import { projectPlan } from "../../core/engine/money-plan.mjs";
import { buildPlanSection, planRule } from "../../core/sections/plan.mjs";
import { calcLavaPitCostPerDay } from "../../core/engine/power-costs.mjs";

const run = (items, opts = {}) => {
  const owned = new Set();
  return planByWealth(items, { startIncome: 100, ...opts,
    valueOf: (c) => (c.needs && !owned.has(c.needs) ? 0 : c.gain), buy: (c) => owned.add(c.name) });
};
const names = (r) => r.steps.map((s) => s.c.name);

test("planByWealth: only what pays back within the line is bought, the rest is left", () => {
  const items = [{ name: "fast", price: 1000, gain: 2, type: "Skill" }, { name: "slow", price: 1000, gain: 0.5, type: "Skill" }]; // 500 and 2,000 days
  assert.deepEqual(names(run(items, { horizonDays: 36500, ...planRule(0) })), ["fast"]);
  assert.deepEqual(names(run(items, { horizonDays: 36500, ...planRule(0), maxPaybackDays: 2500 })), ["fast", "slow"]);
});

test("planByWealth: quick payback first, not the item that also resells well at the horizon", () => {
  // 400 days ahead the NFT's resale puts it first by wealth; by payback (111 against 100 days) it is second
  const items = [{ name: "nft", price: 100, gain: 0.9, type: "Collectible" }, { name: "skill", price: 100, gain: 1, type: "Skill" }];
  const o = { horizonDays: 400, driftOverride: 1 };
  assert.deepEqual(names(run(items, o)), ["nft", "skill"]);
  assert.deepEqual(names(run(items, { ...o, ...planRule(0.5) })), ["skill", "nft"]);
});

test("planByWealth: half the income taken out = twice the wait", () => {
  const items = [{ name: "a", price: 1000, gain: 2, type: "Skill" }];
  const at = (share) => run(items, { horizonDays: 36500, ...planRule(share) }).steps[0].atDay;
  assert.ok(Math.abs(at(0) - 10) < 1e-6);
  assert.ok(Math.abs(at(0.5) - 20) < 1e-6);
});

test("projectPlan: only the share is ever taken out; once the list is bought the rest is left over", () => {
  const p = projectPlan({ startIncome: 100, share: 0.5, steps: [{ atDay: 10, rateAfter: 120 }, { atDay: 20, rateAfter: 200 }] });
  assert.equal(p.takenBy(10), 500);
  assert.equal(p.takenBy(20), 500 + 600);
  assert.equal(p.takenBy(30), 1100 + 1000);
  assert.equal(p.spareBy(20), 0);
  assert.equal(p.spareBy(30), 1000);
  assert.equal(p.rateAt(15), 120);
  assert.equal(p.dayOf(1100 + 400), 24);
  assert.equal(p.dayOf(1100 + 400, true), 22, "with the left-over money too");
  assert.equal(p.doneDay, 20);
  assert.equal(projectPlan({ startIncome: 0, share: 0.5, steps: [] }).dayOf(1), null, "no income never earns it back");
});

test("projectPlan: money the next step does not need is left over, so the share alone moves the date", () => {
  const p = projectPlan({ startIncome: 100, share: 0.5, steps: [{ atDay: 10, rateAfter: 100, swept: 300 }] });
  assert.deepEqual([p.takenBy(10), p.spareBy(10)], [500, 300]);
  const day = (share) => projectPlan({ startIncome: 100, share, steps: [{ atDay: 10, rateAfter: 100, swept: 300 }] }).dayOf(10000);
  assert.deepEqual([day(1), day(0.5), day(0)], [100, 200, null]);
});

test("the lava pits' bill follows how often they are lit", () => {
  const cap = { lavaPits: 2 }, prices = { Oil: 1, Pepper: 0, Zucchini: 0, Crimstone: 0 };
  const base = calcLavaPitCostPerDay(cap, prices, "summer"), half = calcLavaPitCostPerDay(cap, prices, "summer", 1, 86400);
  assert.equal(half.ignitionsPerDay, 2);
  assert.equal(half.costPerDay, half.costPerIgnition * 2);
  assert.ok(base.ignitionsPerDay < 2, "without a boost they burn for days");
});

test("buildPlanSection: plan above the line, slower items below, owned items per resource", () => {
  const rm = { startIncome: 100, currentProd: { breakdown: [{ cat: "iron", sfl: 40 }], inputs: [{ cat: "oil", sfl: -5 }] }, extras: { skills: { rows: [{ name: "Ferrous Favor" }], freePts: 2, level: 9, sflPerPt: 3 } },
    sim: { timeline: [{ kind: "econ", name: "Buy Iron node", type: "Node", floor: 100, gainThen: 1, marginal: 1, payback: 100, atDay: 0, rateAfter: 101, cats: ["iron"] }],
      ranked: [{ status: "beyond", name: "Emerald Turtle", type: "Collectible", floor: 7300, value: 1, gainThen: 1, cats: ["iron", "gold"] },
        { status: "conditional", name: "Obie", type: "Collectible", floor: 50, value: 2, reason: "if you grow Eggplant", cats: ["crops"] }] } };
  const power = { capacity: {}, boostValues: { iron: { Idol: { synergy: 3 } }, gold: { Idol: { synergy: 2 } } },
    boostItems: [{ name: "Idol", type: "Collectible", has: true, categories: ["iron", "gold"], floor: 10 }, { name: "Emerald Turtle", type: "Collectible", has: false, categories: ["iron", "gold"] }, { name: "Ferrous Favor", type: "Skill", has: false, categories: ["oil"] }] };
  const d = buildPlanSection(rm, power, { balance: "12" }, 0.5);
  assert.deepEqual(d.plan.map((r) => r.name), ["Buy Iron node"]);
  assert.equal(d.below[0].payback, 7300);
  assert.equal(d.idle[0].reason, "if you grow Eggplant");
  assert.equal(d.owned[0].gain, 5);
  assert.deepEqual(d.skills.rows[0].cats, ["oil"], "a skill knows its resource");
  const iron = d.cards.find((c) => c.id === "iron");
  assert.equal(iron.boosts, 3, "a card counts only what an item adds to that resource");
  assert.deepEqual([iron.perDay, iron.owned, iron.total, iron.next.name], [40, 1, 2, "Buy Iron node"]);
  assert.equal(d.cards.find((c) => c.id === "oil").perDay, -5);
});

test("an owned item that adds nothing says why", () => {
  const rm = { startIncome: 1, currentProd: { breakdown: [], inputs: [] }, sim: { timeline: [], ranked: [] } };
  const power = { capacity: {}, boostValues: { fishing: { Nautilus: { synergy: 0, zeroReason: "more reels a day" } } }, boostItems: [{ name: "Nautilus", type: "Collectible", has: true, categories: ["fishing"] }] };
  assert.equal(buildPlanSection(rm, power, { balance: "0" }, 0.5).owned[0].reason, "more reels a day");
});

test("the cards add up to the income: the Obsidian bill is in the node prices, a note on its card", () => {
  const rm = { startIncome: 35, currentProd: { breakdown: [{ cat: "iron", sfl: 40 }], inputs: [{ cat: "oil", sfl: -5 }, { cat: "obsidian", sfl: -20 }] }, sim: { timeline: [], ranked: [] } };
  const d = buildPlanSection(rm, { capacity: {}, boostItems: [] }, { balance: "0" }, 0.5);
  assert.equal(d.cards.reduce((t, c) => t + (c.perDay || 0), 0), d.earned);
  assert.deepEqual([d.cards.find((c) => c.id === "obsidian").perDay, d.cards.find((c) => c.id === "obsidian").inNodes], [null, 20]);
});
