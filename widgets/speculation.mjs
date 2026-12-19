// SPECULATION (owner farm only) as widgets: 🌾 the seasonal crop calendar, 📒 the trade log, ₿ skimming
// to BTC and 🥚 the Genesis egg market. The reads are owner-only (the write token), so the page keeps
// loading them (_spec, _specLoad) and hands them over as ctx.spec; ctx.ensure() starts the load when
// nothing is there yet (a pinned copy on a board). The farm (inventory, balance) comes from the store.
//   ctx: { spec: {cal, trades, eggs, ledger, sats, btc, p2p, err}, ensure?(), icon?(name) → HTML,
//          flower?: FLOWER icon HTML, now? }
import { kpis, pill } from "../ui/viz.mjs";
import { compact } from "../ui/glance.mjs";

export const SPEC_FEE = 0.10;   // the marketplace fee on other tradeables; resources pay resourceTax()
// The game's resource fee (sunflower-land getResourceTax): by island, halved by VIP (bought, the 7-day
// trial or the Lifetime Farmer Banner), 2.5 points off while a Trading Shrine stands (30 days + extension).
const ISLAND_TAX = { basic: 1, spring: 0.55, desert: 0.25, volcano: 0.15, swamp: 0.15 };
const LATER_ISLAND_TAX = 0.15;   // the ascension islands (spooky onward) reuse swamp's
const SHRINE_MS = 30 * 86400000;
function shrineUntil(farm) {
  const maps = [farm.collectibles, (farm.home || {}).collectibles, ...Object.values(farm.interior || {}).map((f) => f && f.collectibles)];
  const ends = maps.flatMap((m) => (m && m["Trading Shrine"]) || []).filter((c) => c && c.coordinates)
    .map((c) => (Number(c.createdAt) || 0) + SHRINE_MS + (Number(c.extendedMs) || 0));
  return ends.length ? Math.max(...ends) : null;
}
export function feeInfo(farm, now = Date.now()) {
  if (!farm) return null;
  const island = (farm.island && farm.island.type) || "basic";
  const base = island in ISLAND_TAX ? ISLAND_TAX[island] : LATER_ISLAND_TAX;
  const v = farm.vip || {};
  const vip = (v.trialStartedAt && v.trialStartedAt > now - 7 * 86400000) || (v.expiresAt && v.expiresAt > now)
    || parseFloat((farm.inventory || {})["Lifetime Farmer Banner"] || 0) > 0 ? true : false;
  const until = shrineUntil(farm), shrine = until != null && until > now;
  let fee = base * (vip ? 0.5 : 1) - (shrine ? 0.025 : 0);
  return { fee: Math.round(fee * 10000) / 10000, island, base, vip, shrineUntil: shrine ? until : null };
}
export const resourceTax = (farm, now) => { const f = feeInfo(farm, now); return f ? f.fee : null; };
// What a Trading Shrine costs at p2p prices, and the resource sales over its 30 days that its 2.5 points pay back.
const SHRINE_RECIPE = { Acorn: 15, Moonfur: 5, Obsidian: 3 };
// Acorn does not trade: a pet fetches it for 100 energy where these tradable pet resources take 200
// (sunflower-land PET_RESOURCES), so one Acorn is worth half of one of them — their median price.
const PET_200 = ["Ruffroot", "Chewed Bone", "Heart leaf", "Frost Pebble", "Wild Grass", "Ribbon", "Dewberry"];
export function shrinePayoff(p2p) {
  const priceOf = (item) => { const r = (p2p || []).find((x) => x.item_name === item); return r && Number(r.price) > 0 ? Number(r.price) : null; };
  const pet = PET_200.map(priceOf).filter((v) => v != null).sort((a, b) => a - b);
  const median = pet.length ? (pet.length % 2 ? pet[(pet.length - 1) / 2] : (pet[pet.length / 2 - 1] + pet[pet.length / 2]) / 2) : null;
  const acorn = priceOf("Acorn") ?? (median != null ? Math.round((median / 2) * 1e6) / 1e6 : null);
  let cost = 0; const unpriced = [];
  for (const [item, n] of Object.entries(SHRINE_RECIPE)) {
    const pr = item === "Acorn" ? acorn : priceOf(item);
    if (pr != null) cost += n * pr; else unpriced.push(`${n} ${item}`);
  }
  cost = Math.round(cost * 100) / 100;
  return { cost, volume: Math.round(cost / 0.025), unpriced, acorn };
}
const SEASONS = ["spring", "summer", "autumn", "winter"];
const SEASON_ICON = { spring: "🌱", summer: "☀️", autumn: "🍂", winter: "❄️" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const fmt = (n, d) => (n == null || !isFinite(n)) ? "—" : (+n).toLocaleString("en-US", { maximumFractionDigits: d === undefined ? 0 : d });
export const pct = (v, d) => (v == null || !isFinite(v)) ? "—" : (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(d === undefined ? 0 : d) + " %";
export const date = (ms) => { const x = new Date(ms); return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`; };
// A DATE column comes back as a timestamp at the server's midnight; the calendar day is what counts.
const day = (v) => (v ? String(v).slice(0, 10) : "");
const count = (inv, name) => { const v = (inv || {})[name]; return v == null ? 0 : Math.floor(parseFloat(v)); };
const icon = (ctx, n) => (typeof ctx.icon === "function" ? ctx.icon(n) : "");
const fl = (ctx) => ctx.flower || "FLOWER";
const season = (s) => `${SEASON_ICON[s] || ""} ${s || "?"}`;
const nowOf = (ctx) => ctx.now || Date.now();
const specOf = (ctx) => ctx.spec || { err: {} };
const errOf = (ctx, k) => ((specOf(ctx).err || {})[k]);
// Nothing loaded yet: ask the page to load (once), say so meanwhile.
function waiting(ctx, key, what) {
  const e = errOf(ctx, key);
  if (e) return { html: `<div class="w-error">${esc(what)} did not load: ${esc(e)}</div>` };
  if (typeof ctx.ensure === "function") ctx.ensure();
  return { empty: `Loading the ${what.toLowerCase()}…` };
}

// ── faction kitchens ───────────────────────────────────────────────────
// Each faction's kitchen asks for one of the same 12 sets each week, on a fixed 12-week cycle in its own
// order (observed: Nightshades every week since Feb 2026, all four over Sep–Dec 2026). The week turns
// Monday 00:00 UTC; index 0 = the week of 21 Sep 2026.
const KITCHEN_ANCHOR = Date.UTC(2026, 8, 21);
const KITCHEN_SETS = [["Sunflower", "Tomato", "Leather"], ["Eggplant", "Rice", "Barley"], ["Soybean", "Apple", "Honey"], ["Potato", "Rice", "Oil"],
  ["Carrot", "Lemon", "Feather"], ["Cauliflower", "Blueberry", "Olive"], ["Parsnip", "Olive", "Wood"], ["Beetroot", "Banana", "Grape"],
  ["Pumpkin", "Egg", "Wool"], ["Radish", "Grape", "Egg"], ["Cabbage", "Orange", "Rice"], ["Kale", "Honey", "Milk"]];
const KITCHEN_ORDER = {
  Nightshades: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], Goblins: [4, 9, 7, 8, 0, 10, 11, 2, 3, 1, 5, 6],
  Sunflorians: [8, 6, 5, 0, 3, 7, 9, 10, 4, 11, 2, 1], Bumpkins: [3, 11, 10, 4, 8, 2, 1, 5, 0, 6, 7, 9],
};
// Measured Feb–Dec 2026 (price vs its 28-day trend, season effect removed, ~14 request weeks each):
// [week before the request, the request week]; only items where one of them was significant (|t| ≥ 2).
const KITCHEN_IMPACT = { Cabbage: [-0.059, 0.058], Beetroot: [-0.036, 0.032], Cauliflower: [-0.040, 0.032], Radish: [-0.020, 0.031],
  Kale: [-0.018, 0.030], Parsnip: [-0.022, 0.028], Soybean: [-0.029, 0.026], Orange: [-0.042, 0.019], Apple: [-0.022, 0.013], Blueberry: [-0.036, 0.005] };
// item → the factions asking for it in the week that contains ms
export function kitchenWeek(ms) {
  const i = ((Math.floor((ms - KITCHEN_ANCHOR) / (7 * 86400000)) % 12) + 12) % 12, out = {};
  for (const [f, order] of Object.entries(KITCHEN_ORDER)) for (const it of KITCHEN_SETS[order[i]]) (out[it] = out[it] || []).push(f);
  return out;
}

// ── positions: the open FLOWER lots of the trade log, per item ─────────
// The "balance" the calendar trades against is what was logged as bought, not the farm's inventory.
export function positions(trades) {
  const out = {};
  for (const t of trades || []) {
    if (t.currency !== "FLOWER" || t.sell_price != null) continue;
    const p = out[t.item] || (out[t.item] = { item: t.item, qty: 0, cost: 0, avg: 0, lots: [] });
    p.qty += Number(t.qty); p.cost += Number(t.qty) * Number(t.buy_price); p.lots.push(t);
  }
  for (const p of Object.values(out)) {
    p.avg = p.qty ? p.cost / p.qty : 0;
    p.lots.sort((a, b) => day(a.buy_date).localeCompare(day(b.buy_date)) || Number(a.id) - Number(b.id));
  }
  return out;
}
// Selling qty at the market (listed) price: the net after the fee, and the cost of the oldest lots first.
export function sellPreview(pos, qty, gross, fee = SPEC_FEE) {
  let left = qty, cost = 0;
  for (const l of pos.lots) { const q = Math.min(left, Number(l.qty)); cost += q * Number(l.buy_price); left -= q; if (left <= 0) break; }
  const net = gross * (1 - fee), proceeds = qty * net, pnl = proceeds - cost;
  return { net, proceeds, cost, pnl, pnlPct: cost ? pnl / cost : null };
}
// The log calls for a sale: close the oldest lots, split the last one (it keeps the sold part, a new
// open lot carries the rest at its buy price and date).
export function planSell(lots, qty, net, date) {
  if (!(qty > 0)) throw new Error("enter a quantity above 0");
  const total = lots.reduce((a, l) => a + Number(l.qty), 0);
  if (qty > total + 1e-9) throw new Error(`that is more than you hold (${fmt(total, 4)})`);
  const patch = []; let left = qty, post = null;
  for (const l of lots) {
    if (left <= 1e-9) break;
    const q = Number(l.qty);
    if (q <= left + 1e-9) { patch.push({ id: l.id, body: { sell_price: net, sell_date: date } }); left -= q; continue; }
    patch.push({ id: l.id, body: { qty: left, sell_price: net, sell_date: date } });
    post = { item: l.item, currency: l.currency, qty: +(q - left).toFixed(8), buy_price: Number(l.buy_price), buy_date: day(l.buy_date), notes: l.notes == null ? null : l.notes };
    left = 0;
  }
  return { patch, post };
}

// ── 1. the seasonal crop calendar ──────────────────────────────────────
// Today's price carried to the level the sell season usually sits at against the trend (an estimate:
// what the calendar's average pattern says the crop fetches there, starting from where it is now).
export function seasonTarget(x) {
  const s = x && x.bySeason ? x.bySeason[x.sell] : null;
  if (!x || !(x.price > 0) || s == null || x.nowVsTrend == null || !(1 + x.nowVsTrend > 0)) return null;
  return x.price * (1 + s) / (1 + x.nowVsTrend);
}
// The dearest buy that still pays: the expected sell-season price after the fee (break-even), and with the
// 5 % margin the signals ask for. Compare the market's offers against it — under max, buy; over even, skip.
export const BUY_MARGIN = 0.05;
export function buyLimit(x, fee) {
  const sell = seasonTarget(x);
  if (sell == null) return null;
  const even = sell * (1 - fee);
  return { sell, even, max: even / (1 + BUY_MARGIN) };
}
// The cheapest offer that still pays for a held position: the average buy grossed up by the fee
// (break-even), and with the same 5 % margin. List at or above min; below even you sell at a loss.
export function sellLimit(pos, fee) {
  if (!pos || !(pos.avg > 0)) return null;
  const even = pos.avg / (1 - fee);
  return { even, min: even * (1 + BUY_MARGIN) };
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "?");
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const actBtn = (act, item, label, cls) => `<button type="button" class="v-spec-btn ${cls || act}" data-act="${act}" data-item="${esc(item)}" onclick="_specTradeOpen(this)">${label}</button>`;
const tone = (v) => (v == null ? "var(--c-dim)" : v >= 0 ? "var(--c-green)" : "var(--c-red)");
const signedFl = (v, ctx) => `${v >= 0 ? "+" : "−"}${fmt(Math.abs(v), 2)} ${fl(ctx)}`;

export const specCalendar = {
  type: "spec-calendar",
  title: "🌾 Seasonal crop calendar",
  page: "speculation",
  needs: (farmId) => ({ farm: { res: "farm", farm: farmId } }),
  optional: ["farm"],
  view({ farm } = {}, ctx = {}) {
    const spec = specOf(ctx), c = spec.cal;
    if (!c) return waiting(ctx, "cal", "Calendar");
    const inv = (farm && farm.inventory) || {};
    const now = nowOf(ctx), DAYMS = 86400000, WEEK = 7 * DAYMS;
    const cur = c.current.season;
    const nextChange = c.current.startedAt + WEEK;
    const days = Math.max(0, Math.ceil((nextChange - now) / DAYMS));
    const next = (c.weeks[1] && c.weeks[1].season) || SEASONS[(SEASONS.indexOf(cur) + 1) % 4];
    const gone = Math.max(0, Math.min(100, Math.round(((now - c.current.startedAt) / WEEK) * 100)));
    // the farm's own resource fee; the calendar's nets were computed with c.fee — carried over if they differ
    const fi = feeInfo(farm, now), calFee = c.fee == null ? SPEC_FEE : c.fee, fee = fi ? fi.fee : calFee;
    const adj = (v) => (v == null || fee === calFee ? v : ((v + 1) / (1 - calFee)) * (1 - fee) - 1);
    const items = fee === calFee ? c.items : c.items.map((x) => ({ ...x, expectedNet: adj(x.expectedNet), oosNet: adj(x.oosNet) }));
    const byItem = Object.fromEntries(items.map((x) => [x.item, x]));
    const p2p = (item) => { const r = (spec.p2p || []).find((x) => x.item_name === item); return r ? Number(r.price) : null; };
    const priceOf = (item) => (byItem[item] && byItem[item].price) || p2p(item);
    const pos = spec.trades ? positions(spec.trades) : null;
    const feePct = fmt(fee * 100, 1);
    const cell = (v, s) => {
      if (v == null) return `<td class="v-spec-cell v-dim" data-s="${SEASON_ICON[s] || ""}">—</td>`;
      const a = Math.min(1, Math.abs(v) / 0.2);
      const bg = v < 0 ? `rgba(106,167,224,${(0.12 + 0.55 * a).toFixed(3)})` : `rgba(224,108,95,${(0.12 + 0.55 * a).toFixed(3)})`;
      return `<td class="v-spec-cell" data-s="${SEASON_ICON[s] || ""}" style="background:${bg}">${pct(v)}</td>`;
    };
    const badge = (x) => x.signal === "buy" ? pill("BUY", "idle") : x.signal === "sell" ? pill("SELL", "bad")
      : x.signal === "hold" ? `<span class="v-dim">hold / wait</span>` : `<span class="v-dim">noise</span>`;
    const kNow = kitchenWeek(now), kNext = kitchenWeek(now + WEEK);
    const kList = (k) => items.filter((x) => k[x.item]).map((x) => `<b>${esc(x.item)}</b> (${k[x.item].join(", ")})`).join(", ") || "none of these crops";
    const kChip = (x) => {
      const n = kNow[x.item], nx = kNext[x.item], imp = KITCHEN_IMPACT[x.item];
      if (!n && !nx) return "";
      const tip = [n ? `${n.join(", ")} ask for it this week` : "", nx ? `${nx.join(", ")} ask for it next week` : "",
        imp ? `measured: week before ${pct(imp[0])}, request week ${pct(imp[1])}` : "no measurable price effect"].filter(Boolean).join(" · ");
      return ` <span class="v-spec-chip" title="${esc(tip)}">🍳 ${n ? "now" : "next wk"}</span>`;
    };
    const sellBtn = (p, x, pv) => {
      const inSeason = x ? x.signal === "sell" : true;
      const good = pv && pv.pnl >= 0 && inSeason;
      return actBtn("sell", p.item, `💰 Sell ${fmt(p.qty, 4)}${pv ? ` · ${signedFl(pv.pnl, ctx)} (${pct(pv.pnlPct, 1)})` : ""}`, good ? "sell" : "ghost");
    };

    // A. the season now, how far into its week, the weeks ahead
    let h = `<div class="v-spec-hero"><div class="v-spec-hero-now"><span class="v-spec-hero-ic">${SEASON_ICON[cur] || "🌾"}</span>
      <div><b>${cap(cur)} now</b><div class="v-dim">${SEASON_ICON[next] || ""} ${next} in <b>${days} d</b> · ${WEEKDAYS[new Date(nextChange).getUTCDay()]} ${date(nextChange)}</div></div></div>
      <div class="v-spec-weeks">${c.weeks.slice(1).map((w) => `<div class="v-spec-week"><span>${date(w.start)}</span><b>${season(w.season)}</b></div>`).join("")}</div>
      <div class="v-spec-bar"><i style="width:${gone}%"></i></div></div>`;

    // where the fee comes from, and what a Trading Shrine has to be worth
    if (fi) {
      const sp = shrinePayoff(spec.p2p);
      const since = now - 30 * DAYMS;
      const sold = (spec.trades || []).filter((t) => t.currency === "FLOWER" && t.sell_price != null && Date.parse(day(t.sell_date)) >= since)
        .reduce((a, t) => a + (Number(t.qty) * Number(t.sell_price)) / (1 - fee), 0);
      h += `<div class="v-spec-fee">🏷 Your resource fee <b>${feePct} %</b> — ${esc(fi.island)} ${fmt(fi.base * 100, 1)} %${fi.vip ? ", VIP halves it" : ""}${fi.shrineUntil ? `, Trading Shrine −2.5 until ${date(fi.shrineUntil)}` : ""}
        <span class="v-dim">· 🛕 Trading Shrine (−2.5 points for 30 days): ${sp.cost ? `≈ ${fmt(sp.cost)} ${fl(ctx)}` : "?"}${sp.acorn != null ? ` <span title="5 Moonfur + 3 Obsidian at p2p + 15 Acorn at ~${fmt(sp.acorn, 3)} each (Acorn does not trade: a pet fetches it for half the energy of a tradable pet resource, so half their median price)">ⓘ</span>` : ""}${sp.unpriced.length ? ` + ${sp.unpriced.join(" + ")}` : ""} → pays off above <b>~${fmt(sp.volume)} ${fl(ctx)}</b> of resource sales in 30 days${spec.trades ? ` · your logged sales, last 30 days: ~${fmt(sold, 1)} ${fl(ctx)}` : ""}</span></div>`;
    }

    // B. the positions: what the log says is bought and still open
    // the price floor for a sale: compare the offers you could list at against it
    const floorLine = (p, x, price) => {
      const l = sellLimit(p, fee);
      if (!l) return "";
      const ok = price >= l.min, even = price >= l.even, tgt = seasonTarget(x);
      const col = ok ? "var(--c-green)" : even ? "var(--c-yellow)" : "var(--c-red)";
      return `<div class="v-spec-small v-spec-limit">🎯 sell from <b>${fmt(l.min, 6)}</b> (≥ +5 %) · break-even ${fmt(l.even, 6)}${price ? ` · now <b style="color:${col}">${fmt(price, 6)} ${ok ? "✓" : even ? "~" : "✗"}</b>` : ""}
        <span class="v-dim">— list at or above ${fmt(l.min, 6)} for at least +5 % after your ${feePct} % fee${tgt ? `; ${x.sell} prices usually reach ~${fmt(tgt, 6)}` : ""}</span></div>`;
    };
    const open = pos ? Object.values(pos) : [];
    if (open.length) {
      const rows = open.map((p) => {
        const x = byItem[p.item], price = priceOf(p.item);
        return { p, x, price, pv: price ? sellPreview(p, p.qty, price, fee) : null };
      });
      // the ones in their sell season first, then by size
      rows.sort((a, b) => ((b.x && b.x.signal === "sell") - (a.x && a.x.signal === "sell")) || (b.p.cost - a.p.cost));
      const priced = rows.filter((r) => r.pv);
      const tCost = priced.reduce((a, r) => a + r.pv.cost, 0), tWorth = priced.reduce((a, r) => a + r.pv.proceeds, 0), unpriced = rows.length - priced.length;
      h += `<div class="v-spec-sec">📦 Your positions <span class="v-dim">— bought for ${fmt(tCost, 2)} ${fl(ctx)} · worth now ${fmt(tWorth, 2)} ${fl(ctx)} · <b style="color:${tone(tWorth - tCost)}">${signedFl(tWorth - tCost, ctx)}</b>${unpriced ? ` · ${unpriced} unpriced` : ""}</span></div><div class="v-spec-cards">` + rows.map(({ p, x, price, pv }) => {
        const inSeason = x && x.signal === "sell", be = p.avg / (1 - fee);
        const status = !x ? "" : inSeason ? `<span class="v-spec-st ok">✓ sell season now</span>`
          : `<span class="v-spec-st wait">⏳ wait · ${season(x.sell)} from ${date(x.nextSell)} (${Math.max(0, Math.ceil((x.nextSell - now) / DAYMS))} d)</span>`;
        const tgt = x && !inSeason ? seasonTarget(x) : null, est = tgt ? sellPreview(p, p.qty, tgt, fee) : null;
        // a track: bought · break-even · now (and the season estimate), placed on one scale
        const pts = [["b", p.avg, "bought"], ["e", be, "break-even"], ["n", price, "now"], ["t", tgt, `at ${x ? x.sell : ""} prices`]].filter((q) => q[1] > 0);
        const lo = Math.min(...pts.map((q) => q[1])), hi = Math.max(...pts.map((q) => q[1])), span = hi - lo || 1;
        const track = pts.length > 1 ? `<div class="v-spec-track">${pts.map(([k, v, l]) => `<i class="${k}" style="left:${(((v - lo) / span) * 100).toFixed(1)}%" title="${esc(l)} ${fmt(v, 6)}"></i>`).join("")}</div>` : "";
        return `<div class="v-spec-card pos${pv && pv.pnl >= 0 ? " up" : pv ? " down" : ""}">
          <div class="v-spec-card-h">${icon(ctx, p.item)}${esc(p.item)} <span class="v-spec-qty">${fmt(p.qty, 4)}</span></div>
          ${status}
          <div class="v-spec-pnl" style="color:${tone(pv && pv.pnl)}">${pv ? `${signedFl(pv.pnl, ctx)} <small>(${pct(pv.pnlPct, 1)}) if sold now</small>` : "— <small>no price</small>"}</div>
          ${est ? `<div class="v-spec-est">at ${x.sell} prices ≈ <b style="color:${tone(est.pnl)}">${signedFl(est.pnl, ctx)} (${pct(est.pnlPct, 1)})</b> — estimate</div>` : ""}
          ${track}<div class="v-dim v-spec-small">bought ${fmt(p.avg, 6)} · break-even ${fmt(be, 6)} · now ${fmt(price, 6)}${p.lots.length > 1 ? ` · ${p.lots.length} buys` : ""}</div>
          ${floorLine(p, x, price)}
          ${x && p.qty > x.maxQtyPerDay ? `<div class="v-dim v-spec-small">≈ ${Math.ceil(p.qty / x.maxQtyPerDay)} days to sell without moving the price</div>` : ""}
          <div class="v-spec-acts">${sellBtn(p, x, pv)}${actBtn("buy", p.item, "🛒 More", "ghost slim")}</div></div>`;
      }).join("") + `</div>`;
    } else if (!pos && errOf(ctx, "trades")) {
      h += `<div class="v-dim v-spec-line">🔒 Your positions need the write token (the trade log is private).</div>`;
    }

    // C. this week: only what can be acted on — BUY signals, SELL where something is held
    const todo = items.filter((x) => x.signal === "buy" || (x.signal === "sell" && pos && pos[x.item]));
    const idle = items.filter((x) => x.signal === "sell" && !(pos && pos[x.item]));
    // the price ceiling for a buy: compare each offer on the market against it
    const limitLine = (x) => {
      const l = buyLimit(x, fee);
      if (!l) return "";
      const ok = x.price <= l.max, even = x.price <= l.even;
      const col = ok ? "var(--c-green)" : even ? "var(--c-yellow)" : "var(--c-red)";
      return `<div class="v-spec-small v-spec-limit">🎯 buy up to <b>${fmt(l.max, 6)}</b> (≥ +5 %) · break-even ${fmt(l.even, 6)} · now <b style="color:${col}">${fmt(x.price, 6)} ${ok ? "✓" : even ? "~" : "✗"}</b>
        <span class="v-dim">— offers under ${fmt(l.max, 6)} pay off at ${x.sell} prices (~${fmt(l.sell, 6)}) after your ${feePct} % fee; estimate</span></div>`;
    };
    h += `<div class="v-spec-sec">⚡ To do this week</div>`;
    if (todo.length) {
      h += `<div class="v-spec-todos">` + todo.map((x) => {
        const buy = x.signal === "buy", p = pos && pos[x.item];
        const pv = p && x.price ? sellPreview(p, p.qty, x.price, fee) : null;
        return `<div class="v-spec-todo ${buy ? "buy" : "sell"}"><div class="v-spec-todo-t"><b>${buy ? "🛒 BUY" : "💰 SELL"} ${icon(ctx, x.item)}${esc(x.item)}</b>${kChip(x)}
          <div class="v-dim v-spec-small">${buy ? `cheap now (${x.buy}) → sell in ${season(x.sell)} from ${date(x.nextSell)}` : `dear now (${x.sell}), cheap again in ${x.buy} from ${date(x.nextBuy)}`}
          · net <b style="color:var(--c-green)">${pct(x.expectedNet)}</b> / cycle (oos ${pct(x.oosNet)}) · ${fmt(x.price, 6)} ${fl(ctx)} (${pct(x.nowVsTrend)} vs trend)
          · ${buy ? `the market takes ~<b>${fmt(x.maxQtyPerDay)}</b> / day ≈ <b>${fmt(x.maxFlowerPerDay, 1)}</b> ${fl(ctx)} / day` : `you hold <b>${fmt(p.qty, 4)}</b>`}</div>${buy ? limitLine(x) : floorLine(p, x, x.price)}</div>
          <div class="v-spec-acts">${buy ? actBtn("buy", x.item, "🛒 Buy") : sellBtn(p, x, pv)}</div></div>`;
      }).join("") + `</div>`;
    } else {
      h += `<div class="v-dim v-spec-line">Nothing to act on this week — no stable crop in its buying season, nothing held in its selling season.</div>`;
    }
    if (idle.length) h += `<div class="v-dim v-spec-small v-spec-line">Also dear now, not held: ${idle.map((x) => `<b>${esc(x.item)}</b> ${pct(x.expectedNet)}`).join(" · ")}</div>`;

    // the faction kitchens: one folded line, the tips inside
    const tips = items.filter((x) => KITCHEN_IMPACT[x.item] && (kNow[x.item] || kNext[x.item])).map((x) => {
      const imp = KITCHEN_IMPACT[x.item], up = imp[1] - imp[0], net = (1 + up) * (1 - fee) - 1;
      if (kNow[x.item]) return `<li><b>${esc(x.item)}</b> (this week: ${kNow[x.item].join(", ")}): request wk ${pct(imp[1])} — if you hold it, this is the week to sell</li>`;
      return `<li><b>${esc(x.item)}</b> (next week: ${kNext[x.item].join(", ")}): wk before ${pct(imp[0])} · request wk ${pct(imp[1])} · 🛒 ≤ ${fmt(x.price, 6)} → ~${fmt(x.price * (1 + up), 6)} (${pct(up, 1)}) · after fee <b style="color:${tone(net)}">${pct(net, 1)}</b> · the market takes ~${fmt(x.maxFlowerPerDay * 7, 1)} ${fl(ctx)} over the week</li>`;
    });
    h += `<details class="v-spec-help v-spec-kitchen"><summary>🍳 Faction kitchens this week: ${kList(kNow)} · next week: ${kList(kNext)}</summary>
      <div class="v-dim v-spec-note">Each faction's kitchen asks for one set a week on a fixed 12-week cycle. A requested crop trades a few % above its trend that week and below it the week before (measured since Feb 2026) — a small edge next to the ${feePct} % fee: it times a seasonal trade, it is not one by itself.</div>
      ${tips.length ? `<ul class="v-spec-tips">${tips.join("")}</ul>` : ""}</details>`;

    // D. every crop: the stable ones first, the rest folded away
    const stable = items.filter((x) => x.stable), rest = items.filter((x) => !x.stable);
    const limitTip = (l, x) => `buy up to ${fmt(l.max, 6)} for at least +5 % after your ${feePct} % fee, break-even ${fmt(l.even, 6)} — from ~${fmt(l.sell, 6)} in ${x.sell} (estimate)`;
    const row = (x) => {
      const lim = buyLimit(x, fee);
      const p = pos && pos[x.item], pv = p && x.price ? sellPreview(p, p.qty, x.price, fee) : null;
      return `<tr${x.stable ? "" : ` class="w-st-done"`}>
        <td class="v-spec-crop"><div class="v-name">${icon(ctx, x.item)}<b>${esc(x.item)}</b>${x.stable ? ` <span title="the pattern held in both halves of the history" style="color:var(--c-green)">✓</span>` : ""}${kChip(x)}</div></td>
        ${SEASONS.map((s) => cell(x.bySeason[s], s)).join("")}
        <td class="nw" data-l="signal">${badge(x)}<div class="v-dim">${season(x.buy)} → ${season(x.sell)}</div><div class="v-dim">🛒 ${date(x.nextBuy)} · 💰 ${date(x.nextSell)}</div></td>
        <td class="r" data-l="net / cycle" style="color:${x.expectedNet > 0 ? "var(--c-green)" : "var(--c-red)"}">${pct(x.expectedNet)}<div class="v-dim" title="out of sample">oos ${pct(x.oosNet)}</div></td>
        <td class="r nw" data-l="price">${fmt(x.price, 6)}<div class="v-dim">max ${fmt(x.maxQtyPerDay)} / day</div>${lim ? `<div class="v-dim" title="${limitTip(lim, x)}">🎯 ≤ ${fmt(lim.max, 6)}</div>` : ""}</td>
        <td class="r nw" data-l="position">${p ? `<b>${fmt(p.qty, 4)}</b>${pv ? `<div style="color:${tone(pv.pnl)}">${signedFl(pv.pnl, ctx)}</div>` : ""}` : "—"}<div class="v-dim">farm ${fmt(count(inv, x.item))}</div></td>
        <td class="nw v-spec-rowacts">${actBtn("buy", x.item, "Buy", "ghost slim")}${p ? " " + actBtn("sell", x.item, "Sell", "ghost slim") : ""}</td></tr>`;
    };
    h += `<div class="v-spec-tbar"><span class="v-spec-sec">All resources <span class="v-dim">— ${stable.length} stable</span></span>${rest.length ? `<button type="button" class="v-spec-btn ghost slim" onclick="var t=this.parentNode.nextElementSibling.querySelector('table');t.classList.toggle('all');this.textContent=t.classList.contains('all')?'Stable only':'Show all ${items.length}'">Show all ${items.length}</button>` : ""}</div>`;
    h += `<div class="v-spec-scroll"><table class="w-table v-spec-table"><thead><tr><th class="v-spec-crop">resource</th>${SEASONS.map((s) => `<th class="v-spec-c${s === cur ? " v-spec-cur" : ""}">${season(s)}${s === cur ? " ◀" : ""}</th>`).join("")}
      <th>signal</th><th class="r">net / cycle</th><th class="r">price</th><th class="r">position</th><th></th></tr></thead>
      <tbody class="stable">${stable.map(row).join("")}</tbody><tbody class="rest">${rest.map(row).join("")}</tbody></table></div>`;
    if (c.tooNew && c.tooNew.length) h += `<div class="v-dim v-spec-small v-spec-line">Too new for a pattern (under 56 days of prices): ${c.tooNew.map((t) => `<b>${esc(t.item)}</b> ${t.days} d`).join(" · ")}</div>`;
    h += `<details class="v-spec-help"><summary>How to read the calendar</summary><div class="v-dim v-spec-note">The game turns the season every week (Monday 00:00 UTC) and crops only grow in some of them, so supply and price swing in a 28-day cycle. Every tradable resource (the ones that pay the resource fee — wood, minerals, animal goods, pet resources, baits, beetles, Truffle) is measured the same way; most of them show no pattern, and only a stable one gets a signal. Colour = how much dearer (<span style="color:var(--c-red)">red</span>) or cheaper (<span style="color:var(--c-blue)">blue</span>) the crop is in that season than its own trend. A signal shows only for crops whose pattern held <b>in both halves of the history</b> (stable) with a net return above 5 % after the ${feePct} % fee. “Net / cycle” = the whole history, “oos” (out of sample) = the rule set on the first half and measured on the second. “Max / day” = a tenth of what trades daily — more and you move the price yourself. “Position” = your open logged buys (what you can sell from here), “farm” = what the farm holds; profits are after the fee. “At … prices” = today's price carried to where that season usually sits against the trend — an estimate, not a promise. Prices = the tracker's p2p feed since 24 Feb 2026 (daily; the Chapter 16 items the feed never priced — beetles, Pig Bristles, Truffle — the marketplace's daily floor); volume = the last 28 days of the marketplace. The ${feePct} % fee is on the sale only. The past is no guarantee — new recipes or a chapter can change the pattern.</div></details>`;
    return { html: h };
  },
};

// ── 2. the trade log ───────────────────────────────────────────────────
// Each trade's P/L (closed) or mark (open, at the live price), and the FLOWER totals.
export function tradeStats(spec, fee = SPEC_FEE) {
  const s = spec || {};
  const price = (item) => { const p = (s.p2p || []).find((x) => x.item_name === item); return p ? Number(p.price) : null; };
  const last = (s.eggs || []).slice(-1)[0];
  const eggFloor = last && last.data ? Number(last.data.floor_hidden_ron) || null : null;
  let realized = 0, openCost = 0, openValue = 0, openValued = true;
  const rows = (s.trades || []).map((t) => {
    const qty = Number(t.qty), buy = Number(t.buy_price), sell = t.sell_price == null ? null : Number(t.sell_price);
    const isFlower = t.currency === "FLOWER";
    let pnl = null, mark = null, markNote = "";
    if (sell != null) { pnl = qty * (sell - buy); if (isFlower) realized += pnl; }
    else {
      const live = isFlower ? price(t.item) : (/egg/i.test(t.item) && t.currency === "RON" ? eggFloor : null);
      if (live != null) { mark = qty * (live * (isFlower ? 1 - fee : 1) - buy); markNote = isFlower ? "if sold now, after the fee" : "vs the valid egg floor"; }
      if (isFlower) { openCost += qty * buy; if (live != null) openValue += qty * live * (1 - fee); else openValued = false; }
    }
    return { t, qty, buy, sell, pnl, mark, markNote, val: pnl != null ? pnl : mark };
  });
  const satsNow = s.sats && s.sats.length ? s.sats[s.sats.length - 1].value : null;
  return { rows, realized, openCost, openValue, openValued, satsNow, realizedSats: satsNow ? realized * satsNow : null };
}

export const specTrades = {
  type: "spec-trades",
  title: "📒 Trade log",
  page: "speculation",
  needs: (farmId) => ({ farm: { res: "farm", farm: farmId } }),
  optional: ["farm"],
  view({ farm } = {}, ctx = {}) {
    const spec = specOf(ctx);
    if (spec.trades == null) return waiting(ctx, "trades", "Trade log");
    if (!spec.trades.length) return { empty: "No trades yet." };
    const fee = resourceTax(farm, nowOf(ctx)) ?? SPEC_FEE;
    const st = tradeStats(spec, fee);
    const signed = (v, cur) => `${v >= 0 ? "+" : ""}${fmt(v, 2)} ${cur}`;
    let h = kpis([
      { v: `${st.realized >= 0 ? "+" : ""}${fmt(st.realized, 2)}`, l: `realised FLOWER${st.realizedSats != null ? ` ≈ ${fmt(st.realizedSats)} sats` : ""}` },
      { v: fmt(st.openCost, 2), l: "open: bought for (FLOWER)" },
      { v: `${st.openValued ? "" : "≥ "}${fmt(st.openValue, 2)}`, l: "open: worth now, after the fee" },
      { v: st.rows.length, l: st.rows.length === 1 ? "trade" : "trades" },
    ]);
    h += `<div class="v-spec-scroll"><table class="w-table"><tr><th>bought</th><th>item</th><th class="r">qty</th><th class="r">price / unit</th><th class="r">total</th><th class="r">sold / unit</th><th class="r">P/L</th><th></th></tr>` +
      st.rows.map(({ t, qty, buy, sell, pnl, mark, markNote, val }) => `<tr>
        <td class="nw">${esc(day(t.buy_date))}</td>
        <td><div class="v-name">${icon(ctx, t.item)}<div><b>${esc(t.item)}</b>${t.notes ? `<small>${esc(t.notes)}</small>` : ""}</div></div></td>
        <td class="r">${fmt(qty, 4)}</td>
        <td class="r nw">${fmt(buy, 6)} ${esc(t.currency)}</td>
        <td class="r">${fmt(qty * buy, 2)}</td>
        <td class="r">${sell == null ? `<button type="button" class="v-spec-btn" onclick="_specSell(${Number(t.id)})">SELL</button>` : `${fmt(sell, 6)}<div class="v-dim">${esc(day(t.sell_date))}</div>`}</td>
        <td class="r"><b style="color:${val == null ? "var(--c-dim)" : val >= 0 ? "var(--c-green)" : "var(--c-red)"}">${val == null ? "—" : signed(val, esc(t.currency))}</b>${pnl == null && mark != null ? `<div class="v-dim">${markNote}</div>` : ""}</td>
        <td class="r nw"><button type="button" class="v-spec-btn" title="edit" onclick="_specEdit(${Number(t.id)})">✎</button> <button type="button" class="v-spec-btn" title="delete" onclick="_specDel(${Number(t.id)})">✕</button></td></tr>`).join("") +
      `</table></div><div class="v-dim v-spec-note">Open positions are valued at the live price (crops at p2p after your ${fmt(fee * 100, 1)} % fee, eggs at the valid-egg floor). Enter a sale's <b>net</b> price per unit — what arrived after the fee.</div>`;
    return { html: h };
  },
};

// ── 3. skimming to BTC ─────────────────────────────────────────────────
export function skimStats(spec, farm) {
  const s = (spec && spec.sats) || [];
  const now = s.length ? s[s.length - 1].value : null;
  const last30 = s.slice(-30).map((p) => p.value);
  const avg30 = last30.length ? last30.reduce((a, b) => a + b, 0) / last30.length : null;
  const btc = spec && spec.btc;
  const btcChg = btc && typeof btc.usd_24h_change === "number" ? btc.usd_24h_change / 100 : null;
  const bal = Number((farm && farm.balance) || 0);
  const skims = ((spec && spec.ledger) || []).filter((t) => t.direction === "withdrawal" && (t.venue || "sfl").toLowerCase() === "sfl");
  const skimBtc = skims.reduce((a, t) => a + (Number(t.btc_amount) || 0), 0);
  const lastSkim = skims.map((t) => day(t.tx_date)).sort().slice(-1)[0] || null;
  const dump = btcChg != null && btcChg <= -0.04;
  const rich = now != null && avg30 != null && now >= avg30 * 1.10;
  return { now, avg30, btcChg, bal, skims, skimBtc, lastSkim, verdict: dump ? "dump" : rich ? "rich" : "normal" };
}

export const specSkim = {
  type: "spec-skim",
  title: "₿ Skim to BTC",
  page: "speculation",
  needs: (farmId) => ({ farm: { res: "farm", farm: farmId } }),
  optional: ["farm"],
  view({ farm } = {}, ctx = {}) {
    const spec = specOf(ctx);
    if (!spec.sats && !spec.btc && !spec.ledger && typeof ctx.ensure === "function") ctx.ensure();
    const k = skimStats(spec, farm);
    const ledgerErr = errOf(ctx, "ledger");
    let h = `<div class="v-dim v-spec-note">The farm makes ~45–68 ${fl(ctx)} a day that could be skimmed, but today everything it earns is spent in the game again. Here is what sits in the game now, what has left already and whether today's rate is good. Record a skim as a withdrawal (venue SFL) in the Investment Tracker on the DIFF page.</div>`;
    h += `<div class="v-kpis">
      <div class="v-kpi"><b>${fmt(k.bal, 1)} ${fl(ctx)}</b><span>FLOWER in the game now${k.now ? ` · ≈ ${fmt(k.bal * k.now)} sats · ${fmt(k.bal * k.now / 1e8, 5)} ₿` : ""}</span></div>
      <div class="v-kpi"><b>${fmt(k.now, 1)}</b><span>sats / FLOWER · 30d avg ${fmt(k.avg30, 1)} (${k.avg30 ? pct(k.now / k.avg30 - 1) : "—"})</span></div>
      <div class="v-kpi"><b style="color:${k.btcChg != null && k.btcChg < 0 ? "var(--c-red)" : "var(--c-green)"}">${pct(k.btcChg, 1)}</b><span>BTC 24 h${spec.btc ? ` · $${fmt(spec.btc.usd)}` : ""}</span></div>
      <div class="v-kpi">${ledgerErr ? `<b>—</b><span><a class="v-spec-link" onclick="_specUnlock()">🔒 enter the key</a> · already skimmed from SFL</span>`
        : `<b style="color:var(--c-green)">${fmt(k.skimBtc, 5)} ₿</b><span>already skimmed from SFL · ${k.skims.length} withdrawals${k.lastSkim ? " · last " + esc(k.lastSkim) : ""}</span>`}</div></div>`;
    h += `<div class="v-spec-line">${k.verdict === "dump" ? `${pill("GOOD DAY TO SKIM", "ok")} BTC is ${pct(k.btcChg, 1)} today, so FLOWER is mechanically dearer in sats (historically ~+6 %).`
      : k.verdict === "rich" ? `${pill("GOOD DAY TO SKIM", "ok")} FLOWER is ${pct(k.now / k.avg30 - 1)} above its 30-day average in sats.`
      : `${pill("ordinary day", "idle")} Skimming pays mainly on a day BTC drops 4 % or more, or when FLOWER is ≥ 10 % above its 30-day average in sats.`}</div>`;
    return { html: h };
  },
};

// ── 4. Genesis eggs ────────────────────────────────────────────────────
// Two small panels on one time axis: the floor and the 10th cheapest ask (RON), then the official Bad Eggs.
export function eggChart(snaps) {
  const pts = (snaps || []).map((s) => ({ t: Date.parse(s.ts), d: s.data || {} })).filter((p) => p.t);
  if (pts.length < 2) return "";
  const W = 640, L = 52, R = 12, PH = 110, GAP = 26, TOP = 14;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t, span = Math.max(1, t1 - t0);
  const X = (t) => L + ((t - t0) / span) * (W - L - R);
  const panels = [
    { series: [["floor_hidden_ron", "var(--c-green)", 2], ["ask_10th_ron", "var(--c-yellow)", 1.2]], unit: "RON" },
    { series: [["official_bad_eggs", "var(--c-red)", 2]], unit: "" },
  ];
  let s = `<svg class="v-spec-chart" viewBox="0 0 ${W} ${TOP + panels.length * (PH + GAP) + 6}" role="img" aria-label="Genesis egg floor, 10th ask and Bad Eggs over time">`;
  panels.forEach((p, i) => {
    const top = TOP + i * (PH + GAP), bot = top + PH;
    const vals = p.series.flatMap(([k]) => pts.filter((q) => q.d[k] != null).map((q) => Number(q.d[k])));
    if (!vals.length) return;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; } else { const pad = (hi - lo) * 0.1; lo -= pad; hi += pad; }
    const Y = (v) => bot - ((v - lo) / (hi - lo)) * (bot - top);
    for (const v of [hi, lo]) {
      s += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--c-line)" stroke-width="1"/>`;
      s += `<text x="${L - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" fill="var(--c-dim)" font-size="10">${fmt(v)}</text>`;
    }
    for (const [k, color, w] of p.series) {
      const line = pts.filter((q) => q.d[k] != null);
      if (!line.length) continue;
      s += `<polyline fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" points="${line.map((q) => `${X(q.t).toFixed(1)},${Y(Number(q.d[k])).toFixed(1)}`).join(" ")}"/>`;
    }
  });
  const when = (t) => new Date(t).toISOString().slice(5, 16).replace("T", " ");
  const ay = TOP + panels.length * (PH + GAP) - 8;
  s += `<text x="${L}" y="${ay}" fill="var(--c-dim)" font-size="10">${when(t0)}</text><text x="${W - R}" y="${ay}" text-anchor="end" fill="var(--c-dim)" font-size="10">${when(t1)} UTC</text>`;
  return s + `</svg>`;
}

export const specEggs = {
  type: "spec-eggs",
  title: "🥚 Genesis eggs (Yakkamon)",
  page: "speculation",
  needs: () => ({}),
  view(_data, ctx = {}) {
    const spec = specOf(ctx);
    if (spec.eggs == null) return waiting(ctx, "eggs", "Egg snapshots");
    const snaps = spec.eggs;
    const last = snaps.length ? snaps[snaps.length - 1].data : null;
    let h = `<div class="v-dim v-spec-note">Hourly snapshots from the local collector (your PC): the floor of <b>valid</b> eggs checked against the official metadata, the wall of asks at the floor, the official Bad Egg count and sales. Official trading on Ronin Market since 21 Sep, reveal 14 Oct. Log egg purchases in the trade log as “Genesis egg #id” in RON.</div>`;
    if (!last) return { html: h + `<div class="v-dim">No snapshot yet — the collector sends one every hour at :05.</div>` };
    const now = nowOf(ctx);
    const dayAgo = snaps.filter((x) => Date.parse(x.ts) <= now - 24 * 3600000).slice(-1)[0];
    const prev = dayAgo ? dayAgo.data : null;
    const d = (a, b) => (a != null && b != null && b !== 0) ? pct(a / b - 1) + " in 24 h" : "";
    const tile = (k, v, sub) => `<div class="v-kpi"><b>${v}</b><span>${k}${sub ? ` · ${sub}` : ""}</span></div>`;
    h += `<div class="v-kpis">
      ${tile("valid egg floor", fmt(last.floor_hidden_ron) + " RON", d(last.floor_hidden_ron, prev && prev.floor_hidden_ron) || (last.usd_per_ron ? "≈ $" + fmt(last.floor_hidden_ron * last.usd_per_ron, 2) : ""))}
      ${tile("10th / 50th cheapest", fmt(last.ask_10th_ron) + " / " + fmt(last.ask_50th_ron), "within 2 % of the floor: " + fmt(last.asks_within_2pct) + " · within 5 %: " + fmt(last.asks_within_5pct))}
      ${tile("official Bad Eggs", fmt(last.official_bad_eggs), [last.newly_flagged ? "+" + fmt(last.newly_flagged) + " last run" : "", d(last.official_bad_eggs, prev && prev.official_bad_eggs)].filter(Boolean).join(" · "))}
      ${tile("asks listed", fmt(last.listed_total), "best offer to buy " + fmt(last.top_offer_wron, 1) + " WRON")}
      ${tile("sales in the last hour", fmt(last.sales_1h_hidden) + " valid", "median " + fmt(last.median_sale_1h_hidden_ron) + " RON · offers accepted " + fmt(last.offers_accepted_1h))}</div>`;
    h += `<div class="v-spec-legend">${[["var(--c-green)", "valid egg floor (RON)"], ["var(--c-yellow)", "10th cheapest ask (RON)"], ["var(--c-red)", "official Bad Eggs (count, lower panel)"]]
      .map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join("")}</div>`;
    h += eggChart(snaps);
    h += `<div class="v-dim v-spec-note">Last snapshot ${esc(String(snaps[snaps.length - 1].ts).replace("T", " ").slice(0, 16))} UTC · ${snaps.length} snapshots.</div>`;
    const mine = last.mine ? Object.entries(last.mine) : [];
    if (mine.length) h += `<div class="v-spec-line">Your eggs: ${mine.map(([id, st]) => `<b>#${esc(id)}</b> ${pill(st, st === "Hidden" ? "ok" : "bad")}`).join(" · ")}</div>`;
    if (last.cheapest && last.cheapest.length) {
      h += `<div class="v-spec-line">Cheapest valid now: ${last.cheapest.slice(0, 8).map((c) => `<a class="v-spec-link" href="https://opensea.io/item/ronin/0x6d1bc5247ca99d917d91ec52dbbb5ef6c2435107/${encodeURIComponent(c[0])}" target="_blank" rel="noopener">#${esc(String(c[0]))}</a> ${fmt(c[1])}${c[2] ? " ⚠" : ""}`).join(" · ")}
        <div class="v-dim">⚠ = an ID from the 4080–4615 group (probably a multi-account farm, higher risk of being flagged later)</div></div>`;
    }
    return { html: h };
  },
};

// ── iPhone glance models: one model per widget; the glance templates (ui/glance-templates.mjs) offer
// every look it fills ──
// Nothing loaded yet: ask the page to load (once); a glance face only has room for one line.
function glanceWait(ctx, key, what) {
  const e = errOf(ctx, key);
  if (e) return { empty: `${what} did not load: ${e}` };
  if (typeof ctx.ensure === "function") ctx.ensure();
  return { empty: `Loading the ${what.toLowerCase()}…` };
}
const signed = (v) => (v >= 0 ? "+" : "") + compact(v);

// calendar: the season now, the ring = how far into its week; every crop, this week's BUY / SELL
// signals first (the bar = its net return per cycle against the best crop's)
const SIGNAL_RANK = { buy: 0, sell: 0 };
specCalendar.look = "number";
specCalendar.glanceModel = ({ farm } = {}, ctx = {}) => {
  const c = specOf(ctx).cal;
  if (!c) return glanceWait(ctx, "cal", "Calendar");
  const now = nowOf(ctx), WEEK = 7 * 86400000;
  const days = Math.max(0, Math.ceil((c.current.startedAt + WEEK - now) / 86400000));
  const act = c.items.filter((x) => x.signal === "buy" || x.signal === "sell");
  const inv = (farm && farm.inventory) || {};
  const bestNet = Math.max(0, ...c.items.map((x) => x.expectedNet || 0));
  const order = (x) => (x.signal in SIGNAL_RANK ? 0 : x.stable ? 1 : 2);
  const items = c.items.slice().sort((a, b) => order(a) - order(b)).map((x) => {
    const buy = x.signal === "buy", sell = x.signal === "sell";
    return { icon: icon(ctx, x.item) || SEASON_ICON[x.buy] || "🌾", name: x.item,
      sub: buy ? `net ${pct(x.expectedNet)} · sell in ${x.sell}` : sell ? `held ${fmt(count(inv, x.item))} · net ${pct(x.expectedNet)}` : `${x.buy} → ${x.sell}${x.stable ? "" : " · unstable"}`,
      ...(buy || sell ? { chip: { text: buy ? "BUY" : "SELL", tone: buy ? "info" : "warn" } } : { value: pct(x.expectedNet), tone: x.expectedNet > 0 ? "ok" : "bad" }),
      pct: bestNet > 0 ? (Math.max(0, x.expectedNet || 0) / bestNet) * 100 : 0 };
  });
  return {
    head: { value: c.current.season || "?", ring: ((now - c.current.startedAt) / WEEK) * 100, ringTone: "info", hero: SEASON_ICON[c.current.season] || "🌾",
      cap: `${SEASON_ICON[c.current.season] || ""} next season in ${days} d · ${act.length ? `${act.length} signal${act.length === 1 ? "" : "s"}` : "no signal"}` },
    items,
    tiles: [
      { label: "next in", value: `${days} d` },
      { label: "signals", value: act.length },
      { label: "stable", value: c.items.filter((x) => x.stable).length },
    ],
    foot: act.length ? "" : "No stable crop is in its buying or selling season this week.",
  };
};

// trades: the realised FLOWER; every trade newest first (the bar = its FLOWER P/L against the
// biggest); the chart = the realised FLOWER summed sale by sale
specTrades.look = "number";
specTrades.glanceModel = (data = {}, ctx = {}) => {
  const spec = specOf(ctx);
  if (spec.trades == null) return glanceWait(ctx, "trades", "Trade log");
  if (!spec.trades.length) return { empty: "No trades yet." };
  const st = tradeStats(spec);
  const open = st.rows.filter((r) => r.sell == null).length;
  const flowerVal = (r) => (r.t.currency === "FLOWER" && r.val != null ? r.val : null);
  const maxAbs = Math.max(0, ...st.rows.map((r) => Math.abs(flowerVal(r) || 0)));
  let run = 0;
  const series = st.rows.filter((r) => r.pnl != null && r.t.currency === "FLOWER").sort((a, b) => day(a.t.sell_date).localeCompare(day(b.t.sell_date)))
    .map((r) => (run += r.pnl));
  return {
    head: { value: signed(st.realized), unit: " 🌸", tone: st.realized >= 0 ? "ok" : "bad", hero: "📒",
      cap: `realised · ${st.rows.length} trade${st.rows.length === 1 ? "" : "s"}${open ? ` · ${open} open` : ""}` },
    // newest bought first, whatever order the API sent (it sends newest first; reversing listed the oldest)
    items: st.rows.slice().sort((a, b) => String(b.t.buy_date || "").localeCompare(String(a.t.buy_date || "")) || (Number(b.t.id) || 0) - (Number(a.t.id) || 0)).map((r) => ({ icon: icon(ctx, r.t.item) || "📒", name: r.t.item,
      sub: `${r.sell == null ? "open" : "sold"} · ${fmt(r.qty, 4)} · ${r.t.currency}`,
      value: r.val == null ? "—" : `${r.val >= 0 ? "+" : ""}${fmt(r.val, 2)}`, tone: r.val == null ? "" : r.val >= 0 ? "ok" : "bad",
      ...(flowerVal(r) != null && maxAbs > 0 ? { pct: (Math.abs(flowerVal(r)) / maxAbs) * 100 } : {}) })),
    tiles: [
      { label: "Realised", value: signed(st.realized) },
      { label: "Open cost", value: compact(st.openCost) },
      { label: "Open worth", value: `${st.openValued ? "" : "≥ "}${compact(st.openValue)}` },
      { label: "Trades", value: st.rows.length },
    ],
    ...(series.length >= 2 ? { series: [0, ...series] } : {}),
  };
};

// skim: sats per FLOWER today and whether it is a day to skim; the chart = the last 30 days of it
specSkim.look = "number";
specSkim.glanceModel = ({ farm } = {}, ctx = {}) => {
  const spec = specOf(ctx);
  if (!spec.sats && !spec.btc && !spec.ledger) {
    if (typeof ctx.ensure === "function") ctx.ensure();
    return { empty: "Loading the skim data…" };
  }
  const k = skimStats(spec, farm);
  const good = k.verdict !== "normal";
  const locked = !!errOf(ctx, "ledger");
  return {
    head: { value: k.now == null ? "—" : fmt(k.now, 1), unit: " sats", tone: good ? "ok" : "", hero: "₿",
      cap: `per FLOWER${k.avg30 ? ` · ${pct(k.now / k.avg30 - 1)} vs 30 d` : ""} · ${good ? "good day to skim" : "ordinary day"}` },
    items: [
      { icon: good ? "✅" : "⏳", name: "Today", sub: k.verdict === "dump" ? "BTC dropped 4 %+" : k.verdict === "rich" ? "FLOWER 10 %+ over its 30 d avg" : "wait for a better day",
        chip: { text: good ? "skim" : "ordinary", tone: good ? "ok" : "" } },
      { icon: "🌸", name: "In the game", sub: k.now ? `≈ ${compact(k.bal * k.now)} sats` : "", value: `${compact(k.bal)} FLOWER` },
      { icon: k.btcChg != null && k.btcChg < 0 ? "📉" : "📈", name: "BTC 24 h", sub: spec.btc ? `$${fmt(spec.btc.usd)}` : "", value: pct(k.btcChg, 1), tone: k.btcChg != null && k.btcChg < 0 ? "bad" : "ok" },
      locked ? { icon: "🔒", name: "Skimmed", sub: "enter the key", value: "—" }
        : { icon: "🏦", name: "Skimmed", sub: `${k.skims.length} withdrawal${k.skims.length === 1 ? "" : "s"}`, value: `${fmt(k.skimBtc, 5)} ₿`, tone: "ok" },
    ],
    tiles: [
      { label: "sats/🌸", value: k.now == null ? "—" : fmt(k.now, 1) },
      { label: "in game", value: compact(k.bal) },
      { label: "BTC 24 h", value: pct(k.btcChg).replace(" ", "") },
      { label: "skimmed", value: locked ? "—" : `${fmt(k.skimBtc, 5)} ₿` },
    ],
    series: ((spec.sats) || []).slice(-30).map((p) => p.value),
  };
};

// eggs: the valid egg floor, its 24 h move and its line; the market numbers and your own eggs
specEggs.look = "chart-2";
specEggs.glanceModel = (data = {}, ctx = {}) => {
  const spec = specOf(ctx);
  if (spec.eggs == null) return glanceWait(ctx, "eggs", "Egg snapshots");
  const snaps = spec.eggs, last = snaps.length ? snaps[snaps.length - 1].data : null;
  if (!last) return { empty: "No egg snapshot yet — the collector sends one every hour." };
  const now = nowOf(ctx);
  const dayAgo = snaps.filter((x) => Date.parse(x.ts) <= now - 24 * 3600000).slice(-1)[0];
  const prev = dayAgo && dayAgo.data;
  const chg = prev && prev.floor_hidden_ron ? ` · ${pct(last.floor_hidden_ron / prev.floor_hidden_ron - 1)} in 24 h` : "";
  const mine = last.mine ? Object.entries(last.mine) : [];
  return {
    head: { value: fmt(last.floor_hidden_ron), unit: " RON", cap: `valid egg floor${chg}`, hero: "🥚" },
    items: [
      ...mine.map(([id, st]) => ({ icon: "🥚", name: `#${id}`, sub: "your egg", chip: { text: st === "Hidden" ? "valid" : st, tone: st === "Hidden" ? "ok" : "bad" } })),
      { icon: "🏷️", name: "10th ask", sub: last.ask_50th_ron != null ? `50th ${fmt(last.ask_50th_ron)} RON` : "", value: `${fmt(last.ask_10th_ron)} RON` },
      { icon: "⚠️", name: "Bad Eggs", sub: last.newly_flagged ? `+${fmt(last.newly_flagged)} last run` : "", value: fmt(last.official_bad_eggs), tone: "bad" },
      { icon: "🛒", name: "Sales 1 h", sub: last.median_sale_1h_hidden_ron != null ? `median ${fmt(last.median_sale_1h_hidden_ron)} RON` : "", value: fmt(last.sales_1h_hidden) },
      ...(last.listed_total != null ? [{ icon: "📋", name: "Listed", sub: last.asks_within_5pct != null ? `${fmt(last.asks_within_5pct)} within 5 %` : "", value: fmt(last.listed_total) }] : []),
      ...(last.top_offer_wron != null ? [{ icon: "🤝", name: "Best offer", value: `${fmt(last.top_offer_wron, 1)} WRON` }] : []),
    ],
    tiles: [
      { label: "RON floor", value: fmt(last.floor_hidden_ron) },
      { label: "10th ask", value: fmt(last.ask_10th_ron) },
      { label: "Bad Eggs", value: fmt(last.official_bad_eggs) },
      { label: "sales 1 h", value: fmt(last.sales_1h_hidden) },
    ],
    series: snaps.map((x) => x.data && x.data.floor_hidden_ron).filter((v) => v != null),
    foot: `${snaps.length} hourly snapshots`,
  };
};

export const SPECULATION_WIDGETS = [specCalendar, specTrades, specSkim, specEggs];
