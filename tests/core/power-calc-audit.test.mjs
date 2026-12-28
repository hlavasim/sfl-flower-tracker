/*
 * POWER / ROADMAP calculation audit 2026-12-26: every boost and skill was run through the game's own
 * functions (source of 2026-12-24) and compared with the tracker. Each test pins one difference found;
 * the expected numbers are the game's.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPowerSection } from "../../core/sections/power.mjs";
import { parseBoostEffects } from "../../core/engine/power-boosts.mjs";
import { SKILL_TREE_DATA, applyBoosts, gameResBoostedBase, gameExtraEffects, detectStockModifiers, getEffectiveStock, calcToolCostPerDay } from "../../core/engine/power-helpers.mjs";
import { calcSeedCostPerDay, calcAnimalFeedCost, calcLavaPitCostPerDay, getFeedCostPerUnit } from "../../core/engine/power-costs.mjs";
import { roadmapCatNet, getRoadmapSettings } from "../../core/engine/roadmap.mjs";
import { skillEffectsAtRank } from "../../core/engine/skill-ranks.mjs";
import { roiToolCostPerUnit } from "../../core/engine/roi-calc.mjs";
import { SIDE_MODELS, sideValue, sideCavePigsNow } from "../../core/engine/side-values.mjs";
import { detectCookingBoosts, computeFoodXP, computeCookTime, computeCookAmount, fishXpBoost, doubleNomSets } from "../../core/engine/cooking.mjs";
import { COOKABLE_CAKES } from "../../core/data/cooking.mjs";
import { SEED_COSTS } from "../../core/data/economy.mjs";

const J = (f) => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url)));
const wrap = J("farm-155498.json"), p2p = J("p2p-prices.json");
const base = wrap.farm || wrap;
const withSkills = (skills) => ({ ...base, bumpkin: { ...base.bumpkin, skills: { ...base.bumpkin.skills, ...skills } } });
const nft = (...items) => ({ wearables: [], collectibles: items.map(([name, boost_text]) => ({ name, boost_text, have_boost: 1, floor: 10, supply: 9 })) });
const eff = (n) => { const s = SKILL_TREE_DATA[n]; return parseBoostEffects(s.buff + (s.debuff ? "\n" + s.debuff : ""), n); };
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m || ""} ${a} vs ${b}`);
const ab = (cat, product, effects, cap) => applyBoosts(cat, product, { crops: 1, greenhouse: 1, bees: 1, fruitPatches: 1, flowers: 1, ...cap }, effects);

test("Red Pepper Onesie speeds up Pepper (the feed calls it Red Pepper)", () => {
  const e = parseBoostEffects("-25% Red Pepper Growth Time", "Red Pepper Onesie");
  near(ab("crops", "Pepper", e).speedMult, 0.75);
  near(ab("crops", "Kale", e).speedMult, 1);
});

test("Rice and Olive take the crop boosts of Scarecrow, Kuebiko, Nancy, Lunar Calendar and Pitchfork; Grape does not", () => {
  const sc = parseBoostEffects("-15% Crop Growth Time\n+20% Crop Yield\nDisabled if Kuebiko Active", "Scarecrow");
  for (const p of ["Rice", "Olive"]) { near(ab("greenhouse", p, sc).speedMult, 0.85, p); near(ab("greenhouse", p, sc).yieldMult, 1.2, p); }
  near(ab("greenhouse", "Grape", sc).speedMult, 1); near(ab("greenhouse", "Grape", sc).yieldMult, 1);
  near(ab("crops", "Kale", sc).yieldMult, 1.2);
  near(ab("greenhouse", "Rice", parseBoostEffects("-10% Crop Growth Time", "Lunar Calendar")).speedMult, 0.9);
  near(ab("greenhouse", "Olive", parseBoostEffects("-15% Crop Growth Time", "Nancy")).speedMult, 0.85);
  near(ab("greenhouse", "Rice", parseBoostEffects("+3 Crops", "Infernal Pitchfork")).yieldFlat, 3);
  // an ordinary plot-crop boost does not reach the greenhouse
  near(ab("greenhouse", "Rice", parseBoostEffects("-15% Crop Growth Time", "Some Plot Thing")).speedMult, 1);
});

test("the faction Quiver adds 0.25 to every greenhouse product", () => {
  const f = { ...base, faction: { ...(base.faction || {}), name: "nightshades" }, bumpkin: { ...base.bumpkin, equipped: { ...base.bumpkin.equipped, wings: "Nightshade Quiver" } } };
  const q = gameExtraEffects(f).filter((e) => e.source === "Nightshade Quiver" && e.cat === "greenhouse");
  for (const p of ["Grape", "Rice", "Olive"]) near(ab("greenhouse", p, q).yieldFlat, 0.25, p);
});

test("a chance of extra ore counts (Rock Golem: 10 % for +2 Stone = +0.2)", () => {
  const e = parseBoostEffects("10% Chance of +2 Stone", "Rock Golem");
  near(gameResBoostedBase(base, "stone", e) - gameResBoostedBase(base, "stone", []), 0.2);
});

test("the faction Shield lifts wood, stone, iron and gold, not crimstone", () => {
  const eq = (secondaryTool) => ({ ...base, faction: { ...(base.faction || {}), name: "nightshades" }, farmHands: { bumpkins: {} }, bumpkin: { ...base.bumpkin, equipped: { secondaryTool } } });
  const d = (c) => gameResBoostedBase(eq("Nightshade Shield"), c, []) - gameResBoostedBase(eq("x"), c, []);
  for (const c of ["trees", "stone", "iron", "gold"]) near(d(c), 0.25, c);
  near(d("crimstone"), 0);
});

test("Macropinna is in the catalogue with +0.1 Obsidian", () => {
  const b = buildPowerSection(base, p2p, nft(), null, {}).boostItems.find((x) => x.name === "Macropinna");
  assert.ok(b);
  assert.deepEqual(b.effects.map((e) => [e.type, e.value, e.cat]), [["yield_flat", 0.1, "obsidian"]]);
});

test("honey: production speed multiplies the yield per hive", () => {
  const queen = parseBoostEffects("+1 Honey Production Speed", "Queen Bee"), shield = parseBoostEffects("+1 Honey per Full Beehive", "Honeycomb Shield");
  near(ab("bees", "Honey", queen).unitsPerDay, 2);
  near(ab("bees", "Honey", shield).unitsPerDay, 2);
  near(ab("bees", "Honey", queen.concat(shield)).unitsPerDay, 4);   // (1 + 1) × (1 + 1), not 1 + 1 + 1
  near(ab("bees", "Honey", eff("Hyper Bees").concat(eff("Sweet Bonus"))).unitsPerDay, 1.21);
});

test("seed prices and greenhouse oil are the game's", () => {
  const g = { Zucchini: 0.2, Broccoli: 1, Soybean: 1.5, Pepper: 2, Parsnip: 5, Eggplant: 6, Corn: 7, Onion: 7, Radish: 7, Wheat: 5, Turnip: 5, Artichoke: 7, Lemon: 15 };
  for (const [k, v] of Object.entries(g)) assert.equal(SEED_COSTS[k], v, k);
  const oil = (p) => calcSeedCostPerDay("greenhouse", p, { greenhouse: 1 }, { coinsPerSFL: 1000 }, {}, [], { Oil: 1 }).oilPerSeed;
  assert.deepEqual([oil("Grape"), oil("Rice"), oil("Olive")], [3, 4, 6]);
  // flower beds pay for their seeds too (they were free)
  near(calcSeedCostPerDay("flowers", "Sunpetal Seed", { flowers: 1 }, { coinsPerSFL: 1000 }, {}, [], {}).costPerDay, 0.016);
});

test("the honey skills rank up: Flowery Abode's rate and its flower debuff, Hyper Bees' rate", () => {
  const fa = (r) => { const e = skillEffectsAtRank("Flowery Abode", eff("Flowery Abode"), r); return [ab("bees", "Honey", e).unitsPerDay, ab("flowers", "Sunpetal Seed", e).speedMult]; };
  [[1, 1.5, 1.5], [2, 1.75, 1.6], [3, 2, 1.7]].forEach(([r, honey, time]) => { near(fa(r)[0], honey, `honey L${r}`); near(fa(r)[1], time, `flowers L${r}`); });
  near(ab("bees", "Honey", skillEffectsAtRank("Hyper Bees", eff("Hyper Bees"), 3)).unitsPerDay, 1.2);
});

test("Hoot lifts every overnight crop, Turnip and Artichoke included", () => {
  const e = parseBoostEffects("+0.5 Wheat, Radish, Kale, Rice, Barley", "Hoot");
  for (const p of ["Wheat", "Radish", "Turnip", "Kale", "Artichoke", "Barley"]) near(ab("crops", p, e).yieldFlat, 0.5, p);
  near(ab("crops", "Corn", e).yieldFlat, 0); near(ab("greenhouse", "Rice", e).yieldFlat, 0.5); near(ab("greenhouse", "Olive", e).yieldFlat, 0);
});

test("Potent Potato, Radical Radish and Stellar Sunflower proc 1 in 30, not 3 %", () => {
  for (const [n, p] of [["Potent Potato", "Potato"], ["Radical Radish", "Radish"], ["Stellar Sunflower", "Sunflower"]])
    near(ab("crops", p, parseBoostEffects(`3% Chance of +10 ${p}`, n)).yieldFlat, 1 / 3, n);
});

test("extra animal cycles (Barnyard Rouse) eat feed too", () => {
  const cap = { chickens: 1, animalDetails: { chickens: [{ level: 5 }] }, goldenAnimals: {} };
  const c = (e) => calcAnimalFeedCost("chickens", cap, p2p, e, {}).costPerDay;
  const cycles = c([]) / (c([{ type: "speed_mult", value: 0.5, cat: "chickens" }]) - c([]));   // sanity: linear in cycles
  near(cycles, 1);
  const perCycle = calcAnimalFeedCost("chickens", cap, p2p, [], {}).costPerDay * (165600 / 86400);
  assert.ok(c([{ type: "extra_cycles", value: 0.2, cat: "chickens" }]) > c([]), "an extra cycle costs feed");
  assert.ok(perCycle > 0);
});

test("wood from fruit stumps follows the boosted life of the tree", () => {
  buildPowerSection(base, { ...p2p, Wood: 1000 }, nft(), null, { savedProducts: {} });
  const s = { ...getRoadmapSettings({}), effMode: "theoretical", effOverrides: {} };
  const wood = { type: "fruit_stump_wood", value: 1, cat: "fruits" };
  const gain = (e) => roadmapCatNet("fruits", e.concat(wood), s) - roadmapCatNet("fruits", e, s);
  const g0 = gain([]);
  assert.ok(g0 > 0);
  near(gain([{ type: "speed_mult", value: 0.5, cat: "fruits" }]) / g0, 2, "twice as fast = twice the stumps");
  near(gain([{ type: "extra_harvest", value: 4, cat: "fruits" }]) / g0, 0.5, "twice the harvests per tree = half the stumps");
});

test("tool skills count at their rank: discounts, stock, Oil Rig wool, Kale Mix", () => {
  const er = { coinsPerSFL: 1000 }, cap = { trees: 1, iron: 1, oilReserves: 1 };
  const plain = { ...base, collectibles: {}, home: {}, interior: {}, farmHands: { bumpkins: {} }, bumpkin: { ...base.bumpkin, equipped: {} } };
  const mods = (skills) => detectStockModifiers({ ...plain, buildings: {}, bumpkin: { ...plain.bumpkin, skills } });
  const coins = (cat, skills) => calcToolCostPerDay(cat, cap, er, p2p, mods(skills)).effectiveCoins;
  [16, 14, 12].forEach((c, i) => near(coins("iron", { "Frugal Miner": i + 1 }), c, `Frugal Miner L${i + 1}`));
  [16, 15, 14].forEach((c, i) => near(coins("trees", { "Feller's Discount": i + 1 }), c, `Feller's Discount L${i + 1}`));
  near(getEffectiveStock("Axe", mods({ "More Axes": 3 })) - getEffectiveStock("Axe", mods({})), 150);
  near(getEffectiveStock("Gold Pickaxe", mods({ "More Picks": 3 })) - getEffectiveStock("Gold Pickaxe", mods({})), 8);
  const wool = (r) => calcToolCostPerDay("oil", cap, { coinsPerSFL: 1e12 }, { Wool: 1 }, mods({ "Oil Rig": r })).toolSfl;
  [20, 15, 10].forEach((w, i) => near(wool(i + 1), w, `Oil Rig L${i + 1}`));
  [3, 2.5, 2].forEach((k, i) => near(getFeedCostPerUnit("Mixed Grain", { Kale: 1 }, mods({ "Kale Mix": i + 1 })), k, `Kale Mix L${i + 1}`));
  // the ROI page reads the same discounts; a stockMods flag saved as `true` is rank 1
  near(roiToolCostPerUnit("trees", { coinsPerSFL: 1 }, {}, mods({ "Feller's Discount": 3 })).sfl, 14);
  near(roiToolCostPerUnit("trees", { coinsPerSFL: 1 }, {}, { fellersDiscount: true }).sfl, 16);
});

test("cooking skills count at their rank", () => {
  const xp = (skills, food, bd, o = {}) => computeFoodXP(food, { xp: 1000, ...o }, bd, detectCookingBoosts(withSkills(skills))) ;
  const ratio = (n, food, bd, o) => xp({ [n]: 3 }, food, bd, o) / xp({ [n]: undefined }, food, bd, o);
  near(ratio("Munching Mastery", "Kale Stew", "Kitchen"), 1.1);
  near(ratio("Juicy Boost", "Orange Juice", "Smoothie Shack"), 1.3);
  near(ratio("Drive-Through Deli", "Sauerkraut", "Deli"), 1.25);
  near(ratio("Buzzworthy Treats", "Honey Cake", "Bakery", { usesHoney: true }), 1.3);
  const oiled = (skills) => { const f = withSkills(skills), b = (n) => [{ ...(((f.buildings || {})[n] || [])[0] || {}), oil: 10 }]; return { ...f, buildings: { ...f.buildings, "Fire Pit": b("Fire Pit"), Kitchen: b("Kitchen"), Deli: b("Deli") } }; };
  const off = { "Fast Feasts": undefined, "Frosted Cakes": undefined, "Swift Sizzle": undefined, "Turbo Fry": undefined, "Fry Frenzy": undefined };
  const t = (skills, bd, food) => computeCookTime(1000, bd, detectCookingBoosts(oiled({ ...off, ...skills })), undefined, food) / computeCookTime(1000, bd, { timeBoosts: detectCookingBoosts(oiled(off)).timeBoosts.filter((b) => b.name !== "Building Oil") }, undefined, food);
  near(t({ "Swift Sizzle": 3 }, "Fire Pit", "Mashed Potato"), 0.5);
  near(t({ "Turbo Fry": 3 }, "Kitchen", "Kale Stew"), 0.4);
  near(t({ "Fry Frenzy": 3 }, "Deli", "Sauerkraut"), 0.3);
  near(t({ "Fast Feasts": 3 }, "Fire Pit", "Mashed Potato"), 0.8 * 0.8);
  near(t({ "Frosted Cakes": 3 }, "Bakery", "Honey Cake"), 0.7);
  const n = (skills) => computeCookAmount("Mashed Potato", "Fire Pit", detectCookingBoosts(withSkills({ "Double Nom": undefined, "Fiery Jackpot": undefined, ...skills })));
  near(n({ "Double Nom": 3 }) - n({}), 3); near(n({ "Fiery Jackpot": 3 }) - n({}), 0.5);
  assert.deepEqual([undefined, true, 1, 2, 3].map((r) => doubleNomSets({ "Double Nom": r })), [1, 2, 2, 3, 4]);
});

test("Truffle Cake is a cake (Grain Grinder, Frosted Cakes)", () => assert.ok(COOKABLE_CAKES.includes("Truffle Cake")));

test("aged fish are worth their boosted XP, so faster aging never reads as a loss", () => {
  let ctx = null; const m = SIDE_MODELS.Observatory, net = m.net;
  m.net = (c, s) => { ctx = c; return net(c, s); };
  try { buildPowerSection(base, p2p, nft(["Observatory", "+5% XP"]), null, {}); } finally { m.net = net; }
  assert.ok(ctx, "the side context reaches the model");
  near(ctx.fishXpBoost, fishXpBoost(base));
  near(fishXpBoost(base), computeFoodXP("Anchovy", { xp: 1 }, null, detectCookingBoosts(base)));
  const c = (fish, salt) => ({ farm: { bumpkin: { skills: {} } }, prices: { Salt: salt }, sflPerXP: 0.0001, fishXpBoost: fish, activity: { aged: { Tuna: 10 }, prime: {} }, isActive: () => false });
  const smoke = (f) => sideValue("Fish Smoking", c(f, 0), 1).perDay;
  near(smoke(3) / smoke(1), 3);                                           // XP value scales with the farm's fish boosts
  assert.ok(sideValue("Ager", c(1, 0.0001), 1).perDay > 0);
  near(sideValue("Ager", c(1, 10), 1).perDay, 0);                         // salt too dear: nobody ages MORE at a loss
});

test("a cave that loses FLOWER is not run faster", () => {
  const ctx = { farm: { bumpkin: { skills: {} }, cave: { tier: 1, machines: { a: {} } } }, prices: { Wood: 1, Stone: 1, Leather: 1, Potato: 0.0005, Egg: 0.01 }, coinsPerSFL: 0, coinsFree: true, isActive: () => false };
  assert.ok(sideCavePigsNow(ctx).cave.net < 0, "this cave loses");
  near(sideValue("Rapid Mycelium", ctx, 3).perDay, 0);
  // a cave that earns does gain from the shorter batch
  near(sideValue("Rapid Mycelium", { ...ctx, prices: { ...ctx.prices, Wood: 0.001, Stone: 0.001 } }, 3).perDay > 0, true);
});

test("a cave that loses FLOWER is left idle, so a boost that only makes the loss smaller is worth 0", () => {
  const ctx = { farm: { bumpkin: { skills: {} }, cave: { tier: 1, machines: { a: {} } } }, prices: { Wood: 1, Stone: 1, Leather: 1, Potato: 0.0005, Egg: 0.01, Wheat: 0.0135 }, coinsPerSFL: 0, coinsFree: true, isActive: () => false };
  assert.ok(sideCavePigsNow(ctx).cave.net < 0, "this cave loses");
  near(sideValue("Mushroom House", ctx).perDay, 0);
  assert.ok(sideValue("Mushroom House", { ...ctx, prices: { ...ctx.prices, Wood: 0.001, Stone: 0.001 } }).perDay > 0, "a cave that earns gains from more mushrooms");
});

test("Lava Swimwear is worn all year: fuel is the average of the four seasons", () => {
  const f = { ...base, season: { ...(base.season || {}), season: "summer" } };
  const v = (season) => buildPowerSection({ ...f, season: { ...f.season, season } }, p2p, { collectibles: [], wearables: [{ name: "Lava Swimwear", boost_text: "-50% Lava Pit resources", have_boost: 1, floor: 10, supply: 9 }] }, null, {}).boostValues.obsidian["Lava Swimwear"].solo;
  assert.ok(v("summer") > 0);
  near(v("summer"), v("spring"));
  const fuel = ["spring", "summer", "autumn", "winter"].map((s) => calcLavaPitCostPerDay({ lavaPits: 1 }, p2p, s).costPerIgnition);
  // a pure speed-up gives the same Obsidian for the same fuel
  near(buildPowerSection(f, p2p, nft(["Firefly Aura", "-20% Lava Pit time"]), null, {}).boostValues.obsidian["Firefly Aura"].solo, 0);
  assert.ok(new Set(fuel.map((x) => x.toFixed(3))).size > 1, "the seasons do cost differently");
});
