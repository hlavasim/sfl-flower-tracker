import { test } from "node:test";
import assert from "node:assert";
import { sideValue, sideRankDelta, sideSaltNow, foodMix, SIDE_MODELS } from "../../core/engine/side-values.mjs";
import { getDefaultProduct } from "../../core/engine/power-helpers.mjs";
import { COMPOST_RECIPES } from "../../core/data/crafting.mjs";
import { parseBoostEffects } from "../../core/engine/power-boosts.mjs";

/*
 * Side models: the game's rule for salt, the aging shed and racks, animal extras (types/salt.ts,
 * agingFormulas.ts, lib/animals.ts…). Pinned with hand-computed numbers so a wrong rank table or a
 * dropped term shows up as a number, not a vibe.
 */
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);
const salt = { Salt: 0.004, Wood: 0.012 };
const ctx = (over = {}) => Object.assign({
  farm: { saltFarm: { nodes: { 0: {}, 1: {} } }, bumpkin: { skills: {} } },
  prices: salt, coinsPerSFL: 1500, coinsFree: false, activity: null, isActive: () => false,
}, over);
const rake = 20 / 1500 + 3 * 0.012;
const theo = 2 * 24 / 7;     // two nodes, a charge every 7 h

test("salt: base farm nets yield × price − rake per harvest, every charge raked", () => {
  const r = sideSaltNow(ctx());
  near(r.harvests, theo, "harvests");
  near(r.net, theo * (10 * 0.004 - rake), "net");
});

test("salt: Wide Rakes is +2/+3/+4 by rank — the rank ladder is +1 salt a harvest each", () => {
  near(sideValue("Wide Rakes", ctx(), 1).perDay, theo * 2 * 0.004, "rank 1");
  near(sideRankDelta("Wide Rakes", ctx(), 2), theo * 1 * 0.004, "rank 2 over 1");
  near(sideRankDelta("Wide Rakes", ctx(), 3), theo * 1 * 0.004, "rank 3 over 2");
});

test("salt: Ascended Idol saves every rake; Sea Blessed adds charges to 4 nodes per proc", () => {
  near(sideValue("Ascended Idol", ctx(), null).perDay, theo * rake, "idol");
  // 8 % × min(4, 2 nodes) = 0.16 extra charges a harvest → harvests ×1/(1−0.16)
  const sb = sideValue("Sea Blessed", ctx(), 3).perDay;
  near(sb, theo * (1 / (1 - 0.16) - 1) * (10 * 0.004 - rake), "sea blessed L3");
});

test("salt: measured harvests set the pace, a speed boost scales from there", () => {
  const c = ctx({ activity: { saltHarvests: 10 } });
  near(sideSaltNow(c).harvests, 10, "measured pace");
  // Salty Seas L1: charge ×0.9 → harvests ×1/0.9 at the same pace
  near(sideValue("Salty Seas", c, 1).perDay, 10 * (1 / 0.9 - 1) * (10 * 0.004 - rake), "salty seas");
});

test("animals: Vibraphone halves the Salt Licks — a spice job is 5 of them, priced through the recipe", () => {
  const c = ctx({ activity: { racks: { "Salt Lick": 2 } } });
  // Salt Lick has no market price: 5 Refined Salt → 5 Salt Lick, a Refined Salt is 10 Salt
  near(sideValue("Vibraphone", c, null).perDay, 2 * 5 * 0.5 * (10 * 0.004), "vibraphone");
});

test("aging/racks: Salt Bottle Onesie is +1 output per spice job; Refiner a chance of +1 Refined Salt", () => {
  const c = ctx({ activity: { racks: { "Refined Salt": 6 } } });
  near(sideValue("Salt Bottle Onesie", c, null).perDay, 6 * 1 * (10 * 0.004), "onesie");
  near(sideValue("Refiner", c, 2).perDay, 6 * 0.25 * (10 * 0.004), "refiner L2");
});

test("xp: boosts multiply — a missing ×1.25 Pan adds 25 % of the unboosted XP, an owned Observatory 1 − 1/1.05", () => {
  const xpDay = 40000, perXp = 0.00002;
  const c = ctx({ activity: { xpPerDay: xpDay }, sflPerXP: perXp, isActive: (n) => n === "Observatory" });
  const unboosted = xpDay / 1.05;
  near(sideValue("Pan", c, null).perDay, unboosted * 1.05 * 0.25 * perXp, "pan (missing)");
  near(sideValue("Observatory", c, null).perDay, unboosted * 0.05 * perXp, "observatory (owned)");
  near(sideRankDelta("Munching Mastery", c, 2), unboosted * 1.05 * (1.075 - 1.05) * perXp, "munching L2 over L1");
});

test("weekly records: bumpkin experience gives the XP a day", async () => {
  const { measuredActivity } = await import("../../core/sections/tickets.mjs");
  const wk = (ts, xp) => ({ ts, wk: String(ts), farm: { farmActivity: { "Salt Harvested": 0 }, bumpkin: { experience: xp } } });
  const DAY = 86400000;
  near(measuredActivity([wk(0, 1000), wk(10 * DAY, 51000)]).xpPerDay, 5000, "xp/day");
  assert.equal(measuredActivity([wk(0, 0), wk(10 * DAY, 0)]).xpPerDay, null, "no experience → null, not 0");
});

test("parser: a side item lands in its side category instead of 'other'", () => {
  const e = parseBoostEffects("-30% Salt Node recovery time\n+2 Salt per harvest", "Salt Worker Gnome");
  assert.deepStrictEqual(e.map((x) => [x.type, x.cat]), [["side", "salt"]]);
  for (const [n, m] of Object.entries(SIDE_MODELS)) assert.ok(m.cat && typeof m.net === "function", n);
});

// ── what the farm eats, composts, fishes, digs and feeds its pets (audit 2026-12-28) ──
const xpCtx = (fed, over) => ctx({ activity: { xpPerDay: 1000, fed }, sflPerXP: 0.001, ...over });

test("xp by food: Giant Truffle ×1.6 on Smoothie Shack / Deli, ×1.3 on other food, nothing on fish (boosts.ts:284)", () => {
  near(sideValue("Giant Truffle", xpCtx({ "Purple Smoothie": 5 }), null).perDay, 0.6, "smoothie");
  near(sideValue("Giant Truffle", xpCtx({ "Pumpkin Soup": 5 }), null).perDay, 0.3, "soup");
  near(sideValue("Giant Truffle", xpCtx({ "Aged Tuna": 5 }), null).perDay, 0, "fish");
  near(sideValue("Skill Shrimpy", xpCtx({ "Aged Tuna": 5 }), null).perDay, 0.2, "Shrimpy on fish");
  near(sideValue("Grain Grinder", xpCtx({ "Honey Cake": 5 }), null).perDay, 0.2, "cakes");
  near(sideValue("Grain Grinder", xpCtx({ "Pumpkin Soup": 5 }), null).perDay, 0, "not a cake");
});

test("xp by food: the recent counters win over the lifetime ones; animal feedings are not food", () => {
  const farm = { farmActivity: { "Chicken Fed": 9000, "Honey Cake Fed": 3 }, bumpkin: { skills: {} } };
  assert.deepStrictEqual(foodMix({ farm, activity: null }).map((f) => [f.n, f.cake]), [[3, true]]);
  assert.deepStrictEqual(foodMix({ farm, activity: { fed: { "Aged Tuna": 2 } } }).map((f) => [f.n, f.fish]), [[2, true]]);
});

test("oil rig: 20 / 15 / 10 Wool for 10 Leather by rank, nothing with Infernal Drill (oilDrill.ts)", () => {
  const c = (over) => ctx({ oilDrills: 7, prices: { Leather: 0.1, Wool: 0.06 }, ...over });
  near(sideValue("Oil Rig", c(), 1).perDay, 7 * (1 - 1.2), "rank 1 loses");
  near(sideValue("Oil Rig", c(), 3).perDay, 7 * (1 - 0.6), "rank 3");
  near(sideValue("Oil Rig", c({ isActive: (n) => n === "Infernal Drill" }), 3).perDay, 0, "infernal drill");
});

test("ancient rod saves each reel's rod, ancient shovel each hole's shovel", () => {
  const prices = { Wood: 0.01, Stone: 0.02 };
  const farm = { bumpkin: { skills: {} }, fishing: { dailyAttempts: { "2026-12-25": 3, "2026-12-26": 75 } },
    desert: { digging: { grid: [{ items: { Crab: 1 } }, { items: {} }] } } };
  near(sideValue("Ancient Rod", ctx({ farm, prices, coinsFree: true }), null).perDay, 75 * (3 * 0.01 + 0.02), "the last fished day's reels");
  near(sideValue("Ancient Shovel", ctx({ farm, prices, coinsFree: true }), null).perDay, 2 * (2 * 0.01 + 0.02), "shovels");
  near(sideValue("Camel", ctx({ farm, prices }), null).perDay, 15 * 0.3 / 1500, "a Crab at 15 coins, +30 %");
  near(sideValue("Camel", ctx({ farm, prices, coinsFree: true }), null).perDay, 0, "coins are free");
});

test("compost: Straw House triples the base at the measured batches, 1/0.9 as often (startComposter.ts)", () => {
  const farm = { bumpkin: { skills: {} }, season: { season: "summer" } };
  const c = ctx({ farm, prices: { [getDefaultProduct("crops")]: 0.01 }, activity: { composters: { "Compost Bin": 4 } } });
  const turd = sideValue("Turd Topper", c, null).perDay;
  assert.ok(turd > 0, "one more Sprout Mix a batch");
  const straw = sideValue("Straw House", c, null).perDay, base = COMPOST_RECIPES["Compost Bin"].outputs["Sprout Mix"];
  near(straw, (turd * base * 3) / 0.9 - turd * base, "3 × base at 1/0.9 the pace (inputs unpriced here)");
});

test("paw aura: the food is free, so a pet is worth feeding whatever it asks for (feedPet.ts:261)", () => {
  const farm = { bumpkin: { skills: {} }, pets: { common: { Barkley: { experience: 0, requests: { food: ["Mashed Potato"] } } } } };
  const paw = (Acorn) => sideValue("Paw Aura", ctx({ farm, prices: { Potato: 0.01, Acorn }, coinsFree: true }), null).perDay;
  near(paw(100), 8 * 0.01, "energy worth a lot: saves what the 8 Potatoes cost");
  assert.ok(paw(0.0001) < 0.001, "energy worth nothing: free food is worth nothing");
});

test("more fish per cast is worth the casts it saves: fish cannot be sold", () => {
  // Rod 3 Wood + 1 Stone; an unpriced worm would hide the point, so its share is read off the Ancient Rod case.
  const prices = { Wood: 0.01, Stone: 0.02, Sunflower: 0.001, Pumpkin: 0.001, Carrot: 0.001, Potato: 0.001 };
  const farm = { bumpkin: { skills: {} }, fishing: { dailyAttempts: { "2026-12-26": 75 } }, farmActivity: { "Anchovy Caught": 30, "Tuna Caught": 10 } };
  const c = (over) => ctx({ farm, prices, coinsFree: true, ...over });
  const day = sideValue("Walrus", c(), null).perDay / 0.5;             // 1 → 2 fish a cast: half the casts
  assert.ok(day >= 75 * 0.05, `at least the rods: ${day}`);
  near(sideValue("Dumbo Octopus", c(), null).perDay, day * (1 - 1 / 1.2), "20 % chance of +1");
  near(sideValue("Trident", c(), null).perDay, day * (1 - 1 / 1.2), "20 % chance of +1");
  near(sideValue("Sunflower Rod", c(), null).perDay, day * (1 - 1 / 1.1), "10 % chance of +1");
  near(sideValue("Super Star", c(), null).perDay, day * 0.5 / 4, "one season of four, whatever the season now");
  near(sideValue("Super Star", c({ farm: { ...farm, season: { season: "winter" } } }), null).perDay, day * 0.5 / 4, "in season too");
  near(sideValue("Alba", c(), null).perDay, day * (30 / 40) * (1 - 1 / 1.5), "basic fish only — 3 of 4 caught");
  near(sideValue("Fishy Roll", c(), 1).perDay, 0, "no advanced fish caught");
  near(sideValue("Walrus", c({ isActive: (n) => n === "Walrus" }), null).perDay, day, "owned: twice the casts without it");
  near(sideValue("Walrus", c({ activity: { casts: 15 } }), null).perDay, day * 0.5 * 15 / 75, "measured casts win over the last day's");
  near(sideValue("Walrus", c({ activity: { casts: null } }), null).perDay, day * 0.5, "no counter in the records: the last day's");
  near(sideValue("Walrus", c({ activity: { casts: 0 } }), null).perDay, 0, "does not fish");
});
