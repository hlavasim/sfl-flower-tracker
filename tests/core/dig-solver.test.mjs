import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { solveDig, chapterArtefact, DIG_FORMATIONS } from "../../core/engine/dig-solver.mjs";

// The desert dig site of farm 155498 on 2026-12-20 after 34 holes: three artefact patterns
// (FIFTEEN, TWENTY_THREE, FOURTEEN), two Clover Coins dug. Worked out by hand: the last coin
// (ARTEFACT_FOURTEEN — coin, then a Camel Bone two rows below) can only sit in 5 places.
const DIG = JSON.parse(readFileSync(new URL("../fixtures/dig-2026-12-20.json", import.meta.url), "utf8"));
const NOW = Date.parse("2026-12-20T10:00:00Z");
const at = (r, x, y) => r.cells[y * 10 + x];

test("the chapter artefact follows the game's CHAPTER_ARTEFACT by chapter date", () => {
  assert.equal(chapterArtefact(Date.parse("2026-12-20T00:00:00Z")), "Clover Coin");   // Cave Dwellers
  assert.equal(chapterArtefact(Date.parse("2026-09-01T00:00:00Z")), "Otter Pebble");  // Ascension Age
  assert.equal(chapterArtefact(Date.parse("2026-06-01T00:00:00Z")), "Salt Dino Egg"); // Salt Awakening
  assert.equal(DIG_FORMATIONS.ARTEFACT_FOURTEEN.length, 2);
  assert.equal(DIG_FORMATIONS.HIEROGLYPH.length, 3);
});

test("the last Clover Coin: exactly the 5 hand-worked spots, 20 % each, solved exactly", () => {
  const r = solveDig(DIG, NOW);
  assert.equal(r.artefact, "Clover Coin");
  assert.equal(r.artefactsTotal, 3);
  assert.equal(r.artefactsFound, 2);
  assert.equal(r.exact, true);
  assert.equal(r.rule, "sand-crab");
  const spots = r.cells.filter((c) => c.pArtefact > 0).map((c) => `${c.x},${c.y}`).sort();
  assert.deepEqual(spots, ["0,5", "0,7", "4,0", "5,0", "5,2"]);
  for (const s of spots) { const [x, y] = s.split(",").map(Number); assert.ok(Math.abs(at(r, x, y).pArtefact - 0.2) < 1e-9, s); }
});

test("the advice is a cell in two of the five layouts (0,7 or 5,2), as worked out by hand", () => {
  const r = solveDig(DIG, NOW);
  assert.ok(["0,7", "5,2"].includes(`${r.best.x},${r.best.y}`), JSON.stringify(r.best));
  assert.ok(Math.abs(r.best.pArtefact - 0.2) < 1e-9);
  assert.ok(Math.abs(r.best.pArtPattern - 0.4) < 1e-9);
});

test("pieces of the other patterns that are forced are shown as sure, with their item", () => {
  const r = solveDig(DIG, NOW);
  assert.equal(at(r, 9, 7).sure, "Camel Bone");   // FIFTEEN: bone · coin(8,7) · bone
  assert.equal(at(r, 8, 5).sure, "Vase");         // HIEROGLYPH over the Hieroglyph at 7,6
  assert.equal(at(r, 9, 0).sure, "Vase");
  assert.equal(at(r, 3, 4).sure, "Old Bottle");   // the 2×2 square through 3,5 and 4,4
  assert.equal(at(r, 4, 5).sure, "Old Bottle");
  assert.equal(at(r, 1, 6).sure, "Cockle Shell"); // the diagonal 1,6 · 2,7 · 3,8
  assert.equal(at(r, 5, 1).sure, "Wood");         // Wood · Wooden Compass(4,1) · Wood
  assert.equal(at(r, 9, 7).pTreasure, 1);
  // a dug hole keeps what it gave
  assert.equal(at(r, 8, 7).item, "Clover Coin");
  assert.equal(at(r, 2, 2).item, "Sand");
  assert.equal(at(r, 6, 7).item, "Crab");
  // a cell next to dug sand never holds treasure
  assert.equal(at(r, 2, 3).pTreasure, 0);
});

test("pattern list: what is found, what is located, how many places are left", () => {
  const r = solveDig(DIG, NOW);
  const p = (n) => r.patterns.filter((x) => x.name === n);
  assert.equal(p("ARTEFACT_FIFTEEN")[0].placements, 1);
  assert.equal(p("ARTEFACT_FOURTEEN")[0].placements, 5);
  assert.equal(p("HIEROGLYPH").length, 2);
  assert.equal(p("WOODEN_COMPASS")[0].found, false);
  assert.equal(p("WOODEN_COMPASS")[0].dug, 2);
  assert.equal(p("WOODEN_COMPASS")[0].size, 3);
});

test("all artefacts found: the advice turns to the best treasure cell", () => {
  const extra = { ...DIG, grid: [...DIG.grid, { x: 0, y: 5, items: { "Clover Coin": 1 }, tool: "Sand Shovel", dugAt: NOW - 1000 }] };
  const r = solveDig(extra, NOW);
  assert.equal(r.artefactsFound, 3);
  assert.equal(r.best.goal, "treasure");
  assert.equal(r.best.pTreasure, 1);
});

test("a site from an earlier UTC day is stale: no advice from yesterday's holes", () => {
  const r = solveDig(DIG, Date.parse("2026-12-21T01:00:00Z"));
  assert.equal(r.stale, true);
  assert.equal(r.best, null);
});

test("an untouched site still answers (approximate when the layouts are too many)", () => {
  const r = solveDig({ grid: [], patterns: DIG.patterns, completedPatterns: [] }, NOW);
  assert.equal(r.cells.length, 100);
  assert.ok(r.best);
  const sum = r.cells.reduce((s, c) => s + c.pArtefact, 0);
  assert.ok(sum > 2.5 && sum < 3.5, `about three artefacts spread over the grid: ${sum}`);
});

test("contradicting holes fall back to the plain rules (no sand/crab hint)", () => {
  // a Crab with nothing that can lie next to it
  const odd = { grid: [{ x: 0, y: 0, items: { Crab: 1 }, dugAt: NOW }, { x: 1, y: 0, items: { Sand: 2 }, dugAt: NOW }, { x: 0, y: 1, items: { Sand: 2 }, dugAt: NOW }],
    patterns: ["ARTEFACT_FOURTEEN"], completedPatterns: [] };
  const r = solveDig(odd, NOW);
  assert.equal(r.rule, "loose");
  assert.ok(r.best);
});

// ── Worth digging? A hole costs a Sand Shovel; what comes out sells to the treasure NPC for coins
// (section=prices values those at the plain NPC price). Farm 155498 has the Treasure Map placed
// (+20 %) and no Camel. Rate 1061.56 coins per FLOWER, shovel 0.06625 FLOWER (live 2026-12-20).
import { digWorth } from "../../core/engine/digging.mjs";
import { TREASURE_SELL_PRICES } from "../../core/data/crafting.mjs";
const CPS = 1061.5648645620158;
const PRICES = { marketValue: { Wood: 0.013456, Stone: 0.020498, "Sand Shovel": 0.0662501111111111,
  ...Object.fromEntries(Object.entries(TREASURE_SELL_PRICES).map(([k, c]) => [k, c / CPS])) } };
const MAP_FARM = { collectibles: { "Treasure Map": [{ id: "1" }] } };

test("digWorth: each treasure at the NPC price with the placed Treasure Map, against one shovel", () => {
  const w = digWorth(MAP_FARM, PRICES);
  assert.ok(Math.abs(w.cost - 0.06625) < 1e-4);
  assert.equal(w.mult, 1.2);
  assert.ok(Math.abs(w.values.Hieroglyph - 300 / CPS) < 1e-9);   // 250 c × 1.2
  assert.ok(Math.abs(w.values.Vase - 60 / CPS) < 1e-9);          // 50 c × 1.2 = 0.0565 < shovel
  assert.ok(Math.abs(w.values.Wood - 0.013456) < 1e-9);          // market price, no NPC bonus
  assert.equal(w.values["Seasonal Artefact"], undefined);
  assert.equal(w.pays("Hieroglyph"), true);
  assert.equal(w.pays("Cockle Shell"), true);
  assert.equal(w.pays("Vase"), false);
  assert.equal(w.pays("Camel Bone"), false);
  assert.equal(w.pays("Old Bottle"), false);
  assert.equal(w.pays("Wood"), false);
  // the missing NFT that would turn a loser into a winner: Camel (+30 %) makes a Vase 75 c
  assert.deepEqual(w.missing.map((m) => m.name), ["Camel"]);
  assert.deepEqual(w.flips("Vase"), ["Camel"]);
  assert.deepEqual(w.flips("Camel Bone"), []);
});

test("digWorth: no price map means no verdict (null), not 'nothing pays'", () => {
  assert.equal(digWorth(MAP_FARM, null), null);
  assert.equal(digWorth(MAP_FARM, { marketValue: {} }), null);
});

test("with prices, the advice after the artefacts is the hole that pays most, never one that loses", () => {
  const extra = { ...DIG, grid: [...DIG.grid, { x: 0, y: 5, items: { "Clover Coin": 1 }, tool: "Sand Shovel", dugAt: NOW - 1000 }] };
  const r = solveDig(extra, NOW, digWorth(MAP_FARM, PRICES));
  assert.equal(r.best.goal, "treasure");
  assert.equal(`${r.best.x},${r.best.y}`, "1,6");                  // the sure Cockle Shell: +0.047
  assert.ok(r.best.net > 0.04 && r.best.net < 0.05, String(r.best.net));
  assert.equal(at(r, 8, 5).pays, false);                            // sure Vase: loses
  assert.equal(at(r, 9, 7).pays, false);                            // sure Camel Bone: loses
  assert.equal(at(r, 1, 6).pays, true);
  assert.ok(at(r, 9, 7).net < -0.05);
});

test("while the artefact is open its candidate holes pay whatever the coins say", () => {
  const r = solveDig(DIG, NOW, digWorth(MAP_FARM, PRICES));
  assert.equal(r.best.goal, "artefact");
  assert.equal(at(r, 0, 7).pays, true);
  assert.equal(at(r, 9, 7).pays, false);   // the bone beside a found coin still is not worth a shovel
});

test("when no hole left pays for its shovel the advice is to stop", () => {
  const cheap = { marketValue: { ...PRICES.marketValue, "Sand Shovel": 5 } };
  const extra = { ...DIG, grid: [...DIG.grid, { x: 0, y: 5, items: { "Clover Coin": 1 }, tool: "Sand Shovel", dugAt: NOW - 1000 }] };
  const r = solveDig(extra, NOW, digWorth(MAP_FARM, cheap));
  assert.equal(r.best, null);
  assert.equal(r.stop, true);
});

// ── Hieroglyph hunt: Hieroglyphs buy keys (Luxury Key = 100 Sand + 30 Hieroglyph in the game's
// TREASURE_TOOLS), so once the artefacts are found the advice goes after the Hieroglyphs left.
// The fixture with the second HIEROGLYPH pattern (Vase 8,0 + Hieroglyph 8,1) not yet dug.
const coin = { x: 0, y: 5, items: { "Clover Coin": 1 }, tool: "Sand Shovel", dugAt: NOW - 1000 };
const HUNT = { ...DIG, grid: [...DIG.grid.filter((h) => !(h.x === 8 && h.y <= 1)), coin] };

test("hieroglyphs: counted like the artefact — today's total and how many are dug", () => {
  const r = solveDig(DIG, NOW);
  assert.equal(r.hieroglyphsTotal, 2);
  assert.equal(r.hieroglyphsFound, 2);
  const h = solveDig(HUNT, NOW);
  assert.equal(h.hieroglyphsTotal, 2);
  assert.equal(h.hieroglyphsFound, 1);
});

test("hieroglyphs: after the artefacts the advice digs the likeliest Hieroglyph hole", () => {
  const r = solveDig(HUNT, NOW, digWorth(MAP_FARM, PRICES));
  assert.equal(r.best.goal, "hieroglyph");
  const top = Math.max(...r.cells.filter((c) => !c.item).map((c) => c.pHieroglyph));
  assert.ok(top > 0);
  assert.equal(r.best.pHieroglyph, top);
  for (const c of r.cells.filter((c) => !c.item && c.pHieroglyph > 0)) assert.equal(c.pays, true, `${c.x},${c.y}`);
});

test("hieroglyphs: the artefact still comes first while it is open", () => {
  const r = solveDig({ ...HUNT, grid: HUNT.grid.filter((h) => h !== coin) }, NOW);
  assert.equal(r.best.goal, "artefact");
});
