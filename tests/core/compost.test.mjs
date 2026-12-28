import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { fertiliserValue, composterVerdict, composterVerdicts } from "../../core/engine/compost.mjs";
import { FERTILISER_EFFECTS, COMPOST_RECIPES } from "../../core/data/crafting.mjs";

const wrap = JSON.parse(readFileSync(new URL("../fixtures/farm-155498.json", import.meta.url)));
const farm = wrap.farm || wrap;
const raw = JSON.parse(readFileSync(new URL("../fixtures/p2p-prices.json", import.meta.url)));
const p2p = {}; for (const [k, v] of Object.entries(raw)) p2p[k] = parseFloat(v) || 0;
const season = (farm.season || {}).season;

test("a fertiliser is valued per plot per harvest, not per day", () => {
  // That is how the game consumes it. A per-day figure would be wrong twice: it is used once,
  // and the plot it goes on would have produced anyway.
  const sm = fertiliserValue("Sprout Mix", farm, p2p, {});
  assert.equal(sm.units, 0.2, "harvest.ts: amount += 0.2");
  assert.ok(Math.abs(sm.value - 0.2 * p2p[sm.product]) < 1e-12, "value = units x the product's price");
  /*
   * Fruitful Blend is 0.1 at BASE — and the fixture farm holds Fruitful Bounty, which doubles it.
   * This test used to pin 0.1 against a farm that should read 0.2, because fertiliserValue never
   * looked at the `skillMultiplier` field the data has always carried. Both cases are pinned now,
   * so the multiplier cannot silently come or go.
   */
  assert.equal(FERTILISER_EFFECTS["Fruitful Blend"].skillMultiplier, "Fruitful Bounty");
  assert.equal(farm.bumpkin.skills["Fruitful Bounty"], 1, "the fixture farm has the skill");
  const fb = fertiliserValue("Fruitful Blend", farm, p2p, {});
  assert.equal(fb.units, 0.2, "0.1 base, doubled by Fruitful Bounty");
  assert.equal(fb.skillDoubled, true);
  const noSkill = { ...farm, bumpkin: { ...farm.bumpkin, skills: {} } };
  const fbBase = fertiliserValue("Fruitful Blend", noSkill, p2p, {});
  assert.equal(fbBase.units, 0.1, "and 0.1 without it");
  assert.equal(fbBase.skillDoubled, false);
  assert.equal(FERTILISER_EFFECTS["Fruitful Blend"].cat, "fruits");
  assert.notEqual(fb.product, sm.product, "and each is valued in ITS own category's product");
});

test("Knowledge Crab doubles Sprout Mix, and only when it is actually built", () => {
  // harvest.ts adds the +0.2 a SECOND time with the crab — a synergy the app did not know.
  const without = fertiliserValue("Sprout Mix", farm, p2p, {});
  assert.equal(without.doubled, false, "the fixture farm has no Knowledge Crab");

  const withCrab = { ...farm, home: { ...(farm.home || {}), collectibles: { ...((farm.home || {}).collectibles || {}), "Knowledge Crab": [{ coordinates: { x: 0, y: 0 } }] } } };
  const w = fertiliserValue("Sprout Mix", withCrab, p2p, {});
  assert.equal(w.doubled, true);
  assert.ok(Math.abs(w.value - without.value * 2) < 1e-12, "it doubles, not adds a different amount");
});

test("Rapid Root is a growth boost and is flagged approximate", () => {
  // plant.ts halves the growth time; treating it as extra yield would double-count it.
  const rr = fertiliserValue("Rapid Root", farm, p2p, {});
  assert.equal(rr.approximate, true, "the freed time's worth depends on the player, so say so");
  assert.equal(rr.units, undefined, "it is not a yield add");
  assert.ok(rr.value > 0);
});

test("a composter verdict is a per-day net, priced on THIS season's inputs", () => {
  const v = composterVerdict("Compost Bin", farm, p2p, season, {});
  assert.ok(v, "Compost Bin has a verdict");
  // composterDetails: 6h a batch, x0.9 for the fixture's Swift Decomposer (startComposter.ts getReadyAt).
  assert.equal(v.batchesPerDay, 24 / (6 * 0.9), "6h a batch, Swift Decomposer x0.9");
  assert.equal(v.season, season);
  assert.ok(Math.abs(v.netPerDay - (v.grossPerDay - v.costPerDay)) < 1e-12);

  // Inputs are seasonal, so a different season must be able to cost differently.
  const seasons = Object.keys(COMPOST_RECIPES["Compost Bin"].inputs);
  const costs = seasons.map((s) => composterVerdict("Compost Bin", farm, p2p, s, {}).costPerDay);
  assert.ok(Math.max(...costs) - Math.min(...costs) > 1e-9, `seasonal inputs must move the cost (${costs.join(", ")})`);

  // Baits are not fertilisers and must be reported as ignored, never counted as value.
  assert.ok(v.ignored.some((i) => i.item === "Earthworm"), "Earthworm is bait, not fertiliser");
  assert.ok(v.outputs.every((o) => FERTILISER_EFFECTS[o.item]), "only real fertilisers are valued");
});

test("the verdict is honest about what it cannot price", () => {
  // A missing price makes the net a FLOOR, not an answer — so it has to be flagged.
  const v = composterVerdict("Compost Bin", farm, {}, season, {});   // no prices at all
  assert.equal(v.unpriced, true);
  assert.equal(v.grossPerDay, 0);
  const all = composterVerdicts(farm, p2p, season, {});
  assert.equal(all.length, Object.keys(COMPOST_RECIPES).length, "every composter gets a verdict");
  for (let i = 1; i < all.length; i++) {
    assert.ok(all[i - 1].netPerDay >= all[i].netPerDay, "sorted best net first");
  }
});

// ── periodic-section inputs: shrines and weather protection ──
import { shrineStatuses, weatherProtection } from "../../core/engine/power-costs.mjs";

test("shrine statuses distinguish never / active / expired", () => {
  /*
   * _shrineActiveNow only ever answered a yes/no for the valuation path, so nothing could tell
   * the player a shrine had LAPSED. One expired mid-session and the only symptom was every
   * mining marginal dropping 25% — which then contaminated a measurement.
   */
  const all = shrineStatuses(farm);
  assert.ok(all.length > 10, `every shrine gets a status, got ${all.length}`);
  for (const s of all) {
    assert.ok(["never", "active", "expired"].includes(s.kind), `${s.name}: ${s.kind}`);
    assert.ok(s.durationDays > 0, `${s.name}: carries its duration`);
    assert.ok(typeof s.effect === "string" && s.effect.length > 0, `${s.name}: says what it does`);
    if (s.kind === "active") assert.ok(s.hoursLeft > 0, `${s.name}: active means time left`);
    else assert.equal(s.hoursLeft, null, `${s.name}: only active shrines carry hoursLeft`);
  }
  // The fixture has lapsed ones, which is the case worth surfacing.
  assert.ok(all.some((s) => s.kind === "expired"), "the fixture farm has expired shrines");
  // Badger and Mole are the pair that quietly cost 25% on the best-paying categories.
  for (const n of ["Badger Shrine", "Mole Shrine"]) {
    assert.ok(all.find((s) => s.name === n), `${n} is tracked`);
  }
});

test("a weather item is found in every map the game places things in; one without coordinates is in the chest", () => {
  // The events, the seven items and `used` are pinned in audit-2026-12-28.test.mjs.
  const at = (farm) => weatherProtection({ inventory: { Balk: "1" }, ...farm }).find((w) => w.name === "Balk");
  const inst = [{ id: "a", coordinates: { x: -7, y: 5 }, placedAt: 1 }];
  for (const farm of [{ collectibles: { Balk: inst } }, { home: { collectibles: { Balk: inst } } },
    { interior: { ground: { collectibles: { Balk: inst } } } }, { interior: { level_one: { collectibles: { Balk: inst } } } }]) {
    assert.equal(at(farm).kind, "ready", Object.keys(farm)[0]); assert.equal(at(farm).active, 1);
  }
  const chest = at({ collectibles: { Balk: [{ id: "a" }] } });
  assert.equal(chest.kind, "none"); assert.equal(chest.placed, 0); assert.equal(chest.held, 1);
});

test("partial cover is distinct from none: one spent instance out of two still protects once", () => {
  const w = weatherProtection({ inventory: {}, collectibles: { Balk: [
    { id: "a", coordinates: { x: 0, y: 0 }, usedUntil: 5 }, { id: "b", coordinates: { x: 1, y: 0 }, placedAt: 1 }] } }).find((x) => x.name === "Balk");
  assert.equal(w.kind, "partial"); assert.equal(w.spent, 1); assert.equal(w.active, 1);
  assert.equal(w.owned, 2, "owned is the placed count, which the coverage note divides by");
});

test("the Compost tree is no longer worth exactly zero, and the reasons are kept apart", async () => {
  /*
   * The whole tree valued at 0 for two unrelated causes, and only one was a missing model:
   *   - most of it changes a composter's OUTPUT, which had no effect model at all;
   *   - three are POWER skills that change how a fertiliser is APPLIED, which has no per-DAY rate
   *     without a model of how often you press it.
   * Conflating them is what made "0" look like a single answer.
   */
  const { compostSkillValues } = await import("../../core/engine/compost.mjs");
  const { buildPowerSection } = await import("../../core/sections/power.mjs");
  const nfts = JSON.parse(readFileSync(new URL("../fixtures/nfts-sample.json", import.meta.url)));
  const pd = buildPowerSection(farm, p2p, nfts, null, {});
  const rows = compostSkillValues(farm, pd.p2pPrices, pd.season, { capacity: pd.capacity });
  const by = {};
  for (const r of rows) by[r.skill] = r;

  // 1. Output skills now carry a real per-day figure, priced off the composter that makes the item.
  assert.equal(by["Efficient Bin"].composter, "Compost Bin", "+5 Sprout Mix lands in the Compost Bin's batch");
  assert.ok(by["Efficient Bin"].value > 0, `Efficient Bin: ${by["Efficient Bin"].value}`);
  // 5 extra mix per batch x the Bin's batches a day (4, or 4/0.9 with Swift Decomposer) x one mix.
  const oneMix = fertiliserValue("Sprout Mix", farm, pd.p2pPrices, {}).value;
  assert.ok(Math.abs(by["Efficient Bin"].value - 5 * oneMix * (24 / (6 * 0.9))) < 1e-9, "5 x batches/day x one mix");
  assert.ok(by["Efficient Bin"].conditional, "and it says it only counts if the composter runs");

  // 2. A speed skill scales each composter's net, whatever its sign — never clamped to 0. The farm
  //    HOLDS Swift Decomposer, and the verdicts already include it, so its worth is what dropping it
  //    would cost: net x (1 - 0.9) per composter. With the farm's composter skills counted, the Bin
  //    and the Premium pay and the Turbo loses, so here it nets positive.
  const verdicts = composterVerdicts(farm, pd.p2pPrices, pd.season, {});
  const swift = verdicts.reduce((s, v) => s + v.netPerDay * (1 - 0.9), 0);
  assert.ok(Math.abs(by["Swift Decomposer"].value - swift) < 1e-12, `Swift Decomposer: ${by["Swift Decomposer"].value}`);
  assert.equal(by["Swift Decomposer"].harmful, swift < 0);
  const turbo = by["Swift Decomposer"].parts.find((x) => x.composter === "Turbo Composter");
  assert.ok(turbo.delta < 0, "and on the loss-making Turbo Composter it is a loss, shown, not clamped");

  // 3. Bait is not a fertiliser. Unpriced, NOT zero — zero reads as "worthless".
  assert.equal(by["Wormy Treat"].value, null);
  assert.equal(by["Wormy Treat"].unpriced, true);

  // 4. The power skills report a per-ACTIVATION gain and no per-day value at all.
  for (const s of ["Sprout Surge", "Blend-tastic", "Root Rocket"]) {
    assert.equal(by[s].value, null, `${s}: no invented daily rate`);
    assert.ok(by[s].perActivation > 0, `${s}: but a real per-activation figure`);
    assert.ok(by[s].plots > 1, `${s}: which is the extra plots one application now covers`);
  }
  // Sprout Surge covers every crop plot but the one you would have fertilised anyway.
  assert.ok(Math.abs(by["Sprout Surge"].perActivation - oneMix * (by["Sprout Surge"].plots - 1)) < 1e-9);

  // 5. And the per-day ones reach the UI, which reads boostValues — that is where the 0 was shown.
  assert.ok(pd.boostValues.crops["Efficient Bin"], "Efficient Bin is in boostValues");
  assert.equal(pd.boostValues.crops["Efficient Bin"].synergy, by["Efficient Bin"].value);
  assert.equal(pd.boostValues.crops["Swift Decomposer"].synergy, by["Swift Decomposer"].value, "including the speed one");
  // The per-activation ones must NOT be in that column: a guessed daily rate beside measured ones
  // would corrupt it.
  assert.equal(pd.boostValues.crops["Sprout Surge"], undefined, "power skills stay out of boostValues");
  assert.ok(pd.compostSkills.some((r) => r.skill === "Sprout Surge" && r.perActivation > 0), "they travel separately");
});
