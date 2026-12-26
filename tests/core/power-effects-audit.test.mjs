/*
 * POWER audit 2026-12-26 (against the game source): boosts that read 0 or a wrong value although
 * they do something. Each test names the defect it pins.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPowerSection } from "../../core/sections/power.mjs";
import { parseBoostEffects } from "../../core/engine/power-boosts.mjs";
import { SKILL_TREE_DATA, detectStockModifiers, detectFarmCapacity, miningToolsPerDay } from "../../core/engine/power-helpers.mjs";
import { calcSeedCostPerDay } from "../../core/engine/power-costs.mjs";
import { roadmapCatNet, roadmapOwnedEffects, roadmapItemValue, roadmapBuildClones, getRoadmapSettings } from "../../core/engine/roadmap.mjs";

const J = (f) => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url)));
const wrap = J("farm-155498.json"), p2p = J("p2p-prices.json");
const base = wrap.farm || wrap;
const withSkills = (skills) => ({ ...base, bumpkin: { ...base.bumpkin, skills: { ...base.bumpkin.skills, ...skills } } });
const without = (...names) => { const s = { ...base.bumpkin.skills }; for (const n of names) delete s[n]; return { ...base, bumpkin: { ...base.bumpkin, skills: s } }; };
const nft = (...items) => ({ wearables: [], collectibles: items.map(([name, boost_text]) => ({ name, boost_text, have_boost: 1, floor: 10, supply: 9 })) });
const eff = (n) => { const s = SKILL_TREE_DATA[n]; return parseBoostEffects(s.buff + (s.debuff ? "\n" + s.debuff : ""), n); };
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, `${m || ""} ${a} vs ${b}`);

test("no crop chosen: a boost is valued on the best mix, not on Kale", () => {
  const n = nft(["Wheat Idol", "+1 Wheat"]);
  const free = buildPowerSection(base, p2p, n, null, {});
  const v = free.boostValues.crops["Wheat Idol"].synergy;
  assert.ok(v > 0.1, `a Wheat boost counts when Wheat pays, got ${v}`);
  const ann = { ...getRoadmapSettings({}), effMode: "theoretical", effOverrides: {}, seasonBasis: "annual" };
  const own = roadmapOwnedEffects("crops");
  near(v, roadmapCatNet("crops", own.concat({ type: "yield_flat", value: 1, cat: "crops", product: "Wheat" }), ann) - roadmapCatNet("crops", own, ann));
  // ROADMAP's buy path reads the same value (it used Kale too)
  const { byName, catBoostsW } = roadmapBuildClones();
  assert.ok(roadmapItemValue(byName["Wheat Idol"], catBoostsW, getRoadmapSettings({})) > 0.1);
  // the ƒ panel derives it on the crop the boost is for and says the value is the mix's
  assert.match(buildPowerSection(base, p2p, n, null, { formulaFor: "Wheat Idol", formulaCat: "crops" }).formulaHtml, /best-paying mix.*example on Wheat/);
  // choosing a crop still scopes the value to it
  assert.equal(buildPowerSection(base, p2p, n, null, { savedProducts: { crops: "Kale" } }).boostValues.crops["Wheat Idol"].synergy, 0);
});

test("a boost for a crop outside the best mix says what it is worth if you grow it", () => {
  const cheap = { ...p2p, Radish: 0.0001 };
  const v = buildPowerSection(base, cheap, nft(["Radish Idol", "+1 Radish"]), null, {}).boostValues.crops["Radish Idol"];
  near(v.synergy, 0);
  assert.equal(v.ifGrown.product, "Radish");
  assert.ok(v.ifGrown.perDay > 0);
});

test("an owned skill counts at the rank it has, not at rank 1", () => {
  const at = (l) => buildPowerSection(withSkills({ "Lumberjack's Extra": l }), p2p, nft(), null, {});
  const e = (o) => o.boostItems.find((b) => b.name === "Lumberjack's Extra").effects.find((x) => x.type === "yield_flat").value;
  const o1 = at(1), o3 = at(3);
  const up = o3.skillRanks["Lumberjack's Extra"].rows;
  assert.ok(e(o3) > e(o1), `rank 3 yields more than rank 1: ${e(o3)} vs ${e(o1)}`);
  assert.ok(o3.boostValues.trees["Lumberjack's Extra"].synergy > o1.boostValues.trees["Lumberjack's Extra"].synergy);
  // the ladder does not move with the rank the farm has (it is measured from rank 1)
  near(up[0].delta, o1.skillRanks["Lumberjack's Extra"].rows[0].delta, "rank 2 delta");
  near(o3.boostValues.trees["Lumberjack's Extra"].synergy, o1.boostValues.trees["Lumberjack's Extra"].synergy + up[0].delta + up[1].delta, "rank 3 = rank 1 + both deltas");
});

test("rank 1 texts match the game's current values", () => {
  const val = (n, cat, product) => eff(n).find((e) => e.cat === cat && e.product === product);
  assert.equal(eff("Greenhouse Gamble")[0].pct, 30);
  assert.equal(val("Featherweight", "chickens", "Feather").value, 0.35);
  assert.equal(val("Featherweight", "cows", "Leather").value, -0.1);
  assert.equal(val("Merino Whisperer", "sheep", "Merino Wool").value, 0.35);
  assert.equal(val("Leathercraft Mastery", "cows", "Leather").value, 0.35);
  assert.equal(eff("More With Less").find((e) => e.type === "daily_flat").value, 10);
  for (const [n, fast] of [["Long Pickings", ["Apple", "Banana"]], ["Short Pickings", ["Blueberry", "Orange"]]]) {
    const es = eff(n).filter((e) => e.cat === "fruits");
    for (const f of ["Apple", "Banana", "Blueberry", "Orange", "Tomato", "Lemon"]) {
      const e = es.filter((x) => x.product === f);
      assert.equal(e.length, 1, `${n} ${f}`);
      near(1 + e[0].value / 100, fast.includes(f) ? 0.75 : 1.1, `${n} ${f}`);
    }
  }
  const z = eff("Zesty Vibes");
  assert.equal(z.find((e) => e.product === "Apple").value, -0.25, "the debuff on other fruits counts");
});

test("ranks of buff/debuff skills have a value", () => {
  const o = buildPowerSection(without("Short Pickings", "Greasy Plants"), p2p, nft(), null, {});
  for (const n of ["Short Pickings", "Greasy Plants"]) assert.ok(o.skillRanks[n].rows.some((r) => Math.abs(r.delta) > 1e-6), n);
});

test("Slick Saver: the oil it saves is its value, taken off after Greasy Plants doubles it", () => {
  const o = buildPowerSection(without("Slick Saver"), p2p, nft(), null, { savedProducts: { greenhouse: "Rice" } });
  assert.ok(o.boostValues.greenhouse["Slick Saver"].synergy > 0);
  const cap = detectFarmCapacity(base), mods = detectStockModifiers(base);
  const oil = (es) => calcSeedCostPerDay("greenhouse", "Olive", cap, { coinsPerSFL: 320 }, mods, es, { ...p2p, Oil: 0.1 }).oilPerSeed;
  // plantGreenhouse.ts: 6 oil × 2 − 1
  assert.equal(oil([...eff("Greasy Plants"), ...eff("Slick Saver")]), 11);
  assert.equal(oil(eff("Slick Saver")), 5);
});

test("Tree Blitz is a whole extra chop of the trees, and its axes are paid", () => {
  const o = buildPowerSection(without("Tree Blitz"), p2p, nft(), null, {});
  assert.ok(o.boostValues.power["Tree Blitz"].synergy > 0);
  const cap = detectFarmCapacity(base), extra = [{ type: "extra_cycles", value: 1, cat: "trees" }];
  const nodes = Object.values(base.trees).reduce((s, n) => s + (n.multiplier || 1), 0);
  near(miningToolsPerDay("trees", cap, base, extra) - miningToolsPerDay("trees", cap, base, []), nodes, "one more axe a tree");
  // and more crop cycles take more seeds
  const seeds = (es) => calcSeedCostPerDay("crops", "Kale", cap, { coinsPerSFL: 320 }, detectStockModifiers(base), es, p2p);
  assert.ok(seeds([{ type: "extra_cycles", value: 1, cat: "crops" }]).costPerDay > seeds([]).costPerDay);
});

test("feed skills cut their animal's feed once", () => {
  const o = buildPowerSection(base, p2p, nft(), null, {});
  for (const [n, cat] of [["Clucky Grazing", "chickens"], ["Sheepwise Diet", "sheep"], ["Cow-Smart Nutrition", "cows"]]) {
    const es = o.boostItems.find((b) => b.name === n).effects.filter((e) => e.type === "feed_reduction");
    assert.deepEqual(es.filter((e) => e.cat === cat).map((e) => e.value), [-0.25], n);
    assert.equal(es.length, 3, n);
  }
});

test("Fish Market time, digs, cheers and expansion costs are not fishing or obsidian output", () => {
  const cats = (t, n) => parseBoostEffects(t, n).filter((e) => e.type !== "qualitative").map((e) => e.cat);
  assert.deepEqual(cats("-20% Fish Market processing time", "Cyclops Bloom"), []);
  assert.ok(!cats("-20% Fish Market processing time\n20% chance +1 bait", "Bubble Aura").includes("fishing"));
  assert.deepEqual(cats("-25% Obsidian for expansions", "Hercules Beetle Hat"), []);
  assert.deepEqual(cats("+1 daily Desert Dig attempt", "Pharaoh Chicken"), []);
  assert.deepEqual(cats("+2 Daily Cheers", "Giant Gold Bone"), []);
  assert.deepEqual(cats("+5 daily fishing reels", "Nautilus"), ["fishing"]);
});

test("Crop Machine speed items are valued on the machine, in POWER too", () => {
  const n = nft(["Groovy Gramophone", "-50% Growth Time in Crop Machine"]);
  const o = buildPowerSection(without("Crop Processor Unit", "Rapid Rig"), p2p, n, null, {});
  assert.ok(o.boostValues.machine["Groovy Gramophone"].synergy > 0);
  assert.ok(o.boostValues.machine["Rapid Rig"].synergy !== 0);
  assert.ok(o.boostValues.machine["Crop Processor Unit"].synergy !== 0);
  // and the buy path counts it once
  const { byName, catBoostsW } = roadmapBuildClones();
  near(roadmapItemValue(byName["Groovy Gramophone"], catBoostsW, getRoadmapSettings({})), o.boostValues.machine["Groovy Gramophone"].synergy);
});

test("a boost worth 0 on this farm says why", () => {
  const o = buildPowerSection(base, p2p, nft(["Nautilus", "+5 daily fishing reels"], ["Firefly Aura", "-20% Lava Pit time"], ["Flower Crown", "-50% Flower Growth Time"]), null, {});
  assert.match(o.boostValues.fishing["Nautilus"].zeroReason, /LEVELING/);
  assert.match(o.boostValues.obsidian["Firefly Aura"].zeroReason, /sold/);
  assert.match(o.boostValues.flowers["Flower Crown"].zeroReason, /flowers/i);
  const silent = Object.entries(o.boostValues).flatMap(([c, m]) => Object.entries(m).filter(([, v]) => !v.synergy && !v.disabled && !v.redundantFreeTool && !v.ifGrown && !v.zeroReason).map(([n]) => `${c}:${n}`));
  assert.deepEqual(silent, []);
});
