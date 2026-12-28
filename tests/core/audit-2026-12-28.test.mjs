/*
 * Audit of 2026-12-28: tracker numbers compared with the game's source of that week. Each test pins
 * one difference found; the expected numbers are the game's (file named in the test).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPowerSection } from "../../core/sections/power.mjs";
import { _shrineActiveNow, activeShrineEffects, SHRINE_DATA, shrineStatuses, weatherProtection } from "../../core/engine/power-costs.mjs";
import { applyBoosts, getEffectiveStock, SKILL_POINTS_PER_TIER } from "../../core/engine/power-helpers.mjs";
import { parseBoostEffects } from "../../core/engine/power-boosts.mjs";
import { composterFarmBoosts, composterVerdict, compostSkillValues, fertiliserValue } from "../../core/engine/compost.mjs";
import { detectFlowerBoosts, computeFlowerMultiplier } from "../../core/engine/gifts-deliveries.mjs";
import { shopItemValues } from "../../core/sections/tickets.mjs";

const J = (f) => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url)));
const wrap = J("farm-155498.json"), p2p = J("p2p-prices.json");
const base = wrap.farm || wrap;
const DAY = 86400000;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m || ""} ${a} vs ${b}`);
const at = { x: 1, y: 1 };
const placed = (collectibles) => ({ collectibles, inventory: {}, bumpkin: { skills: {}, equipped: {} } });
const skills = (s) => ({ collectibles: {}, inventory: {}, bumpkin: { skills: s, equipped: {} } });
const nft = (...items) => ({ wearables: [], collectibles: items.map(([name, boost_text]) => ({ name, boost_text, have_boost: 1, floor: 10, supply: 9 })) });

test("an extended shrine is active until createdAt + 7 d + extendedMs (collectibleBuilt.ts getCollectibleExpiry)", () => {
  const f = placed({ "Mole Shrine": [{ createdAt: Date.now() - 20 * DAY, extendedMs: 30 * DAY, coordinates: at }] });
  assert.equal(_shrineActiveNow(f, "Mole Shrine"), true);
  const s = shrineStatuses(f).find((x) => x.name === "Mole Shrine");
  assert.ok(Math.abs(s.hoursLeft - 17 * 24) < 1);
  f.collectibles["Mole Shrine"][0].extendedMs = 10 * DAY;
  assert.equal(_shrineActiveNow(f, "Mole Shrine"), false);
});

test("shrine speeds are 1.35x, and Collie / Bantam also save 5 % feed (boostWindows.ts, animals.ts)", () => {
  for (const n of ["Sparrow", "Toucan", "Collie", "Moth", "Badger", "Mole", "Stag", "Bantam"]) near(SHRINE_DATA[`${n} Shrine`].speed, 1 / 1.35, n);
  const f = placed({ "Collie Shrine": [{ createdAt: Date.now(), coordinates: at }], "Moth Shrine": [{ createdAt: Date.now(), coordinates: at }] });
  assert.deepEqual(activeShrineEffects(f, "sheep").map((e) => e.type).sort(), ["feed_reduction", "speed_mult"]);
  near(activeShrineEffects(f, "sheep").find((e) => e.type === "feed_reduction").value, -0.05);
  near(activeShrineEffects(f, "flowers").find((e) => e.type === "yield_flat").value, 0.2, "Moth 20 %");
  const l = placed({ "Legendary Shrine": [{ createdAt: Date.now(), coordinates: at }] });
  near(activeShrineEffects(l, "greenhouse")[0].value, 1, "Legendary in the greenhouse");
});

test("a placed Golden Shrine is every animal shrine but Legendary and Trading (GOLDEN_SHRINE_BUFFS)", () => {
  const f = placed({ "Golden Shrine": [{ placedAt: 1, coordinates: at }] });
  assert.equal(_shrineActiveNow(f, "Mole Shrine"), true);
  assert.equal(_shrineActiveNow(f, "Legendary Shrine"), false);
  assert.equal(_shrineActiveNow(f, "Trading Shrine"), false);
  assert.equal(_shrineActiveNow(placed({ "Golden Shrine": [{ coordinates: at }] }), "Mole Shrine"), false, "an unstamped one counts for nothing");
});

test("Moon Hair lifts the Full Moon fruit only (fruitHarvested.ts:135)", () => {
  const e = parseBoostEffects("+0.5 Full Moon Fruit\n+2 Full Moon Seed stock", "Moon Hair");
  near(applyBoosts("fruits", "Blueberry", { fruitPatches: 1 }, e).yieldFlat, 0);
});

test("Barn Blueprint is worth the stalls it adds; Oil Rig the Wool for Leather by rank", () => {
  const f = JSON.parse(JSON.stringify(base));
  for (const m of [f.collectibles, f.home && f.home.collectibles, ...Object.values(f.interior || {}).map((x) => x.collectibles)]) if (m) delete m["Barn Blueprint"];
  delete f.inventory["Barn Blueprint"];
  const p = buildPowerSection(f, p2p, nft(["Barn Blueprint", "+5 Animal Capacity per Barn Level"]), { coinsPerSFL: 1294 }, {});
  const b = p.boostItems.find((x) => x.name === "Barn Blueprint");
  assert.ok(b.categories.includes("sheep") && b.categories.includes("cows"), b.categories.join());
  assert.ok(p.boostValues.sheep["Barn Blueprint"] && !b.noValueReason, "valued, no 'not valued yet' text");
});

test("composters: skill ranks count, Straw House triples the base, Overhaul takes nothing (startComposter.ts)", () => {
  assert.equal(composterFarmBoosts("Compost Bin", skills({ "Composting Overhaul": 1 })).add, 0);
  assert.equal(composterFarmBoosts("Compost Bin", skills({ "Efficient Bin": 3 })).add, 9);
  assert.equal(composterFarmBoosts("Premium Composter", skills({ "Premium Worms": 2, "Composting Revamp": 3 })).add, 25);
  near(composterFarmBoosts("Turbo Composter", skills({ "Swift Decomposer": 3 })).timeMult, 0.85);
  const f = { ...base, bumpkin: { ...base.bumpkin, skills: {}, equipped: {} }, collectibles: { "Straw House": [{ coordinates: at }] }, home: {}, interior: {}, farmHands: {} };
  const v = composterVerdict("Compost Bin", f, p2p, "spring", {});
  assert.equal(v.outputs.find((o) => o.item === "Sprout Mix").qty, 30);
  near(v.batchesPerDay, 24 / (6 * 0.9));
});

test("Fruitful Bounty multiplies the fruit fertiliser by its rank: 2 / 3 / 4 (fertiliseFruitPatch.ts)", () => {
  const val = (l) => fertiliserValue("Fruitful Blend", skills(l ? { "Fruitful Bounty": l } : {}), { Blueberry: 1 }, {}).value;
  near(val(1) / val(0), 2); near(val(3) / val(0), 4);
});

test("flower boosts: skill ranks, 1.35x and the extended / 12 h windows", () => {
  const m = (f) => computeFlowerMultiplier(detectFlowerBoosts(f));
  near(m(skills({ "Flower Power": 3, "Blooming Boost": 2 })), 0.6 * 0.875);
  near(m(skills({ "Flowery Abode": 2 })), 1.6);
  near(m(placed({ "Blossom Hourglass": [{ createdAt: Date.now() - 10 * 3600000, coordinates: at }] })), 1 / 1.35);
  near(m(placed({ "Moth Shrine": [{ createdAt: Date.now() - 10 * DAY, extendedMs: 7 * DAY, coordinates: at }] })), 1 / 1.35);
});

test("hourglasses: today's durations and speeds (EXPIRY_COOLDOWNS, *_BOOST_SPEED)", () => {
  const items = shopItemValues(base, {}, { now: Date.UTC(2026, 10, 3), catNet: { crops: 24, greenhouse: 0, trees: 24, stone: 24, iron: 0, gold: 0, fruits: 24, flowers: 24 } });
  const per = (n) => items.find((i) => i.name === n).perUse;
  near(per("Harvest Hourglass"), 9 * 0.35); near(per("Timber Hourglass"), 4 * 0.35); near(per("Ore Hourglass"), 5);
  near(per("Orchard Hourglass"), 8 * 0.35); near(per("Blossom Hourglass"), 12 * 0.35);
});

test("weather: the seven items sold since 2026-12-07, used up by the event they stood through (weatherItems.ts, weatherItemCover.ts)", () => {
  const now = Date.UTC(2026, 11, 28);
  const f = { island: { type: "volcano" }, inventory: {}, collectibles: { Sandbag: [{ coordinates: at, placedAt: now - 5 * DAY }], Balk: [{ coordinates: at, placedAt: now - DAY, usedUntil: now - 1000 }], "Thaw Stone": [{ coordinates: at, placedAt: now - DAY }] },
    weather: { forecast: [{ name: "flood", startAt: now - 3 * DAY, endAt: now - DAY }, { name: "greatFreeze", startAt: now + DAY, endAt: now + 2 * DAY }] } };
  const w = Object.fromEntries(weatherProtection(f, now).map((x) => [x.name, x]));
  assert.deepEqual(Object.keys(w).sort(), ["Balk", "Merino Wool Insulation", "Pest Smoker", "Sandbag", "Shade Cloth", "Thaw Stone", "Wildflower Lure"]);
  assert.equal(w.Sandbag.kind, "spent", "a flood passed over it");
  assert.equal(w.Balk.kind, "spent", "usedUntil from the server");
  assert.equal(w["Thaw Stone"].kind, "ready");
  assert.equal(w["Thaw Stone"].nextEventAt, now + DAY);
  assert.deepEqual(w["Thaw Stone"].renew, { coins: 0, ingredients: { "Pig Bristles": 15, Stone: 5, "Merino Wool": 10 }, choice: null });
  assert.equal(w["Shade Cloth"].kind, "none");
});

test("shop stock and skill tiers (constants.ts INITIAL_STOCK, choseSkill.ts)", () => {
  for (const [s, n] of [["Soybean Seed", 180], ["Beetroot Seed", 160], ["Pepper Seed", 160], ["Cauliflower Seed", 160], ["Parsnip Seed", 120], ["Onion Seed", 100], ["Radish Seed", 80], ["Tomato Seed", 20], ["Orange Seed", 20], ["Apple Seed", 20], ["Banana Seed", 20]])
    assert.equal(getEffectiveStock(s, {}), n, s);
  assert.equal(getEffectiveStock("Iron Pickaxe", { hasToolshed: true }), 8, "rounded up");
  for (const t of ["Fruit Patch", "Machinery", "Mining", "Aging"]) assert.deepEqual(SKILL_POINTS_PER_TIER[t], { 2: 3, 3: 6 }, t);
});

test("game tables: pet foods, fish tiers and XP, gifts, first-island lands, treasure coins", async () => {
  const { PET_FOOD_XP, PET_REQUESTS } = await import("../../core/data/pets.mjs");
  assert.equal(PET_FOOD_XP["Pizza Margherita"], 515); assert.equal(PET_FOOD_XP["Mashed Potato"], 10);
  assert.ok(PET_REQUESTS.hard.includes("Creamy Truffle Risotto"));
  const { FISH_TIER_MAP } = await import("../../core/data/fishing.mjs");
  for (const f of ["Tilapia", "Walleye", "Rock Blackfish", "Barred Knifejaw"]) assert.equal(FISH_TIER_MAP[f], "advanced", f);
  const { ITEM_XP_VALUES } = await import("../../core/data/economy.mjs");
  const { FISH_BASE_XP } = await import("../../core/data/cooking.mjs");
  for (const [f, xp] of Object.entries(FISH_BASE_XP)) assert.equal(ITEM_XP_VALUES[f], xp, f);
  const { TREASURE_SELL_PRICES: T } = await import("../../core/data/crafting.mjs");
  assert.equal(T["Ammonite Shell"], 200); assert.equal(T["Salt Dino Egg"], 200); assert.equal(T["Emerald Compass"], 187.5);
  const src = readFileSync(new URL("../../core/engine/gifts-deliveries.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /"Gem": [12]\}/, "gift Gems come in 20s"); assert.match(src, /fp: 470, items: \{"Treasure Key": 1\}, coins: 960/);
});
