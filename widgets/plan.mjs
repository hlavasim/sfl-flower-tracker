// The PLAN page (section=plan): the money (what to buy next, what to take out, when the investment is
// back), a card per resource, one table of everything owned and buyable with a red line at 5 years,
// and the skills. ROADMAP and POWER in one place; the numbers are theirs.
import { projectPlan } from "../core/engine/money-plan.mjs";
import { POWER_CATEGORIES } from "../core/engine/power-helpers.mjs";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const YEAR = 365;

// % of the income taken out every day (the rest buys the next item); the page's slider writes it
export function planShare(ls = globalThis.localStorage) {
  let v = null;
  try { v = ls ? ls.getItem("sfl_plan_share") : null; } catch { v = null; }
  const n = v == null || v === "" ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 50;
}
// FLOWER a day for leveling, set by the second slider; null = not set: what the farm eats now
export function planLeveling(ls = globalThis.localStorage) {
  let v = null;
  try { v = ls ? ls.getItem("sfl_plan_leveling") : null; } catch { v = null; }
  const n = v == null || v === "" ? NaN : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
export const planQuery = (farmId) => { const leveling = planLeveling(); return { res: "plan", farm: farmId, share: planShare(), ...(leveling == null ? {} : { leveling }) }; };
// The leveling slider runs 0–100 over 0–max with fine steps near 0, where a small farm's budget is.
export const levelingAt = (pos, max) => { const v = max * (pos / 100) ** 2; return v < 10 ? Math.round(v * 10) / 10 : Math.round(v); };
export const levelingPos = (v, max) => (max > 0 ? Math.round(Math.sqrt(Math.min(1, v / max)) * 100) : 0);
const needs = (farmId) => ({ plan: planQuery(farmId) });

export const fmtF = (v) => { const a = Math.abs(v); return (v < 0 ? "−" : "") + (a >= 100 ? Math.round(a).toLocaleString("en-US") : a >= 10 ? a.toFixed(1) : a.toFixed(2)); };
export const fmtPay = (days) => (days == null || !isFinite(days) ? "never" : days < 60 ? `${Math.max(1, Math.round(days))} days` : days < 2 * YEAR ? `${Math.round(days / 30.4)} months` : `${(days / YEAR).toFixed(1)} years`);
const signed = (v) => (v >= 0 ? "+" : "−") + fmtF(Math.abs(v));
// an amount of FLOWER with the game's token in front
const amt = (ctx, v) => icon(ctx, "Flower Token") + fmtF(v);
const gain = (ctx, v) => icon(ctx, "Flower Token") + signed(v);
const when = (day) => (day < 1 ? "now" : `in ${fmtPay(day)}`);
const dateOf = (day, now) => new Date(now + day * 864e5).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
// green up to 2 years, yellow up to 3, orange up to the line, red beyond it
export const payTone = (days, redYears = 5) => (days == null || days > redYears * YEAR ? "bad" : days <= 2 * YEAR ? "ok" : days <= 3 * YEAR ? "mid" : "slow");

const CAT_ITEM = { crops: "Sunflower", fruits: "Apple", greenhouse: "Grape", chickens: "Chicken", cows: "Cow", sheep: "Sheep", flowers: "Red Pansy", stone: "Stone",
  iron: "Iron", gold: "Gold", crimstone: "Crimstone", obsidian: "Obsidian", oil: "Oil", trees: "Wood", fishing: "Anchovy", bees: "Honey", salt: "Salt", aging: "Fish Stick",
  mushrooms: "Wild Mushroom", pets: "Barkley", petcare: "Paw Aura", compost: "Sprout Mix", pigs: "Pig", cave: "Mud", digging: "Sand Shovel", reels: "Rod", xp: "Pumpkin Soup",
  machine: "Crop Machine", cropMachine: "Crop Machine", animalx: "Cow", cooking: "Pumpkin Soup" };
const LABEL = { cropMachine: "Crop machine", machine: "Machine boosts", mushrooms: "Mushrooms", buds: "Buds" };
export const catLabel = (id) => LABEL[id] || (((POWER_CATEGORIES[id] || {}).label || id).toLowerCase().replace(/^./, (c) => c.toUpperCase()));
const nodeItem = (name) => { const m = /^(?:Buy|Merge) (.+?)(?: node| →.*)$/.exec(name); return m ? ({ Stone: "Stone Rock", Iron: "Iron Rock", Gold: "Gold Rock", Crimstone: "Crimstone Rock" }[m[1]] || m[1]) : null; };
// the feed's leftovers row, and float noise in its boost texts
const nameOf = (r) => (r.name === "Game boosts (API-missing)" ? "Other boosts of the game" : r.name);
const clean = (s) => String(s || "").replace(/\d+\.\d{4,}/g, (x) => String(+(+x).toFixed(3)));
const icon = (ctx, n) => (typeof ctx.icon === "function" ? ctx.icon(n) : "");
const catIcon = (ctx, id) => (CAT_ITEM[id] ? icon(ctx, CAT_ITEM[id]) : `<span class="v-plan-emo">${(POWER_CATEGORIES[id] || {}).emoji || "✨"}</span>`);
export const itemIcon = (ctx, r) => (r.type === "Ascension" ? `<span class="v-plan-emo">🏝️</span>` : icon(ctx, nodeItem(r.name) || r.name));
const pay = (days, red) => `<span class="v-plan-pay v-plan-${payTone(days, red)}">${fmtPay(days)}</span>`;

// The same purchase several times (10 iron nodes, each dearer) is one row: the next one's figures,
// how many more follow and how slow the last of them is.
export function groupRows(rows) {
  const by = new Map();
  for (const r of rows) {
    const g = by.get(r.name);
    if (!g) by.set(r.name, { ...r, times: 1, lastPay: r.payback });
    else { g.times++; g.lastPay = Math.max(g.lastPay ?? 0, r.payback ?? 0); }
  }
  return [...by.values()];
}

// loads the plan again; it takes seconds, so the button says that it was heard
const RETRY = `<button type="button" class="w-link" onclick="this.disabled=true;this.textContent='trying again…';_wRefresh()">try again</button>`;

// income not scaled to what the farm really harvests: say so ("" when it is measured)
export const unmeasured = (d, again = "") => (d.inputsFailed ? `<div class="v-plan-note v-plan-r">⚠️ The farm's history could not be loaded, so the income is too high: it counts every harvest as done on time. ${again}</div>`
  : d.effUnmeasured ? `<div class="v-plan-note">⚠️ No recorded harvests of this farm yet, so the income counts every harvest as done on time. The real one is lower.</div>` : "");

// ── 💰 the money ──
export const planMoney = {
  type: "plan-money", title: "💰 Money", page: "plan", needs, levelingAt,
  // ctx: { icon, btc() → { btc, flower } | { loading } | { error } | null, now?,
  //        share: the % the slider is set to, leveling: FLOWER a day the other one is set to (null = automatic), failed: why its plan could not be worked out }
  view({ plan: d } = {}, ctx = {}) {
    if (!d) return ctx.failed ? { html: `<div class="v-plan-note v-plan-r">The plan could not be worked out: ${esc(ctx.failed)}. ${RETRY}</div>` } : { empty: "Working out the plan…" };
    const now = ctx.now || Date.now(), p = projectPlan({ startIncome: d.income, share: d.share, steps: d.plan });
    // the slider's share; the plan on screen is still the last one's until the server has worked out the new one
    const pct = ctx.share ?? Math.round(d.share * 100), L = d.leveling, set = ctx.leveling === undefined ? (L && !L.auto ? L.budget : null) : ctx.leveling;
    const lvl = !L ? 0 : set ?? L.now, wait = pct !== Math.round(d.share * 100) || (!!L && (set == null ? !L.auto : set !== L.budget)), dim = wait ? " v-plan-wait" : "";
    const earned = d.earned ?? d.income, net = Math.max(0, earned - lvl), out = net * pct / 100, max = L ? Math.max(0.1, Math.min(L.max, earned)) : 0;
    const forNow = `${pct} %${L ? ` and ${fmtF(lvl)} FLOWER for leveling` : ""}`, was = `${Math.round(d.share * 100)} %${L ? ` and ${fmtF(L.budget)} FLOWER` : ""}`;
    const buyNow = d.plan.filter((r) => r.atDay < 1), later = d.plan.filter((r) => r.atDay >= 1).slice(0, buyNow.length ? 4 : 6);
    const step = (r) => `<div class="v-plan-step"><span class="v-plan-ic">${itemIcon(ctx, r)}</span><div><b>${esc(r.name)}</b><small>${esc(r.boost)}</small></div>` +
      `<span class="v-plan-num">${amt(ctx, r.price)}</span><span class="v-plan-num v-plan-g">${gain(ctx, r.gain)}/day</span>${pay(r.payback, d.redYears)}<span class="v-dim">${when(r.atDay)}</span></div>`;
    const b = typeof ctx.btc === "function" ? ctx.btc() : null;
    let btc = "";
    if (b && b.flower != null) {
      const day = b.flower > 0 ? p.dayOf(b.flower) : 0, soon = b.flower > 0 ? p.dayOf(b.flower, true) : 0;
      // the reinvested share finds little to buy: say when it would be back with that money taken out too
      const two = soon != null && soon > 0 && (day == null || day - soon > 30), date = `<b>${day === 0 ? "done" : day == null ? "never" : dateOf(day, now)}</b>`;
      btc = `<div class="v-kpi${two ? " v-plan-btc" : ""}${dim}">${two ? `<div class="v-plan-pair"><div>${date}<span>from what you take out</span></div><div><b>${dateOf(soon, now)}</b><span>with the left-over money too</span></div></div>` : date}<span>${b.flower > 0 ? `BTC investment back (₿ ${b.btc.toFixed(3)} = ${amt(ctx, b.flower)} FLOWER left)` : "BTC investment is back"}</span></div>`;
    } else if (b) btc = `<div class="v-kpi"><b>…</b><span>BTC investment back: ${esc(b.error || b.loading || "")}</span></div>`;
    // narrow table: the token once per column, in the heading
    const T = icon(ctx, "Flower Token"), short = (v) => (Math.abs(v) >= 1e6 ? `${fmtF(v / 1e6)}M` : fmtF(v)), YS = [1, 2, 5, 10], over = YS.some((y) => p.spareBy(y * YEAR) > 0.5);
    const years = YS.map((y) => { const t = p.takenBy(y * YEAR), sp = p.spareBy(y * YEAR), flat = d.income * y * YEAR;
      return `<tr><td>${y} year${y > 1 ? "s" : ""}</td><td>${fmtF(p.rateAt(y * YEAR))}</td><td><b>${short(t)}</b></td>${over ? `<td>${sp > 0.5 ? short(sp) : "–"}</td>` : ""}<td class="${t + sp >= flat ? "v-plan-g" : "v-plan-r"}">${t + sp >= flat ? "+" : "−"}${short(Math.abs(t + sp - flat))}</td></tr>`; }).join("");
    return { html: unmeasured(d, RETRY) + `<div class="v-kpis">` +
        `<div class="v-kpi"><b>${amt(ctx, earned)}</b><span>FLOWER a day now${L ? `, ${amt(ctx, lvl)} of it for leveling` : ""}</span></div>` +
        `<div class="v-kpi"><b>${amt(ctx, out)}</b><span>a day to take out (${amt(ctx, out * 7)} a week)</span></div>` +
        `<div class="v-kpi${dim}"><b>${amt(ctx, p.rateAt(2 * YEAR))}</b><span>a day in 2 years, with the plan's purchases</span></div>${btc}</div>` +
      `<label class="v-plan-share">Take out <b>${pct} %</b><input type="range" min="0" max="100" step="5" value="${pct}" ` +
        `oninput="this.previousElementSibling.textContent=this.value+' %'" onchange="_planSetShare(this.value)"> reinvest the rest</label>` +
      (!L ? "" : `<label class="v-plan-share">For leveling ${icon(ctx, "Flower Token")}<b>${fmtF(lvl)}</b><input type="range" min="0" max="100" step="1" value="${levelingPos(lvl, max)}" ` +
        `oninput="this.previousElementSibling.textContent=_planLevelingAt(this.value,${max})" onchange="_planSetLeveling(_planLevelingAt(this.value,${max}))"> FLOWER a day, before the split` +
        (set == null ? ` <span class="v-dim">· what you eat now</span>` : ` <button type="button" class="w-link" onclick="_planSetLeveling('')">back to what you eat now (${amt(ctx, L.now)})</button>`) + `</label>`) +
      (!wait ? "" : ctx.failed ? `<div class="v-plan-note v-plan-r">Could not work out the plan for ${forNow}: ${esc(ctx.failed)}. The numbers below are for ${was}. ${RETRY}</div>`
        : `<div class="v-plan-note">⏳ Working out the plan for ${forNow}… up to 20 seconds. The dimmed numbers are still for ${was}.</div>`) +
      `<div class="v-plan-two${dim}"><div><h4>${buyNow.length ? `Buy now <span class="v-dim">· you hold ${amt(ctx, d.balance)} FLOWER</span>` : "Buy next"}</h4>${buyNow.map(step).join("")}` +
        (buyNow.length && later.length ? `<h4>Then</h4>` : "") + later.map(step).join("") + `</div>` +
      `<div><h4>What comes out</h4><table class="w-table v-plan-years"><thead><tr><th>after</th><th>${T}/day</th><th>${T}taken out</th>${over ? `<th>${T}left over</th>` : ""}<th>${T}vs no buys</th></tr></thead><tbody>${years}</tbody></table>` +
        `<div class="v-dim">At today's prices, selling costs included. ${over ? `"Left over" = kept for buying, but nothing worth it is left to buy or it waits for Obsidian; you can take it out as well. ` : ""}"No buys" = taking out all of today's income${L ? " left after leveling" : ""}.</div></div></div>` };
  },
};

// ── 🌾 a card per resource ──
export const planCards = {
  type: "plan-cards", title: "🌾 Resources", page: "plan", needs,
  // ctx: { icon, cat: the picked resource or "", allCards: every card on a phone too }
  view({ plan: d } = {}, ctx = {}) {
    if (!d) return { empty: "Working out the plan…" };
    const main = d.cards.filter((c) => c.perDay != null).sort((a, b) => b.perDay - a.perDay);
    const side = d.cards.filter((c) => c.perDay == null && (c.boosts || c.next || c.inNodes)).sort((a, b) => b.boosts - a.boosts);
    const max = Math.max(1, ...main.map((c) => Math.abs(c.perDay)));
    const next = (c) => (!c.next ? `<div class="v-plan-next v-dim">nothing left to buy</div>`
      : `<div class="v-plan-next"><span class="v-plan-ic">${itemIcon(ctx, c.next)}</span><div><b>${esc(c.next.name)}</b><small>${amt(ctx, c.next.price)} · ${gain(ctx, c.next.gain)}/day</small></div>${pay(c.next.payback, d.redYears)}</div>`);
    // a phone shows the first ones only (the page's CSS hides v-plan-extra there), and always the picked one
    const FIRST = 8, extra = new Set(ctx.allCards ? [] : [...main, ...side].slice(FIRST).map((c) => c.id).filter((id) => id !== ctx.cat));
    const card = (c) => `<button type="button" class="v-plan-card${ctx.cat === c.id ? " on" : ""}${extra.has(c.id) ? " v-plan-extra" : ""}" onclick="_planPick('${esc(c.id)}')">` +
      `<div class="v-plan-top"><span class="v-plan-big">${catIcon(ctx, c.id)}</span><div><b>${esc(catLabel(c.id))}</b><small>${c.nodes ? `${c.nodes}×` : ""}${c.nodes && c.total ? " · " : ""}${c.total ? `${c.owned}/${c.total} boosts` : ""}</small></div>` +
        (c.perDay != null ? `<div class="v-plan-day${c.perDay < 0 ? " v-plan-r" : ""}"><b>${amt(ctx, c.perDay)}</b><small>${c.perDay < 0 ? "cost a day" : "a day"}</small></div>` : c.boosts ? `<div class="v-plan-day"><b>${gain(ctx, c.boosts)}</b><small>boosts a day</small></div>` : "") + `</div>` +
      (c.perDay != null ? `<div class="v-bar"><i class="${c.perDay < 0 ? "v-bad" : "v-ok"}" style="width:${Math.round(Math.abs(c.perDay) / max * 100)}%"></i></div>` : "") +
      (c.inNodes ? `<div class="v-dim">costs ${amt(ctx, c.inNodes)} a day, counted in the node prices</div>` : "") + next(c) + `</button>`;
    return { html: `<div class="v-plan-cards">${main.map(card).join("")}</div>` + (side.length ? `<h4${side.every((c) => extra.has(c.id)) ? ` class="v-plan-extra"` : ""}>Other activities</h4><div class="v-plan-cards">${side.map(card).join("")}</div>` : "") +
      (extra.size ? `<button type="button" class="dash-toggle-btn v-plan-more" onclick="_planAllCards()">show ${extra.size} more</button>` : "") };
  },
};

// ── 📋 one table: what I have and what I could have ──
export const planTable = {
  type: "plan-table", title: "📋 What I have and what I could buy", page: "plan", needs,
  // ctx: { icon, cat: a category id or "", show: "buy" | "have", all: every row }
  view({ plan: d } = {}, ctx = {}) {
    if (!d) return { empty: "Working out the plan…" };
    const cat = ctx.cat || "", mine = (r) => !cat || r.cats.includes(cat), have = cat || ctx.show === "have", buy = cat || ctx.show !== "have";
    const byPay = (a, b) => (a.payback ?? Infinity) - (b.payback ?? Infinity);
    // an item the plan has no money for (all income taken out) still belongs by its payback, not under the line
    const quick = (r) => r.payback != null && r.payback <= d.redYears * YEAR, inPlan = new Set(d.plan.map((r) => r.name));
    const up = groupRows([...d.plan, ...d.below.filter((r) => quick(r) && !inPlan.has(r.name))].filter(mine)).sort(byPay), upNames = new Set(up.map((r) => r.name));
    const down = groupRows(d.below.filter((r) => mine(r) && !quick(r))).filter((r) => !upNames.has(r.name)).sort(byPay);
    const got = (r) => (cat ? r.by[cat] || 0 : r.gain);   // on a resource: what the item adds there
    const own = d.owned.filter(mine).sort((a, b) => got(b) - got(a)), idle = d.idle.filter(mine), all = cat || ctx.all;
    const cut = (list, n) => (all ? list : list.slice(0, n));
    const name = (r, sub) => `<td><div class="v-name"><span class="v-plan-ic">${itemIcon(ctx, r)}</span><div><b>${esc(nameOf(r))}</b>${r.times > 1 ? ` <span class="v-dim">×${r.times}</span>` : ""}<small title="${esc(clean(sub))}">${esc(clean(sub))}</small></div></div></td>`;
    const buyRow = (cls) => (r) => `<tr class="${cls}">${name(r, r.boost)}<td>${amt(ctx, r.price)}${r.times > 1 ? `<small>the next one</small>` : ""}</td><td class="v-plan-g">${gain(ctx, r.gain)}</td>` +
      `<td>${pay(r.payback, d.redYears)}${r.times > 1 && r.lastPay > r.payback * 1.05 ? `<small>the last: ${fmtPay(r.lastPay)}</small>` : ""}</td><td class="v-plan-when">${r.atDay != null ? when(r.atDay) : quick(r) ? `<span class="v-dim">no money left for it</span>` : ""}</td></tr>`;
    const head = (t, n, cls = "") => `<tr class="v-plan-sec ${cls}"><td colspan="5">${t}${n != null ? ` <span class="v-dim">${n}</span>` : ""}</td></tr>`;
    let h = "";
    const more = (n, what) => (n > 0 ? `<tr><td colspan="5"><button type="button" class="dash-toggle-btn" onclick="_planAll()">show ${n} more ${what}</button></td></tr>` : "");
    if (have) {
      const list = cut(own, 40);
      h += head("✓ What I have", own.length) + list.map((r) => `<tr class="v-plan-have">${name(r, r.boost)}<td class="v-dim">${r.price ? amt(ctx, r.price) : "–"}</td><td>${got(r) ? gain(ctx, got(r)) : `<span class="v-dim">0</span>`}</td>` +
        `<td colspan="2" class="v-dim">${got(r) ? "owned" : esc(r.reason || "adds nothing to what you farm now")}</td></tr>`).join("") + more(own.length - list.length, "you have");
    }
    if (buy) {
      const a = cut(up, 25), b = cut(down, 12);
      h += head("Worth buying", up.length) + (a.length ? a.map(buyRow("")).join("") : `<tr><td colspan="5" class="v-dim">Nothing here pays back within ${d.redYears} years.</td></tr>`) + more(up.length - a.length, `that pay back within ${d.redYears} years`);
      if (b.length) h += `<tr class="v-plan-line"><td colspan="5"><span>${d.redYears} years — below this line only for fun</span></td></tr>` + b.map(buyRow("v-plan-below")).join("") + more(down.length - b.length, "below the line");
      if (cat && idle.length) h += head("Only if you farm something else", idle.length) + idle.map((r) => `<tr class="v-plan-below">${name(r, r.boost)}<td>${amt(ctx, r.price)}</td><td>${gain(ctx, r.gain)}</td><td colspan="2" class="v-dim">${esc(r.reason)}</td></tr>`).join("");
    }
    const chip = (on, call, label) => `<button type="button" class="dash-toggle-btn${on ? " on" : ""}" onclick="${call}">${label}</button>`;
    const bar = cat ? `<span class="v-plan-sel">${catIcon(ctx, cat)}<b>${esc(catLabel(cat))}</b></span>${chip(false, "_planPick('')", "✕ show everything")}`
      : chip(ctx.show !== "have", "_planShow('buy')", "What to buy") + chip(ctx.show === "have", "_planShow('have')", "What I have") + `<span class="v-dim">or click a resource above</span>`;
    return { html: `<div class="v-plan-chips">${bar}</div><div class="v-plan-scroll"><table class="w-table v-plan-table v-plan-2l v-plan-buys"><thead><tr><th>item</th><th>price</th><th>FLOWER/day</th><th>pays back in</th><th class="v-plan-when">when</th></tr></thead><tbody>${h}</tbody></table></div>` };
  },
};

// ── ⭐ skills: what a point adds ──
// The points a tier needs spent on the tree's tier 1 + 2 skills (the game's choseSkill.ts): tier 2 half of
// the tier 1 skills, tier 3 one more than all of them. → how many are missing for this skill
export function tierMissing(rows, r) {
  if (!(r.tier > 1)) return 0;
  const tree = rows.filter((x) => x.tree === r.tree), one = tree.filter((x) => x.tier === 1).map((x) => x.points).sort((a, b) => a - b);
  const sum = (l) => l.reduce((t, x) => t + x, 0), used = sum(tree.filter((x) => x.has && x.tier !== 3).map((x) => x.points));
  return Math.max(0, (r.tier === 2 ? sum(one.slice(0, Math.ceil(one.length / 2))) : sum(one) + 1) - used);
}
// A skill to take and the next level of one already taken compete for the same points.
export function skillPicks(sk) {
  const take = [], drop = [], zero = [];
  for (const r of sk.rows || []) {
    if (r.has && r.net < -1e-6) drop.push({ name: r.name, what: r.boost, tree: r.tree, tier: r.tier, points: r.points, net: r.net });
    if (!r.has && r.net > 1e-6) take.push({ name: r.name, what: r.boost, tree: r.tree, tier: r.tier, points: r.points, net: r.net, per: r.net / r.points, locked: tierMissing(sk.rows, r) });
    if (Math.abs(r.net) <= 1e-6) zero.push(r);
  }
  const ranks = Array.isArray(sk.ranks) ? sk.ranks : Object.entries(sk.ranks || {});
  for (const [name, k] of ranks) {
    const next = k.has && (k.rows || []).find((x) => x.lvl === k.nextLevel);
    if (next && next.delta > 1e-6) take.push({ name, level: next.lvl, what: next.text, tree: k.skillTree, tier: k.tier, points: next.points, shards: next.shards, net: next.delta, per: next.delta / next.points });
  }
  take.sort((a, b) => b.per - a.per); drop.sort((a, b) => a.net - b.net);
  return { take, drop, zero };
}
export const planSkills = {
  type: "plan-skills", title: "⭐ Skills", page: "plan", needs,
  // ctx: { icon, cat: the resource picked above or "", allSkills: every row }
  view({ plan: d } = {}, ctx = {}) {
    if (!d) return { empty: "Working out the plan…" };
    // a picked resource filters after the picks: a tier opens by all the points in its tree
    const cat = ctx.cat || "", catsOf = new Map((d.skills.rows || []).map((r) => [r.name, r.cats || []])), mine = (r) => !cat || (catsOf.get(r.name) || []).includes(cat);
    const picks = skillPicks(d.skills), take = picks.take.filter(mine), drop = picks.drop.filter(mine), zero = picks.zero.filter(mine);
    const have = cat ? (d.skills.rows || []).filter((r) => r.has && r.net > 1e-6 && mine(r)).sort((a, b) => b.net - a.net).map((r) => ({ ...r, what: r.boost })) : [];
    const max = Math.max(1e-9, ...take.map((r) => r.per));
    if (!take.length && !drop.length && !zero.length && !have.length) return { empty: cat ? `No skill changes ${catLabel(cat).toLowerCase()}.` : "No skill data." };
    const row = (r) => `<tr><td><div class="v-name"><span class="v-plan-ic">${icon(ctx, r.name)}</span><div><b>${esc(r.name)}${r.level ? ` · level ${r.level}` : ""}</b><small>${esc(r.what.replace(/^Level \d+: /, ""))}</small></div></div></td>` +
      `<td>${esc(r.tree)} <span class="v-dim">T${r.tier}</span>${r.locked ? `<small>opens after ${r.locked} more point${r.locked > 1 ? "s" : ""} in ${esc(r.tree)}</small>` : ""}</td><td>${r.points}<span class="v-plan-pt"> pt</span>${r.shards ? `<small>+ ${r.shards} shard${r.shards > 1 ? "s" : ""}</small>` : ""}</td><td class="${r.net >= 0 ? "v-plan-g" : "v-plan-r"}">${gain(ctx, r.net)}</td>` +
      `<td>${r.per ? `<b>${gain(ctx, r.per)}</b><div class="v-bar"><i class="v-ok" style="width:${Math.round(r.per / max * 100)}%"></i></div>` : ""}</td></tr>`;
    const list = ctx.allSkills || cat ? take : take.slice(0, 12);
    return { html: `<div class="v-plan-chips">${cat ? `<span class="v-plan-sel">${catIcon(ctx, cat)}<b>${esc(catLabel(cat))}</b></span><button type="button" class="dash-toggle-btn" onclick="_planPick('')">✕ show everything</button>` : ""}<b>${d.skills.freePts} free point${d.skills.freePts === 1 ? "" : "s"}</b><span class="v-dim">level ${esc(d.skills.level)} · the best use of a point first</span></div>` +
      `<div class="v-plan-scroll"><table class="w-table v-plan-table v-plan-2l v-plan-skl"><thead><tr><th>skill</th><th>tree</th><th>points</th><th>FLOWER/day</th><th>per point</th></tr></thead><tbody>${list.map(row).join("")}` +
      (have.length ? `<tr class="v-plan-sec"><td colspan="5">✓ What I have <span class="v-dim">${have.length}</span></td></tr>${have.map(row).join("")}` : "") +
      (drop.length ? `<tr class="v-plan-line"><td colspan="5"><span>you have these and they cost you FLOWER</span></td></tr>${drop.map(row).join("")}` : "") + `</tbody></table></div>` +
      (take.length > list.length ? `<button type="button" class="dash-toggle-btn" onclick="_planAllSkills()">show ${take.length - list.length} more</button>` : "") +
      (zero.length ? `<details><summary>${zero.length} skills add no FLOWER on your farm</summary><div class="v-dim">${zero.map((r) => `${esc(r.name)}${r.has ? " ✓" : ""}`).join(" · ")}</div></details>` : "") };
  },
};

// ── 🍽️ leveling: what the budget buys in XP and what would make an XP cheaper ──
const xpN = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${Math.round(v / 1000)}k` : Math.round(v).toLocaleString("en-US"));
export const planLevelingTable = {
  type: "plan-leveling", title: "🍽️ Leveling", page: "plan", needs,
  // ctx: { icon, allLeveling: every row }
  view({ plan: d } = {}, ctx = {}) {
    if (!d) return { empty: "Working out the plan…" };
    const L = d.leveling;
    if (!L) return { empty: "No leveling data." };
    const ic = (n) => `<span class="v-plan-ic">${icon(ctx, n)}</span>`, eaten = new Map(L.eat.map((e) => [e.name + e.where, e.part]));
    // the many fish caught once in a while are one row
    const minor = (s) => s.where === "Aging Shed" && s.xp < 5000, few = L.cheapest.filter(minor), sum = (k) => few.reduce((t, s) => t + s[k], 0);
    const foods = L.cheapest.filter((s) => !minor(s)).map((s) => { const part = eaten.get(s.name + s.where) || 0;
      return `<tr${part ? "" : ` class="v-plan-below"`}><td><div class="v-name">${ic(s.name)}<div><b>${esc(s.name)}</b><small>${esc(s.where)}${s.instead ? ` · instead of ${esc(s.instead)}` : ""}</small></div></div></td>` +
        `<td>${s.per > 0 ? xpN(1 / s.per) : "free"}</td><td>${xpN(s.xp)}</td><td>${amt(ctx, s.cost)}</td><td>${part ? `${Math.max(1, Math.round(part * 100))} %` : "–"}</td></tr>`; }).join("") +
      (few.length ? `<tr class="v-plan-below"><td>${few.length} rarer aged fish together</td><td>${sum("cost") > 0 ? xpN(sum("xp") / sum("cost")) : "free"}</td><td>${xpN(sum("xp"))}</td><td>${amt(ctx, sum("cost"))}</td><td></td></tr>` : "");
    const kpi = (v, l) => `<div class="v-kpi"><b>${v}</b><span>${l}</span></div>`;
    let h = `<div class="v-kpis">` + kpi(xpN(L.xpPerDay), `XP a day for ${amt(ctx, L.budget)} FLOWER`) + kpi(L.budget > 0 ? xpN(L.xpPerDay / L.budget) : "–", "XP per FLOWER") +
      kpi(L.marginal > 0 ? xpN(1 / L.marginal) : "–", "XP for one more FLOWER") + kpi(L.days == null ? "never" : L.days === 0 ? "done" : fmtPay(L.days), `to the end of ascension 5 (${xpN(Math.max(0, L.needXp))} XP)`) + `</div>`;
    h += `<h4>Cheapest food first</h4><div class="v-plan-scroll"><table class="w-table v-plan-table"><thead><tr><th>food</th><th>XP per FLOWER</th><th>most XP a day</th><th>FLOWER for it</th><th>you eat</th></tr></thead><tbody>${foods}</tbody></table></div>`;
    if (!(L.budget > 0)) return { html: h + `<p class="v-dim">Give leveling some FLOWER above to see what would make it cheaper.</p>` };
    const row = (r) => `<tr><td><div class="v-name">${ic(r.name.replace(/ \d$/, ""))}<div><b>${esc(r.kind === "skill" ? r.name.replace(/ (\d)$/, " · level $1") : r.name)}</b><small>${esc(r.boost)}</small></div></div></td>` +
      `<td><b>${xpN(r.xpPerFlower)}</b></td><td class="v-plan-g">+${xpN(r.dXp)}</td><td>${r.saves >= 0.005 ? amt(ctx, r.saves) : "<0.01"}</td>` +
      `<td>${r.points ? `${r.points} point${r.points > 1 ? "s" : ""}` : r.price ? amt(ctx, r.price) : `<span class="v-dim">${r.tradeable ? "no price" : "not for sale"}</span>`}</td><td>${r.price > 0 ? pay(r.payback, d.redYears) : ""}</td></tr>`;
    // like the big table: the fastest payback first and a red line; what has no price has no payback, so it stands apart
    const priced = L.better.filter((r) => r.price > 0).sort((a, b) => (a.payback ?? Infinity) - (b.payback ?? Infinity)), quick = (r) => r.payback != null && r.payback <= d.redYears * YEAR;
    const skills = L.better.filter((r) => r.points).sort((a, b) => b.dXp / b.points - a.dXp / a.points), noPrice = L.better.filter((r) => !(r.price > 0) && !r.points);
    const cut = (list, n) => (ctx.allLeveling ? list : list.slice(0, n)), up = cut(priced.filter(quick), 12), down = cut(priced.filter((r) => !quick(r)), 6), sk = cut(skills, 6), np = cut(noPrice, 3);
    const hidden = L.better.length - up.length - down.length - sk.length - np.length;
    const sec = (t, list) => (list.length ? `<tr class="v-plan-sec"><td colspan="6">${t}</td></tr>${list.map(row).join("")}` : "");
    const rows = `<tr class="v-plan-sec"><td colspan="6">Worth buying</td></tr>` + (up.length ? up.map(row).join("") : `<tr><td colspan="6" class="v-dim">Nothing here pays back within ${d.redYears} years by leveling alone.</td></tr>`) +
      sec("For skill points", sk) + sec("No price", np) + (down.length ? `<tr class="v-plan-line"><td colspan="6"><span>${d.redYears} years — below this line only for fun</span></td></tr>${down.map(row).join("")}` : "");
    h += `<h4>What gives more XP per FLOWER</h4><div class="v-plan-scroll"><table class="w-table v-plan-table v-plan-2l v-plan-lvl"><thead><tr><th>item or skill</th><th>XP per FLOWER</th><th>XP a day</th><th>saves a day</th><th>price</th><th>pays back in</th></tr></thead><tbody>${rows}</tbody></table></div>` +
      (hidden > 0 ? `<button type="button" class="dash-toggle-btn" onclick="_planAllLeveling()">show ${hidden} more</button>` : "") +
      (L.none.length ? `<details><summary>${L.none.length} more do nothing at this budget</summary><div class="v-dim">${L.none.map(esc).join(" · ")}</div></details>` : "") +
      `<p class="v-dim">Each one alone, with the same FLOWER a day. "Saves" = FLOWER a day less for today's XP; the payback counts leveling only. A fish costs its share of the rod and worm, because everything you catch is used.</p>`;
    return { html: h };
  },
};
