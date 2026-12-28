import "../helpers/page-engine.mjs";
import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { buildCookingSection } from "../../core/sections/cooking.mjs";

/*
 * The BUMPKIN page died with `ReferenceError: nextLvlAfterFood is not defined` for every farm
 * whose level-after-food is below 200 with a non-zero ingredient cost/day: 2b68932 removed the
 * `const nextLvlAfterFood = ...` line while making xpToNextFromFood ascension-aware, but left
 * three template usages behind. Farms at level >= 200 short-circuit both guarded branches and
 * never touch the variable — which is why the page kept working on the farm it was developed
 * against while crashing on lower-level farms (found on farm 1260204733777858, level ~186).
 *
 * Same shape as fishing-render.test.mjs: evaluate the page's real inline script against a DOM
 * stub, feed renderBumpkin the same data fetchFarmData builds and a cook payload from the real
 * engine (what /api/compute?section=cooking serves), and fail on any throw.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SRC = readFileSync(path.join(ROOT, "flowers.html"), "utf8");
const SCRIPT = SRC.slice(SRC.indexOf("<script>") + 8, SRC.lastIndexOf("</script>"));

const wrap = JSON.parse(readFileSync(new URL("../fixtures/farm-155498.json", import.meta.url)));
const FARM = wrap.farm || wrap;
const p2p = JSON.parse(readFileSync(new URL("../fixtures/p2p-prices.json", import.meta.url)));

async function renderPage(farm, cookData) {
  const app = { innerHTML: "" };
  const store = {};
  const elements = { app };
  const stubEl = () => ({
    innerHTML: "", textContent: "", style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild() {}, addEventListener() {}, setAttribute() {}, removeAttribute() {}, querySelector: () => null,
    querySelectorAll: () => [], getContext: () => null, children: [], dataset: {},
  });
  const doc = {
    getElementById: (id) => (id === "app" ? app : (elements[id] || (elements[id] = stubEl()))),
    querySelector: () => null, querySelectorAll: () => [], createElement: stubEl,
    addEventListener() {}, removeEventListener() {},
    body: stubEl(), documentElement: stubEl(), head: stubEl(),
    readyState: "complete", cookie: "",
  };
  const win = {
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { href: "https://example.test/", search: "", hash: "", pathname: "/", origin: "https://example.test" },
    addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: () => 0, setTimeout: () => 0, setInterval: () => 0,
    clearTimeout() {}, clearInterval() {}, history: { replaceState() {}, pushState() {} },
    navigator: { userAgent: "node", clipboard: { writeText: async () => {} } },
    fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    console,
  };
  win.window = win;
  win.document = doc;

  const run = new Function(
    "window", "document", "localStorage", "sessionStorage", "fetch", "requestAnimationFrame", "setTimeout",
    "setInterval", "clearTimeout", "clearInterval", "location", "history", "navigator", "matchMedia",
    `${SCRIPT}
     return {
       renderWith: (farm, cookData) => {
         FARM_ID = "155498";
         // The same object fetchFarmData returns, built with the page's own extractors.
         const data = {
           inventory: farm.inventory || {},
           inProgress: extractInProgress(farm),
           petalBlessed: extractPetalBlessed(farm),
           flowerBeds: farm.flowers?.flowerBeds || {},
           craftingBox: farm.craftingBox || null,
           trapSpots: farm.crabTraps?.trapSpots || {},
           activeBoosts: detectFlowerBoosts(farm),
           flowerMultiplier: 1,
           season: farm.season?.season || null,
           bumpkin: farm.bumpkin, buildings: farm.buildings, trades: farm.trades || {}, farm,
         };
         cachedFarmData = data;
         renderBumpkin(data);
       },
     };`
  );

  const api = run(
    win, doc, win.localStorage, win.sessionStorage, win.fetch, win.requestAnimationFrame, win.setTimeout,
    win.setInterval, win.clearTimeout, win.clearInterval, win.location, win.history,
    win.navigator, win.matchMedia
  );
  // The widgets read their data through the store, each with its own options: prime it with the
  // farm and the cooking payload so the cook-dependent half renders (the crash lived there).
  const { createStore } = await import("../../app/store.mjs");
  globalThis.__store = createStore({ fetch: async (url) => ({ ok: true, status: 200,
    json: async () => (url.includes("/api/compute") ? { data: cookData } : { farm }) }) });
  for (const t of ["bumpkin-xp", "bumpkin-food", "bumpkin-boosts", "bumpkin-kitchens", "bumpkin-plan"]) {
    await __widgets.loadData(t, "155498", __store, __widgets.pageOpts(t));
  }
  api.renderWith(farm, cookData);
  return { html: app.innerHTML };
}

test("the BUMPKIN page renders a below-200 farm with priced cooking without throwing", async () => {
  const cook = buildCookingSection(FARM, p2p, { savedRecipes: {}, petSimulate: false });
  const { html } = await renderPage(FARM, cook);
  // The crash only reproduces when the guarded branches actually render — pin that they did.
  // The panels are widgets now (widgets/bumpkin.mjs), rendered through the host like on a board.
  for (const type of ["bumpkin-xp", "bumpkin-food", "bumpkin-boosts", "bumpkin-kitchens", "bumpkin-plan"]) {
    assert.ok(html.includes(`data-frame="page:${type}"`), `${type} rendered on the page`);
  }
  assert.ok(html.includes("XP / day, all kitchens"), "summary section rendered");
  assert.ok(html.includes("ingredient cost / day (P2P)"), "cost section rendered (totalCostPerDay > 0)");
  assert.ok(/to level \d+ \(after food\)/.test(html), "the cost-to-next-level tile names the next level");
  assert.ok(/Cost per level \d+ → 200/.test(html), "the cost-per-level table rendered");
  assert.ok(!/undefined|NaN/.test(html.replace(/undefined-/g, "")),
    "no undefined/NaN leaked into the rendered page");
});

test("BUMPKIN: 'fish only by reels' and the pet streak are page options, seeded once from the old page settings, read by compute", () => {
  const SRC2 = readFileSync(new URL("../../flowers.html", import.meta.url), "utf8");
  const API = readFileSync(new URL("../../api/compute.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(SRC2, /toggleFishReels|togglePetStreak|setBumpkinSort/, "no page control bar any more");
  assert.match(SRC2, /if \(keys\.has\("fishReels"\)\) set\(t, "fishReels", localStorage\.getItem\("sfl_fish_reels"\) === "1" \? "1" : "0"\);/);
  assert.match(SRC2, /for \(const t of types\) html \+= _wLive\(t, \{ force: followOf\(t\) \}\);/, "one target for the page: the first panel has the controls");
  assert.match(API, /fishReelsOnly: req\.query\.fishReels === "1"/);
});
