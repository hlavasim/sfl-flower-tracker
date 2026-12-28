// WHAT I FARM: Salt, Cave and Pigs unchecked = nothing of theirs is left in the buy path.
//
// The filter used to drop only the items valued per category. Rank-ups (Wide Rakes → Level 2) and
// the Pigpen / Cave buildings carry a ready value (fixedMarginal) that was returned before the
// filter was looked at, so they stayed in the plan with their activity unchecked.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPowerSection } from "../../core/sections/power.mjs";
import { buildRoadmapSection } from "../../core/sections/roadmap.mjs";
import { roadmapItemValue, getRoadmapSettings } from "../../core/engine/roadmap.mjs";
import { SIDE_MODELS } from "../../core/engine/side-values.mjs";

const J = (f) => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url)));
const wrap = J("farm-155498.json"), p2p = { ...J("p2p-prices.json"), Truffle: 0.5, "Green Beetle": 0.35 /* the cave earns */ }, nfts = J("nfts-sample.json");
const farm = { ...(wrap.farm || wrap), pigpen: { level: 1, animals: { 0: { type: "Pig", experience: 5000 } } }, cave: { tier: 1, machines: { 1: {} } } };
const activity = { days: 7, saltHarvests: 50 };
const SIDE = ["salt", "cave", "pigs"];
const run = (excludeCats) => {
  const s = { roadmapSettings: { excludeCats }, activity };
  buildPowerSection(farm, p2p, nfts, null, s);
  const d = buildRoadmapSection([], { roadmapSettings: { excludeCats }, farm, p2p });
  return [...d.sim.timeline, ...d.sim.ranked];
};
const catOf = (name) => (/^Cave( |$)/.test(name) ? "cave" : /^Pigpen/.test(name) ? "pigs" : (SIDE_MODELS[name.replace(/ → Level \d$/, "")] || {}).cat);
const gaining = (rows, cat) => rows.filter((r) => catOf(r.name) === cat && r.marginal > 0).map((r) => r.name);

test("a ready-valued step belongs to its activity: unchecked, it is worth nothing", () => {
  buildPowerSection(farm, p2p, nfts, null, {});
  const clone = { name: "Pigpen L2", categories: ["pigs"], effects: [], fixedMarginal: 5 };
  assert.equal(roadmapItemValue(clone, {}, getRoadmapSettings({})), 5);
  assert.equal(roadmapItemValue(clone, {}, getRoadmapSettings({ excludeCats: ["pigs"] })), 0);
  assert.equal(roadmapItemValue({ ...clone, categories: ["pigs", "cows"] }, {}, getRoadmapSettings({ excludeCats: ["pigs"] })), 5, "still used by a checked activity");
});

test("Salt, Cave and Pigs unchecked leave no item, rank or building in the buy path", () => {
  const on = run([]), off = run(SIDE);
  for (const c of SIDE) {
    assert.ok(gaining(on, c).length > 0, `${c} is in the plan while checked`);
    assert.deepEqual(gaining(off, c), [], `${c} unchecked`);
    assert.deepEqual(off.filter((r) => catOf(r.name) === c).map((r) => r.name), [], `${c} unchecked: not even listed as worth 0`);
  }
  assert.ok(on.some((r) => / → Level /.test(r.name) && SIDE.includes(catOf(r.name))), "the fixture offers a rank-up");
});

test("the page has a checkbox for each of them", () => {
  const src = readFileSync(new URL("../../flowers.html", import.meta.url), "utf8");
  const f = src.slice(src.indexOf("function roadmapProfitabilityHtml("), src.indexOf("onchange=\"_roadmapToggleCat("));
  for (const c of SIDE) assert.match(f, new RegExp(`\\["${c}",\\s*"`), c);
});
