import "../helpers/page-engine.mjs";
import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createStore } from "../../app/store.mjs";
import { createHost } from "../../app/widget-host.mjs";
import { WIDGETS } from "../../widgets/registry.mjs";

// HOME: the page's real script renders its fixed panels, with data through the store.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SRC = readFileSync(path.join(ROOT, "flowers.html"), "utf8");
const SCRIPT = SRC.slice(SRC.indexOf("<script>") + 8, SRC.lastIndexOf("</script>"));
const FARM = JSON.parse(readFileSync(path.join(ROOT, "tests/fixtures/farm-155498.json"), "utf8"));

async function renderHomeWith({ slow = false, page = "home" } = {}) {
  const mem = new Map([["sfl_config", JSON.stringify({ farm: "155498" })]]);
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  // The farm answers; everything else does not (its badge shows the error, the panel still renders).
  globalThis.__store = createStore({ fetch: (url) => (url.includes("/api/proxy")
    ? Promise.resolve({ ok: true, status: 200, json: async () => FARM })
    : slow ? new Promise(() => {}) : Promise.resolve({ ok: false, status: 503, json: async () => ({}) })) });
  globalThis.__widgets = createHost({ registry: WIDGETS, storage });
  const app = { innerHTML: "", querySelector: () => null };
  const stub = () => ({ innerHTML: "", style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild() {}, addEventListener() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [], dataset: {} });
  const els = { app };
  const doc = { getElementById: (id) => els[id] || (els[id] = stub()), querySelector: () => null, querySelectorAll: () => [],
    createElement: stub, addEventListener() {}, removeEventListener() {}, body: stub(), documentElement: stub(), head: stub(), readyState: "complete", cookie: "" };
  const win = { localStorage: storage, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { href: `https://example.test/?page=${page}`, search: `?page=${page}`, hash: "", pathname: "/", origin: "https://example.test" },
    addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    history: { replaceState() {}, pushState() {} }, navigator: { userAgent: "node" }, console };
  win.window = win; win.document = doc;
  const run = new Function("window", "document", "localStorage", "sessionStorage", "fetch", "requestAnimationFrame", "setTimeout",
    "setInterval", "clearTimeout", "clearInterval", "location", "history", "navigator", "matchMedia",
    `${SCRIPT}
     return { renderHome, renderDashboard, setFarm: (f) => { FARM_ID = f; } };`);
  const api = run(win, doc, storage, win.sessionStorage, async () => ({ ok: false, status: 503, json: async () => ({}) }),
    () => 0, () => 0, () => 0, () => {}, () => {}, win.location, win.history, win.navigator, win.matchMedia);
  api.setFarm("155498");
  api.renderHome();
  await new Promise((r) => setTimeout(r, 50));
  if (win._wRerender) win._wRerender();
  return { html: app.innerHTML, win, api, app, storage };
}

test("HOME is the default page, first in the bar; an old ?page=board link lands there too", () => {
  assert.match(SRC, /const PAGES = \["home", "plan", "chores"/);
  assert.doesNotMatch(SRC, /"leveling", "board"\]/);
  assert.match(SRC, /const primary = \[\s*\{ id: "home", label: "HOME" \},\s*\{ id: "plan", label: "PLAN" \},\s*\{ id: "chores", label: "CHORES" \}/);
  assert.match(SRC, /return "home";\s*\}/);
  assert.match(SRC, /if \(page === "home"\) \{ renderHome\(\); return; \}/);
});

test("HOME shows its fixed panels; one still loading does not hold the others", async () => {
  for (const slow of [false, true]) {
    const { html } = await renderHomeWith({ slow });
    const frames = [...html.matchAll(/data-frame="page:([^"]+)"/g)].map((m) => m[1]);
    assert.deepStrictEqual(frames, ["farm-timers", "home-money", "weather-protection", "fishing-today", "tickets-today"]);
    assert.match(html, /Thaw Stone/, "the farm is in: weather protection is filled");
    assert.doesNotMatch(html, /The panel failed/);
  }
});

test("CHORES: its panels render on the page", async () => {
  const { app, api } = await renderHomeWith();
  api.renderDashboard({ farm: FARM.farm });
  await new Promise((r) => setTimeout(r, 50));
  assert.match(app.innerHTML, /<h1>CHORES<\/h1>/);
  assert.match(app.innerHTML, /data-frame="page:dash-actions"/);
  assert.match(app.innerHTML, /data-frame="page:weather-protection"/);
});

test("the boards, the gallery, pinning and the iPhone pictures are gone", () => {
  assert.doesNotMatch(SRC, /renderBoard\b|_wGallery|_wPin|_wIphone|glance-templates|__shotSpec|w-board/);
  // the engine does not depend on the panel modules loading
  assert.match(SRC, /Promise\.all\(\[import\("\/core\/browser-engine\.mjs"\), import\("\/app\/store\.mjs"\)\]\)/);
  assert.match(SRC, /\.catch\(\(e\) => console\.error\("\[widgets\] did not load"/);
});

test("no HUB page and no config bar: without a farm id one page asks for it; the farm chip in the bar changes it", () => {
  assert.doesNotMatch(SRC, /renderHub|"hub"/);
  assert.doesNotMatch(SRC, /renderConfigBar|expandConfig|configExpanded/);
  assert.match(SRC, /if \(!FARM_ID \|\| _welcomeOpen\) \{ renderWelcome\(\); return; \}/);
  assert.match(SRC, /<input id="cfg-farm"/);
  assert.match(SRC, /onclick="changeFarm\(\)"/);
  // and no "under development" banners anywhere
  assert.doesNotMatch(SRC, /UNDER DEVELOPMENT/);
});

test("the DASH parser takes a widget's filters for one call, the stored toggles otherwise", () => {
  assert.match(SRC, /function parseDashboardActions\(farm, limits = \{\}\) \{\s*const _prevOverride = _dashPrefOverride;\s*_dashPrefOverride = limits\.filters \|\| null;/);
  assert.match(SRC, /return _dashPrefOverride \? \{ \.\.\.p, \.\.\._dashPrefOverride \} : p;/);
});

test("FLOWERS: every panel is the page's own widget, the page's mode feeds them", () => {
  // one renderPage call per panel, each with the farm and its _wCtx (+ the page-only PB timer id)
  assert.match(SRC, /const w = \(type, extra, force\) => __widgets\.renderPage\(type, /);
  for (const t of ["flower-beds", "beehives", "flower-gifts", "flower-gift-cycle", "grow-planner"]) assert.ok(SRC.includes(`w("${t}")`), t);
  // one target on the page: the other plan panels follow the Grow planner
  assert.match(SRC, /w\("petal-blessed", \{ pbTimer: true \}, follow\)/);
  assert.match(SRC, /w\("flowers-needs", null, follow\)/);
  assert.match(SRC, /_wCtxMap\["flower-gifts"\] = _wCtxMap\["flower-gift-cycle"\] = \(\) => \(\{ icon: _wIcon, model: \(farm\) => _giftsModel\(_flowerPageData\(farm\)\) \}\);/);
  assert.match(SRC, /_wCtxMap\["grow-planner"\] = /);
  assert.match(SRC, /_wCtxMap\["petal-blessed"\] = /);
  assert.match(SRC, /if \(type === "flowers-needs"\) return \{ pageFlowers: \(\) => \(\{ mode: getFlowerMode\(\), n: getFlowerN\(\), giftPlan: getGiftPlan\(\) \}\),/);
  assert.match(SRC, /window\._wRerender = \(\) => \{ if \(getPage\(\) === "flowers" && cachedFarmData\) renderFlowers\(cachedFarmData\); \};/);
  // the old seed sections, summary bar and "currently growing" are gone from the FLOWERS page
  const body = SRC.slice(SRC.indexOf("    function renderFlowers(data) {"), SRC.indexOf("    function renderDolls(data) {"));
  assert.doesNotMatch(body, /<div class="seed-header pixel-font">/);
  assert.doesNotMatch(body, /summary-bar/);
  assert.doesNotMatch(body, /CURRENTLY GROWING/);
  // the retro header, the old gift/planner/PB markup are gone too
  assert.doesNotMatch(body, /pixel-panel|FLOWER TRACKER|renderGiftsSection|renderGrowPlanner|togglePetalBlessed/);
  assert.match(body, /_wPageHead\("🌸 Flowers"/);
});

test("HOME applies the farm's flower beds and grow boosts (as the pages do), so the flower plan widgets use them", () => {
  assert.match(SRC, /function _wApplyFarmFlowers\(farm\) \{\s*if \(!farm\) return;\s*FLOWER_BEDS = Math\.max\(1, Object\.keys\(\(farm\.flowers && farm\.flowers\.flowerBeds\) \|\| \{\}\)\.length\);\s*applyFlowerBoosts\(computeFlowerMultiplier\(detectFlowerBoosts\(farm\)\)\);/);
  assert.match(SRC, /_wApplyFarmFlowers\(\(\(__store\.peek\(\{ res: "farm", farm: FARM_ID \}\) \|\| \{\}\)\.data \|\| \{\}\)\.farm\);/);
});

