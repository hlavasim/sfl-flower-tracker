import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { digSite } from "../../widgets/digging.mjs";
import { WIDGETS } from "../../widgets/registry.mjs";

// DIGGING: the desert dig site as the game draws it (10 × 10, y from the top), what each hole gave
// with the game's icons, and where the chapter artefact can still be.
const DIG = JSON.parse(readFileSync(new URL("../fixtures/dig-2026-12-20.json", import.meta.url), "utf8"));
const farm = { desert: { digging: DIG } };
const icon = (n) => `<img data-i="${n}">`;
const ctx = { icon, now: Date.parse("2026-12-20T10:00:00Z") };
const SRC = readFileSync(new URL("../../flowers.html", import.meta.url), "utf8");

test("dig site: registered on the DIGGING page; it needs the farm", () => {
  assert.strictEqual(WIDGETS[digSite.type], digSite);
  assert.strictEqual(digSite.page, "digging");
  assert.deepStrictEqual(digSite.needs(7).farm, { res: "farm", farm: 7 });
  assert.match(digSite.view({}, ctx).empty, /farm/i);
});

test("dig site: the artefact count, the advice and 100 cells with the game's icons", () => {
  const { html } = digSite.view({ farm }, ctx);
  assert.match(html, /<img data-i="Clover Coin">/);
  assert.match(html, /2 of 3/);
  assert.match(html, /Dig next/);
  assert.strictEqual((html.match(/class="v-dig-cell/g) || []).length, 100);
  for (const n of ["Sand", "Crab", "Camel Bone", "Hieroglyph", "Vase", "Old Bottle", "Cockle Shell", "Wooden Compass"]) {
    assert.match(html, new RegExp(`<img data-i="${n}">`), n);
  }
  assert.match(html, /v-dig-best/);           // the advised cell stands out
  assert.match(html, /v-dig-sure/);           // forced pieces are drawn faded
  assert.match(html, /20%/);                  // a candidate shows its chance
});

test("dig site: the pattern list says what is found, located or open", () => {
  const { html } = digSite.view({ farm }, ctx);
  assert.match(html, /5 places/);
  assert.match(html, /located/);
});

test("dig site: yesterday's site says it reset, without advice", () => {
  const { html } = digSite.view({ farm }, { ...ctx, now: Date.parse("2026-12-21T01:00:00Z") });
  assert.match(html, /new site/i);
  assert.doesNotMatch(html, /Dig next/);
});

test("the DIGGING page is routed, whitelisted and in the menu", () => {
  assert.match(SRC, /const PAGES = \[[^\]]*"digging"/);
  assert.match(SRC, /if \(page === "digging"\) \{ renderDigging\(\); return; \}/);
  assert.match(SRC, /\{ id: "digging", label: "⛏️ DIGGING" \}/);
  assert.match(SRC, /_wCtxMap\["dig-site"\]/);
  const track = readFileSync(new URL("../../api/track.js", import.meta.url), "utf8");
  assert.match(track, /"digging"/);
});

// ── worth digging: the page reads section=prices and marks what pays for its shovel
import { TREASURE_SELL_PRICES } from "../../core/data/crafting.mjs";
const CPS = 1061.5648645620158;
const prices = { marketValue: { Wood: 0.013456, Stone: 0.020498, "Sand Shovel": 0.0662501111111111,
  ...Object.fromEntries(Object.entries(TREASURE_SELL_PRICES).map(([k, c]) => [k, c / CPS])) } };
const mapFarm = { desert: { digging: DIG }, collectibles: { "Treasure Map": [{ id: "1" }] } };

test("dig site: it also needs section=prices", () => {
  assert.deepStrictEqual(digSite.needs(7).prices, { res: "compute", farm: 7, section: "prices" });
});

test("dig site: what pays and what does not, with the NFT that would flip it", () => {
  const { html } = digSite.view({ farm: mapFarm, prices }, ctx);
  assert.match(html, /v-dig-worth/);
  assert.match(html, /data-item="Hieroglyph" data-pays="1"/);
  assert.match(html, /data-item="Cockle Shell" data-pays="1"/);
  assert.match(html, /data-item="Vase" data-pays="0"[^]*?with Camel/);   // Camel (+30 %) would make Vase pay
  assert.match(html, /data-item="Camel Bone" data-pays="0"/);
  assert.match(html, /data-item="Clover Coin" data-pays="1"/);           // the artefact: always
  assert.match(html, /v-dig-skip/);                  // sure losers on the grid are marked
  assert.match(html, /shovel/i);
});

test("dig site: without prices it still draws the site, just without the verdict", () => {
  const { html } = digSite.view({ farm: mapFarm }, ctx);
  assert.match(html, /Dig next/);
  assert.doesNotMatch(html, /v-dig-worth/);
});

test("dig site: each pattern is drawn in its shape, as the game's Patterns tab shows it", () => {
  const { html } = digSite.view({ farm }, ctx);
  const shapes = html.match(/<div class="v-dig-shape"[^>]*>.*?<\/div><\/span>/g) || [];
  assert.strictEqual(shapes.length, DIG.patterns.length);
  // ARTEFACT_TWENTY_THREE: bone, bone, bone / gap, bone, artefact — 3 × 2 with one empty slot
  const art = html.match(/<div class="v-dig-shape" style="grid-template-columns:repeat\(3,[^;]*;grid-template-rows:repeat\(2,[^"]*"[^>]*>(.*?)<\/div><\/span>/);
  assert.ok(art, "a 3 × 2 shape");
  assert.strictEqual((art[1].match(/class="v-dig-sc"/g) || []).length, 6);
  assert.strictEqual((art[1].match(/data-i="Camel Bone"/g) || []).length, 4);
  assert.strictEqual((art[1].match(/data-i="Clover Coin"/g) || []).length, 1);
});

test("dig site: FLOWER amounts carry the game's Flower Token icon, tooltips say FLOWER", () => {
  const { html } = digSite.view({ farm: mapFarm, prices }, ctx);
  assert.doesNotMatch(html, /⛀/);
  assert.match(html, /0\.066\d*\s*<img data-i="Flower Token">/);
  assert.match(html, /title="[^"]*after the shovel[^"]*FLOWER|title="[^"]*FLOWER after the shovel/);
});

// ── Hieroglyph hunt: after the artefacts the page goes after the Hieroglyphs (Luxury Key = 30)
const coin = { x: 0, y: 5, items: { "Clover Coin": 1 }, tool: "Sand Shovel", dugAt: ctx.now - 1000 };
const huntFarm = { inventory: { Hieroglyph: "12" }, desert: { digging: { ...DIG, grid: [...DIG.grid.filter((h) => !(h.x === 8 && h.y <= 1)), coin] } } };

test("dig site: the Hieroglyph count today and toward a Luxury Key", () => {
  const { html } = digSite.view({ farm: huntFarm }, ctx);
  assert.match(html, /<img data-i="Hieroglyph">[^]*?1 of 2<\/b> found today/);
  assert.match(html, /12 of 30[^]*?Luxury Key/);
  const rich = digSite.view({ farm: { ...huntFarm, inventory: { Hieroglyph: "32" } } }, ctx).html;
  assert.match(rich, /you hold <b>32<\/b> — enough for a Luxury Key \(30\) ✓/);
});

test("dig site: after the artefacts the advice hunts the Hieroglyph and the grid shows its chance", () => {
  const { html } = digSite.view({ farm: huntFarm }, ctx);
  assert.match(html, /Dig next: [0-9],[0-9]<\/b> — \d+% <img data-i="Hieroglyph">Hieroglyph/);
  assert.match(html, /title="[^"]*% Hieroglyph/);
});

test("dig site: the Hieroglyph is always worth a shovel (keys), like the artefact", () => {
  const { html } = digSite.view({ farm: mapFarm, prices }, ctx);
  assert.match(html, /data-item="Hieroglyph" data-pays="1"[^]*?Luxury Key[^]*?always/);
});
