// DIGGING: today's desert dig site as the game draws it (10 × 10, y down from the top) — what every
// hole gave, with the game's icons, and where the chapter artefact and the rest can still be.
// The reasoning is core/engine/dig-solver.mjs; this only lays it out.
import { solveDig } from "../core/engine/dig-solver.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const icon = (ctx, n) => (typeof ctx.icon === "function" ? ctx.icon(n) : "");
const pct = (p) => `${Math.round(p * 100)}%`;
const needs = (farmId) => ({ farm: { res: "farm", farm: farmId } });
const label = (name) => name.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

function cellHtml(c, r, ctx) {
  const at = `${c.x},${c.y}`;
  const best = r.best && r.best.x === c.x && r.best.y === c.y;
  if (c.item) return `<div class="v-dig-cell v-dig-dug" title="${at} · ${esc(c.item)}">${icon(ctx, c.item)}</div>`;
  const tip = `${at} · ${pct(c.pArtefact)} ${r.artefact} · ${pct(c.pTreasure)} any treasure${c.sure ? ` · surely ${c.sure}` : ""}`;
  const heat = Math.min(1, r.best && r.best.goal === "artefact" ? c.pArtefact * 2.5 : c.pTreasure);
  const style = heat > 0 ? ` style="background:rgba(232,200,90,${(0.12 + heat * 0.6).toFixed(2)})"` : "";
  const cls = `v-dig-cell${best ? " v-dig-best" : ""}${c.sure ? " v-dig-sure" : ""}${c.pTreasure === 0 ? " v-dig-empty" : ""}`;
  const inner = c.sure ? icon(ctx, c.sure) : c.pArtefact > 0 ? `<b>${pct(c.pArtefact)}</b>` : "";
  return `<div class="${cls}"${style} title="${esc(tip)}">${inner}${best ? `<span class="v-dig-pick">⛏</span>` : ""}</div>`;
}

function patternRow(p, ctx) {
  const icons = p.items.map((n) => icon(ctx, n)).join("");
  const state = p.found ? `<b class="v-done">found ✓</b>`
    : p.placements === 1 ? `<b>located</b> · ${p.dug} of ${p.size} dug`
    : p.placements === 0 ? `<span class="v-dim">no fitting place</span>`
    : `${p.placements} places · ${p.dug} of ${p.size} dug`;
  return `<div class="v-dig-pat${p.artefact ? " v-dig-pat-art" : ""}"><span class="v-dig-pat-ic">${icons}</span><span>${esc(label(p.name))}</span><span class="v-dig-pat-st">${state}</span></div>`;
}

export const digSite = {
  type: "dig-site",
  title: "⛏️ Dig site",
  page: "digging",
  needs,
  view({ farm } = {}, ctx = {}) {
    if (!farm) return { empty: "No farm data." };
    const digging = (farm.desert && farm.desert.digging) || {};
    const r = solveDig(digging, ctx.now || Date.now());
    const head = `<div class="v-dig-head">${icon(ctx, r.artefact)}<b>${esc(r.artefact)}</b> — chapter artefact · ` +
      `<b>${r.artefactsFound} of ${r.artefactsTotal}</b> found today · ${r.dug} holes dug</div>`;
    if (r.stale) return { html: head + `<div class="v-dig-advice">🏜️ A new site since midnight UTC — dig the first hole and press ↺ Reload.</div>` };
    const b = r.best;
    const advice = !b ? `<div class="v-dig-advice v-dim">Nothing left to find on this site.</div>`
      : b.goal === "artefact"
        ? `<div class="v-dig-advice">⛏ <b>Dig next: ${b.x},${b.y}</b> — ${pct(b.pArtefact)} ${icon(ctx, r.artefact)}${esc(r.artefact)}, ` +
          `${pct(b.pArtPattern)} part of its pattern, ${pct(b.pTreasure)} any treasure</div>`
        : `<div class="v-dig-advice">⛏ <b>Dig next: ${b.x},${b.y}</b> — ${pct(b.pTreasure)} treasure${b.sure ? ` (${icon(ctx, b.sure)}${esc(b.sure)})` : ""}` +
          `${r.artefactsTotal ? ` · all ${r.artefactsTotal} ${esc(r.artefact)} found ✓` : ""}</div>`;
    const cols = `<div class="v-dig-axis"></div>` + Array.from({ length: 10 }, (_, x) => `<div class="v-dig-axis">${x}</div>`).join("");
    let rows = "";
    for (let y = 0; y < 10; y++) rows += `<div class="v-dig-axis">${y}</div>` + r.cells.slice(y * 10, y * 10 + 10).map((c) => cellHtml(c, r, ctx)).join("");
    const grid = `<div class="v-dig-grid">${cols}${rows}</div>`;
    const pats = `<div class="v-dig-pats">${r.patterns.map((p) => patternRow(p, ctx)).join("")}</div>`;
    const note = `<div class="v-dim v-dig-note">${r.exact ? `Every layout of today's ${r.patterns.length} patterns that fits your holes (${r.solutions.toLocaleString("en-US")}) counted the same.`
      : `Too many layouts to list yet — each pattern is weighed on its own until a few more holes are dug.`} ` +
      (r.rule === "sand-crab" ? `Sand means no treasure next to it, a Crab means some is next to it (up, down, left, right).`
        : `Your holes break the sand/crab hint today, so only the shapes and what you dug are used.`) +
      ` Faded icons are pieces that must be there. % = chance of ${esc(r.artefact)} in that hole.</div>`;
    return { html: head + advice + `<div class="v-dig-wrap">${grid}${pats}</div>` + note };
  },
};
