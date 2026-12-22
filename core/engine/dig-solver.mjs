// Where the treasure of today's desert dig site can still be.
//
// The game hides the day's patterns (desert.digging.patterns, shapes from DIGGING_FORMATIONS in
// src/features/game/types/desert.ts) on a 10 × 10 grid, x to the right and y down from the top, as
// BeachScene draws it. Every hole already dug says what it gave. Two hints come from the dug holes
// themselves and hold on every site we have looked at: Sand means no treasure next to it (up, down,
// left, right) and a Crab means some treasure is next to it. If today's holes contradict them, the
// solver drops them ("loose") and keeps only the shapes and what was dug.
//
// Every layout of the patterns that fits is counted the same; a cell's chance is the share of the
// layouts that put something there. When the layouts are too many to list (early in the day) the
// patterns are taken one at a time instead ("exact: false").

const A = "Seasonal Artefact";
const B = "Camel Bone";
const G = "Hieroglyph";
const f = (...cells) => cells.map(([x, y, name]) => ({ x, y, name }));

// The game's DIGGING_FORMATIONS, cell for cell.
export const DIG_FORMATIONS = {
  MONDAY_ARTEFACT_FORMATION: f([0, -1, B], [1, -1, A]),
  TUESDAY_ARTEFACT_FORMATION: f([1, 0, A], [1, 2, B]),
  WEDNESDAY_ARTEFACT_FORMATION: f([0, 0, B], [1, 0, A]),
  THURSDAY_ARTEFACT_FORMATION: f([0, 0, B], [1, -1, A]),
  FRIDAY_ARTEFACT_FORMATION: f([2, 0, B], [3, 0, A]),
  SATURDAY_ARTEFACT_FORMATION: f([1, 0, A], [1, -1, B]),
  SUNDAY_ARTEFACT_FORMATION: f([0, -2, A]),
  ARTEFACT_ONE: f([0, 0, A], [0, 1, B], [0, 2, B]),
  ARTEFACT_TWO: f([0, 0, A], [1, 0, B], [0, 2, B]),
  ARTEFACT_THREE: f([0, 0, A]),
  ARTEFACT_FOUR: f([0, 0, A], [0, 1, B], [0, 2, B], [0, 3, B]),
  ARTEFACT_FIVE: f([0, 0, A], [-1, 0, B], [-2, 0, B]),
  ARTEFACT_SIX: f([0, 0, A], [-1, 0, B], [-2, -1, B]),
  ARTEFACT_SEVEN: f([0, 0, A], [1, 1, B]),
  ARTEFACT_EIGHT: f([0, 0, A], [1, 0, B], [0, 2, B]),
  ARTEFACT_NINE: f([0, 0, A], [0, 1, B], [0, -1, B], [-1, -1, B]),
  ARTEFACT_TEN: f([0, 0, A], [0, 1, B], [-1, 0, B], [-1, 1, B]),
  ARTEFACT_ELEVEN: f([0, 0, A], [0, 1, B], [1, 1, B]),
  ARTEFACT_TWELVE: f([0, 0, A], [0, 1, B], [-1, 1, B], [1, 1, B]),
  ARTEFACT_THIRTEEN: f([0, 0, A], [2, 0, B]),
  ARTEFACT_FOURTEEN: f([0, 0, A], [0, 2, B]),
  ARTEFACT_FIFTEEN: f([0, 0, B], [1, 0, A], [2, 0, B]),
  ARTEFACT_SIXTEEN: f([0, 0, A], [1, 0, B], [1, 1, B]),
  ARTEFACT_SEVENTEEN: f([0, 0, B], [1, 0, B], [1, 1, A]),
  ARTEFACT_EIGHTEEN: f([0, 0, A], [1, 0, B], [0, 1, B], [1, 1, B]),
  ARTEFACT_NINETEEN: f([0, 0, B], [1, 0, B], [2, 0, B], [1, 1, A]),
  ARTEFACT_TWENTY: f([0, 0, B], [1, 0, B], [0, 1, A], [1, 1, B]),
  ARTEFACT_TWENTY_ONE: f([0, 0, A], [1, 0, B], [2, 0, B], [0, 1, B], [1, 1, B]),
  ARTEFACT_TWENTY_TWO: f([0, 0, B], [1, 0, B], [2, 0, B], [0, 1, B], [1, 1, A]),
  ARTEFACT_TWENTY_THREE: f([0, 0, B], [1, 0, B], [2, 0, B], [1, 1, B], [2, 1, A]),
  ARTEFACT_TWENTY_FOUR: f([0, 0, B], [1, 0, A], [2, 0, B], [0, 1, B], [2, 1, B]),
  HIEROGLYPH: f([0, 0, "Vase"], [1, 0, "Vase"], [0, 1, "Hieroglyph"]),
  OLD_BOTTLE: f([0, 0, "Old Bottle"], [1, 0, "Old Bottle"], [0, 1, "Old Bottle"], [1, 1, "Old Bottle"]),
  COCKLE: f([0, 0, "Cockle Shell"], [1, 1, "Cockle Shell"], [2, 2, "Cockle Shell"]),
  WOODEN_COMPASS: f([0, 0, "Wood"], [1, 0, "Wooden Compass"], [2, 0, "Wood"]),
  SEA_CUCUMBERS: f([0, 0, "Sea Cucumber"], [1, 0, "Sea Cucumber"], [2, 0, "Sea Cucumber"], [3, 0, "Pipi"]),
  SEAWEED: f([0, 0, "Seaweed"], [1, 0, "Seaweed"], [2, 0, "Seaweed"], [2, 1, "Starfish"]),
  CLAM_SHELLS: f([0, 0, "Clam Shell"], [1, 0, "Clam Shell"], [0, -1, "Clam Shell"], [1, -1, "Clam Shell"]),
  CORAL: f([0, 1, "Stone"], [0, 0, "Coral"], [0, -1, "Stone"]),
  PEARL: f([0, 1, "Stone"], [0, 0, "Pearl"], [0, -1, "Stone"]),
  PIRATE_BOUNTY: f([0, 0, "Pirate Bounty"]),
};

// The game's CHAPTER_ARTEFACT for the chapters the tracker has seen, by start date (chapters.ts).
const CHAPTER_ARTEFACTS = [
  ["2026-11-02", "Clover Coin"],     // Cave Dwellers
  ["2026-08-03", "Otter Pebble"],    // Ascension Age
  ["2026-05-04", "Salt Dino Egg"],   // Salt Awakening
  ["2026-02-02", "Ammonite Shell"],  // Crabs and Traps
  ["2025-11-03", "Moon Crystal"],    // Paw Prints
];
export function chapterArtefact(now) {
  const day = new Date(now).toISOString().slice(0, 10);
  const hit = CHAPTER_ARTEFACTS.find(([from]) => day >= from);
  return hit ? hit[1] : CHAPTER_ARTEFACTS[CHAPTER_ARTEFACTS.length - 1][1];
}

const W = 10, H = 10, N = W * H;
const NODE_LIMIT = 3_000_000;
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// What a dug hole gave: its treasure, else Sand, else Crab (a Crab Trap adds crabs to any hole).
function holeKind(items) {
  const keys = Object.keys(items || {});
  return keys.find((k) => k !== "Sand" && k !== "Crab") || (keys.includes("Sand") ? "Sand" : keys.includes("Crab") ? "Crab" : null);
}

function placementsOf(shape, artefact, dug, sandNear) {
  const out = [];
  for (let oy = 0; oy < H; oy++) for (let ox = 0; ox < W; ox++) {
    const cells = [];
    let ok = true;
    for (const c of shape) {
      const x = ox + c.x, y = oy + c.y;
      if (x < 0 || y < 0 || x >= W || y >= H) { ok = false; break; }
      const k = y * W + x, name = c.name === A ? artefact : c.name, got = dug[k];
      if ((got && got !== name) || (sandNear && sandNear[k])) { ok = false; break; }
      cells.push({ k, name, art: c.name === A });
    }
    if (ok) out.push(cells);
  }
  return out;
}

function solve(list, dug, crabs, treasureCells, rule) {
  const sandNear = rule ? new Uint8Array(N) : null;
  if (rule) for (let k = 0; k < N; k++) if (dug[k] === "Sand") {
    const x = k % W, y = (k / W) | 0;
    for (const [dx, dy] of NEAR) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < W && ny < H) sandNear[ny * W + nx] = 1; }
  }
  const pats = list.map((p) => ({ ...p, placements: placementsOf(DIG_FORMATIONS[p.name], p.artefact, dug, sandNear) }));
  const order = pats.map((p, i) => i).sort((a, b) => pats[a].placements.length - pats[b].placements.length || pats[a].name.localeCompare(pats[b].name));
  const used = new Uint8Array(N), chosen = new Array(pats.length).fill(-1);
  const cnt = { sol: 0, treasure: new Float64Array(N), art: new Float64Array(N), artPat: new Float64Array(N), items: Array.from({ length: N }, () => ({})), seen: pats.map(() => new Set()) };
  const needTreasure = treasureCells.length;
  let nodes = 0, aborted = false, covered = 0;
  const sizeAfter = new Array(order.length + 1).fill(0);
  for (let i = order.length - 1; i >= 0; i--) sizeAfter[i] = sizeAfter[i + 1] + DIG_FORMATIONS[pats[order[i]].name].length;

  const leaf = () => {
    if (covered !== needTreasure) return;
    if (rule) for (const k of crabs) {
      const x = k % W, y = (k / W) | 0;
      if (!NEAR.some(([dx, dy]) => { const nx = x + dx, ny = y + dy; return nx >= 0 && ny >= 0 && nx < W && ny < H && used[ny * W + nx]; })) return;
    }
    cnt.sol++;
    for (let i = 0; i < pats.length; i++) {
      const pl = pats[i].placements[chosen[i]];
      cnt.seen[i].add(chosen[i]);
      const isArt = pl.some((c) => c.art);
      for (const c of pl) {
        cnt.treasure[c.k]++;
        if (c.art) cnt.art[c.k]++;
        if (isArt) cnt.artPat[c.k]++;
        cnt.items[c.k][c.name] = (cnt.items[c.k][c.name] || 0) + 1;
      }
    }
  };
  const go = (d) => {
    if (aborted) return;
    if (++nodes > NODE_LIMIT) { aborted = true; return; }
    if (d === order.length) { leaf(); return; }
    if (needTreasure - covered > sizeAfter[d]) return;
    const i = order[d], p = pats[i];
    // the same pattern twice: count each pair of spots once
    const prev = d > 0 && pats[order[d - 1]].name === p.name ? chosen[order[d - 1]] + 1 : 0;
    for (let j = prev; j < p.placements.length; j++) {
      const pl = p.placements[j];
      if (pl.some((c) => used[c.k])) continue;
      for (const c of pl) { used[c.k] = 1; if (dug[c.k]) covered++; }
      chosen[i] = j;
      go(d + 1);
      for (const c of pl) { used[c.k] = 0; if (dug[c.k]) covered--; }
      if (aborted) return;
    }
    chosen[i] = -1;
  };
  go(0);
  return { pats, cnt, aborted };
}

// One pattern at a time: each spread evenly over its own fitting spots.
function marginal(pats) {
  const t = new Float64Array(N).fill(1), a = new Float64Array(N).fill(1), ap = new Float64Array(N).fill(1);
  const items = Array.from({ length: N }, () => ({})), share = Array.from({ length: N }, () => ({}));
  for (const p of pats) {
    const n = p.placements.length;
    if (!n) continue;
    const pt = new Float64Array(N), pa = new Float64Array(N);
    const isArt = p.placements[0].some((c) => c.art);
    for (const pl of p.placements) for (const c of pl) {
      pt[c.k] += 1 / n;
      if (c.art) pa[c.k] += 1 / n;
      share[c.k][c.name] = (share[c.k][c.name] || 0) + 1 / n;
    }
    // a cell this pattern covers in every spot it can take is surely its piece
    if (n === 1) for (const c of p.placements[0]) items[c.k][c.name] = 1;
    for (let k = 0; k < N; k++) { t[k] *= 1 - pt[k]; a[k] *= 1 - pa[k]; if (isArt) ap[k] *= 1 - pt[k]; }
  }
  return { t: t.map((v) => 1 - v), a: a.map((v) => 1 - v), ap: ap.map((v) => 1 - v), items, share };
}

// worth (optional, core/engine/digging.mjs digWorth): values each open hole — what it is expected
// to give in FLOWER (its pieces by chance, else Sand) less one shovel — and points the advice, once
// the artefacts are found, at the Hieroglyphs left (keys), then at the hole that pays most; if none
// pays, the advice is to stop.
export function solveDig(digging = {}, now = Date.now(), worth = null) {
  const artefact = chapterArtefact(now);
  const grid = Array.isArray(digging.grid) ? digging.grid : [];
  const dug = new Array(N).fill(null);
  for (const h of grid) if (h && h.x >= 0 && h.y >= 0 && h.x < W && h.y < H) dug[h.y * W + h.x] = holeKind(h.items);
  const lastDug = Math.max(0, ...grid.map((h) => +h.dugAt || 0));
  const stale = grid.length > 0 && new Date(lastDug).toISOString().slice(0, 10) !== new Date(now).toISOString().slice(0, 10);
  const list = (Array.isArray(digging.patterns) ? digging.patterns : []).filter((n) => DIG_FORMATIONS[n]).map((name) => ({ name, artefact }));
  const artefactsTotal = list.filter((p) => DIG_FORMATIONS[p.name].some((c) => c.name === A)).length;
  const artefactsFound = dug.filter((d) => d === artefact).length;
  // Hieroglyphs buy the keys (Luxury Key = 100 Sand + 30 Hieroglyph), so they are hunted next.
  const hieroglyphsTotal = list.reduce((n, p) => n + DIG_FORMATIONS[p.name].filter((c) => c.name === G).length, 0);
  const hieroglyphsFound = dug.filter((d) => d === G).length;
  const base = { artefact, artefactsTotal, artefactsFound, hieroglyphsTotal, hieroglyphsFound, dug: grid.length, stale };

  const cellAt = (k) => ({ x: k % W, y: (k / W) | 0, item: dug[k] });
  if (stale) return { ...base, cells: Array.from({ length: N }, (_, k) => ({ ...cellAt(k), pTreasure: 0, pArtefact: 0, pArtPattern: 0, pHieroglyph: 0, sure: null })),
    patterns: [], exact: true, rule: "sand-crab", best: null };

  const crabs = [], treasureCells = [];
  dug.forEach((d, k) => { if (d === "Crab") crabs.push(k); else if (d && d !== "Sand") treasureCells.push(k); });

  let rule = "sand-crab";
  let run = solve(list, dug, crabs, treasureCells, true);
  if (!run.aborted && run.cnt.sol === 0) { rule = "loose"; run = solve(list, dug, crabs, treasureCells, false); }
  const exact = !run.aborted && run.cnt.sol > 0;
  let pT, pA, pAP, items, share;
  if (exact) {
    const s = run.cnt.sol;
    pT = Array.from(run.cnt.treasure, (v) => v / s); pA = Array.from(run.cnt.art, (v) => v / s); pAP = Array.from(run.cnt.artPat, (v) => v / s);
    items = run.cnt.items.map((m) => Object.fromEntries(Object.entries(m).map(([n, v]) => [n, v / s])));
    share = items;
  } else {
    const m = marginal(run.pats);
    pT = Array.from(m.t); pA = Array.from(m.a); pAP = Array.from(m.ap); items = m.items; share = m.share;
  }
  const wantArt = artefactsFound < artefactsTotal && pA.some((p, k) => !dug[k] && p > 0);
  const pG = (k) => Math.min(1, share[k][G] || 0);
  const wantG = !wantArt && hieroglyphsFound < hieroglyphsTotal && dug.some((d, k) => !d && pG(k) > 0);
  const value = (k) => {
    if (!worth) return {};
    const v = worth.values;
    let ev = (1 - Math.min(1, pT[k])) * (v.Sand || 0);
    for (const [n, p] of Object.entries(share[k])) if (n !== artefact) ev += p * (v[n] || 0);
    const net = ev - worth.cost;
    return { ev, net, pays: (wantArt && pA[k] > 0) || pG(k) > 0 || net > 0 };
  };

  const cells = Array.from({ length: N }, (_, k) => {
    const c = cellAt(k);
    if (c.item) return { ...c, pTreasure: 0, pArtefact: 0, pArtPattern: 0, pHieroglyph: 0, sure: null };
    const sure = Object.entries(items[k]).find(([, v]) => v > 1 - 1e-9);
    return { ...c, pTreasure: pT[k], pArtefact: pA[k], pArtPattern: pAP[k], pHieroglyph: pG(k), sure: sure ? sure[0] : null, ...value(k) };
  });

  const patterns = run.pats.map((p, i) => {
    const shape = DIG_FORMATIONS[p.name];
    const spots = exact ? run.cnt.seen[i].size : p.placements.length;
    const dugHere = spots === 1 ? p.placements[exact ? [...run.cnt.seen[i]][0] : 0].filter((c) => dug[c.k]).length
      : Math.max(0, ...p.placements.map((pl) => pl.filter((c) => dug[c.k]).length));
    return { name: p.name, size: shape.length, placements: spots, dug: dugHere, found: spots === 1 && dugHere === shape.length,
      items: [...new Set(shape.map((c) => (c.name === A ? artefact : c.name)))], artefact: shape.some((c) => c.name === A) };
  });

  const open = cells.filter((c) => !c.item);
  let best = null;
  for (const c of open) {
    const key = wantArt ? [c.pArtefact, c.pArtPattern, c.pTreasure] : wantG ? [c.pHieroglyph, c.pTreasure, 0] : worth ? [c.net > 0 ? c.net : 0, 0, 0] : [c.pTreasure, 0, 0];
    if (key[0] <= 0) continue;
    if (!best || key[0] > best.key[0] + 1e-12 || (Math.abs(key[0] - best.key[0]) <= 1e-12 && (key[1] > best.key[1] + 1e-12 || (Math.abs(key[1] - best.key[1]) <= 1e-12 && key[2] > best.key[2] + 1e-12)))) best = { ...c, key };
  }
  if (best) { delete best.key; best.goal = wantArt ? "artefact" : wantG ? "hieroglyph" : "treasure"; }
  return { ...base, cells, patterns, exact, rule, solutions: exact ? run.cnt.sol : null, best, stop: !!worth && !best };
}
