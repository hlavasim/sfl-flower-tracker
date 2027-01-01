// The 2026-12-28 audit of the pages other than POWER: each test fails on the code before it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildRoiSection } from "../../core/sections/roi.mjs";
import { roiNetForScenario, roiComputeCategory } from "../../core/engine/roi-calc.mjs";
import { petNetPerDay } from "../../core/engine/pets.mjs";
import { flowerPlan } from "../../core/engine/flower-plan.mjs";
import { buildTicketsSection } from "../../core/sections/tickets.mjs";
import { buildTreasurySection } from "../../core/sections/treasury.mjs";
import { marksCostToFirst } from "../../widgets/marks.mjs";
import { sellableRows } from "../../widgets/sales.mjs";

const read = (f) => JSON.parse(readFileSync(new URL("../fixtures/" + f, import.meta.url)));
const wrap = read("farm-155498.json"), farm = wrap.farm || wrap, p2p = read("p2p-prices.json"), nfts = read("nfts-sample.json");

test("ROI: no more than one Obsidian a week is sold", () => {
  const out = buildRoiSection(farm, p2p, nfts, null, 97000, {});
  const n = roiNetForScenario("obsidian", "Obsidian", { ...out.capacity, lavaPits: 6 }, [], { Obsidian: 14 }, out.exchangeRates, out.stockMods, out.season, 3, 14, 6, false, [], {}, []);
  assert.ok(n.unitsPerDay <= 1 / 7 + 1e-9 && n.yieldSfl <= 2 + 1e-9, JSON.stringify([n.unitsPerDay, n.yieldSfl]));
});

test("ROI: without a price the verdict is 'unpriced', not 'sell now'; the sale pays the fee", () => {
  const out = buildRoiSection(farm, p2p, nfts, null, 97000, {});
  const item = { name: "Test", has: true, isDisabled: false, isSellable: true, isMultiCat: false, floor: 100, categories: ["trees"], quantCats: ["trees"], effects: [{ cat: "trees", type: "yield", value: 0.5 }] };
  const run = (prices) => roiComputeCategory("trees", [item], out.capacity, prices, 3, {}, out.exchangeRates, out.stockMods, out.season, {}, []);
  assert.equal(run({}).verdict, "unpriced");
  assert.equal(run(p2p).saleSfl, 90);
});

test("pets: a food is given only when its energy fetches more than it costs", () => {
  const calc = { dailySfl: 10, dailyEnergy: 100 };
  const feeding = [{ energy: 30, price: 1 }, { energy: 30, price: 5 }, { energy: 40, price: null }];
  assert.equal(petNetPerDay(calc, feeding), 2);
  assert.equal(petNetPerDay(calc, feeding, true), 6);
});

test("flower beds: ready at the boosted time the game stored", () => {
  const f = { flowers: { flowerBeds: { 1: { flower: { name: "Red Pansy", plantedAt: 1.8e12, baseDurationMs: 3600e3 } } } } };
  assert.equal(flowerPlan(f, { now: 1.8e12 }).beds[0].readyAt, 1.8e12 + 3600e3);
});

test("MARKS: the way to #1 spreads over the days left, not all into one", () => {
  const st = { kitchenReqs: [{ item: "Eggplant", amount: 20 }, { item: "Rice", amount: 1 }], priceMap: { Eggplant: 0.01, Rice: 1 }, inv: {}, mult: 1 };
  const r = marksCostToFirst(st, 700, 1);
  assert.ok(r.success);
  // 7 days × 10 paying deliveries of Eggplant bring 770 marks at 0.2 each
  assert.ok(r.totalCost <= 70 * 0.2 + 1e-9, String(r.totalCost));
});

test("SALES: wearables at the floor, a listed piece hides only itself, Obsidian one a week", () => {
  const market = { p2p: { Obsidian: 10 }, nfts: { Hat: { floor: 50, lastSale: 5, collection: "wearables" } } };
  const rows = sellableRows({ inventory: { Obsidian: "40" }, wardrobe: { Hat: 3 } }, market, [{ itemName: "Hat", qty: 1 }], { now: Date.UTC(2026, 11, 28) });
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.deepEqual([by.Hat.qty, by.Hat.unitPrice], [2, 50]);
  assert.equal(by.Obsidian.qty, 1);
});

test("TICKETS: a chore costs what is left of it, nothing once done", () => {
  const base = (count) => buildTicketsSection({ inventory: {}, farmActivity: { "Shiny Feather Collected": "0", "Antipasto Cooked": count },
    choreBoard: { chores: { a: { name: "Cook Antipasto 50 times", initialProgress: 0, reward: { items: { "Shiny Feather": 3 } } } } } },
    { productionCost: { Antipasto: 1.2 }, marketValue: {} }, { now: Date.UTC(2026, 8, 29, 12) }).sources.find((s) => s.group === "chore");
  const full = base(0), half = base(25), done = base(60);
  assert.equal(full.required, 50);
  assert.ok(full.cost > 0, JSON.stringify(full));
  assert.ok(Math.abs(half.cost - full.cost / 2) < 1e-9);
  assert.equal(done.cost, 0);
});

test("TREASURY: an NFT asked above 10k counts at its last sale, never above the ask; unsold ones not at all", () => {
  const nft = (name, floor, lastSalePrice) => ({ name, floor, lastSalePrice });
  const sell = (collectibles, wearables, inventory, wardrobe) =>
    buildTreasurySection({ inventory, wardrobe }, {}, { collectibles, wearables }, null, 0, {}).value.sellable;
  // sold below the ask -> the sale; asked below the last sale -> the ask; two of them count twice
  const s = sell([nft("Foreman Beaver", 21000, 19500), nft("Quarry", 14000, 16000)], [nft("Crimstone Spikes Hair", 40000, 25000)],
    { "Foreman Beaver": "2", Quarry: "1" }, { "Crimstone Spikes Hair": 1 });
  assert.equal(s.marketplace, 2 * 19500 + 14000 + 25000);
  assert.equal(s.excluded.overpriced, 2 * 1500 + 15000);
  // never sold: no evidence that anybody pays it
  const never = sell([nft("Quarry", 14000, 0)], [], { Quarry: "1" }, {});
  assert.equal(never.marketplace, 0);
  assert.equal(never.excluded.overpriced, 14000);
  // at or below 10k the ask stands, whatever the last sale was
  assert.equal(sell([nft("Quarry", 9000, 5000)], [], { Quarry: "1" }, {}).marketplace, 9000);
});

test("TREASURY: Obsidian beyond one a week is not sellable today", () => {
  const f = { inventory: { Obsidian: "109", Hat: "1" }, wardrobe: {} };
  const out = buildTreasurySection(f, { Obsidian: 10 }, { collectibles: [], wearables: [] }, null, 0, {});
  assert.equal(out.value.sellable.marketplace, 10);
  assert.equal(out.value.sellable.excluded.obsidian, 1080);
});
