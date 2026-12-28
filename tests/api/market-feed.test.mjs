import { test, beforeEach } from "node:test";
import assert from "node:assert";
import { createRequire } from "node:module";
import { getPool } from "../../api/_db.js";
import ITEM_NAMES from "../../api/_item-names.js";
import handler from "../../api/marketplace-orderbook.js";
import { fakePool, mockRes } from "./fake-pool.mjs";

/*
 * Prices, NFT floors and the FLOWER rate come from the game's marketplaceActivity feed
 * (?feed=prices|nfts|exchange), not from sfl.world. The upstream is faked at fetch.
 */
const idOf = (c, n) => Number(Object.keys(ITEM_NAMES[c]).find((i) => ITEM_NAMES[c][i] === n));
const report = () => ({
  [`collectibles-${idOf("collectibles", "Parsnip")}`]: { floor: 0.013, latestSale: 0.0129 },
  [`wearables-${idOf("wearables", "Parsnip")}`]: { floor: 549, bestOffer: 373 },
  [`collectibles-${idOf("collectibles", "Dumbo Octopus")}`]: { floor: 300, bestOffer: 200, latestSale: 271 },
  [`collectibles-${idOf("collectibles", "Truffle")}`]: { latestSale: 0.05 },
  [`collectibles-${idOf("collectibles", "Heart leaf")}`]: { floor: 0.7 },
  [`collectibles-${idOf("collectibles", "Anchovy")}`]: { floor: 5 },
  [`wearables-${idOf("wearables", "Chef Apron")}`]: { floor: 80 },
});

let up, get;
const orig = globalThis.fetch;
beforeEach(() => {
  Object.assign(globalThis.__marketBook, { at: 0, data: null, pending: null });
  delete process.env.KV_REST_API_URL; process.env.SFL_API_KEY = "test";
  up = async () => ({ ok: true, status: 200, json: async () => ({ data: { flowerPrice: 0.08, reports: { "2026-12-28": { items: report() } } } }) });
  get = async (query) => {
    globalThis.fetch = (...a) => up(...a);
    const res = mockRes();
    try { await handler({ method: "GET", query }, res); } finally { globalThis.fetch = orig; }
    return res;
  };
});
const dbRows = (rows) => { const p = getPool(), f = fakePool((sql) => (/FROM marketplace_daily/.test(sql) ? rows : [{ flower_price: 0.07 }])); p.query = f.query; };

test("prices: the crop's Parsnip, the last sale when nothing is listed, the app's spelling, no fish", async () => {
  const { prices } = (await get({ feed: "prices" }))._json;
  assert.deepEqual(prices, { Parsnip: 0.013, Truffle: 0.05, "Heart Leaf": 0.7 });
});

test("nfts: rows named and priced by collection + id, boost items without a market kept, goods left out", async () => {
  const { collectibles, wearables } = (await get({ feed: "nfts" }))._json;
  const dumbo = collectibles.find((r) => r.name === "Dumbo Octopus");
  assert.equal(dumbo.floor, 300); assert.equal(dumbo.lastSalePrice, 271);
  assert.equal(wearables.find((r) => r.name === "Parsnip").floor, 549);
  const apron = wearables.find((r) => r.name === "Chef Apron");
  assert.equal(apron.floor, 80); assert.equal(apron.have_boost, 1); assert.ok(apron.boost_text);
  assert.ok(collectibles.length > 100, "boost items with no row in the feed stay, unpriced");
  for (const n of ["Parsnip", "Truffle", "Anchovy"]) assert.ok(!collectibles.some((r) => r.name === n), n);
});

test("exchange: gem and coin packs at the feed's FLOWER price", async () => {
  const x = (await get({ feed: "exchange" }))._json;
  assert.equal(x.sfl.usd, 0.08);
  assert.ok(Math.abs(x.gems[100].sfl - 1.29 / 0.08) < 1e-9);
  assert.deepEqual(x.coins[64000], { coin: 64000, sfl: 200 });
});

test("book: a name shared with a wearable stays the collectible's", async () => {
  const { items } = (await get({ book: "1" }))._json;
  assert.equal(items.Parsnip.f, 0.013);
  assert.equal(items["Parsnip (wearable)"].f, 549);
  assert.equal(items["Chef Apron"].f, 80, "no collectible row trades under it");
});

test("the game does not answer: the collector's last hourly rows, flagged stale", async () => {
  up = async () => ({ ok: false, status: 429 });
  dbRows([{ collection: "collectibles", item_id: idOf("collectibles", "Parsnip"), floor: 0.02, best_offer: null, listing_count: 1, offer_count: 0, latest_sale: 0.01, captured_at: "2026-12-28T10:00:00Z" }]);
  const r = (await get({ feed: "prices" }))._json;
  assert.deepEqual(r, { at: "2026-12-28T10:00:00.000Z", stale: true, prices: { Parsnip: 0.02 } });
  const x = (await get({ feed: "exchange" }))._json;
  assert.equal(x.sfl.usd, 0.07);
});

test("neither the game nor the database: an error, never an empty price list", async () => {
  up = async () => ({ ok: false, status: 429 }); dbRows([]);
  assert.equal((await get({ feed: "prices" }))._status, 503);
});

test("requests that arrive together ask the game once", async () => {
  let n = 0; const base = up; up = async () => { n++; return base(); };
  await Promise.all(["prices", "nfts", "exchange"].map((feed) => get({ feed })));
  assert.equal(n, 1);
});

test("Azure collectors: the same prices from the same report", async () => {
  const { fetchPrices, fetchNfts } = createRequire(import.meta.url)("../../azure-functions/shared/api.js");
  const act = { reports: { "2026-12-28": { items: report() } } };
  assert.deepEqual(await fetchPrices(act), { Parsnip: 0.013, Truffle: 0.05, "Heart Leaf": 0.7 });
  assert.equal((await fetchNfts(act)).collectibles.find((r) => r.name === "Dumbo Octopus").floor, 300);
});
