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
  assert.deepStrictEqual(digSite.needs(7), { farm: { res: "farm", farm: 7 } });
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
