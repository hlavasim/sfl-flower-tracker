// DIGGING: today's desert dig site as the game draws it (10 × 10, y down from the top) — what every
// hole gave, with the game's icons, and where the chapter artefact and the rest can still be.
// The reasoning is core/engine/dig-solver.mjs; this only lays it out. With section=prices it also
// says which holes pay for their Sand Shovel (core/engine/digging.mjs digWorth).
import { solveDig, DIG_FORMATIONS } from "../core/engine/dig-solver.mjs";
import { digWorth } from "../core/engine/digging.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const icon = (ctx, n) => (typeof ctx.icon === "function" ? ctx.icon(n) : "");
const pct = (p) => `${Math.round(p * 100)}%`;
const needs = (farmId) => ({ farm: { res: "farm", farm: farmId }, prices: { res: "compute", farm: farmId, section: "prices" } });
// FLOWER amounts: the game's Flower Token icon in the page, the word in plain-text tooltips.
const unit = (ctx) => (ctx ? icon(ctx, "Flower Token") || "FLOWER" : "FLOWER");
const fl = (v, ctx) => `${v.toFixed(3)} ${unit(ctx)}`;
const signed = (v, ctx) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(3)} ${unit(ctx)}`;
const label = (name) => name.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

function cellHtml(c, r, ctx) {
  const at = `${c.x},${c.y}`;
  const best = r.best && r.best.x === c.x && r.best.y === c.y;
  if (c.item) return `<div class="v-dig-cell v-dig-dug" title="${at} · ${esc(c.item)}">${icon(ctx, c.item)}</div>`;
  const hunt = r.best && r.best.goal === "hieroglyph";
  const tip = `${at} · ${pct(c.pArtefact)} ${r.artefact}${c.pHieroglyph > 0 ? ` · ${pct(c.pHieroglyph)} Hieroglyph` : ""} · ${pct(c.pTreasure)} any treasure${c.sure ? ` · surely ${c.sure}` : ""}` +
    (c.net != null ? ` · ${signed(c.net)} after the shovel${c.pays ? "" : " — not worth it"}` : "");
  const skip = c.pays === false && c.pTreasure > 0;
  const heat = Math.min(1, r.best && r.best.goal === "artefact" ? c.pArtefact * 2.5 : hunt ? c.pHieroglyph * 2.5 : c.pTreasure);
  const style = heat > 0 ? ` style="background:rgba(232,200,90,${(0.12 + heat * 0.6).toFixed(2)})"` : "";
  const cls = `v-dig-cell${best ? " v-dig-best" : ""}${c.sure ? " v-dig-sure" : ""}${c.pTreasure === 0 ? " v-dig-empty" : ""}${skip ? " v-dig-skip" : ""}`;
  const inner = c.sure ? icon(ctx, c.sure) : hunt ? (c.pHieroglyph > 0 ? `<b>${pct(c.pHieroglyph)}</b>` : "")
    : c.pArtefact > 0 ? `<b>${pct(c.pArtefact)}</b>` : "";
  return `<div class="${cls}"${style} title="${esc(tip)}">${inner}${best ? `<span class="v-dig-pick">⛏</span>` : ""}</div>`;
}

// The pattern in its shape, as the game's Patterns tab draws it (gaps stay empty).
function shapeHtml(name, artefact, ctx) {
  const shape = DIG_FORMATIONS[name] || [];
  const w = Math.max(0, ...shape.map((c) => c.x)) + 1, h = Math.max(0, ...shape.map((c) => c.y)) + 1;
  const at = new Map(shape.map((c) => [`${c.x},${c.y}`, c.name === "Seasonal Artefact" ? artefact : c.name]));
  let cells = "";
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = at.get(`${x},${y}`);
    cells += `<span class="v-dig-sc">${n ? icon(ctx, n) : ""}</span>`;
  }
  return `<div class="v-dig-shape" style="grid-template-columns:repeat(${w},16px);grid-template-rows:repeat(${h},16px)">${cells}</div>`;
}

function patternRow(p, artefact, ctx) {
  const icons = shapeHtml(p.name, artefact, ctx);
  const state = p.found ? `<b class="v-done">found ✓</b>`
    : p.placements === 1 ? `<b>located</b> · ${p.dug} of ${p.size} dug`
    : p.placements === 0 ? `<span class="v-dim">no fitting place</span>`
    : `${p.placements} places · ${p.dug} of ${p.size} dug`;
  return `<div class="v-dig-pat${p.artefact ? " v-dig-pat-art" : ""}"><span class="v-dig-pat-ic">${icons}</span><span>${esc(label(p.name))}</span><span class="v-dig-pat-st">${state}</span></div>`;
}

// What one hole of each of today's treasures brings against one shovel.
function worthTable(r, w, digging, ctx) {
  const names = new Set();
  for (const n of digging.patterns || []) for (const c of DIG_FORMATIONS[n] || []) if (c.name !== "Seasonal Artefact") names.add(c.name);
  const rows = [...names].map((n) => ({ n, v: w.values[n] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).map(({ n, v }) => {
    const key = n === "Hieroglyph", ok = key || w.pays(n), flip = w.flips(n);
    const verdict = key ? `<b class="v-dig-yes">✓ always</b>` : ok ? `<b class="v-dig-yes">✓ dig</b>` : `<span class="v-dig-no">✗ skip</span>`;
    const note = key ? ` <span class="v-dim">for a Luxury Key</span>` : flip.length ? ` <span class="v-dim">pays with ${flip.map(esc).join(" or ")}</span>` : "";
    return `<div class="v-dig-wrow" data-item="${esc(n)}" data-pays="${ok ? 1 : 0}"><span>${icon(ctx, n)}${esc(n)}${note}</span><span>${fl(v, ctx)}</span><span>${signed(v - w.cost, ctx)}</span><span>${verdict}</span></div>`;
  });
  const art = r.artefactsTotal ? `<div class="v-dig-wrow" data-item="${esc(r.artefact)}" data-pays="1"><span>${icon(ctx, r.artefact)}${esc(r.artefact)}</span><span class="v-dim">chapter</span><span></span><span><b class="v-dig-yes">✓ always</b></span></div>` : "";
  const boost = w.mult > 1 ? ` · NPC pays ×${w.mult.toFixed(1)} (your Treasure Map / Camel)` : "";
  return `<div class="v-dig-worth"><div class="v-dig-ttl">Worth a shovel?</div><div class="v-dig-whead">One Sand Shovel = <b>${fl(w.cost, ctx)}</b>${boost}</div>${art}${rows.join("")}</div>`;
}

export const digSite = {
  type: "dig-site",
  title: "⛏️ Dig site",
  page: "digging",
  needs,
  view({ farm, prices } = {}, ctx = {}) {
    if (!farm) return { empty: "No farm data." };
    const digging = (farm.desert && farm.desert.digging) || {};
    const w = digWorth(farm, prices);
    const r = solveDig(digging, ctx.now || Date.now(), w);
    const held = Math.floor(Number((farm.inventory || {}).Hieroglyph) || 0);
    const head = `<div class="v-dig-head">${icon(ctx, r.artefact)}<b>${esc(r.artefact)}</b> — chapter artefact · ` +
      `<b>${r.artefactsFound} of ${r.artefactsTotal}</b> found today · ${r.dug} holes dug</div>` +
      (r.hieroglyphsTotal ? `<div class="v-dig-head">${icon(ctx, "Hieroglyph")}<b>Hieroglyph</b> — <b>${r.hieroglyphsFound} of ${r.hieroglyphsTotal}</b> found today · ` +
        (held >= 30 ? `you hold <b>${held}</b> — enough for a Luxury Key (30) ✓</div>` : `you hold <b>${held} of 30</b> for a Luxury Key</div>`) : "");
    if (r.stale) return { html: head + `<div class="v-dig-advice">🏜️ A new site since midnight UTC — dig the first hole and press ↺ Reload.</div>` };
    const b = r.best;
    const left = r.cells.some((c) => !c.item && c.pTreasure > 0);
    const advice = !b && r.stop && left ? `<div class="v-dig-advice">🛑 <b>Stop digging</b> — nothing left here pays for its shovel (${fl(w.cost, ctx)}).` +
          `${r.artefactsTotal ? ` All ${r.artefactsTotal} ${esc(r.artefact)} found ✓` : ""}</div>`
      : !b ? `<div class="v-dig-advice v-dim">Nothing left to find on this site.</div>`
      : b.goal === "artefact"
        ? `<div class="v-dig-advice">⛏ <b>Dig next: ${b.x},${b.y}</b> — ${pct(b.pArtefact)} ${icon(ctx, r.artefact)}${esc(r.artefact)}, ` +
          `${pct(b.pArtPattern)} part of its pattern, ${pct(b.pTreasure)} any treasure</div>`
      : b.goal === "hieroglyph"
        ? `<div class="v-dig-advice">⛏ <b>Dig next: ${b.x},${b.y}</b> — ${pct(b.pHieroglyph)} ${icon(ctx, "Hieroglyph")}Hieroglyph ` +
          `(${r.hieroglyphsTotal - r.hieroglyphsFound} left today, for a Luxury Key), ${pct(b.pTreasure)} any treasure` +
          `${r.artefactsTotal ? ` · all ${r.artefactsTotal} ${esc(r.artefact)} found ✓` : ""}</div>`
        : `<div class="v-dig-advice">⛏ <b>Dig next: ${b.x},${b.y}</b> — ${pct(b.pTreasure)} treasure${b.sure ? ` (${icon(ctx, b.sure)}${esc(b.sure)})` : ""}` +
          `${b.net != null ? `, ${signed(b.net, ctx)} after the shovel` : ""}` +
          `${r.artefactsTotal ? ` · all ${r.artefactsTotal} ${esc(r.artefact)} found ✓` : ""}</div>`;
    const cols = `<div class="v-dig-axis"></div>` + Array.from({ length: 10 }, (_, x) => `<div class="v-dig-axis">${x}</div>`).join("");
    let rows = "";
    for (let y = 0; y < 10; y++) rows += `<div class="v-dig-axis">${y}</div>` + r.cells.slice(y * 10, y * 10 + 10).map((c) => cellHtml(c, r, ctx)).join("");
    const grid = `<div class="v-dig-grid">${cols}${rows}</div>`;
    const pats = `<div class="v-dig-pats"><div class="v-dig-ttl">Today's patterns</div>${r.patterns.map((p) => patternRow(p, r.artefact, ctx)).join("")}</div>` +
      (w ? worthTable(r, w, digging, ctx) : "");
    const note = `<div class="v-dim v-dig-note">${r.exact ? `Every layout of today's ${r.patterns.length} patterns that fits your holes (${r.solutions.toLocaleString("en-US")}) counted the same.`
      : `Too many layouts to list yet — each pattern is weighed on its own until a few more holes are dug.`} ` +
      (r.rule === "sand-crab" ? `Sand means no treasure next to it, a Crab means some is next to it (up, down, left, right).`
        : `Your holes break the sand/crab hint today, so only the shapes and what you dug are used.`) +
      ` Faded icons are pieces that must be there. % = chance of ${r.best && r.best.goal === "hieroglyph" ? "a Hieroglyph" : esc(r.artefact)} in that hole.` +
      (w ? ` Crossed-out holes cost more (one shovel) than what they are expected to give at the treasure NPC — skip them unless you need the item.` : "") + `</div>`;
    return { html: head + advice + `<div class="v-dig-wrap">${grid}${pats}</div>` + note };
  },
};
