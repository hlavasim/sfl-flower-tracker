import { buildCookingSection } from "../core/sections/cooking.mjs";
import { buildConstantsSection } from "../core/sections/constants.mjs";
import { buildPricesSection } from "../core/sections/prices.mjs";
import { valueDiff, diffPriceMap, diffRatesFor } from "../core/sections/diff.mjs";
import { buildPowerSection } from "../core/sections/power.mjs";
import { buildRoiSection } from "../core/sections/roi.mjs";
import { roadmapComputeEfficiency, _setRoadmapState } from "../core/engine/roadmap.mjs";
import { buildTreasurySection, buildTreasuryData } from "../core/sections/treasury.mjs";
import { buildRoadmapSection } from "../core/sections/roadmap.mjs";
import { buildAscensionSection } from "../core/sections/ascension.mjs";
import { buildWishlistSection } from "../core/sections/wishlist.mjs";
import { buildCookingSection as _cookingForAscension } from "../core/sections/cooking.mjs";
import { buildPlanSection, planRule } from "../core/sections/plan.mjs";
import { buildBudsSection } from "../core/sections/buds.mjs";
import { buildPetsSection } from "../core/sections/pets.mjs";
import { buildTicketsSection, buildTicketHistory, measuredActivity, pastChapterPace } from "../core/sections/tickets.mjs";
import { levelingPlan, defaultLevelingConfig, itemImpacts, budTypeFloors } from "../core/sections/leveling.mjs";
import { buildXpBudget } from "../core/sections/xp-budget.mjs";
import { computeBettyRate } from "../core/engine/prices.mjs";
import { CHAPTER_RESOURCE_PRICES } from "../core/data/chapter-items.mjs";
import { API_SPEC } from "../core/api-spec.mjs";
import { AsyncLocalStorage } from "node:async_hooks";

// Vercel auto-parses a JSON POST body into an object; the local dev-server passes
// the raw Buffer. Handle both (and a stringified body) so POST sections don't lose
// their { snapshots } payload — a mismatch here silently dropped ascension/roadmap
// efficiency on prod (windowDays 0 -> no ETAs).
// What section=leveling and the PLAN page's leveling budget compute from: prices, floors, the measured
// salt harvests and the measured XP a day (every source, the last weeks).
function _levelingInputs(ps, prices, coinsPerSFL, measured) {
  const floors = {};
  for (const it of ps.boostItems || []) if (it.floor > 0) floors[it.name] = it.floor;
  return { prices, coinsPerSFL, floors, bids: {}, budFloors: {},
    activity: measured && measured.saltHarvests > 0 ? { saltHarvests: measured.saltHarvests } : null,
    actualXpPerDay: measured && measured.xpPerDay > 0 ? measured.xpPerDay : null,
    freePoints: (ps.skillCostInfo && ps.skillCostInfo.freePoints) || 0, now: Date.now() };
}

function _parseBody(body) {
  if (!body) return {};
  if (Buffer.isBuffer(body)) { try { return JSON.parse(body.toString()); } catch { return {}; } }
  if (typeof body === "string") { try { return JSON.parse(body); } catch { return {}; } }
  return body;
}

const PROXY = process.env.PROXY_ORIGIN || "https://sunflower.sajmonium.quest";
const PRICES_URL = "https://sfl.world/api/v1/prices";
const NFTS_URL = "https://sfl.world/api/v1/nfts";
const EXCHANGE_URL = "https://sfl.world/api/v1.1/exchange";
// CoinGecko's keyless API answers 403 since 2026-09; Coinbase spot is public and keyless.
const BTC_URL = "https://api.coinbase.com/v2/prices/BTC-USD/spot";

// --- Short-TTL in-process cache for the two upstream fetches -------------------------------
// /api/compute is a pure read. Each migrated consumer on a page (marks today, more sections
// to follow) makes its own call to this endpoint, and each call re-fetches the same farm and
// the same prices from upstream. The upstream rate-limits aggressively (429, surfaced to us
// as a 502 through the proxy), so N consumers on one page load can turn into N upstream hits
// — and when one gets rate-limited, a page ends up half-priced (task F2-2-cache).
//
// Caching the parsed farm (keyed by farmId) and the parsed prices (single key — prices take
// no farm) lets near-simultaneous requests for the same farm share ONE upstream hit apiece
// instead of N. 10s TTL: comfortably covers the ~4-5 consumer calls a single page load fires
// today, short enough that "current farm state" is never meaningfully stale.
//
// Plain module-level Maps — not a distributed cache. On Vercel, each function instance keeps
// its own cache and a cold start drops it; that's expected and fine, because Fluid Compute
// reuses a warm instance across the concurrent/near-simultaneous requests one page load
// produces, which is exactly the case this is deduping.
//
// The cache stores the in-flight PROMISE, not just the resolved value. A page load's 4-5
// consumer calls arrive close enough together that a "check cache, fetch, cache the result"
// cache would let every one of them miss before the first fetch resolves (a stampede) — only
// callers that arrive strictly after a previous fetch finished would ever see a hit. Caching
// the promise itself, synchronously, before it's awaited, means callers that arrive while a
// fetch is still in flight share that same fetch instead of starting their own.
const CACHE_TTL_MS = 10_000;
const CACHE_MAX_ENTRIES = 64; // sweep expired entries past this — bounds a warm instance's farmCache
// The caches live on globalThis, not as bare module-level Maps: the dev server
// (dev-server.mjs) cache-busts THIS module with `?t=Date.now()` on every request, so a
// fresh module instance — and empty module-level caches — would be created per request,
// silently disabling the TTL dedupe and the stale fallback exactly where they get
// exercised most. On Vercel there is one instance either way; globalThis is a no-op there.
const G = globalThis.__computeShared ??= {};
const farmCache = G.farmCache ??= new Map(); // farmId -> { promise, expiresAt }
const pricesCache = G.pricesCache ??= new Map(); // "prices" -> { promise, expiresAt } — single entry, no farm key
const nftsCache = G.nftsCache ??= new Map(); // "nfts" -> { promise, expiresAt } — sections power+roi
// Slow-moving upstreams get longer TTLs than the 10s farm/prices default. Observed in
// Playwright runs: page loads that re-fetch nfts/exchange/btc every 10s trip sfl.world /
// coingecko rate limits (502 through the proxy) — yet NFT floors and exchange tiers move
// on minutes-to-hours timescales, so serving them minutes-stale is strictly better than
// serving a 502. Farm and p2p prices KEEP 10s (they are what "current state" means here).
const NFTS_TTL_MS = 5 * 60_000;
const EXCHANGE_TTL_MS = 60_000;
const BTC_TTL_MS = 60_000;
const exchangeCache = G.exchangeCache ??= new Map(); // "exchange" -> { promise, expiresAt } — sections power+roi
const btcCache = G.btcCache ??= new Map(); // "btc" -> { promise, expiresAt } — section=roi only

// Runs `run()` at most once per TTL per key, sharing the in-flight promise across callers
// that arrive before it settles. `run()` must resolve to `{ ok, ... }`; a `{ ok: false }`
// result (or a rejection) is evicted immediately so the very next call retries against
// upstream instead of replaying the failure for the rest of the TTL.
function cachedFetch(cache, key, run, ttlMs = CACHE_TTL_MS) {
  // Opportunistic sweep: drop successful-but-expired entries so a warm instance serving many
  // distinct farmIds does not grow the Map without bound (only failures self-evict below).
  if (cache.size > CACHE_MAX_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of cache) if (v.expiresAt <= now) cache.delete(k);
  }
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.promise;
  const entry = { promise: run(), expiresAt: Date.now() + ttlMs };
  cache.set(key, entry);
  // Evict on failure — but ONLY if this exact entry is still the cached one. A slow promise
  // can settle after the TTL lapsed and a newer request already replaced it; deleting
  // unconditionally would wipe that newer, still-valid entry and reintroduce the stampede.
  const evictIfMine = () => { if (cache.get(key) === entry) cache.delete(key); };
  entry.promise.then(
    (result) => { if (!result.ok) evictIfMine(); },
    evictIfMine
  );
  return entry.promise;
}

// Last SUCCESSFUL results, kept indefinitely (bounded), as a stale fallback: the SFL
// farm API throttles hard enough that a page navigating between sections routinely hits
// a 429 window, and every section 502s with it. A minutes-stale farm is strictly better
// than a dead page for a read-only dashboard — so when the live fetch fails but we have
// EVER succeeded for this farm on this instance, serve that instead. Same for nfts
// (single key). Prices/exchange/btc are already best-effort by design.
//
// Bounded in age as well as count: past STALE_MAX_AGE_MS the stored copy is no longer a
// "throttle window" stand-in but a different farm, and the request fails as it would have
// without a fallback. Every result carries `fetchedAt` (when upstream actually answered), so
// the response can say how old its data is instead of stamping it with the compute time.
const STALE_MAX_AGE_MS = 6 * 3600_000;
const _reqCtx = new AsyncLocalStorage();
const lastGoodFarm = G.lastGoodFarm ??= new Map(); // farmId -> { data, fetchedAt }
const lastGoodNfts = G.lastGoodNfts ??= { data: null, fetchedAt: 0 };
// Prices move slowly: a day-old map is far better than {} (every price 0). Flagged stale.
const lastGoodPrices = G.lastGoodPrices ??= { data: null, fetchedAt: 0 };
const PRICES_STALE_MAX_AGE_MS = 24 * 3600_000;

function _staleOr(result, good) {
  if (good && good.data && Date.now() - good.fetchedAt <= STALE_MAX_AGE_MS) {
    return { ok: true, data: good.data, stale: true, fetchedAt: good.fetchedAt };
  }
  return result;
}

async function fetchFarm(farmId) {
  const result = await cachedFetch(farmCache, farmId, async () => {
    const sflUrl = `https://api.sunflower-land.com/community/farms/${farmId}`;
    const r = await fetch(`${PROXY}/api/proxy?url=${encodeURIComponent(sflUrl)}`);
    if (!r.ok) return { ok: false, status: r.status };
    const wrap = await r.json();
    return { ok: true, data: wrap, fetchedAt: Date.now() };
  });
  if (result.ok) {
    if (lastGoodFarm.size > CACHE_MAX_ENTRIES) lastGoodFarm.delete(lastGoodFarm.keys().next().value);
    lastGoodFarm.set(farmId, { data: result.data, fetchedAt: result.fetchedAt });
    return result;
  }
  return _staleOr(result, lastGoodFarm.get(farmId));
}

// Prices are best-effort: a failed/erroring fetch must not fail the whole endpoint
// (costs come back null/unpriced instead), unlike the farm fetch which still 502s. Unwrapped
// to the bare p2p map for callers — {} both on failure and (in principle) on a genuinely
// empty upstream response; only the failure case is excluded from the cache.
async function fetchPrices() {
  const result = await cachedFetch(pricesCache, "prices", async () => {
    try {
      const r = await fetch(`${PROXY}/api/proxy?url=${encodeURIComponent(PRICES_URL)}`);
      if (!r.ok) return { ok: false, data: {} };
      const json = await r.json();
      // New chapter resources the feed does not carry yet: the dated fallback, the feed wins.
      return { ok: true, data: { ...CHAPTER_RESOURCE_PRICES.prices, ...(json?.data?.p2p || {}) }, fetchedAt: Date.now() };
    } catch {
      return { ok: false, data: {} };
    }
  });
  let out = result;
  if (result.ok) { lastGoodPrices.data = result.data; lastGoodPrices.fetchedAt = result.fetchedAt || Date.now(); }
  else if (lastGoodPrices.data && Date.now() - lastGoodPrices.fetchedAt <= PRICES_STALE_MAX_AGE_MS) {
    out = { ok: true, data: lastGoodPrices.data, stale: true, fetchedAt: lastGoodPrices.fetchedAt };
  }
  const store = _reqCtx.getStore();
  if (store) store.prices = out;
  return out.data;
}

// Section=power upstreams. Nfts must load (the section is ABOUT the boost NFTs) → not ok
// fails the request like the farm fetch. Exchange is best-effort like prices: on failure
// the page's own behaviour was to keep the Betty rate and gemsPerSFL 0, so null suffices.
async function fetchNfts() {
  const result = await cachedFetch(nftsCache, "nfts", async () => {
    const r = await fetch(`${PROXY}/api/proxy?url=${encodeURIComponent(NFTS_URL)}`);
    if (!r.ok) return { ok: false, status: r.status };
    return { ok: true, data: await r.json(), fetchedAt: Date.now() };
  }, NFTS_TTL_MS);
  const out = result.ok ? result : _staleOr(result, lastGoodNfts);
  if (result.ok) { lastGoodNfts.data = result.data; lastGoodNfts.fetchedAt = result.fetchedAt; }
  // Per-request note for the response envelope (see _freshness). AsyncLocalStorage rather than a
  // module variable: a warm instance serves concurrent requests, and one request must not
  // report another's staleness.
  const store = _reqCtx.getStore();
  if (store) store.nfts = out;
  return out;
}

// Staleness of the two fallback-capable inputs, merged into the response envelope — never into
// `data`, so no section's payload changes shape. `farmFetchedAt` is always the real upstream
// time of the farm used; `stale`/`staleAgeMin`/`staleSources` say when a fallback was served.
function _freshness(farmResult, nftResult, pricesResult) {
  const out = { farmFetchedAt: farmResult.fetchedAt ? new Date(farmResult.fetchedAt).toISOString() : null, stale: false };
  const staleOnes = [["farm", farmResult], ["nfts", nftResult], ["prices", pricesResult]].filter(([, r]) => r && r.stale);
  if (staleOnes.length) {
    const oldest = Math.min(...staleOnes.map(([, r]) => r.fetchedAt));
    out.stale = true;
    out.staleSources = staleOnes.map(([k]) => k);
    out.staleAgeMin = Math.round((Date.now() - oldest) / 60000);
    out.staleFetchedAt = new Date(oldest).toISOString();
  }
  return out;
}

// BTC/USD for the ROI page's currency toggle — best-effort exactly like the page
// (its coingecko fetch had .catch(() => null) → btcUsd 0).
async function fetchBtc() {
  const result = await cachedFetch(btcCache, "btc", async () => {
    try {
      const r = await fetch(BTC_URL, { headers: { accept: "application/json" } });
      if (!r.ok) return { ok: false, data: 0 };
      const json = await r.json();
      return { ok: true, data: parseFloat(json?.data?.amount) || 0 };
    } catch {
      return { ok: false, data: 0 };
    }
  }, BTC_TTL_MS);
  return result.data;
}

async function fetchExchange() {
  const result = await cachedFetch(exchangeCache, "exchange", async () => {
    try {
      const r = await fetch(`${PROXY}/api/proxy?url=${encodeURIComponent(EXCHANGE_URL)}`);
      if (!r.ok) return { ok: false, data: null };
      return { ok: true, data: await r.json() };
    } catch {
      return { ok: false, data: null };
    }
  }, EXCHANGE_TTL_MS);
  return result.data;
}

// USD → CZK for the widget's Kč, from Coinbase's public rates; an hour's cache, 0 when unreachable.
const usdCzkCache = G.usdCzkCache ??= new Map();
/*
 * The widget's harvest replay, a kind at a time through the harvest_cache table: a kind whose inputs
 * (harvestCacheInputs) hash the same as its cached row, still before that row's valid_until, is
 * served from it; only the rest are replayed, then written back. The hash also covers the replay's
 * version and the game bundle's size, so new code never serves old rows. The database is optional:
 * if it fails, everything is replayed as before.
 */
let _simVersion = null;
async function cachedHarvests(farm, farmId, now) {
  const sim = await import("../core/engine/harvest-sim.mjs");
  const { createHash } = await import("node:crypto");
  if (_simVersion == null) {
    let size = 0;
    try { size = (await import("node:fs")).statSync(new URL("../core/game-sim/game.bundle.mjs", import.meta.url)).size; } catch { size = 0; }
    _simVersion = `${sim.HARVEST_SIM_VERSION}:${size}`;
  }
  const inputs = sim.harvestCacheInputs(farm);
  const keys = Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, createHash("sha1").update(`${_simVersion}|${farmId}|${v}`).digest("hex")]));
  const cached = {};
  let pool = null;
  try {
    pool = (await import("./_db.js")).getPool();
    const r = await pool.query("SELECT kind, key_hash, rows, valid_until FROM harvest_cache WHERE farm_id = $1", [farmId]);
    for (const row of r.rows) if (row.key_hash === keys[row.kind] && new Date(row.valid_until).getTime() > now) cached[row.kind] = row.rows;
  } catch { pool = null; }
  const stale = sim.HARVEST_KINDS.filter((k) => !cached[k]);
  const fresh = stale.length ? await sim.simulateHarvests(farm, farmId, now, { kinds: stale }) : [];
  if (pool && stale.length) {
    // A kind the game refused somewhere is not kept: it is retried next time.
    const save = stale.map((k) => ({ kind: k, rows: fresh.filter((h) => h.kind === k) }))
      .filter((x) => !x.rows.some((h) => h.amount == null))
      .map((x) => ({ kind: x.kind, key_hash: keys[x.kind], rows: x.rows, until: sim.harvestCacheValidUntil(x.rows, now) }));
    try {
      if (save.length) await pool.query(
        `INSERT INTO harvest_cache (farm_id, kind, key_hash, rows, valid_until, computed_at)
         SELECT $1, x.kind, x.key_hash, x.rows, to_timestamp(x.until / 1000.0), NOW()
         FROM jsonb_to_recordset($2::jsonb) AS x(kind TEXT, key_hash TEXT, rows JSONB, until DOUBLE PRECISION)
         ON CONFLICT (farm_id, kind) DO UPDATE SET key_hash = EXCLUDED.key_hash, rows = EXCLUDED.rows,
           valid_until = EXCLUDED.valid_until, computed_at = EXCLUDED.computed_at`,
        [farmId, JSON.stringify(save)]);
    } catch { /* not cached this time; the response is unaffected */ }
  }
  const harvests = Object.values(cached).flat().concat(fresh).sort((a, b) => a.readyAt - b.readyAt);
  return { harvests, cache: { db: !!pool, served: sim.HARVEST_KINDS.filter((k) => cached[k]), replayed: stale } };
}

async function fetchUsdCzk() {
  const result = await cachedFetch(usdCzkCache, "usdczk", async () => {
    try {
      const r = await fetch("https://api.coinbase.com/v2/exchange-rates?currency=USD");
      if (!r.ok) return { ok: false, data: 0 };
      return { ok: true, data: parseFloat((await r.json())?.data?.rates?.CZK) || 0 };
    } catch {
      return { ok: false, data: 0 };
    }
  }, 3600000);
  return result.data;
}

// Marketplace id -> name (api/_item-names.js), for the sfl.world NFT rows that ship without a
// name. Imported lazily and fault-tolerant: it is a .js ESM file next to an .mjs, and a module
// that fails to load must cost the names, never the whole endpoint.
let _itemNamesPromise = null;
function loadItemNames() {
  if (!_itemNamesPromise) _itemNamesPromise = import("./_item-names.js").then(_unwrapItemNames).catch(() => null);
  return _itemNamesPromise;
}
// Vercel bundles the .js file as CommonJS (api/ has no "type": "module"), so the import yields
// { default: { default: map } } — the map one level deeper. Locally it is ESM: { default: map }.
// Unwrapping only one level cost prod every name-less NFT row (98 of them, owned ones included).
export function _unwrapItemNames(m) {
  let d = m && m.default;
  if (d && !d.wearables && !d.collectibles && d.default) d = d.default;
  return d || null;
}

// Test-only hook: node:test imports this module once and runs every test in a file against
// that same instance, so the module-level caches above persist across tests unless cleared.
// Production callers never call this.
export function _clearCacheForTests(opts = {}) {
  // opts.keepLastGood: clear only the TTL caches — lets a test open the throttle-window
  // path (TTL miss + upstream failure) while the stale fallback still has data.
  if (!opts.keepLastGood) {
    lastGoodFarm.clear();
    lastGoodNfts.data = null;
    lastGoodPrices.data = null;
  }
  farmCache.clear();
  pricesCache.clear();
  nftsCache.clear();
  exchangeCache.clear();
  btcCache.clear();
}

export default function handler(req, res) {
  return _reqCtx.run({}, () => _handler(req, res));
}

async function _handler(req, res) {
  const farmId = (req.query && req.query.farm) || "";
  const section = (req.query && req.query.section) || "cooking";
  // Sections that describe the API itself need no farm — must branch before the farm guard.
  if (section === "constants") {
    return res.status(200).json({ section, computedAt: new Date().toISOString(), data: buildConstantsSection() });
  }
  if (section === "openapi") return res.status(200).json(API_SPEC);
  if (!farmId) return res.status(400).json({ error: "farm required" });
  try {
    const [farmResult, p2p] = await Promise.all([
      fetchFarm(farmId),
      fetchPrices(),
    ]);
    if (!farmResult.ok) return res.status(502).json({ error: `farm fetch failed: ${farmResult.status}` });
    const wrap = farmResult.data;
    const farm = wrap.farm || wrap;
    const coinsPerSFL = req.query.coinsPerSFL !== undefined
      ? Number(req.query.coinsPerSFL)
      : (computeBettyRate(p2p).rate || 0);
    // Rate-profile override for section=prices: different consumers (marks/deliveries,
    // dashboard, roadmap, ROI) use different rate profiles today (task-F2-2a). Unparseable
    // or absent must fall back to {} — never a 500 — so today's coinsPerSFL-only behaviour
    // is unaffected when a caller doesn't send it.
    let rates = {};
    if (req.query.rates) {
      try { rates = JSON.parse(req.query.rates); } catch { rates = {}; }
    }
    const settings = {
      savedRecipes: req.query.recipes ? JSON.parse(req.query.recipes) : {},
      petSimulate: req.query.petSimulate === "1",
      // BUMPKIN "ryby jen za reely": every fish priced as one plain cast / fish per cast
      fishReelsOnly: req.query.fishReels === "1",
      coinsPerSFL,
      // section=prices only (task-TRACE3): attaches marketTrace/productionTrace when "1".
      explain: req.query.explain === "1",
      ...rates,
    };
    let data;
    if (section === "cooking") data = buildCookingSection(farm, p2p, settings);
    // `prices` needs a farm (productionCost is per-farm: skills, salt/fish yield), so
    // unlike constants/openapi its branch belongs here, after the farm-required guard.
    else if (section === "prices") data = buildPricesSection(farm, p2p, settings);
    // `diff`: VALUE a batch of already-fetched delta maps. The client POSTs the diffs it got
    // from /api/farm-history or /api/farm-diff-agg (the diff itself is produced upstream by the
    // snapshot collector and stored); we only apply the market price map built above from the
    // SAME rate profile the client passes, replacing the inline processDiff. compute stays
    // DB-free — data lives in the DB endpoints, valuation lives here. explain=1 attaches a
    // per-snapshot net-SFL trace. Body: { snapshots: [{ capturedAt, diff }, ...] }.
    else if (section === "diff") {
      /*
       * The map is diffPriceMap's (core/sections/diff.mjs): market value, else production cost
       * (cooked dishes), else the NFT collectible floor, plus wearables at their floor and Oil at
       * the Power page's drill-cost figure. NFTs / exchange are best-effort here — without them
       * the diff still values everything the price map covers, as before.
       */
      const [nftResult, exchange] = await Promise.all([fetchNfts(), fetchExchange()]);
      const nftData = nftResult.ok ? nftResult.data : {};
      const td = buildTreasuryData(p2p, nftData, exchange, 0, { itemNames: await loadItemNames() });
      // no rates sent (the diff-days widget): the DIFF page's own profile, derived the same way
      if (!req.query.rates) Object.assign(settings, diffRatesFor(farm, td));
      let oilPrice = 0;
      try { oilPrice = (buildPowerSection(farm, p2p, nftData, exchange, settings).categories || {}).oilPrice || 0; } catch { oilPrice = 0; }
      const pm = diffPriceMap(buildPricesSection(farm, p2p, settings), td, oilPrice);
      // gems at the treasury's rate unless the caller sends its own (the DIFF page does; a widget
      // asking for plain day totals does not, and gems would count 0)
      const diffRates = { gemsPerSFL: td.gemsPerSFL || 0, ...settings, wearablePrices: pm.wearables };
      let input = {};
      input = _parseBody(req.body);
      const list = Array.isArray(input.snapshots) ? input.snapshots : [];
      const snapshots = list.map((s) => {
        const dm = (s && s.diff) || {};
        const trace = settings.explain ? [] : undefined;
        const { items, netSfl } = valueDiff(dm, pm.items, diffRates, trace);
        return { capturedAt: s.capturedAt ?? s.time ?? null, netSfl, items, ...(settings.explain ? { trace: trace[0] } : {}) };
      });
      data = { snapshots, oilPrice, nftsOk: !!nftResult.ok };
    }
    // `power`: the POWER/ROADMAP pages' shared boost state (task: power migration). Needs
    // two extra upstreams the other sections don't: the sfl.world NFT list (the section is
    // an analysis OF those boost NFTs — a failed fetch is a 502, same as the farm) and the
    // exchange rates (best-effort — null keeps the Betty rate, exactly the page's fallback).
    else if (section === "power") {
      const [nftResult, exchange] = await Promise.all([fetchNfts(), fetchExchange()]);
      if (!nftResult.ok) return res.status(502).json({ error: `nfts fetch failed: ${nftResult.status}` });
      // `products` mirrors the page's per-category product selectors (same param as buds).
      // `roadmap` = the client's raw sfl_roadmap_settings (localStorage) — feeds the
      // boostValues engine; absent → defaults, matching a fresh browser.
      let roadmapSettings = {};
      try { roadmapSettings = req.query.roadmap ? JSON.parse(req.query.roadmap) : {}; } catch { roadmapSettings = {}; }
      // formulaFor/formulaCat: on-demand derivation panel for one boost (page click).
      const pwSettings = { ...settings, roadmapSettings, formulaFor: req.query.formulaFor, formulaCat: req.query.formulaCat, savedProducts: req.query.products ? JSON.parse(req.query.products) : {} };
      /*
       * Optional POST body { snapshots } → value everything at this farm's MEASURED throughput
       * instead of the theoretical ceiling, so the roadmap's skill advice can be honest about
       * what the boosts will actually earn here. Absent → theoretical, exactly as before, so a
       * plain GET is unchanged for every existing caller.
       *
       * The double pass is load-bearing and the order is the one section=wishlist got wrong:
       * roadmapComputeEfficiency READS powerState (roadmapOwnedEffects → boostItems, capacity,
       * farm), so a context pass has to run first — otherwise it throws on a cold instance and,
       * worse, silently measures against whichever farm the warm instance served last. Then the
       * roadmap state is set, then the real pass consumes it.
       */
      const pwBody = _parseBody(req.body);
      const pwSnaps = Array.isArray(pwBody.snapshots) ? pwBody.snapshots : [];
      // Optional `weeks` (farm-history?type=ticket-weeks): the farm's measured activity — salt
      // harvests, aging, potions… — that the side models (core/engine/side-values.mjs) run at.
      const pwWeeks = Array.isArray(pwBody.weeks) ? pwBody.weeks.slice(0, 200) : [];
      if (pwWeeks.length) pwSettings.activity = measuredActivity(pwWeeks);
      if (pwSnaps.length) {
        buildPowerSection(farm, p2p, nftResult.data, exchange, pwSettings); // context only
        const pwEff = roadmapComputeEfficiency(pwSnaps);
        _setRoadmapState({
          effByCat: pwEff.effByCat || {}, effMeta: pwEff.meta,
          meanRatio: typeof pwEff.meanRatio === "number" ? pwEff.meanRatio : null,
        });
        pwSettings.measured = true;
        pwSettings.effMeta = pwEff.meta;
      }
      data = buildPowerSection(farm, p2p, nftResult.data, exchange, pwSettings);
      if (pwSettings.effMeta) data.effMeta = pwSettings.effMeta;
    }
    // `eff`: POST-only — measured harvest EFFICIENCY per category from farm-history
    // snapshot rows the client already fetched (diff-page pattern: compute stays
    // DB-free). Uses the power context (boost effects, capacity) that
    // buildPowerSection sets, so the theoretical cycles match section=power's.
    // Body: { snapshots: [{ captured_at, diff }, ...] }.
    else if (section === "eff") {
      const [nftResult, exchange] = await Promise.all([fetchNfts(), fetchExchange()]);
      if (!nftResult.ok) return res.status(502).json({ error: `nfts fetch failed: ${nftResult.status}` });
      buildPowerSection(farm, p2p, nftResult.data, exchange, settings); // sets the roadmap context
      let input = {};
      input = _parseBody(req.body);
      data = roadmapComputeEfficiency(Array.isArray(input.snapshots) ? input.snapshots : []);
    }
    // `roadmap`: POST-only — the roadmap page's whole computed layer: efficiency from
    // posted farm-history snapshots + current production + the buy-path simulation.
    // buildPowerSection runs first to set the shared power/roadmap context (boost items,
    // capacity, rates) — its own payload is discarded, only the context matters here.
    // `plan` (the PLAN page) = the same inputs with the payback rule, shaped with section=power.
    else if (section === "roadmap" || section === "plan") {
      const [nftResult, exchange] = await Promise.all([fetchNfts(), fetchExchange()]);
      if (!nftResult.ok) return res.status(502).json({ error: `nfts fetch failed: ${nftResult.status}` });
      let roadmapSettings = {};
      try { roadmapSettings = req.query.roadmap ? JSON.parse(req.query.roadmap) : {}; } catch { roadmapSettings = {}; }
      const rmPwSettings = { ...settings, roadmapSettings, savedProducts: req.query.products ? JSON.parse(req.query.products) : {} };
      let input = {};
      input = _parseBody(req.body);
      const rmSnaps = Array.isArray(input.snapshots) ? input.snapshots : [];
      const rmWeeks = Array.isArray(input.weeks) ? input.weeks.slice(0, 200) : [];   // measured activity, as section=power
      if (rmWeeks.length) rmPwSettings.activity = measuredActivity(rmWeeks);
      /*
       * Same three-step order as section=power: a context pass (roadmapComputeEfficiency reads
       * powerState), then THIS request's efficiency into the roadmap state, then the real pass.
       * The real pass builds skillRanks — scaled by roadmapEffFactor — which the buy path uses
       * as-is for Level 2/3 rows, while L1 skills and NFTs are scaled inside
       * buildRoadmapSection. Without this the ranks were priced at the PREVIOUS request's
       * efficiency (or none) and the items at this one's.
       */
      const rmCtx = buildPowerSection(farm, p2p, nftResult.data, exchange, rmPwSettings); // context only
      // PLAN: what the FLOWER a day for leveling (?leveling=, absent = what the farm eats now) buys in XP
      let xpBudget = null;
      if (section === "plan") {
        const buds = Object.fromEntries(Object.entries(input.budFloors || {}).map(([id, f]) => [`Bud #${id}`, { f }]));
        const lv = req.query.leveling == null || req.query.leveling === "" ? NaN : Number(req.query.leveling);
        xpBudget = buildXpBudget(farm, { ..._levelingInputs(rmCtx, p2p, coinsPerSFL, rmPwSettings.activity), budFloors: budTypeFloors(buds) },
          Number.isFinite(lv) ? Math.max(0, lv) : null);
        rmPwSettings.xpBudget = xpBudget;
      }
      const rmEff = roadmapComputeEfficiency(rmSnaps);
      _setRoadmapState({
        effByCat: rmEff.effByCat || {}, effMeta: rmEff.meta,
        meanRatio: typeof rmEff.meanRatio === "number" ? rmEff.meanRatio : null,
      });
      const rmPower = buildPowerSection(farm, p2p, nftResult.data, exchange, rmPwSettings);
      /*
       * The ascension plan, built here so its expansions and upgrades can compete in the buy
       * path. Same inputs the section=ascension branch uses, including the forced petSimulate
       * (see the note there) so the two cannot disagree about the XP rate. It is built here
       * rather than inside buildRoadmapSection because that would rebuild the cooking engine
       * and the power context a second time in one request.
       */
      let rmAsc = null;
      try {
        const rmCooking = _cookingForAscension(farm, p2p, { ...settings, petSimulate: true });
        rmAsc = buildAscensionSection(farm, rmPower, rmCooking, rmEff, { grinx: req.query.grinx === "1", max: req.query.max });
      } catch (e) { rmAsc = null; }   // the buy path still works without it
      // scenarios=greenhouse,chickens — activities the farm does not run yet that the user asked
      // to plan for. They change what the simulator considers, so they belong in the request.
      const rmScen = String(req.query.scenarios || "").split(",").map((x) => x.trim()).filter(Boolean);
      // Listed buds' floors ({ "<id>": floor }), POSTed by the page like the wishlist's: the
      // marketplace DB is not readable from here. The buy path offers the best of them.
      const rmBudFloors = (input.budFloors && typeof input.budFloors === "object") ? input.budFloors : {};
      const share = Math.min(1, Math.max(0, req.query.share == null ? 0.5 : Number(req.query.share) / 100 || 0));
      const rule = section === "plan" ? planRule(share, parseFloat(farm.balance) || 0, xpBudget.budget) : null;
      data = buildRoadmapSection(rmSnaps, { roadmapSettings, farm, p2p, ascension: rmAsc, scenarios: rmScen, budFloors: rmBudFloors, planRule: rule });
      if (rule) data = buildPlanSection(data, rmPower, farm, share, xpBudget);
    }
    // `ascension`: the prestige-loop calculator (replaces the external cockpit that
    // read /api/power-summary): costs/levels/crystals from the game-formula port,
    // production rates from the power context, xpPerDay from the cooking engine,
    // efficiency from POSTed farm-history snapshots. Query: grinx=0|1, max=1..10.
    else if (section === "ascension") {
      const [nftResult, exchange] = await Promise.all([fetchNfts(), fetchExchange()]);
      if (!nftResult.ok) return res.status(502).json({ error: `nfts fetch failed: ${nftResult.status}` });
      const powerData = buildPowerSection(farm, p2p, nftResult.data, exchange, settings);
      /*
       * petSimulate is forced on for the ascension section's XP rate, not left to the
       * query param. The section's banked-food XP hardcodes the pet boost (ascension.mjs:
       * "the user eats with the x1.5 pet-streak boost active"), so with the param off the
       * page valued the food you ALREADY have optimistically at x1.5 while rating the food
       * you will COOK at the unboosted rate. That mismatch only inflated level ETAs: on a
       * real farm the next band read 16.4h instead of 10.9h, because xpPerDay came out
       * 620,609 instead of 930,913 against the same 19.19M pet-boosted bank.
       *
       * Forcing it here rather than adding `&petSimulate=1` at the call sites keeps the two
       * halves consistent for every caller, so a third fetch cannot reintroduce the skew.
       */
      const cooking = _cookingForAscension(farm, p2p, { ...settings, petSimulate: true });
      let input = {};
      input = _parseBody(req.body);
      const effData = roadmapComputeEfficiency(Array.isArray(input.snapshots) ? input.snapshots : []);
      data = buildAscensionSection(farm, powerData, cooking, effData, { grinx: req.query.grinx === "1", max: req.query.max });
    }
    // `wishlist`: the cockpit's wishlist math — boosted-NFT catalog with ownership +
    // per-priority cumulative costs vs the farm's FLOWER balance. `list` query param =
    // the client's localStorage wishlist ({ "collection:name": 1|2|3 }).
    else if (section === "wishlist") {
      const [nftResult, exchange] = await Promise.all([fetchNfts(), fetchExchange()]);
      if (!nftResult.ok) return res.status(502).json({ error: `nfts fetch failed: ${nftResult.status}` });
      let list = {};
      try { list = req.query.list ? JSON.parse(req.query.list) : {}; } catch { list = {}; }
      /*
       * The FLOWER/day and ROI columns come from the power section's calcBoostValue, so the
       * wishlist cannot disagree with the Power page about what a boost is worth. Power runs
       * first because it also establishes the roadmap/power context calcBoostValue needs.
       *
       * effectiveFor names only the wishlisted items, so the measured-efficiency pass covers
       * those instead of re-valuing all ~380 boosts across every category.
       */
      const wishNames = [...new Set(Object.keys(list).map((k) => k.slice(k.indexOf(":") + 1)))];
      // Parsed here, not shared: the other branches declare their own block-scoped copy.
      let wlRoadmap = {};
      try { wlRoadmap = req.query.roadmap ? JSON.parse(req.query.roadmap) : {}; } catch { wlRoadmap = {}; }
      /*
       * Measured efficiency only exists if the caller POSTs its farm-history snapshots, the
       * same way section=ascension and section=roadmap do — roadmapEffFactor returns 1 when no
       * history is loaded. Without this the wishlist's "measured" column came out identical to
       * the theoretical one, making the toggle look broken.
       *
       * buildPowerSection has to run TWICE here, and the order is load-bearing:
       *
       *   1. roadmapComputeEfficiency reads powerState (roadmapOwnedEffects → boostItems,
       *      plus capacity and farm). Every other section already establishes that context
       *      first; wishlist did not, and threw "Cannot read properties of null (reading
       *      'boostItems')" the moment a real page POSTed 2+ snapshots. Empty snapshots
       *      return early before the first dereference, which is why every test and probe
       *      that sent `[]` passed. Worse than the 500: powerState is module-level and
       *      survives between invocations on a warm instance, so instead of failing this
       *      silently measured one farm's efficiency against whichever farm ran last.
       *   2. _setRoadmapState must land BEFORE the pass that uses it, because the measured
       *      valuations run inside buildPowerSection.
       *
       * So: a context-only pass (payload discarded, no effectiveFor — the measured pass would
       * be wasted work), then efficiency, then the real pass. section=roadmap uses the same
       * discard-the-payload idiom.
       */
      const wlBody = _parseBody(req.body);
      buildPowerSection(farm, p2p, nftResult.data, exchange, { ...settings, roadmapSettings: wlRoadmap });
      const wlEff = roadmapComputeEfficiency(Array.isArray(wlBody.snapshots) ? wlBody.snapshots : []);
      _setRoadmapState({
        effByCat: wlEff.effByCat || {}, effMeta: wlEff.meta,
        meanRatio: typeof wlEff.meanRatio === "number" ? wlEff.meanRatio : null,
      });
      const powerData = buildPowerSection(farm, p2p, nftResult.data, exchange,
        { ...settings, roadmapSettings: wlRoadmap, effectiveFor: wishNames });
      /*
       * `buds:<id>` rows are resolved here too, instead of being appended client-side after
       * the response — that is what left every bud row without perDay/roiDays. `p2p` and the
       * farm give the bud engine the same inputs section=buds uses; `budFloors` is POSTed by
       * the client because per-id marketplace asks live in the DB and compute stays DB-free.
       */
      /*
       * `theo` = boostValuesTheo (unscaled) and `eff` = boostValuesEff (× measured ratio), both
       * from the same effectiveFor pass. powerData.boostValues follows the user's Efficiency
       * toggle — on the default it is ALREADY the measured figure — so passing it as `theo`
       * printed the two columns swapped.
       */
      data = buildWishlistSection(farm, nftResult.data, {
        list, boostValues: powerData.boostValuesTheo || powerData.boostValues, boostValuesEff: powerData.boostValuesEff,
        p2p, roadmapSettings: wlRoadmap,
        budFloors: (wlBody.budFloors && typeof wlBody.budFloors === "object") ? wlBody.budFloors : {},
      });
      data.effUnmeasured = !(wlEff.meta && wlEff.meta.measured);
    }
    // `roi`: the ROI page's state — the page's own copy of the power fetch+rate block
    // (plus a 4th upstream, BTC/USD) and its own boost-item/pet builders. Same 502
    // semantics for the NFT list as section=power; btc is best-effort (0 on failure).
    else if (section === "roi") {
      const [nftResult, exchange, btcUsd] = await Promise.all([fetchNfts(), fetchExchange(), fetchBtc()]);
      if (!nftResult.ok) return res.status(502).json({ error: `nfts fetch failed: ${nftResult.status}` });
      // `multicat` = the client's localStorage multi-category assignments (roi page).
      let multicat = {};
      try { multicat = req.query.multicat ? JSON.parse(req.query.multicat) : {}; } catch { multicat = {}; }
      data = buildRoiSection(farm, p2p, nftResult.data, exchange, btcUsd, { ...settings, multicat });
    }
    // `buds`: valuation table over all 2621 encoded buds (SFL/day per bud, ownership).
    // `products` query param carries the client's per-category product selections
    // (localStorage), reusing the recipes-style pass-through: settings.savedProducts.
    else if (section === "buds") data = buildBudsSection(farm, p2p, { ...settings, savedProducts: req.query.products ? JSON.parse(req.query.products) : {} });
    // `pets`: the pet advisor's per-pet daily economics + raw p2p prices for the
    // page's resource tables.
    else if (section === "pets") data = buildPetsSection(farm, p2p, settings);
    // `treasury`: full-farm liquidation valuation (td rates + computeFarmValue).
    // `coinMode` (betty|api|off) picks the coins→SFL rate; `petprices` carries the
    // client's user-entered NFT pet purchase prices (localStorage).
    else if (section === "treasury") {
      const [nftResult, exchange, btcUsd] = await Promise.all([fetchNfts(), fetchExchange(), fetchBtc()]);
      if (!nftResult.ok) return res.status(502).json({ error: `nfts fetch failed: ${nftResult.status}` });
      let petPrices = {};
      try { petPrices = req.query.petprices ? JSON.parse(req.query.petprices) : {}; } catch { petPrices = {}; }
      data = buildTreasurySection(farm, p2p, nftResult.data, exchange, btcUsd, { coinMode: req.query.coinMode || "betty", petPrices, itemNames: await loadItemNames() });
      /*
       * Every upstream here is best-effort except the NFT list, so a 200 alone cannot say what
       * the numbers stand on. Without p2p prices ~half the farm reads 0; without the exchange
       * gems read 0; without BTC/USD the BTC column does. The page shows each false as a warning
       * instead of rendering the shrunken total as if it were real.
       */
      data.status = {
        pricesOk: Object.keys(p2p).length > 0,
        nftsStale: !!nftResult.stale,
        exchangeOk: !!(exchange && (exchange.coins || exchange.gems)),
        btcOk: btcUsd > 0,
      };
    }
    /*
     * `widget`: the phone widget's data, computed here instead of on the phone. Every node's next
     * harvest with its EXACT yield — the game's own reducers replayed on a copy of the farm
     * (core/engine/harvest-sim.mjs) — and what it is worth: FLOWER at the p2p price (sfl.world feed
     * + the hand-entered chapter resources), Kč via FLOWER USD × USD→CZK. Plus the pigs' and Myco
     * Bins' value from the POWER models.
     */
    else if (section === "widget") {
      // The upstream fetches run while the harvests replay (I/O under the CPU-bound replay).
      const upstream = Promise.all([fetchNfts(), fetchExchange(), fetchUsdCzk(), fetchBtc()]);
      const now = Date.now();
      const { harvests, cache: harvestCache } = await cachedHarvests(farm, Number(farmId), now);
      const [nftResult, exchange, usdCzk, btcUsd] = await upstream;
      const sflUsd = (exchange && (exchange.sfl?.usd || exchange.data?.sfl?.usd)) || 0;
      const kc = (flower) => (flower != null && sflUsd > 0 && usdCzk > 0 ? +(flower * sflUsd * usdCzk).toFixed(2) : null);
      // POWER's price map: the feed plus what it derives (Oil from its production cost).
      let ps = null;
      try { if (nftResult.ok) ps = buildPowerSection(farm, p2p, nftResult.data, exchange, settings); } catch { ps = null; }
      const prices = (ps && ps.p2pPrices) || p2p;
      const price = (item) => parseFloat(prices[item]) || 0;
      // A harvest is worth every item it adds at its price (null when none of them has one).
      // Oil and Obsidian are not sold — they are used — so an oil drill or a lava pit shows what
      // its next run costs instead, as a negative: the Oil Drills used up / the pit's relight.
      const { itemMarketValue } = await import("../core/engine/item-value.mjs");
      const cost = (item) => price(item) || itemMarketValue(item, prices, undefined, { coinsPerSFL }) || 0;
      const items = harvests.map((h) => {
        if ((h.kind === "oil" || h.kind === "lava") && h.amount != null) {
          const spent = Object.entries(h.spent || {});
          const flower = spent.length && spent.every(([k]) => cost(k) > 0) ? -(+spent.reduce((t, [k, q]) => t + q * cost(k), 0).toFixed(4)) : null;
          return { ...h, flower, czk: kc(flower) };
        }
        const priced = Object.entries(h.gains || {}).filter(([k]) => price(k) > 0);
        const flower = h.amount != null && priced.length ? +priced.reduce((t, [k, q]) => t + q * price(k), 0).toFixed(4) : null;
        return { ...h, flower, czk: kc(flower) };
      });
      const cavePigs = (ps && ps.cavePigs) || null;
      const pigLevels = cavePigs ? cavePigs.levels.map((l) => ({ level: l.level, flower: +l.net.toFixed(4), czk: kc(l.net) })) : [];
      const recipes = cavePigs ? cavePigs.recipes.map((r) => ({ recipe: r.recipe, flower: +r.net.toFixed(4), czk: kc(r.net) })) : [];
      // Every other countdown on the farm (cooking, salt, hives, powers, dailies…), from the game's
      // own readiness code; the harvest rows above give the nodes theirs (core/engine/farm-timers.mjs).
      let timersOut = null;
      try {
        const [{ farmTimers }, G] = await Promise.all([import("../core/engine/farm-timers.mjs"), import("../core/game-sim/game.bundle.mjs")]);
        const recipeValue = Object.fromEntries(recipes.map((r) => [r.recipe, r.flower]));
        timersOut = farmTimers(farm, G, { harvests: items, now, price, recipeValue });
        for (const t of timersOut.timers) t.czk = kc(t.flower);
      } catch (e) { timersOut = { error: String((e && e.message) || e) }; }
      // satsPerFlower: what one FLOWER buys in BTC satoshis (null without both prices).
      const satsPerFlower = sflUsd > 0 && btcUsd > 0 ? +((sflUsd / btcUsd) * 1e8).toFixed(1) : null;
      /*
       * balance: the FLOWER on the farm now (not the harvests still to collect) and the share of the
       * BTC ledger's peak it would pay back if withdrawn — the same denominator as the DIFF page's
       * "x % out". Only that percentage leaves the ledger; null when there is no ledger or no rate.
       */
      const flowerBal = parseFloat(farm.balance) || 0;
      let peakPct = null;
      try {
        const [{ ledgerPeakBtc }, { getPool }] = await Promise.all([import("../core/engine/repay-plan.mjs"), import("./_db.js")]);
        const r = await getPool().query("SELECT tx_date, direction, btc_amount, venue, created_at FROM btc_transactions WHERE farm_id = $1", [Number(farmId)]);
        const peakBtc = ledgerPeakBtc(r.rows);
        if (peakBtc > 0 && sflUsd > 0 && btcUsd > 0) peakPct = +((flowerBal * sflUsd / btcUsd) / peakBtc * 100).toFixed(3);
      } catch { peakPct = null; }
      const balance = { flower: +flowerBal.toFixed(2), peakPct };
      data = { now, rates: { sflUsd, usdCzk, satsPerFlower }, balance, items, pigLevels, recipes, ...timersOut,
        manualPrices: cavePigs ? cavePigs.manualPrices : null,
        status: { pricesOk: Object.keys(p2p).length > 0, nftsOk: !!nftResult.ok, rateOk: sflUsd > 0 && usdCzk > 0, harvestCache } };
    }
    // `tickets`: what each ticket source costs this farm against the auction lot it can win.
    // Prices = this farm's section=prices maps; animal slot output = section=power's per-animal
    // net; lot values = today's NFT floors (buildTreasuryData, names resolved by id).
    else if (section === "tickets") {
      const [nftResult, exchange] = await Promise.all([fetchNfts(), fetchExchange()]);
      const nftData = nftResult.ok ? nftResult.data : {};
      const td = buildTreasuryData(p2p, nftData, exchange, 0, { itemNames: await loadItemNames() });
      const animalNet = {}, catNet = {}, boostPerDay = {};
      try {
        const ps = buildPowerSection(farm, p2p, nftData, exchange, settings);
        const cs = ps.categories.catSummaries || {};
        // What each boost would add a day (summed over its categories) - prices the old items
        // that come back in this chapter's auction (Quarry, Tomato Clown...).
        for (const vals of Object.values(ps.boostValues || {}))
          for (const [name, v] of Object.entries(vals))
            if (v && isFinite(v.synergy)) boostPerDay[name] = (boostPerDay[name] || 0) + Math.max(0, v.synergy);
        for (const [cat, type] of [["chickens", "Chicken"], ["sheep", "Sheep"], ["cows", "Cow"]]) {
          const c = cs[cat], n = c && c.costDetails && c.costDetails.animalCount;
          if (n > 0) animalNet[type] = (c.boostedSfl - (c.costPerDay || 0)) / n;
        }
        // Net FLOWER a day per category — what an hourglass window speeds up.
        for (const cat of ["crops", "greenhouse", "fruits", "flowers", "trees", "stone", "iron", "gold"]) {
          const c = cs[cat]; if (c) catNet[cat] = (c.boostedSfl || 0) - (c.costPerDay || 0);
        }
      } catch { /* no power pass → animal bounties priced by feed alone, hourglasses unpriced */ }
      const tkPrices = buildPricesSection(farm, p2p, settings);
      const tkOpts = { coinsPerSFL, animalNet, catNet, boostPerDay, floors: { ...td.nftCollectibles, ...td.nftWearables }, gemsPerSFL: td.gemsPerSFL, sflUsd: td.sflUsd };
      // Optional POST body { weeks } (/api/farm-history?type=ticket-weeks): the same model run on
      // every recorded week at today's prices, and the farm's measured use (salt, aging, potions)
      // that prices this chapter's items.
      const tkBody = _parseBody(req.body);
      const tkWeeks = Array.isArray(tkBody.weeks) ? tkBody.weeks.slice(0, 200) : [];
      const tkActivity = tkWeeks.length ? measuredActivity(tkWeeks) : null;
      const tkHistory = tkWeeks.length ? buildTicketHistory(tkWeeks, tkPrices, tkOpts) : null;
      // The farm's own pace from its past chapters — the projection's pace until this chapter has a full ticket week.
      const pastPace = pastChapterPace(tkHistory, farm);
      data = buildTicketsSection(farm, tkPrices, { ...tkOpts, activity: tkActivity, pastPace });
      if (tkHistory) data.history = tkHistory;
      data.status = { pricesOk: Object.keys(p2p).length > 0, nftsOk: !!nftResult.ok };
    }
    // LEVELING: the inputs the page recomputes from on every click, plus the default plan.
    // Floors come from the boost catalogue (POWER); bids and bud floors the page reads from
    // marketplace-orderbook?book=1, so here an item with no bid costs 15 % of its floor to resell.
    else if (section === "leveling") {
      const [nftResult, exchange] = await Promise.all([fetchNfts(), fetchExchange()]);
      const ps = buildPowerSection(farm, p2p, nftResult.ok ? nftResult.data : {}, exchange, settings);
      // Optional POST body { weeks } (as for tickets): salt then follows the measured harvests.
      const lvBody = _parseBody(req.body);
      const lvWeeks = Array.isArray(lvBody.weeks) ? lvBody.weeks.slice(0, 200) : [];
      const lvMeasured = lvWeeks.length ? measuredActivity(lvWeeks) : null;
      const inputs = _levelingInputs(ps, p2p, coinsPerSFL, lvMeasured);
      const config = defaultLevelingConfig(farm, inputs);
      data = { inputs, config, plan: levelingPlan(farm, inputs, config), impacts: itemImpacts(farm, inputs, config) };
    }
    else return res.status(400).json({ error: `unknown section: ${section}` });
    const payload = { farm: farmId, computedAt: new Date().toISOString(), ..._freshness(farmResult, _reqCtx.getStore()?.nfts, _reqCtx.getStore()?.prices), section, data };
    // section=prices only (task F2-2e-fix): fetchPrices() above is best-effort and silently
    // falls back to {} on any upstream failure, so a 200 alone cannot tell the client "prices
    // genuinely loaded" from "upstream was rate-limited, data.marketValue is near-empty". The
    // client's PRICES() cache has no TTL, so caching the latter as if it were the former reads
    // 0 for every migrated price for the rest of the session. pricesOk lets the client tell
    // the two apart and treat a false as retryable instead of durable success.
    // Every section says whether it had prices (a {} map prices everything at 0); the page shows a
    // banner instead of letting zeros pass for real numbers.
    payload.pricesOk = Object.keys(p2p || {}).length > 0;
    // Stale farm (the live fetch failed, the last good one was served): say so, with its age.
    if (farmResult.stale) {
      payload.stale = true;
      payload.farmFetchedAt = new Date(farmResult.fetchedAt).toISOString();
      payload.farmAgeSec = Math.round((Date.now() - farmResult.fetchedAt) / 1000);
    }
    // A GET (no body) is the same answer for everyone asking the same URL within seconds: let the
    // CDN share it. A POST carries a body the URL does not show, so it is never cached.
    if (typeof res.setHeader === "function") {
      res.setHeader("Cache-Control", String(req.method || "GET").toUpperCase() === "GET" && !payload.stale && payload.pricesOk
        ? "public, s-maxage=10, stale-while-revalidate=30" : "no-store");
    }
    return res.status(200).json(payload);
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e) });
  } finally {
    /*
     * The roadmap state (measured efficiency) is MODULE-level and roadmapEffFactor reads it for
     * every section that values boosts. Nothing used to clear it, so on a warm instance a plain
     * section=power / roi / treasury priced everything at the efficiency the previous
     * roadmap/wishlist request left behind — possibly for another farm (Green Thumb 0.18 →
     * 0.045/day). Every branch sets it synchronously after its last `await` and this finally
     * runs in that same synchronous stretch, so no concurrent request can observe another's.
     */
    _setRoadmapState(null);
  }
}
