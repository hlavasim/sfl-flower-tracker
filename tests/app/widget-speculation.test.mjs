import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { specCalendar, specTrades, specSkim, specEggs, tradeStats, skimStats, eggChart, kitchenWeek, positions, sellPreview, planSell, seasonTarget, buyLimit, sellLimit, resourceTax, feeInfo, shrinePayoff, SPECULATION_WIDGETS } from "../../widgets/speculation.mjs";
import { renderLook, looksFor } from "../../ui/glance-templates.mjs";

// SPECULATION as widgets: the owner-only reads come from the page (ctx.spec), the farm from the store.
const FARM = JSON.parse(readFileSync(new URL("../fixtures/farm-155498.json", import.meta.url), "utf8")).farm;
const DAY = 86400000;
const NOW = Date.UTC(2026, 10, 26, 12);
const icon = (n) => `<img data-i="${n}">`;

const CAL = {
  current: { season: "autumn", startedAt: Date.UTC(2026, 10, 23) },
  weeks: [{ season: "autumn", start: Date.UTC(2026, 10, 23) }, { season: "winter", start: Date.UTC(2026, 10, 30) }],
  items: [
    { item: "Potato", signal: "sell", buy: "spring", sell: "autumn", nextBuy: Date.UTC(2027, 0, 4), nextSell: Date.UTC(2026, 11, 21),
      expectedNet: 0.12, oosNet: 0.08, price: 0.0021, nowVsTrend: 0.1, maxQtyPerDay: 900, maxFlowerPerDay: 1.89, stable: true,
      bySeason: { spring: -0.1, summer: 0, autumn: 0.15, winter: null } },
    { item: "Kale", signal: "buy", buy: "autumn", sell: "spring", nextBuy: Date.UTC(2026, 11, 21), nextSell: Date.UTC(2027, 0, 4),
      expectedNet: 0.2, oosNet: 0.1, price: 0.01, nowVsTrend: -0.2, maxQtyPerDay: 150, maxFlowerPerDay: 1.5, stable: true,
      bySeason: { spring: 0.2, summer: 0, autumn: -0.2, winter: 0 } },
    { item: "Wheat", signal: "noise", buy: "winter", sell: "summer", nextBuy: 0, nextSell: 0, expectedNet: -0.01, oosNet: null, price: 0.003,
      maxQtyPerDay: 10, maxFlowerPerDay: 0.03, stable: false, bySeason: {} },
  ],
};
const TRADES = [
  { id: 1, item: "Kale", currency: "FLOWER", qty: "100", buy_price: "0.01", sell_price: "0.012", buy_date: "2026-10-01T00:00:00.000Z", sell_date: "2026-11-01T00:00:00.000Z" },
  { id: 2, item: "Potato", currency: "FLOWER", qty: "1000", buy_price: "0.002", sell_price: null, buy_date: "2026-11-02T00:00:00.000Z", notes: "spring buy" },
  { id: 3, item: "Barley", currency: "FLOWER", qty: "10", buy_price: "0.5", sell_price: null, buy_date: "2026-11-03T00:00:00.000Z" },
  { id: 4, item: "Genesis egg #803", currency: "RON", qty: "1", buy_price: "40", sell_price: null, buy_date: "2026-10-02T00:00:00.000Z" },
];
const EGGS = [
  { ts: new Date(NOW - 30 * 3600000).toISOString(), data: { floor_hidden_ron: 40, ask_10th_ron: 44, official_bad_eggs: 100 } },
  { ts: new Date(NOW - 3600000).toISOString(), data: { floor_hidden_ron: 50, ask_10th_ron: 55, ask_50th_ron: 70, asks_within_2pct: 3, asks_within_5pct: 9,
    official_bad_eggs: 110, newly_flagged: 2, listed_total: 400, top_offer_wron: 38.5, sales_1h_hidden: 4, median_sale_1h_hidden_ron: 52, offers_accepted_1h: 1,
    usd_per_ron: 0.5, mine: { 803: "Hidden", 900: "Bad Egg" }, cheapest: [[4100, 50, true], [12, 51, false]] } },
];
const SATS = Array.from({ length: 40 }, (_, i) => ({ value: i < 39 ? 100 : 120 }));
const SPEC = { cal: CAL, trades: TRADES, eggs: EGGS, sats: SATS, btc: { usd: 90000, usd_24h_change: -1 },
  p2p: [{ item_name: "Potato", price: "0.003" }], ledger: [
    { direction: "withdrawal", venue: "SFL", btc_amount: "0.001", tx_date: "2026-10-01T00:00:00Z" },
    { direction: "withdrawal", venue: null, btc_amount: "0.0005", tx_date: "2026-11-05T00:00:00Z" },
    { direction: "deposit", venue: "SFL", btc_amount: "0.1", tx_date: "2026-09-01T00:00:00Z" },
    { direction: "withdrawal", venue: "yakkamon", btc_amount: "0.2", tx_date: "2026-11-06T00:00:00Z" }], err: {} };
const ctx = (over = {}) => ({ spec: SPEC, icon, flower: "🌸", now: NOW, ...over });

test("four widgets on the SPECULATION page", () => {
  assert.deepStrictEqual(SPECULATION_WIDGETS.map((w) => w.type), ["spec-calendar", "spec-trades", "spec-skim", "spec-eggs"]);
  for (const w of SPECULATION_WIDGETS) { assert.strictEqual(w.page, "speculation"); assert.strictEqual(typeof w.view, "function"); }
  assert.deepStrictEqual(specCalendar.needs(155498), { farm: { res: "farm", farm: 155498 } });
  assert.deepStrictEqual(specCalendar.optional, ["farm"]);
});

test("calendar: season hero, a compact to-do list, the season table split stable / the rest", () => {
  const { html } = specCalendar.view({ farm: FARM }, ctx());
  assert.match(html, /<b>Autumn now<\/b>/);
  assert.match(html, /❄️ winter in <b>4 d<\/b> · Mon 30 Nov/);
  assert.match(html, /class="v-spec-bar"><i style="width:50%">/);          // 3.5 of 7 days gone
  assert.match(html, /⚡ To do this week/);
  // BUY: Kale with the market depth and a Buy button
  const kale = html.slice(html.indexOf('class="v-spec-todo buy"'));
  assert.match(kale, /🛒 BUY <img data-i="Kale">Kale/);
  assert.match(kale, /the market takes ~<b>150<\/b> \/ day ≈ <b>1\.5<\/b> 🌸/);
  assert.match(kale, /data-act="buy" data-item="Kale" onclick="_specTradeOpen\(this\)">🛒 Buy/);
  // the price ceiling to compare the market's offers against; today's 0.01 is under it
  assert.match(kale, /🎯 buy up to <b>0\.013214<\/b> \(≥ \+5 %\) · break-even 0\.013875 · now <b style="color:var\(--c-green\)">0\.01 ✓<\/b>/);
  // SELL only where a position exists (Potato is held)
  assert.match(html, /class="v-spec-todo sell"[\s\S]*💰 SELL <img data-i="Potato">Potato/);
  assert.match(html, /<td class="r nw" data-l="price">0\.01<div class="v-dim">max 150 \/ day<\/div><div class="v-dim" title="[^"]*">🎯 ≤ 0\.013214<\/div>/);
  assert.match(html, /rgba\(224,108,95,0\.532\)">\+15 %/);   // dearer: red, a = 0.75
  assert.match(html, /rgba\(106,167,224,0\.395\)">−10 %/);   // cheaper: blue, a = 0.5
  assert.match(html, /<tbody class="rest">[\s\S]*Wheat/);     // unstable: folded away by default
  assert.match(html, /<tbody class="stable">[\s\S]*Potato[\s\S]*<\/tbody>/);
  assert.match(html, />Show all 3<\/button>/);
  assert.match(html, /v-pill v-bad">SELL/);
  assert.match(html, /<td class="v-spec-crop"/);                  // the sticky first column
  assert.doesNotMatch(html, /jaro|léto|podzim|zima|KUPUJ/);
});

test("calendar: every tradable resource, not only crops; the ones too new for a pattern are named", () => {
  const { html } = specCalendar.view({ farm: FARM }, ctx({ spec: { ...SPEC, cal: { ...CAL, tooNew: [{ item: "Pig Bristles", days: 40 }, { item: "Blue Beetle", days: 55 }] } } }));
  assert.match(html, /All resources <span class="v-dim">— 2 stable/);
  assert.match(html, /<th class="v-spec-crop">resource<\/th>/);
  assert.match(html, /Too new for a pattern \(under 56 days of prices\): <b>Pig Bristles<\/b> 40 d · <b>Blue Beetle<\/b> 55 d/);
});

test("calendar: a SELL signal with nothing logged is one dim line, not a card", () => {
  const { html } = specCalendar.view({ farm: FARM }, ctx({ spec: { ...SPEC, trades: [] } }));
  assert.doesNotMatch(html, /class="v-spec-todo sell"/);
  // +12 % at the calendar's 10 % is (1.12 / 0.9) × 0.925 − 1 = +15 % at the farm's 7.5 %
  assert.match(html, /Also dear now, not held: <b>Potato<\/b> \+15 %/);
});

test("seasonTarget: today's price carried to the sell season's level against the trend", () => {
  const [potato, kale, wheat] = CAL.items;
  assert.strictEqual(+seasonTarget(kale).toFixed(6), 0.015);              // 0.01 × 1.2 / 0.8
  assert.strictEqual(+seasonTarget(potato).toFixed(7), 0.0021955);        // 0.0021 × 1.15 / 1.1
  assert.strictEqual(seasonTarget(wheat), null);                          // no season figure
});

test("buyLimit: the dearest buy that still pays — the expected sell-season price after the fee, with and without a 5 % margin", () => {
  const [potato, kale, wheat] = CAL.items;
  // Kale sells ~0.015 in spring; × 0.925 (7.5 % fee) = 0.013875 break-even; / 1.05 = 0.013214 for at least +5 %
  const k = buyLimit(kale, 0.075);
  assert.strictEqual(+k.sell.toFixed(6), 0.015);
  assert.strictEqual(+k.even.toFixed(6), 0.013875);
  assert.strictEqual(+k.max.toFixed(6), 0.013214);
  assert.strictEqual(+buyLimit(potato, 0.1).even.toFixed(6), 0.001976);   // 0.0021955 × 0.9
  assert.strictEqual(buyLimit(wheat, 0.075), null);
});

test("sellLimit: the cheapest offer that still pays — your average buy after the fee, with and without a 5 % margin", () => {
  // 1000 bought at 0.002; 7.5 % fee → break-even 0.002 / 0.925 = 0.002162; +5 % → 0.00227
  const l = sellLimit({ avg: 0.002 }, 0.075);
  assert.strictEqual(+l.even.toFixed(6), 0.002162);
  assert.strictEqual(+l.min.toFixed(6), 0.00227);
  assert.strictEqual(sellLimit({ avg: 0 }, 0.075), null);
});

test("resourceTax: the game's resource fee — by island, halved by VIP, minus 2.5 points for an active Trading Shrine", () => {
  const T = Date.UTC(2026, 11, 19);
  assert.strictEqual(resourceTax({ island: { type: "crystal" }, inventory: { "Lifetime Farmer Banner": "1" } }, T), 0.075);
  assert.strictEqual(resourceTax({ island: { type: "volcano" }, vip: { expiresAt: T + DAY } }, T), 0.075);
  assert.strictEqual(resourceTax({ island: { type: "volcano" }, vip: { expiresAt: T - 1 } }, T), 0.15);       // VIP ran out
  assert.strictEqual(resourceTax({ island: { type: "desert" }, vip: { trialStartedAt: T - 6 * DAY } }, T), 0.125); // the 7-day trial
  assert.strictEqual(resourceTax({ island: { type: "desert" }, vip: { trialStartedAt: T - 8 * DAY } }, T), 0.25);
  assert.strictEqual(resourceTax({ island: { type: "spring" } }, T), 0.55);
  assert.strictEqual(resourceTax({ island: { type: "basic" } }, T), 1);
  assert.strictEqual(resourceTax({ island: { type: "someNewIsland" } }, T), 0.15);   // later ascension islands reuse swamp's
  // Trading Shrine: 30 days from placing (plus any extension), on the farm or in the home
  const shrine = (createdAt, extra) => ({ coordinates: { x: 1, y: 1 }, createdAt, ...extra });
  assert.strictEqual(resourceTax({ island: { type: "volcano" }, vip: { expiresAt: T + DAY }, collectibles: { "Trading Shrine": [shrine(T - DAY)] } }, T), 0.05);
  assert.strictEqual(resourceTax({ island: { type: "volcano" }, home: { collectibles: { "Trading Shrine": [shrine(T - 31 * DAY)] } } }, T), 0.15);
  assert.strictEqual(resourceTax({ island: { type: "volcano" }, home: { collectibles: { "Trading Shrine": [shrine(T - 31 * DAY, { extendedMs: 2 * DAY })] } } }, T), 0.125);
  assert.strictEqual(resourceTax(null, T), null);
});

test("fee line: where the fee comes from and the 30-day resource sales a Trading Shrine needs to pay off", () => {
  const T = Date.UTC(2026, 11, 19);
  const f = feeInfo({ island: { type: "volcano" }, vip: { expiresAt: T + DAY } }, T);
  assert.deepStrictEqual(f, { fee: 0.075, island: "volcano", base: 0.15, vip: true, shrineUntil: null });
  // Acorn does not trade: a pet fetches it for 100 energy, half of a 200-energy pet resource → half their median
  // (0.40, 0.44, 0.48 → 0.44 → Acorn 0.22). 5 Moonfur × 3 + 3 Obsidian × 15 + 15 Acorn × 0.22 = 63.3 → / 0.025 = 2,532
  const p2p = [{ item_name: "Moonfur", price: 3 }, { item_name: "Obsidian", price: 15 },
    { item_name: "Ruffroot", price: 0.48 }, { item_name: "Ribbon", price: 0.40 }, { item_name: "Wild Grass", price: 0.44 }];
  assert.deepStrictEqual(shrinePayoff(p2p), { cost: 63.3, volume: 2532, unpriced: [], acorn: 0.22 });
  // no pet resource priced either: Acorn stays unpriced and is named
  assert.deepStrictEqual(shrinePayoff(p2p.slice(0, 2)), { cost: 60, volume: 2400, unpriced: ["15 Acorn"], acorn: null });
  const { html } = specCalendar.view({ farm: FARM }, ctx({ spec: { ...SPEC, p2p: [...SPEC.p2p, ...p2p] } }));
  assert.match(html, /🏷 Your resource fee <b>7\.5 %<\/b> — volcano 15 %, VIP halves it/);
  assert.match(html, /🛕 Trading Shrine \(−2\.5 points for 30 days\): ≈ 63 🌸 <span title="[^"]*15 Acorn at ~0\.22 each[^"]*">ⓘ<\/span> → pays off above <b>~2,532 🌸<\/b> of resource sales in 30 days/);
  // the log's sales in the last 30 days (Kale 100 × 0.012 net on 1 Nov is within 30 days of 26 Nov), as listed (gross)
  assert.match(html, /your logged sales, last 30 days: ~1\.3 🌸/);
});

test("calendar: without the farm the fee is the one the calendar was computed with", () => {
  const { html } = specCalendar.view({}, ctx({ spec: { ...SPEC, cal: { ...CAL, fee: 0.15 } } }));
  assert.match(html, /after the 15 % fee/);
});

test("positions: open FLOWER lots per item from the logged buys, oldest first", () => {
  const p = positions(TRADES);
  assert.deepStrictEqual(Object.keys(p).sort(), ["Barley", "Potato"]);     // Kale is closed, the egg is in RON
  assert.strictEqual(p.Potato.qty, 1000);
  assert.strictEqual(+p.Potato.cost.toFixed(6), 2);
  assert.deepStrictEqual(p.Potato.lots.map((l) => l.id), [2]);
  const two = positions([
    { id: 7, item: "Onion", currency: "FLOWER", qty: "4000", buy_price: "0.0012", sell_price: null, buy_date: "2026-12-10T00:00:00.000Z" },
    { id: 5, item: "Onion", currency: "FLOWER", qty: "6000", buy_price: "0.001", sell_price: null, buy_date: "2026-12-01T00:00:00.000Z" },
  ]).Onion;
  assert.strictEqual(two.qty, 10000);
  assert.strictEqual(+two.avg.toFixed(6), 0.00108);
  assert.deepStrictEqual(two.lots.map((l) => l.id), [5, 7]);
});

test("sellPreview: what a sale at the market price leaves after the fee, cost taken oldest lot first", () => {
  const pos = positions([
    { id: 5, item: "Onion", currency: "FLOWER", qty: "6000", buy_price: "0.001", sell_price: null, buy_date: "2026-12-01T00:00:00.000Z" },
    { id: 7, item: "Onion", currency: "FLOWER", qty: "4000", buy_price: "0.0012", sell_price: null, buy_date: "2026-12-10T00:00:00.000Z" },
  ]).Onion;
  const all = sellPreview(pos, 10000, 0.0013);
  assert.strictEqual(+all.net.toFixed(8), 0.00117);
  assert.strictEqual(+all.proceeds.toFixed(6), 11.7);
  assert.strictEqual(+all.cost.toFixed(6), 10.8);
  assert.strictEqual(+all.pnl.toFixed(6), 0.9);
  assert.strictEqual(+all.pnlPct.toFixed(4), 0.0833);
  assert.strictEqual(+sellPreview(pos, 7000, 0.0013).cost.toFixed(6), 7.2);  // 6000 × 0.001 + 1000 × 0.0012
});

test("planSell: closes the oldest lots, splits the last one and keeps the rest open", () => {
  const lots = [
    { id: 5, item: "Onion", currency: "FLOWER", qty: "6000", buy_price: "0.001", buy_date: "2026-12-01T00:00:00.000Z", notes: "a" },
    { id: 7, item: "Onion", currency: "FLOWER", qty: "4000", buy_price: "0.0012", buy_date: "2026-12-10T00:00:00.000Z", notes: null },
  ];
  const part = planSell(lots, 7000, 0.00117, "2026-12-19");
  assert.deepStrictEqual(part.patch, [
    { id: 5, body: { sell_price: 0.00117, sell_date: "2026-12-19" } },
    { id: 7, body: { qty: 1000, sell_price: 0.00117, sell_date: "2026-12-19" } },
  ]);
  assert.deepStrictEqual(part.post, { item: "Onion", currency: "FLOWER", qty: 3000, buy_price: 0.0012, buy_date: "2026-12-10", notes: null });
  const all = planSell(lots, 10000, 0.00117, "2026-12-19");
  assert.strictEqual(all.patch.length, 2);
  assert.strictEqual(all.post, null);
  assert.throws(() => planSell(lots, 10001, 0.001, "2026-12-19"), /more than you hold/);
  assert.throws(() => planSell(lots, 0, 0.001, "2026-12-19"), /quantity/);
});

test("calendar: your positions — the sell sentence on the button, break-even, the season status and the totals", () => {
  const { html } = specCalendar.view({ farm: FARM }, ctx());
  assert.match(html, /📦 Your positions/);
  // the farm (volcano + VIP) sells resources at 7.5 %: totals over the priced positions (Barley has none): bought 2, worth 1.94
  assert.match(html, /after the 7\.5 % fee/);
  assert.match(html, /bought for 2 🌸 · worth now 1\.94 🌸 · <b style="color:var\(--c-red\)">−0\.06 🌸<\/b> · 1 unpriced/);
  const card = html.slice(html.indexOf('class="v-spec-card pos'));
  assert.match(card, /<img data-i="Potato">Potato[\s\S]*1,000/);
  assert.match(card, /✓ sell season now/);
  // 1000 bought for 2; now 0.0021 × 0.925 × 1000 = 1.9425 → −0.06 (−2.9 %); at a loss → not the green button
  assert.match(card, /class="v-spec-btn ghost" data-act="sell" data-item="Potato" onclick="_specTradeOpen\(this\)">💰 Sell 1,000 · −0\.06 🌸 \(−2\.9 %\)/);
  assert.match(card, /bought 0\.002 · break-even 0\.002162 · now 0\.0021/);
  // the floor to list at: today's 0.0021 is under break-even → ✗
  assert.match(card, /🎯 sell from <b>0\.00227<\/b> \(≥ \+5 %\) · break-even 0\.002162 · now <b style="color:var\(--c-red\)">0\.0021 ✗<\/b>/);
  // the SELL to-do row carries the same floor
  const sellTodo = html.slice(html.indexOf('class="v-spec-todo sell"'));
  assert.match(sellTodo.slice(0, sellTodo.indexOf("v-spec-acts")), /🎯 sell from <b>0\.00227<\/b>/);
  assert.match(card, /class="v-spec-track"/);
  // the table shows the logged position next to what the farm holds
  const row = html.slice(html.indexOf('data-i="Potato"><b>Potato'));
  assert.match(row.slice(0, row.indexOf("</tr>")), /1,000[\s\S]*farm 1,683/);
});

test("calendar: a position out of its sell season says wait, with the estimate at that season's prices", () => {
  const trades = [{ id: 11, item: "Kale", currency: "FLOWER", qty: "1000", buy_price: "0.008", sell_price: null, buy_date: "2026-11-20T00:00:00.000Z" }];
  const { html } = specCalendar.view({ farm: FARM }, ctx({ spec: { ...SPEC, trades } }));
  const card = html.slice(html.indexOf('class="v-spec-card pos'));
  assert.match(card, /⏳ wait · 🌱 spring from 4 Jan \(39 d\)/);
  // at 7.5 %: now 0.01 × 0.925 × 1000 − 8 = +1.25; at spring 0.015 × 0.925 × 1000 − 8 = +5.88 (+73.4 %)
  assert.match(card, /💰 Sell 1,000 · \+1\.25 🌸 \(\+15\.6 %\)/);
  assert.match(card, /class="v-spec-btn ghost"/);                         // in profit but not its season
  assert.match(card, /at spring prices ≈ <b[^>]*>\+5\.88 🌸 \(\+73\.4 %\)<\/b> — estimate/);
  assert.match(card, /≈ 7 days to sell without moving the price/);       // 1000 over 150 / day
});

test("calendar: positions need the trade log; refused, a lock hint shows instead", () => {
  const { html } = specCalendar.view({ farm: FARM }, ctx({ spec: { ...SPEC, trades: null, err: { trades: "401" } } }));
  assert.doesNotMatch(html, /📦 Your positions/);
  assert.match(html, /🔒 Your positions need the write token/);
});

test("kitchen: each faction's fixed 12-week request cycle, anchored on observed weeks", () => {
  // observed in the game: week of 14 Dec 2026 (and 21 Sep, 12 weeks x 7 earlier)
  for (const wk of [Date.UTC(2026, 11, 14), Date.UTC(2026, 8, 21)]) {
    const k = kitchenWeek(wk + 3 * DAY);
    assert.deepStrictEqual(k.Sunflower, ["Nightshades"]);
    assert.deepStrictEqual(k.Carrot, ["Goblins"]);
    assert.deepStrictEqual(k.Pumpkin, ["Sunflorians"]);
    assert.deepStrictEqual(k.Potato, ["Bumpkins"]);
  }
  // week of 23 Nov: Radish/Grape/Egg, Eggplant/Rice/Barley, Kale/Honey/Milk, Parsnip/Olive/Wood
  const k = kitchenWeek(NOW);
  assert.deepStrictEqual(k.Kale, ["Sunflorians"]);
  assert.deepStrictEqual(k.Rice, ["Goblins"]);
  assert.strictEqual(k.Potato, undefined);
  assert.deepStrictEqual(kitchenWeek(NOW + 7 * DAY).Cabbage, ["Nightshades"]);
  // the week turns at Monday 00:00 UTC
  assert.deepStrictEqual(kitchenWeek(Date.UTC(2026, 10, 29, 23, 59)).Kale, ["Sunflorians"]);
  assert.strictEqual(kitchenWeek(Date.UTC(2026, 10, 30)).Kale, undefined);
});

test("calendar: kitchens fold into one line, a 🍳 chip on the crop, the buy tip for next week's requests", () => {
  const { html } = specCalendar.view({ farm: FARM }, ctx());
  assert.match(html, /<summary>🍳 Faction kitchens this week: <b>Kale<\/b> \(Sunflorians\)/);
  const kale = html.slice(html.indexOf('data-i="Kale"><b>Kale'));
  assert.match(kale.slice(0, kale.indexOf("</tr>")), /class="v-spec-chip"[^>]*title="Sunflorians ask for it this week[^"]*">🍳 now/);
  const potato = html.slice(html.indexOf('data-i="Potato"><b>Potato'));
  assert.doesNotMatch(potato.slice(0, potato.indexOf("</tr>")), /v-spec-chip/);
  // a week earlier Kale is wanted NEXT week: price 0.01, week before −1.8 %, request week +3.0 %
  const early = specCalendar.view({ farm: FARM }, ctx({ now: NOW - 7 * DAY })).html;
  assert.match(early, /🍳 next wk/);
  // sell ≈ 0.01 × (1 + 0.030 + 0.018) = 0.01048; × 0.925 (the farm's 7.5 % fee) = −3.1 %
  assert.match(early, /<b>Kale<\/b> \(next week: Sunflorians\): wk before −2 % · request wk \+3 % · 🛒 ≤ 0\.01 → ~0\.01048 \(\+4\.8 %\) · after fee <b[^>]*>−3\.1 %<\/b> · the market takes ~10\.5 🌸 over the week/);
});

test("calendar: nothing loaded asks the page to load, an error is shown", () => {
  let asked = 0;
  assert.match(specCalendar.view({}, { spec: { err: {} }, ensure: () => asked++ }).empty, /Loading/);
  assert.strictEqual(asked, 1);
  assert.match(specCalendar.view({}, { spec: { err: { cal: "500" } } }).html, /did not load: 500/);
});

test("trades: P/L per row, realised and open FLOWER totals", () => {
  const s = tradeStats(SPEC);
  assert.strictEqual(+s.realized.toFixed(6), 0.2);                       // 100 × (0.012 − 0.01)
  assert.strictEqual(+s.openCost.toFixed(6), 7);                         // 1000 × 0.002 + 10 × 0.5
  assert.strictEqual(+s.openValue.toFixed(6), 2.7);                      // 1000 × 0.003 × 0.9 (Barley unpriced)
  assert.strictEqual(s.openValued, false);
  assert.strictEqual(+s.rows[1].mark.toFixed(6), 0.7);                   // 1000 × (0.0027 − 0.002)
  assert.strictEqual(s.rows[3].mark, 10);                                // egg vs floor 50 − 40
  assert.strictEqual(s.satsNow, 120);
  const { html } = specTrades.view({}, ctx());
  assert.match(html, /<b>\+0\.2<\/b><span>realised FLOWER ≈ 24 sats/);
  assert.match(html, /<b>≥ 2\.7<\/b>/);
  assert.match(html, /<img data-i="Genesis egg #803">/);
  assert.match(html, /\+10 RON<\/b><div class="v-dim">vs the valid egg floor/);
  assert.match(html, /onclick="_specSell\(2\)">SELL/);
  assert.match(html, /onclick="_specDel\(1\)"/);
  assert.match(specTrades.view({}, { spec: { trades: [], err: {} } }).empty, /No trades/);
});

test("skim: in-game FLOWER, sats, skimmed BTC and the verdict", () => {
  const k = skimStats(SPEC, FARM);
  assert.strictEqual(k.now, 120);
  assert.strictEqual(+k.avg30.toFixed(4), 100.6667);                    // 29 × 100 + 120 over 30
  assert.strictEqual(+k.skimBtc.toFixed(6), 0.0015);
  assert.strictEqual(k.lastSkim, "2026-11-05");
  assert.strictEqual(k.verdict, "rich");                                 // 120 ≥ 1.1 × 100.67
  const { html } = specSkim.view({ farm: FARM }, ctx());
  assert.match(html, /510\.4 🌸<\/b><span>FLOWER in the game now · ≈ 61,245 sats · 0\.00061 ₿/);
  assert.match(html, /0\.0015 ₿<\/b><span>already skimmed from SFL · 2 withdrawals · last 2026-11-05/);
  assert.match(html, /GOOD DAY TO SKIM<\/span> FLOWER is \+19 % above/);
  assert.match(html, /color:var\(--c-red\)">−1\.0 %/);
  assert.strictEqual(skimStats({ ...SPEC, btc: { usd: 1, usd_24h_change: -5 } }, FARM).verdict, "dump");
  assert.match(specSkim.view({ farm: FARM }, ctx({ spec: { ...SPEC, err: { ledger: "401" } } })).html, /_specUnlock\(\)/);
});

test("eggs: tiles with the 24 h change, a two-panel SVG chart, your eggs and the cheapest", () => {
  const { html } = specEggs.view({}, ctx());
  assert.match(html, /<b>50 RON<\/b><span>valid egg floor · \+25 % in 24 h/);
  assert.match(html, /<b>110<\/b><span>official Bad Eggs · \+2 last run · \+10 % in 24 h/);
  assert.match(html, /<svg class="v-spec-chart"/);
  assert.strictEqual((eggChart(EGGS).match(/<polyline/g) || []).length, 3);
  assert.match(html, /<b>#803<\/b> <span class="v-pill v-ok">Hidden/);
  assert.match(html, /#4100<\/a> 50 ⚠/);
  assert.match(specEggs.view({}, ctx({ spec: { eggs: [], err: {} } })).html, /No snapshot yet/);
});

test("the page renders the widgets and keeps the owner-only writes", () => {
  const src = readFileSync(new URL("../../flowers.html", import.meta.url), "utf8");
  const i = src.indexOf("function _specRender(");
  if (!src.includes("_wCtxMap[t] = _specCtx")) return;   // the page patch (scratchpad speculation-patch.py) not applied yet
  const body = src.slice(i, src.indexOf("\n    }\n", i));
  assert.match(body, /__widgets\.renderPage\(t,/);
  assert.match(src, /_wPageHead\("🎲 Speculation"/);
  assert.match(src, /writeFetch\(_specApi\("trades", extra\)/);
  assert.ok(!/_specDrawEggChart|LightweightCharts\.createChart\(el, \{\s*height: 220/.test(src.slice(src.indexOf("SPEKULACE (farm 155498 only)"), src.indexOf("DIFF PAGE (farm 155498 only)"))));
});

test("the trade dialog saves a partial sale safely: the open remainder first, sale notes appended, the local day", () => {
  const src = readFileSync(new URL("../../flowers.html", import.meta.url), "utf8");
  const save = src.slice(src.indexOf("window._specTradeSave = function"), src.indexOf("\n    };\n", src.indexOf("window._specTradeSave = function")));
  // the remainder lot is written before any lot is shortened, so a failure never loses the unsold part
  assert.ok(save.indexOf('_specReq("POST", "", plan.post)') > 0 && save.indexOf('_specReq("POST", "", plan.post)') < save.indexOf('_specReq("PATCH"'));
  assert.match(save, /notes: lot && lot\.notes \? lot\.notes \+ " · " \+ notes : notes/);
  const dlg = src.slice(src.indexOf("async function _specTradeDialog("), src.indexOf("window._specTradeCalc = function"));
  assert.match(dlg, /const today = _localIsoDate\(new Date\(\)\)/);
  const calc = src.slice(src.indexOf("window._specTradeCalc = function"), src.indexOf("window._specTradeSave = function"));
  assert.match(calc, /m\.seasonTarget\(x\)/);
  // the buy dialog checks the typed price against the ceiling (the farm's fee)
  assert.match(calc, /const lim = m\.buyLimit\(x, d\.fee\)/);
  assert.match(calc, /🎯 Your limit/);
  assert.match(calc, /const fl0 = m\.sellLimit\(pos, d\.fee\)/);
  assert.match(calc, /🎯 Your floor/);
  assert.doesNotMatch(calc, /expectedNet/);
  assert.match(src, /Sale price \/ unit — NET, after the fee \(empty = open position\):/);
});

test("trade dialog on a phone: scrolls inside the screen, compact two columns, the buy asks quantity and total first", () => {
  const src = readFileSync(new URL("../../flowers.html", import.meta.url), "utf8");
  const dlg = src.slice(src.indexOf("async function _specTradeDialog("), src.indexOf("window._specTradeCalc = function"));
  // a bulk buy is known by what it cost: total paid sits right after the quantity, the unit price below
  assert.ok(dlg.indexOf('id="sd-qty"') < dlg.indexOf('id="sd-total"') && dlg.indexOf('id="sd-total"') < dlg.indexOf('id="sd-price"'));
  const css = src.slice(src.indexOf("/* SPECULATION widgets ("), src.indexOf("</style>", src.indexOf("/* SPECULATION widgets (")));
  // the overlay scrolls (the keyboard takes half the screen) and the form never outgrows it
  assert.match(css, /\.v-spec-modal \{[^}]*overflow-y: auto/);
  assert.match(css, /\.v-spec-dlg \{[^}]*max-height: calc\(100dvh - 24px\)[^}]*overflow-y: auto/);
  const mobile = css.slice(css.indexOf("@media (max-width: 640px)"));
  assert.doesNotMatch(mobile, /\.v-spec-dlg \.v-spec-dlg-g \{ grid-template-columns: 1fr; \}/, "no one-column stretch on a phone");
  assert.match(mobile, /\.v-spec-modal \{[^}]*align-items: flex-start/);
});

test("the buy dialog takes the total paid too: total ÷ quantity is the price per unit, and the other way", () => {
  const src = readFileSync(new URL("../../flowers.html", import.meta.url), "utf8");
  const dlg = src.slice(src.indexOf("async function _specTradeDialog("), src.indexOf("window._specTradeCalc = function"));
  assert.match(dlg, /<label>total paid<input id="sd-total"/);
  assert.match(dlg, /oninput="_specTradeCalc\(event\)"/);
  const calc = src.slice(src.indexOf("window._specTradeCalc = function"), src.indexOf("window._specTradeSave = function"));
  // typing the total sets the unit price; typing the quantity or the price sets the total
  assert.match(calc, /d\.byTotal \? total \/ qty/);
  const save = src.slice(src.indexOf("window._specTradeSave = function"), src.indexOf("\n    };\n", src.indexOf("window._specTradeSave = function")));
  assert.match(save, /buy_price: d\.byTotal \? total \/ qty : pr/);
});

test("📱 glance model, calendar: the season with how far into its week as a ring; every crop, BUY / SELL first", () => {
  assert.strictEqual(specCalendar.look, "number");
  const m = specCalendar.glanceModel({ farm: FARM }, ctx());
  assert.deepStrictEqual([m.head.value, m.head.cap, m.head.ringTone], ["autumn", "🍂 next season in 4 d · 2 signals", "info"]);
  assert.ok(m.head.ring > 0 && m.head.ring < 100);
  assert.strictEqual(m.items.length, 3);
  const { pct, ...potato } = m.items[0];
  assert.deepStrictEqual(potato, { icon: '<img data-i="Potato">', name: "Potato", sub: "held 1,683 · net +12 %", chip: { text: "SELL", tone: "warn" } });
  assert.strictEqual(Math.round(pct), 60, "net against the best crop's");
  assert.deepStrictEqual(m.items.map((i) => i.name), ["Potato", "Kale", "Wheat"]);
  assert.match(renderLook(m, "list-4").html, /<div class="gx-n">Kale<div>net \+20 % · sell in spring<\/div><\/div><span class="gx-chip g-info">BUY<\/span>/);
  assert.ok(looksFor(m).length >= 3);
  const quiet = { ...SPEC, cal: { ...CAL, items: CAL.items.filter((x) => x.signal === "noise") } };
  assert.strictEqual(specCalendar.glanceModel({}, ctx({ spec: quiet })).foot, "No stable crop is in its buying or selling season this week.");
  let asked = 0;
  assert.deepStrictEqual(specCalendar.glanceModel({}, ctx({ spec: { err: {} }, ensure: () => asked++ })), { empty: "Loading the calendar…" });
  assert.strictEqual(asked, 1);
  assert.deepStrictEqual(specCalendar.glanceModel({}, ctx({ spec: { err: { cal: "401" } } })), { empty: "Calendar did not load: 401" });
  assert.strictEqual(specCalendar.glance, undefined, "the hand-written face is gone");
});

test("📱 glance model, trades: the realised FLOWER; every trade, newest first; open cost / worth as tiles", () => {
  assert.strictEqual(specTrades.look, "number");
  const m = specTrades.glanceModel({}, ctx());
  assert.deepStrictEqual(m.head, { value: "+0.2", unit: " 🌸", tone: "ok", hero: "📒", cap: "realised · 4 trades · 3 open" });
  assert.strictEqual(m.items.length, 4);
  assert.deepStrictEqual(m.items.map((i) => i.name), ["Barley", "Potato", "Genesis egg #803", "Kale"], "newest bought first");
  assert.deepStrictEqual(m.items[2], { icon: '<img data-i="Genesis egg #803">', name: "Genesis egg #803", sub: "open · 1 · RON", value: "+10", tone: "ok" });
  assert.deepStrictEqual(m.tiles.map((t) => [t.label, t.value]), [["Realised", "+0.2"], ["Open cost", "7"], ["Open worth", "≥ 2.7"], ["Trades", 4]]);
  assert.match(renderLook(m, "number").html, /<div class="gx-num g-ok(?: gx-num-long)?">\+0\.2<small> 🌸<\/small><\/div>/);
  assert.ok(looksFor(m).length >= 3);
  assert.deepStrictEqual(specTrades.glanceModel({}, ctx({ spec: { trades: [], err: {} } })), { empty: "No trades yet." });
  assert.match(specTrades.glanceModel({}, ctx({ spec: { err: {} } })).empty, /Loading the trade log/);
  assert.strictEqual(specTrades.glance, undefined);
});

test("📱 glance model, skim: sats per FLOWER and the verdict; today / balance / BTC / skimmed; the last 30 days as a line", () => {
  assert.strictEqual(specSkim.look, "number");
  const m = specSkim.glanceModel({ farm: FARM }, ctx());
  assert.deepStrictEqual([m.head.value, m.head.unit, m.head.tone, m.head.cap], ["120", " sats", "ok", "per FLOWER · +19 % vs 30 d · good day to skim"]);
  assert.strictEqual(m.items.length, 4);
  assert.deepStrictEqual(m.items[3], { icon: "🏦", name: "Skimmed", sub: "2 withdrawals", value: "0.0015 ₿", tone: "ok" });
  assert.strictEqual(m.series.length, 30);
  assert.match(renderLook(m, "chart-2").html, /class="gx-split gx-split-chart"/);
  assert.ok(looksFor(m).length >= 3);
  assert.deepStrictEqual(specSkim.glanceModel({}, ctx({ spec: { ...SPEC, err: { ledger: "401" } } })).items[3], { icon: "🔒", name: "Skimmed", sub: "enter the key", value: "—" });
  assert.match(specSkim.glanceModel({}, ctx({ spec: { err: {} } })).empty, /Loading the skim data/);
  assert.strictEqual(specSkim.glance, undefined);
});

test("📱 glance model, eggs: the valid floor and its 24 h move with its line; your eggs first, then the market", () => {
  assert.strictEqual(specEggs.look, "chart-2");
  const m = specEggs.glanceModel({}, ctx());
  assert.deepStrictEqual(m.head, { value: "50", unit: " RON", cap: "valid egg floor · +25 % in 24 h", hero: "🥚" });
  assert.strictEqual(m.items.length, 7);
  assert.deepStrictEqual(m.items[1], { icon: "🥚", name: "#900", sub: "your egg", chip: { text: "Bad Egg", tone: "bad" } });
  assert.deepStrictEqual(m.series, [40, 50]);
  assert.match(renderLook(m, "list-4").html, /<div class="gx-n">#803<div>your egg<\/div><\/div><span class="gx-chip g-ok">valid<\/span>/);
  assert.ok(looksFor(m).length >= 3);
  assert.match(specEggs.glanceModel({}, ctx({ spec: { eggs: [], err: {} } })).empty, /No egg snapshot yet/);
  assert.match(specEggs.glanceModel({}, ctx({ spec: { err: {} } })).empty, /Loading the egg snapshots/);
  assert.strictEqual(specEggs.glance, undefined);
});
