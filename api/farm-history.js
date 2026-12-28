import { getPool } from "./_db.js";
import { handleWorld } from "./_world.js";
import ITEM_NAMES from "./_item-names.js";
import { readAddress, fetchPrices, bestEggOfferWron, valueHoldings, eggCostBasis } from "./_holdings.js";
import { requireWriteToken } from "./_auth.js";

// Prices and the egg offer are shared by every request and change slowly; the RPC reads are per
// address and always live. Warm instances keep this for 10 minutes.
const _holdCache = { at: 0, prices: null, egg: null };

const ALLOWED_FARMS = new Set([155498, 1260204733777858]);
// A venue is a key the page matches and renders (the WHERE chip) — a short slug, nothing else.
const VENUE_RE = /^[a-z0-9_-]{1,32}$/;
// The SPECULATION page: the owner's farm and Vítek's. Each trade log is keyed by farm_id.
const SPEC_FARMS = new Set([155498, 1260204733777858]);
// Every tradable resource the seasonal calendar covers: the game's TRADE_LIMITS (sunflower-land
// src/features/game/actions/tradeLimits.ts) — the items that pay the resource fee. Spelled as the
// p2p feed spells them ("Heart Leaf"; the game writes "Heart leaf").
const SPEC_CROPS = ["Sunflower", "Potato", "Rhubarb", "Pumpkin", "Zucchini", "Carrot", "Yam", "Cabbage", "Broccoli", "Soybean",
  "Beetroot", "Pepper", "Cauliflower", "Parsnip", "Eggplant", "Corn", "Onion", "Radish", "Wheat", "Turnip", "Kale", "Artichoke",
  "Barley", "Saltwort", "Crystal Leaf", "Tomato", "Lemon", "Blueberry", "Orange", "Apple", "Banana", "Celestine", "Lunara",
  "Duskberry", "Grape", "Rice", "Olive", "Wood", "Stone", "Iron", "Gold", "Crimstone", "Salt", "Egg", "Feather", "Honey", "Milk",
  "Leather", "Wool", "Merino Wool", "Ruffroot", "Chewed Bone", "Heart Leaf", "Frost Pebble", "Wild Grass", "Ribbon", "Dewberry",
  "Moonfur", "Capsule Bait", "Umbrella Bait", "Crimson Baitfish", "Green Beetle", "Blue Beetle", "Pink Beetle", "Amber Beetle",
  "Pig Bristles", "Truffle"];

/*
 * include=game_value — the part of game_data a farm VALUATION reads, instead of the whole
 * ~180 KB farm per row (Insights asked for 60 rows of it: 12.7 MB per page load).
 *
 * Mirrors what computeFarmValue() in flowers.html reads: inventory, wardrobe, balance, coins,
 * gems, bank, pets.nfts, trades.listings, and whether a collectible is placed on any of the four
 * maps (findCollectible). Placement is only tested for presence there, so each placed name keeps
 * its first placement rather than every coordinate. Opt-in: include=game_data still returns the
 * full farm. If computeFarmValue starts reading another field, add it here.
 */
const _placed = (path) =>
  `(SELECT jsonb_object_agg(e.k, jsonb_build_array(e.v -> 0))
      FROM jsonb_each(CASE WHEN jsonb_typeof(game_data #> '${path}') = 'object'
                           THEN game_data #> '${path}' ELSE '{}'::jsonb END) AS e(k, v))`;
const GAME_VALUE_SQL = `jsonb_strip_nulls(jsonb_build_object(
    'inventory', game_data -> 'inventory',
    'wardrobe', game_data -> 'wardrobe',
    'balance', game_data -> 'balance',
    'coins', game_data -> 'coins',
    'gems', game_data -> 'gems',
    'bank', game_data -> 'bank',
    'pets', jsonb_build_object('nfts', game_data #> '{pets,nfts}'),
    'trades', jsonb_build_object('listings', game_data #> '{trades,listings}'),
    'collectibles', ${_placed("{collectibles}")},
    'home', jsonb_build_object('collectibles', ${_placed("{home,collectibles}")}),
    'interior', jsonb_build_object(
      'ground', jsonb_build_object('collectibles', ${_placed("{interior,ground,collectibles}")}),
      'level_one', jsonb_build_object('collectibles', ${_placed("{interior,level_one,collectibles}")}))))`;

/*
 * type=spec — the SPECULATION page, folded in here like the other modes (Vercel's 12-function cap).
 *   what=calendar  GET              seasonal buy/sell calendar from price_changes + marketplace_daily
 *   what=trades    GET/POST/PATCH/DELETE   the owner's position log (spec_trades)
 *   what=eggs      GET/POST         Genesis egg market snapshots pushed by the local collector
 */
async function handleSpec(pool, req, res) {
  const what = String(req.query.what || "");
  const method = (req.method || "GET").toUpperCase();
  const body = () => (typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {}));
  const farm = parseInt(req.query.farm, 10);
  if (!SPEC_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });

  if (what === "calendar" && method === "GET") {
    // Dynamic: this file is bundled as CommonJS, and a static import of an .mjs module made the
    // whole function fail to load (FUNCTION_INVOCATION_FAILED) — every farm-history mode went down.
    const { buildSeasonCalendar } = await import("../core/sections/seasons.mjs");
    // One row per item per UTC day — the day's last positive price — instead of every change
    // ever recorded. buildSeasonCalendar reduces the points to exactly that (toDaily: filter
    // price > 0, keep the last point of each UTC day, forward-fill), so the result is identical
    // while the read stays bounded by items × days rather than growing with every p2p tick.
    // One LIMIT 1 probe of idx_pc_item_time per item and day: DISTINCT ON sorted every tick
    // (~620k rows, 1.3-1.7 s and growing) and hit the 20 s statement timeout under load.
    const { rows } = await pool.query(
      `SELECT i.item_name, p.t, p.price
         FROM unnest($1::text[]) AS i(item_name)
         CROSS JOIN LATERAL (SELECT captured_at FROM price_changes
                              WHERE item_name = i.item_name AND price > 0 ORDER BY captured_at LIMIT 1) f
         CROSS JOIN LATERAL generate_series(date_trunc('day', f.captured_at AT TIME ZONE 'UTC'),
                                            date_trunc('day', now() AT TIME ZONE 'UTC'), interval '1 day') AS d(day)
         CROSS JOIN LATERAL (SELECT (EXTRACT(EPOCH FROM captured_at) * 1000)::bigint AS t, price FROM price_changes
                              WHERE item_name = i.item_name AND price > 0
                                AND captured_at >= d.day AT TIME ZONE 'UTC' AND captured_at < (d.day + interval '1 day') AT TIME ZONE 'UTC'
                              ORDER BY captured_at DESC LIMIT 1) p
        ORDER BY i.item_name, p.t`, [SPEC_CROPS]);
    const daily = {};
    for (const r of rows) (daily[r.item_name] = daily[r.item_name] || []).push([Number(r.t), Number(r.price)]);
    // Resources trade under "collectibles"; the game spells a few differently (Heart leaf).
    const idOf = {};
    const lc = Object.fromEntries(SPEC_CROPS.map((n) => [n.toLowerCase(), n]));
    for (const [id, name] of Object.entries(ITEM_NAMES.collectibles || {})) if (lc[String(name).toLowerCase()]) idOf[lc[String(name).toLowerCase()]] = parseInt(id, 10);
    // Items the p2p collector never priced (the Chapter 16 beetles, Pig Bristles, Truffle) get the
    // marketplace's daily floor instead — one row per day, at noon UTC.
    const missing = SPEC_CROPS.filter((n) => !daily[n] && idOf[n] != null);
    if (missing.length) {
      const nameOfId = Object.fromEntries(missing.map((n) => [idOf[n], n]));
      const fb = await pool.query(
        `SELECT item_id, (EXTRACT(EPOCH FROM date::timestamp) * 1000)::bigint + 43200000 AS t, floor AS price
           FROM marketplace_daily WHERE collection = 'collectibles' AND item_id = ANY($1) AND floor > 0
          ORDER BY item_id, date`, [missing.map((n) => idOf[n])]);
      for (const r of fb.rows) { const n = nameOfId[r.item_id]; if (n) (daily[n] = daily[n] || []).push([Number(r.t), Number(r.price)]); }
    }
    // Traded volume over the last 28 days. marketplace_daily is cumulative per item, so the
    // window's quantity/volume is last minus first.
    const ids = Object.values(idOf);
    const liq = {};
    if (ids.length) {
      const q = await pool.query(
        `SELECT item_id, MAX(quantity) - MIN(quantity) AS qty, MAX(volume) - MIN(volume) AS vol,
                GREATEST(MAX(date) - MIN(date), 1) AS days
           FROM marketplace_daily WHERE collection = 'collectibles' AND item_id = ANY($1) AND date >= CURRENT_DATE - 28
          GROUP BY item_id`, [ids]);
      const nameOf = Object.fromEntries(Object.entries(idOf).map(([n, i]) => [i, n]));
      for (const r of q.rows) {
        const d = Number(r.days) || 1;
        liq[nameOf[r.item_id]] = { qtyPerDay: Number(r.qty) / d, flowerPerDay: Number(r.vol) / d };
      }
    }
    res.setHeader("Cache-Control", "s-maxage=1800, stale-while-revalidate=3600");
    // The farm's resource fee (island, VIP, Trading Shrine — worked out by the page); 10 % when absent or odd.
    const feeQ = req.query.fee === undefined || req.query.fee === "" ? NaN : Number(req.query.fee);
    const fee = Number.isFinite(feeQ) && feeQ >= 0 && feeQ <= 1 ? feeQ : 0.10;
    return res.status(200).json(buildSeasonCalendar(daily, { now: Date.now(), liquidity: liq, fee }));
  }

  if (what === "trades") {
    const cols = "id, item, currency, qty, buy_price, buy_date, sell_price, sell_date, notes, created_at";
    const num = (v) => (v === undefined || v === null || v === "" ? null : parseFloat(v));
    const date = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
    if (method === "GET") {
      if (!requireWriteToken(req, res)) return;          // the owner's trade log: owner-only read
      const r = await pool.query(`SELECT ${cols} FROM spec_trades WHERE farm_id = $1 ORDER BY buy_date DESC, id DESC`, [farm]);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ trades: r.rows });
    }
    if (!requireWriteToken(req, res)) return;
    if (method === "POST") {
      const b = body();
      const item = typeof b.item === "string" ? b.item.trim().slice(0, 80) : "";
      const currency = typeof b.currency === "string" && b.currency.trim() ? b.currency.trim().toUpperCase().slice(0, 12) : "FLOWER";
      const qty = num(b.qty), buy = num(b.buy_price), sell = num(b.sell_price);
      if (!item) return res.status(400).json({ error: "item required" });
      if (!(qty > 0)) return res.status(400).json({ error: "qty must be > 0" });
      if (!(buy >= 0)) return res.status(400).json({ error: "buy_price must be >= 0" });
      if (!date(b.buy_date)) return res.status(400).json({ error: "buy_date must be YYYY-MM-DD" });
      if (sell !== null && !(sell >= 0)) return res.status(400).json({ error: "sell_price must be >= 0" });
      const r = await pool.query(
        `INSERT INTO spec_trades (farm_id, item, currency, qty, buy_price, buy_date, sell_price, sell_date, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${cols}`,
        [farm, item, currency, qty, buy, b.buy_date, sell, sell === null ? null : (date(b.sell_date) || new Date().toISOString().slice(0, 10)),
          typeof b.notes === "string" ? b.notes.slice(0, 500) : null]);
      return res.status(201).json({ trade: r.rows[0] });
    }
    const id = parseInt(req.query.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "id required" });
    if (method === "PATCH") {
      const b = body(), sets = [], vals = [];
      const add = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
      if (b.item !== undefined) { const v = String(b.item).trim().slice(0, 80); if (!v) return res.status(400).json({ error: "item required" }); add("item", v); }
      if (b.currency !== undefined) add("currency", String(b.currency).trim().toUpperCase().slice(0, 12) || "FLOWER");
      if (b.qty !== undefined) { const v = num(b.qty); if (!(v > 0)) return res.status(400).json({ error: "qty must be > 0" }); add("qty", v); }
      if (b.buy_price !== undefined) { const v = num(b.buy_price); if (!(v >= 0)) return res.status(400).json({ error: "buy_price must be >= 0" }); add("buy_price", v); }
      if (b.buy_date !== undefined) { if (!date(b.buy_date)) return res.status(400).json({ error: "buy_date must be YYYY-MM-DD" }); add("buy_date", b.buy_date); }
      if (b.sell_price !== undefined) { const v = num(b.sell_price); if (v !== null && !(v >= 0)) return res.status(400).json({ error: "sell_price must be >= 0" }); add("sell_price", v); }
      if (b.sell_date !== undefined) { const v = b.sell_date === null || b.sell_date === "" ? null : date(b.sell_date); if (b.sell_date && !v) return res.status(400).json({ error: "sell_date must be YYYY-MM-DD" }); add("sell_date", v); }
      if (b.notes !== undefined) add("notes", b.notes === null ? null : String(b.notes).slice(0, 500));
      if (!sets.length) return res.status(400).json({ error: "nothing to update" });
      vals.push(id, farm);
      const r = await pool.query(`UPDATE spec_trades SET ${sets.join(", ")} WHERE id = $${vals.length - 1} AND farm_id = $${vals.length} RETURNING ${cols}`, vals);
      if (!r.rows.length) return res.status(404).json({ error: "not found" });
      return res.status(200).json({ trade: r.rows[0] });
    }
    if (method === "DELETE") {
      const r = await pool.query(`DELETE FROM spec_trades WHERE id = $1 AND farm_id = $2 RETURNING id`, [id, farm]);
      if (!r.rows.length) return res.status(404).json({ error: "not found" });
      return res.status(200).json({ deleted: id });
    }
    return res.status(405).json({ error: "method not allowed" });
  }

  if (what === "eggs") {
    if (method === "GET") {
      if (!requireWriteToken(req, res)) return;          // carries the owner's eggs and cost basis
      const r = await pool.query(`SELECT ts, data FROM egg_market ORDER BY ts DESC LIMIT 1000`);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ snapshots: r.rows.reverse() });
    }
    if (method === "POST") {
      if (!requireWriteToken(req, res)) return;
      const b = body();
      const list = Array.isArray(b.snapshots) ? b.snapshots : [b];
      let n = 0;
      for (const s of list.slice(0, 500)) {
        if (!s || typeof s.ts_utc !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(s.ts_utc)) continue;
        const json = JSON.stringify(s);
        if (json.length > 20000) continue;
        const r = await pool.query(`INSERT INTO egg_market (ts, data) VALUES ($1, $2) ON CONFLICT (ts) DO NOTHING`, [s.ts_utc, json]);
        n += r.rowCount;
      }
      return res.status(200).json({ inserted: n });
    }
    return res.status(405).json({ error: "method not allowed" });
  }
  /*
   * FLOWER/USDC full-range LP leaderboard, built daily on the owner's PC (sfl-lp-leaderboard) and
   * pushed here: { at, price, owners: [{ usd, flower, usdc, mine, delta }] } sorted by value, delta =
   * places moved up since the previous push (null = new). No addresses.
   * GET = the latest snapshot.
   */
  if (what === "lp") {
    if (method === "GET") {
      const r = await pool.query(`SELECT ts, data FROM lp_leaderboard ORDER BY ts DESC LIMIT 1`);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json(r.rows[0] ? { ts: r.rows[0].ts, ...r.rows[0].data } : { owners: [] });
    }
    if (method === "POST") {
      if (!requireWriteToken(req, res)) return;
      const b = body();
      if (!Array.isArray(b.owners) || !(b.price > 0)) return res.status(400).json({ error: "owners and price required" });
      const owners = b.owners.slice(0, 1000).map((o) => ({ usd: +o.usd || 0, flower: +o.flower || 0, usdc: +o.usdc || 0, mine: !!o.mine,
        delta: Number.isFinite(o.delta) ? Math.round(o.delta) : null }));
      await pool.query(`INSERT INTO lp_leaderboard (ts, data) VALUES (NOW(), $1)`, [JSON.stringify({ price: +b.price, owners })]);
      // Hourly boards: past 48 h only the first board of each day stays (~2 MB a day otherwise).
      await pool.query(`DELETE FROM lp_leaderboard WHERE ts < NOW() - INTERVAL '48 hours'
        AND ts NOT IN (SELECT MIN(ts) FROM lp_leaderboard GROUP BY date_trunc('day', ts))`);
      return res.status(200).json({ stored: owners.length });
    }
    return res.status(405).json({ error: "method not allowed" });
  }
  return res.status(400).json({ error: "what must be calendar, trades, eggs or lp" });
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.method === "OPTIONS") return res.status(200).end();

  const pool = getPool();

  // ─── World crawl: progress + generic aggregation over farm_world ───
  // Folded in here rather than given its own file because Vercel's Hobby plan
  // caps the project at 12 serverless functions and we are already at 12.
  /*
   * AUCTION PRIORITY refresh (WORLD page): re-reads a few farms (the ones in front of the viewer)
   * from the game, live — the crawl rows can be a day old. Owner-only (write token) and only for
   * the two tracked farms, because every read spends an API key's rate limit: the viewer's OWN key
   * — FARM_<id>_KEY, the same per-farm convention the Azure collector uses, and for the owner's
   * farm the project SFL_API_KEY. A farm without its own key is refused, never served on
   * someone else's key. At most 5 ids a call, read one after another, so the page shows progress.
   */
  if (req.query.type === "world-refresh") {
    try {
      const farm = parseInt(req.query.farm, 10);
      if (!Number.isFinite(farm) || !ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
      if (!requireWriteToken(req, res)) return;
      const key = process.env[`FARM_${farm}_KEY`] || (farm === 155498 ? process.env.SFL_API_KEY : null);
      if (!key) return res.status(503).json({ error: `no API key for farm ${farm} (set FARM_${farm}_KEY)` });
      const ids = String(req.query.ids || "").split(",").map((x) => x.trim()).filter((x) => /^\d{1,20}$/.test(x)).slice(0, 5);
      const out = [];
      for (const id of ids) {
        try {
          const r = await fetch(`https://api.sunflower-land.com/community/farms/${id}`, { headers: { "x-api-key": key } });
          if (!r.ok) { out.push({ farm_id: Number(id), error: `HTTP ${r.status}` }); continue; }
          const f = ((await r.json()) || {}).farm || {};
          out.push({ farm_id: Number(id), username: f.username || null, ascension: Number((f.island || {}).ascensionLevel || 0),
            xp: Number((f.bumpkin || {}).experience || 0) });
        } catch (e) { out.push({ farm_id: Number(id), error: String(e.message || e).slice(0, 80) }); }
      }
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ farms: out, at: new Date().toISOString() });
    } catch (err) {
      console.error("[world-refresh]", err);
      return res.status(500).json({ error: "world-refresh failed", detail: String(err.message || err) });
    }
  }

  if (req.query.type === "world") {
    try {
      const out = await handleWorld(pool, req.query);
      res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
      return res.status(200).json(out);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
  }

  /* ─── Yakkamon tier thresholds over time ────────────────────────
   *
   * Folded in here for the same reason `world` is: Hobby caps the project at 12 functions and
   * we are at 12.
   *
   * GET             → the recorded history, oldest first.
   * GET &collect=1  → fetch the live board, record it, then return the history.
   *
   * The collect path does the fetching SERVER-side on purpose. That way the thing calling it on
   * a schedule needs no credentials, no repo checkout and no knowledge of the upstream shape —
   * a bare `curl` is a complete collector. Keyed on the build's own generated_at, so a schedule,
   * a page visit and a manual retry can all call it and only the first one to see a given build
   * writes anything.
   */
  if (req.query.type === "yk-board") {
    try {
      if (req.query.collect === "1") {
        const r = await fetch("https://api.yakkamon.com/leaderboard", { headers: { accept: "application/json" } });
        if (!r.ok) return res.status(502).json({ error: `leaderboard upstream ${r.status}` });
        const b = await r.json();
        const at = (rank) => {
          const e = Array.isArray(b.entries) ? b.entries.find((x) => x.rank === rank) : null;
          return e ? e.points : null;
        };
        const row = [b.generatedAt, b.playerCount, at(3), at(10), at(50), at(100)];
        if (!row.every((v) => Number.isFinite(v))) {
          return res.status(502).json({ error: "leaderboard payload missing a rank threshold" });
        }
        const ins = await pool.query(
          `INSERT INTO yk_leaderboard (generated_at, player_count, p3, p10, p50, p100, entries)
           VALUES (to_timestamp($1 / 1000.0), $2, $3, $4, $5, $6, $7::jsonb)
           ON CONFLICT (generated_at) DO NOTHING
           RETURNING generated_at`,
          [...row, JSON.stringify(b.entries || [])],
        );
        /*
         * The history comes back WITH the write receipt.
         *
         * The page's one call has to do both — record the build it is looking at and read
         * everything recorded so far — and when this returned only the receipt the page silently
         * fell back to its frozen backfill and stopped showing anything the cron collected. One
         * round trip, and no way to record without also being handed the result.
         */
        const after = await pool.query(
          `SELECT (EXTRACT(EPOCH FROM generated_at) * 1000)::bigint AS t,
                  player_count AS players, p3, p10, p50, p100, derived
             FROM yk_leaderboard ORDER BY generated_at ASC`,
        );
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({
          collected: ins.rowCount > 0,          // false = this build was already recorded
          generatedAt: b.generatedAt,
          ageHours: +((Date.now() - b.generatedAt) / 3600000).toFixed(2),
          playerCount: b.playerCount,
          thresholds: { p3: row[2], p10: row[3], p50: row[4], p100: row[5] },
          rebuiltEveryHours: 4,
          snapshots: after.rows.map((x) => ({
            t: Number(x.t), players: x.players, p3: x.p3, p10: x.p10, p50: x.p50, p100: x.p100, derived: x.derived,
          })),
        });
      }
      const q = await pool.query(
        `SELECT (EXTRACT(EPOCH FROM generated_at) * 1000)::bigint AS t,
                player_count AS players, p3, p10, p50, p100, derived
           FROM yk_leaderboard ORDER BY generated_at ASC`,
      );
      res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
      return res.status(200).json({
        rebuiltEveryHours: 4,
        snapshots: q.rows.map((x) => ({
          t: Number(x.t), players: x.players, p3: x.p3, p10: x.p10, p50: x.p50, p100: x.p100, derived: x.derived,
        })),
      });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }

  /* ─── Fishing, reconstructed from the raw per-snapshot diffs ────
   *
   * A snapshot diff is not one action — it is everything that happened between two captures, so
   * a fishing session arrives mixed with digging, harvesting and deliveries. Two consequences
   * drive the whole shape of this:
   *
   *   1. FISH are unambiguous. A Surgeonfish can only come out of a rod, so every rod-spend diff
   *      can be counted for fish.
   *   2. TREASURE is not. Clam Shell, Old Bottle, Wooden Compass and Pipi drop from digging as
   *      well, and `inventory.Sand Shovel` moves in 57 of the 82 rod diffs. So treasure is
   *      tallied ONLY over diffs where no shovel moved — a third of the sample, but a third that
   *      cannot be wrong.
   *
   * Deltas are NET: bait crafted inside the same window nets against bait spent, which is why
   * 1,475 rods show only 973 bait. Both figures are returned so the caller can reconcile them
   * rather than being handed one number that quietly understates the casts.
   *
   * 130 rows out of 2,010 snapshots carry a rod, so this is computed on the fly — a precomputed
   * table would be machinery for a query that costs nothing.
   */
  if (req.query.type === "fishing") {
    try {
      const farm = parseInt(req.query.farm, 10);
      if (!Number.isFinite(farm) || !ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
      const q = await pool.query(
        `SELECT captured_at, diff FROM farm_snapshots
          WHERE farm_id = $1 AND diff ? 'inventory.Rod'
          ORDER BY captured_at ASC`,
        [farm]
      );
      const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
      const BAIT = ["Earthworm", "Grub", "Red Wiggler", "Fishing Lure"];
      // Only species — anything that also drops from a shovel is treasure and handled separately.
      const SPECIES = new Set(["Anchovy","Butterflyfish","Blowfish","Clownfish","Sea Bass","Sea Horse","Horse Mackerel","Squid","Moray Eel","Olive Flounder","Napoleanfish","Surgeonfish","Zebra Turkeyfish","Angelfish","Halibut","Porgy","Muskellunge","Tilapia","Walleye","Ray","Rock Blackfish","Hammerhead shark","Hammerhead Shark","Tuna","Mahi Mahi","Blue Marlin","Weakfish","Oarfish","Football fish","Football Fish","Sunfish","Cobia","Barred Knifejaw","Trout","Coelacanth","Saw Shark","Whale Shark","White Shark","Parrotfish","Red Snapper","Crab","Starlight Tuna","Twilight Anglerfish","Gilded Swordfish","Radiant Ray","Phantom Barracuda","Crimson Carp","Battle Fish","Lemon Shark","Longhorn Cowfish"]);
      const TREASURE = new Set(["Clam Shell","Old Bottle","Wooden Compass","Iron Compass","Emerald Compass","Hieroglyph","Pipi","Coral","Crab Claw","Pirate Bounty","Pearl","Sea Cucumber","Seaweed","Starfish"]);

      let rods = 0, diffs = 0, firstAt = null, lastAt = null;
      const bait = {}, fish = {};
      let cleanDiffs = 0, cleanRods = 0;
      const treasure = {};
      for (const row of q.rows) {
        const d = row.diff || {};
        const rod = num(d["inventory.Rod"]);
        if (rod >= 0) continue;                       // rods gained (crafted/bought), not a session
        diffs++; rods += -rod;
        if (!firstAt) firstAt = row.captured_at;
        lastAt = row.captured_at;
        const dug = Object.prototype.hasOwnProperty.call(d, "inventory.Sand Shovel");
        if (!dug) { cleanDiffs++; cleanRods += -rod; }
        for (const b of BAIT) { const v = num(d["inventory." + b]); if (v < 0) bait[b] = (bait[b] || 0) - v; }
        for (const [k, raw] of Object.entries(d)) {
          if (!k.startsWith("inventory.")) continue;
          const v = num(raw); if (v <= 0) continue;
          const name = k.slice(10);
          if (SPECIES.has(name)) fish[name] = (fish[name] || 0) + v;
          else if (!dug && TREASURE.has(name)) treasure[name] = (treasure[name] || 0) + v;
        }
      }
      res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
      return res.status(200).json({
        firstAt, lastAt, diffs, rods, bait, fish,
        baitTotal: Object.values(bait).reduce((a, b) => a + b, 0),
        fishTotal: Object.values(fish).reduce((a, b) => a + b, 0),
        // Treasure carries its own sample size — it is a third of the rods and must be read as such.
        treasure: { items: treasure, diffs: cleanDiffs, rods: cleanRods,
                    total: Object.values(treasure).reduce((a, b) => a + b, 0) },
      });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }

  /* ─── What a venue is currently HOLDING ─────────────────────────
   *
   * The ledger says what was SENT somewhere; this says what is still there. Without it a
   * Yakkamon deposit reads as spent for the whole lock-up, when it is parked and refundable.
   *
   * `source` distinguishes a figure typed in by hand from one read out of the game. Yakkamon
   * exposes no per-account balance today, so it is manual; when it does, the same row is written
   * with source='game' and the UI drops the caveat by itself.
   */
  if (req.query.type === "spec") {
    try { return await handleSpec(pool, req, res); }
    catch (e) { console.error("spec:", e.message); return res.status(500).json({ error: e.message }); }
  }

  if (req.query.type === "venue-balance") {
    const method = (req.method || "GET").toUpperCase();
    try {
      const farm = parseInt(req.query.farm, 10);
      if (!Number.isFinite(farm) || !ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
      if (method === "GET") {
        if (!requireWriteToken(req, res)) return;        // the owner's balances: owner-only read
        const r = await pool.query(
          `SELECT venue, amount, unit, source, noted_at FROM venue_balance WHERE farm_id = $1 ORDER BY venue`,
          [farm]
        );
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ balances: r.rows });
      }
      if (method === "POST" || method === "PUT") {
        if (!requireWriteToken(req, res)) return;
        const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
        const venue = (typeof body.venue === "string" && body.venue.trim())
          ? body.venue.trim().toLowerCase() : null;
        const amount = parseFloat(body.amount);
        const unit = (typeof body.unit === "string" && body.unit.trim()) ? body.unit.trim().slice(0, 16) : "FLOWER";
        const source = body.source === "game" ? "game" : "manual";
        if (!venue) return res.status(400).json({ error: "venue required" });
        if (!VENUE_RE.test(venue)) return res.status(400).json({ error: "venue must be 1-32 of a-z 0-9 _ -" });
        if (!Number.isFinite(amount) || amount < 0) return res.status(400).json({ error: "amount must be >= 0" });
        const r = await pool.query(
          `INSERT INTO venue_balance (farm_id, venue, amount, unit, source, noted_at)
           VALUES ($1, $2, $3, $4, $5, NOW())
           ON CONFLICT (farm_id, venue) DO UPDATE
             SET amount = EXCLUDED.amount, unit = EXCLUDED.unit, source = EXCLUDED.source, noted_at = NOW()
           RETURNING venue, amount, unit, source, noted_at`,
          [farm, venue, amount, unit, source]
        );
        return res.status(200).json({ balance: r.rows[0] });
      }
      return res.status(405).json({ error: "method not allowed" });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }

  // ─── Investment Tracker: the owner's wallet addresses ───
  if (req.query.type === "farm-wallet") {
    const method = (req.method || "GET").toUpperCase();
    try {
      const farm = parseInt(req.query.farm, 10);
      if (!Number.isFinite(farm) || !ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
      // Every method, the read included: the list IS the owner's wallet addresses.
      if (!requireWriteToken(req, res)) return;
      if (method === "GET") {
        const r = await pool.query(`SELECT address, label, added_at FROM farm_wallet WHERE farm_id = $1 ORDER BY added_at`, [farm]);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ wallets: r.rows });
      }
      if (method === "POST") {
        const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
        const address = String(body.address || "").trim().toLowerCase();
        const label = typeof body.label === "string" ? body.label.trim().slice(0, 40) || null : null;
        if (!/^0x[0-9a-f]{40}$/.test(address)) return res.status(400).json({ error: "address must be a 0x… EVM address" });
        const r = await pool.query(
          `INSERT INTO farm_wallet (farm_id, address, label) VALUES ($1, $2, $3)
           ON CONFLICT (farm_id, address) DO NOTHING RETURNING address, label, added_at`, [farm, address, label]);
        return res.status(200).json({ wallet: r.rows[0] || { address, label } });
      }
      if (method === "DELETE") {
        const address = String(req.query.address || "").trim().toLowerCase();
        await pool.query(`DELETE FROM farm_wallet WHERE farm_id = $1 AND address = $2`, [farm, address]);
        return res.status(200).json({ ok: true });
      }
      return res.status(405).json({ error: "method not allowed" });
    } catch (err) {
      console.error("[farm-wallet]", err);
      return res.status(500).json({ error: "farm wallet failed", detail: String(err.message || err) });
    }
  }

  // ─── Investment Tracker: what those addresses hold, on-chain, valued in USD / BTC ───
  if (req.query.type === "venue-holdings") {
    try {
      const farm = parseInt(req.query.farm, 10);
      if (!Number.isFinite(farm) || !ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
      // Owner-only read: the answer carries the wallet addresses and what they hold.
      if (!requireWriteToken(req, res)) return;
      const wallets = (await pool.query(`SELECT address, label FROM farm_wallet WHERE farm_id = $1 ORDER BY added_at`, [farm])).rows;
      const notes = [];
      if (Date.now() - _holdCache.at > 10 * 60 * 1000 || !_holdCache.prices) {
        try { _holdCache.prices = await fetchPrices(); } catch (e) { notes.push("prices: " + e.message); }
        try { _holdCache.egg = await bestEggOfferWron(); } catch (e) { notes.push("egg offer: " + e.message); }
        _holdCache.at = Date.now();
      }
      const prices = _holdCache.prices || { usd: 1 };
      const egg = _holdCache.egg || { wron: 0, fillable: 0, offers: [] };
      const perWallet = await Promise.all(wallets.map(async (w) => ({ ...w, balances: await readAddress(w.address) })));
      const { venues, errors } = valueHoldings(perWallet.flatMap((w) => w.balances), prices, egg.offers || [], wallets.map((w) => w.address));
      // What the held eggs cost: the local egg collector pushes it with its hourly market snapshot.
      let eggCost = null;
      try {
        const c = (await pool.query(`SELECT ts, data->'mine' AS mine, data->'my_cost' AS cost FROM egg_market WHERE data ? 'my_cost' ORDER BY ts DESC LIMIT 1`)).rows[0];
        if (c) eggCost = { ...eggCostBasis(c.mine, c.cost), at: c.ts };
      } catch (e) { notes.push("egg cost: " + e.message); }
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ wallets: wallets.map((w) => ({ address: w.address, label: w.label })), venues,
        egg: { offerWron: egg.wron, offerUsd: egg.wron * (prices.ronin || 0), fillableOffers: egg.fillable, cost: eggCost },
        prices, errors: errors.concat(notes), fetched_at: new Date().toISOString() });
    } catch (err) {
      console.error("[venue-holdings]", err);
      return res.status(500).json({ error: "venue holdings failed", detail: String(err.message || err) });
    }
  }

  // ─── Page choices shared across devices (farm_prefs) ───
  // GET: every stored key for the farm (owner token required: budgets and plans are in there). POST
  // { prefs: { key: value | null } }: owner-only upsert, null deletes. The page decides which
  // localStorage keys sync; the server only checks their shape and size.
  if (req.query.type === "prefs") {
    const PREF_TOMBSTONE = "__sfl_deleted__";
    const method = (req.method || "GET").toUpperCase();
    try {
      const farm = parseInt(req.query.farm, 10);
      if (!Number.isFinite(farm) || !ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
      if (method === "GET") {
        if (!requireWriteToken(req, res)) return;        // the owner's settings: owner-only read
        const r = await pool.query(`SELECT key, value FROM farm_prefs WHERE farm_id = $1`, [farm]);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ prefs: Object.fromEntries(r.rows.map((x) => [x.key, x.value])) });
      }
      if (method !== "POST") return res.status(405).json({ error: "method not allowed" });
      if (!requireWriteToken(req, res)) return;
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const entries = Object.entries((body && body.prefs) || {});
      if (!entries.length || entries.length > 60) return res.status(400).json({ error: "prefs must hold 1-60 keys" });
      for (const [k, v] of entries) {
        if (!/^sfl_[a-z0-9_]{1,40}$/.test(k)) return res.status(400).json({ error: `bad key ${String(k).slice(0, 50)}` });
        if (v !== null && (typeof v !== "string" || v.length > 20000)) return res.status(400).json({ error: `bad value for ${k}` });
      }
      for (const [k, v] of entries) {
        // A delete is kept as a tombstone, so another device that still holds the key drops it
        // instead of seeding it back (the page knows the marker).
        await pool.query(
          `INSERT INTO farm_prefs (farm_id, key, value) VALUES ($1, $2, $3)
           ON CONFLICT (farm_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [farm, k, v === null ? PREF_TOMBSTONE : v]);
      }
      return res.status(200).json({ ok: true, saved: entries.length });
    } catch (err) {
      console.error("[prefs]", err);
      return res.status(500).json({ error: "prefs failed", detail: String(err.message || err) });
    }
  }

  // ─── TICKETY page: one snapshot a week (the week's last), cut to what the ticket model reads ───
  // Boards (bounties, chores), the ticket NPCs' orders, the ticket bonuses (VIP, worn items,
  // farm hands), the "X Collected" counters, and the golden animals / chapter boost collectibles
  // wherever they are placed. ~15 KB a week instead of the ~240 KB farm. The salt / aging /
  // spice / potion counters and the potion history give the farm's measured weekly use, which
  // prices the chapter items that boost those activities.
  if (req.query.type === "ticket-weeks") {
    try {
      const farm = parseInt(req.query.farm, 10);
      if (!Number.isFinite(farm) || !ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
      const names = ["Gold Egg", "Golden Sheep", "Golden Cow", "Igloo", "Hammock", "Heart Air Balloon"];
      const pick = (path) => `jsonb_strip_nulls(jsonb_build_object(${names.map((n) => `'${n}', game_data${path}->'${n}'`).join(", ")}))`;
      // The week's last snapshot is picked by time alone first (the index), and the slim farm is
      // built only for those ~40 rows: building it inside the DISTINCT ON read every snapshot's
      // ~240 KB game_data (2,200 of them) - 12.5-21 s against the 20 s timeout; this is 0.3 s.
      const r = await pool.query(
        `WITH pick AS (
           SELECT DISTINCT ON (date_trunc('week', captured_at)) id
             FROM farm_snapshots WHERE farm_id = $1
            ORDER BY date_trunc('week', captured_at), captured_at DESC)
         SELECT to_char(date_trunc('week', captured_at), 'YYYY-MM-DD') AS wk,
                (extract(epoch from captured_at) * 1000)::bigint AS ts,
                jsonb_build_object(
                  'bounties', game_data->'bounties',
                  'choreBoard', game_data->'choreBoard',
                  'delivery', jsonb_build_object('orders', game_data->'delivery'->'orders'),
                  'npcs', game_data->'npcs',
                  'vip', game_data->'vip',
                  'inventory', jsonb_strip_nulls(jsonb_build_object('Lifetime Farmer Banner', game_data->'inventory'->'Lifetime Farmer Banner', 'Gem', game_data->'inventory'->'Gem')),
                  'bumpkin', jsonb_build_object('equipped', game_data->'bumpkin'->'equipped', 'experience', game_data->'bumpkin'->'experience'),
                  'farmHands', game_data->'farmHands',
                  'dailyRewards', game_data->'dailyRewards',
                  'farmActivity', (SELECT jsonb_object_agg(k, v) FROM jsonb_each(game_data->'farmActivity') t(k, v)
                                    WHERE k LIKE '% Collected' OR k LIKE '% Spiced' OR k LIKE '% Fermented' OR k LIKE '% Fed'
                                       OR k IN ('Salt Harvested', 'Salt Rake Crafted', 'Potion Mixed', 'Rod Casted',
                                                'Celestine Harvested', 'Lunara Harvested', 'Duskberry Harvested')),
                  'potionHouse', jsonb_build_object('history', game_data->'potionHouse'->'history'),
                  'collectibles', ${pick("->'collectibles'")},
                  'interior', jsonb_build_object('ground', jsonb_build_object('collectibles', ${pick("->'interior'->'ground'->'collectibles'")}),
                                                 'level_one', jsonb_build_object('collectibles', ${pick("->'interior'->'level_one'->'collectibles'")}))
                ) AS farm
           FROM farm_snapshots WHERE id IN (SELECT id FROM pick)
          ORDER BY date_trunc('week', captured_at)`, [farm]);
      res.setHeader("Cache-Control", "public, max-age=900");
      return res.status(200).json({ weeks: r.rows.map((x) => ({ wk: x.wk, ts: Number(x.ts), farm: x.farm })) });
    } catch (err) {
      console.error("[ticket-weeks]", err);
      return res.status(500).json({ error: "ticket-weeks failed", detail: String(err.message || err) });
    }
  }

  // ─── Investment Tracker: repay plan (one row per farm, a setting not a ledger) ───
  if (req.query.type === "repay-plan") {
    const method = (req.method || "GET").toUpperCase();
    try {
      const farm = parseInt(req.query.farm, 10);
      if (!Number.isFinite(farm) || !ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
      if (method === "GET") {
        if (!requireWriteToken(req, res)) return;        // the owner's repay plan: owner-only read
        const r = await pool.query(
          `SELECT start_date::text AS start_date, rate, period, updated_at FROM repay_plan WHERE farm_id = $1`, [farm]);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).json({ plan: r.rows[0] || null });
      }
      if (!requireWriteToken(req, res)) return;
      if (method === "POST" || method === "PUT") {
        const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
        const startDate = typeof body.start_date === "string" ? body.start_date.slice(0, 10) : "";
        const rate = parseFloat(body.rate);
        const period = String(body.period || "year").toLowerCase();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return res.status(400).json({ error: "start_date must be YYYY-MM-DD" });
        if (!Number.isFinite(rate) || rate <= 0 || rate > 1000) return res.status(400).json({ error: "rate must be > 0 and <= 1000 (percent)" });
        if (!["day", "month", "year"].includes(period)) return res.status(400).json({ error: "period must be day, month or year" });
        const r = await pool.query(
          `INSERT INTO repay_plan (farm_id, start_date, rate, period)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (farm_id) DO UPDATE
             SET start_date = EXCLUDED.start_date, rate = EXCLUDED.rate, period = EXCLUDED.period, updated_at = NOW()
           RETURNING start_date::text AS start_date, rate, period, updated_at`,
          [farm, startDate, rate, period]
        );
        return res.status(200).json({ plan: r.rows[0] });
      }
      if (method === "DELETE") {
        await pool.query(`DELETE FROM repay_plan WHERE farm_id = $1`, [farm]);
        return res.status(200).json({ ok: true });
      }
      return res.status(405).json({ error: "method not allowed" });
    } catch (err) {
      console.error("[repay-plan]", err);
      return res.status(500).json({ error: "repay plan failed", detail: String(err.message || err) });
    }
  }

  // ─── Investment Tracker: btc_transactions CRUD ─────────────────
  if (req.query.type === "btc-tx") {
    const method = (req.method || "GET").toUpperCase();
    try {
      if (method === "GET") {
        const farm = parseInt(req.query.farm, 10);
        if (!Number.isFinite(farm)) return res.status(400).json({ error: "farm required" });
        if (!ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
        // The read is owner-only too: it is the BTC ledger.
        if (!requireWriteToken(req, res)) return;
        const r = await pool.query(
          `SELECT id, farm_id, tx_date, direction, btc_amount, usd_amount, flower_amount, notes, venue, created_at
             FROM btc_transactions
            WHERE farm_id = $1
            ORDER BY tx_date DESC, created_at DESC`,
          [farm]
        );
        return res.status(200).json({ transactions: r.rows });
      }

      if (method === "POST") {
        const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
        const farm = parseInt(body.farm_id, 10);
        const direction = (body.direction || "").toLowerCase();
        const btc = parseFloat(body.btc_amount);
        const usd = body.usd_amount === undefined || body.usd_amount === null || body.usd_amount === ""
          ? null : parseFloat(body.usd_amount);
        const flower = body.flower_amount === undefined || body.flower_amount === null || body.flower_amount === ""
          ? null : parseFloat(body.flower_amount);
        const notes = typeof body.notes === "string" ? body.notes.slice(0, 500) : null;
        const txDate = typeof body.tx_date === "string" ? body.tx_date : null;
        // Lower-cased slug. The UI offers the known venues; an unknown one is recorded rather than
        // rejected, because a new place to put money appears before the code that knows about
        // it — but only as a slug (VENUE_RE): the page renders it and hands it back on a click.
        const venue = (typeof body.venue === "string" && body.venue.trim())
          ? body.venue.trim().toLowerCase() : "sfl";

        if (!Number.isFinite(farm) || farm <= 0) return res.status(400).json({ error: "farm_id required" });
        if (!ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
        if (!requireWriteToken(req, res)) return;
        if (!VENUE_RE.test(venue)) return res.status(400).json({ error: "venue must be 1-32 of a-z 0-9 _ -" });
        if (!["deposit", "withdrawal"].includes(direction)) return res.status(400).json({ error: "direction must be deposit or withdrawal" });
        if (!Number.isFinite(btc) || btc <= 0 || btc > 100) return res.status(400).json({ error: "btc_amount must be > 0 and <= 100" });
        if (usd !== null && (!Number.isFinite(usd) || usd < 0)) return res.status(400).json({ error: "usd_amount must be a non-negative number" });
        if (flower !== null && (!Number.isFinite(flower) || flower < 0)) return res.status(400).json({ error: "flower_amount must be a non-negative number" });
        // WALLET is a FLOWER<->BTC position: its held FLOWER and BTC balance are derived from the
        // per-transaction FLOWER amounts, so a wallet row without one would be uncountable.
        if (venue === "wallet" && (flower === null || flower <= 0)) return res.status(400).json({ error: "flower_amount is required for the wallet venue" });
        if (!txDate || !/^\d{4}-\d{2}-\d{2}$/.test(txDate)) return res.status(400).json({ error: "tx_date must be YYYY-MM-DD" });

        const r = await pool.query(
          `INSERT INTO btc_transactions (farm_id, tx_date, direction, btc_amount, usd_amount, flower_amount, notes, venue)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, farm_id, tx_date, direction, btc_amount, usd_amount, flower_amount, notes, venue, created_at`,
          [farm, txDate, direction, btc, usd, flower, notes, venue]
        );
        return res.status(201).json({ transaction: r.rows[0] });
      }

      /*
       * PATCH edits an existing row. Every field is optional — only the ones present in the body
       * are written — so the venue-only chip still works and the edit form can change any of
       * tx_date / direction / btc_amount / usd_amount / flower_amount / notes / venue. sfl_reader
       * holds column-level UPDATE on exactly these (see the GRANT), never id/farm_id/created_at.
       */
      if (method === "PATCH") {
        const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
        const farm = parseInt(req.query.farm, 10);
        const id = parseInt(req.query.id, 10);
        if (!Number.isFinite(farm) || !ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
        if (!requireWriteToken(req, res)) return;
        if (!Number.isFinite(id)) return res.status(400).json({ error: "id required" });

        const sets = [], vals = [];
        const add = (col, val) => { vals.push(val); sets.push(`${col} = $${vals.length}`); };
        let venueVal, flowerVal, venueSet = false, flowerSet = false;

        if (body.venue !== undefined) {
          venueVal = (typeof body.venue === "string" && body.venue.trim()) ? body.venue.trim().toLowerCase() : null;
          if (!venueVal) return res.status(400).json({ error: "venue must be a non-empty string" });
          if (!VENUE_RE.test(venueVal)) return res.status(400).json({ error: "venue must be 1-32 of a-z 0-9 _ -" });
          venueSet = true; add("venue", venueVal);
        }
        if (body.tx_date !== undefined) {
          if (typeof body.tx_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.tx_date)) return res.status(400).json({ error: "tx_date must be YYYY-MM-DD" });
          add("tx_date", body.tx_date);
        }
        if (body.direction !== undefined) {
          const d = String(body.direction).toLowerCase();
          if (!["deposit", "withdrawal"].includes(d)) return res.status(400).json({ error: "direction must be deposit or withdrawal" });
          add("direction", d);
        }
        if (body.btc_amount !== undefined) {
          const btc = parseFloat(body.btc_amount);
          if (!Number.isFinite(btc) || btc <= 0 || btc > 100) return res.status(400).json({ error: "btc_amount must be > 0 and <= 100" });
          add("btc_amount", btc);
        }
        if (body.usd_amount !== undefined) {
          const usd = (body.usd_amount === null || body.usd_amount === "") ? null : parseFloat(body.usd_amount);
          if (usd !== null && (!Number.isFinite(usd) || usd < 0)) return res.status(400).json({ error: "usd_amount must be a non-negative number" });
          add("usd_amount", usd);
        }
        if (body.flower_amount !== undefined) {
          flowerVal = (body.flower_amount === null || body.flower_amount === "") ? null : parseFloat(body.flower_amount);
          if (flowerVal !== null && (!Number.isFinite(flowerVal) || flowerVal < 0)) return res.status(400).json({ error: "flower_amount must be a non-negative number" });
          flowerSet = true; add("flower_amount", flowerVal);
        }
        if (body.notes !== undefined) add("notes", typeof body.notes === "string" ? body.notes.slice(0, 500) : null);

        if (!sets.length) return res.status(400).json({ error: "no fields to update" });

        // wallet must keep a positive FLOWER amount (same rule as POST). Check the MERGED result —
        // the effective venue/flower after this edit — reading whichever side the edit didn't set.
        if (venueSet || flowerSet) {
          const cur = await pool.query("SELECT venue, flower_amount FROM btc_transactions WHERE id = $1 AND farm_id = $2", [id, farm]);
          if (!cur.rowCount) return res.status(404).json({ error: "not found" });
          const effVenue = venueSet ? venueVal : String(cur.rows[0].venue || "").toLowerCase();
          const effFlower = flowerSet ? flowerVal : (cur.rows[0].flower_amount === null ? null : parseFloat(cur.rows[0].flower_amount));
          if (effVenue === "wallet" && !(effFlower > 0)) return res.status(400).json({ error: "flower_amount is required for the wallet venue" });
        }

        vals.push(id); const idIdx = vals.length;
        vals.push(farm); const farmIdx = vals.length;
        const r = await pool.query(
          `UPDATE btc_transactions SET ${sets.join(", ")} WHERE id = $${idIdx} AND farm_id = $${farmIdx}
           RETURNING id, farm_id, tx_date, direction, btc_amount, usd_amount, flower_amount, notes, venue, created_at`,
          vals
        );
        if (!r.rowCount) return res.status(404).json({ error: "not found" });
        return res.status(200).json({ transaction: r.rows[0] });
      }

      if (method === "DELETE") {
        const farm = parseInt(req.query.farm, 10);
        const id = parseInt(req.query.id, 10);
        if (!Number.isFinite(farm) || !Number.isFinite(id)) return res.status(400).json({ error: "farm and id required" });
        if (!ALLOWED_FARMS.has(farm)) return res.status(400).json({ error: "disallowed farm" });
        if (!requireWriteToken(req, res)) return;
        const r = await pool.query(
          `DELETE FROM btc_transactions WHERE id = $1 AND farm_id = $2 RETURNING id`,
          [id, farm]
        );
        if (r.rowCount === 0) return res.status(404).json({ error: "not found" });
        return res.status(200).json({ deleted: r.rows[0].id });
      }

      return res.status(405).json({ error: "method not allowed" });
    } catch (err) {
      console.error("[btc-tx]", err);
      return res.status(500).json({ error: err.message });
    }
  }
  // ─── End Investment Tracker branch ────────────────────────────

  // (power-summary branch removed 2026-07-19: the external cockpit that consumed it
  // is being folded into this app — ascension/wishlist compute directly from
  // /api/compute sections now, so nothing reads or writes the KV summary.)


  const farmId = parseInt(req.query.farm);
  if (isNaN(farmId) || !ALLOWED_FARMS.has(farmId)) {
    return res.status(400).json({ error: "Invalid or disallowed farm ID" });
  }

  try {
    // Latest snapshot mode
    if (req.query.latest) {
      const count = Math.min(parseInt(req.query.latest) || 1, 100);
      const result = await pool.query(
        `SELECT id, farm_id, captured_at, diff,
                CASE WHEN $2 THEN game_data ELSE NULL END AS game_data
         FROM farm_snapshots
         WHERE farm_id = $1
         ORDER BY captured_at DESC
         LIMIT $3`,
        [farmId, req.query.include === "game_data", count]
      );
      return res.status(200).json({ snapshots: result.rows });
    }

    // Range query
    const from = req.query.from || "1970-01-01";
    const to = req.query.to || "2100-01-01";
    const includeData = req.query.include === "game_data";
    const includeValue = req.query.include === "game_value";
    // A full game_data row is ~180 KB, so rows that carry one are capped at 100 per request
    // (the Insights page asks for exactly 100); diff-only rows keep the 1000 cap.
    const limit = Math.min(parseInt(req.query.limit) || 100, includeData || includeValue ? 100 : 1000);
    const offset = parseInt(req.query.offset) || 0;
    // $5 (includeData) is referenced in both shapes: Postgres rejects a bound parameter it cannot type.
    const gameCol = includeValue ? `CASE WHEN NOT $5 THEN ${GAME_VALUE_SQL} END` : "CASE WHEN $5 THEN game_data ELSE NULL END";
    // Optional time-bucketing: ?bucket_hours=N keeps the latest snapshot in each N-hour bucket
    // (Postgres date_bin, 14+). Gives a consistent points/day regardless of collection density,
    // and works correctly across the cleanup boundary (~30d) where retention switches to 1/day.
    // Clamped to [1, 720]. When N=1 → 1 point/hour max. Unset → no bucketing.
    // ?slim=h: only the _h.* harvest slices of each diff (what the compute sections measure the
    // farm's efficiency from), filtered in SQL — about a fifth of the full diffs over the wire.
    const diffCol = req.query.slim === "h"
      ? `(SELECT jsonb_object_agg(k, v) FROM jsonb_each(diff) AS e(k, v) WHERE k LIKE '\\_h.%') AS diff`
      : "diff";
    const bucketHoursRaw = parseInt(req.query.bucket_hours);
    const bucketHours = (Number.isFinite(bucketHoursRaw) && bucketHoursRaw >= 1)
      ? Math.min(bucketHoursRaw, 720) : null;

    const result = bucketHours
      ? await pool.query(
          `SELECT DISTINCT ON (date_bin($7::interval, captured_at, '2020-01-01'::timestamptz))
                  id, farm_id, captured_at, ${diffCol},
                  ${gameCol} AS game_data
           FROM farm_snapshots
           WHERE farm_id = $1 AND captured_at >= $2 AND captured_at <= $3
           ORDER BY date_bin($7::interval, captured_at, '2020-01-01'::timestamptz) DESC,
                    captured_at DESC
           LIMIT $4 OFFSET $6`,
          [farmId, from, to, limit, includeData, offset, `${bucketHours} hours`]
        )
      : await pool.query(
          `SELECT id, farm_id, captured_at, ${diffCol},
                  ${gameCol} AS game_data
           FROM farm_snapshots
           WHERE farm_id = $1 AND captured_at >= $2 AND captured_at <= $3
           ORDER BY captured_at DESC
           LIMIT $4 OFFSET $6`,
          [farmId, from, to, limit, includeData, offset]
        );

    const countResult = await pool.query(
      `SELECT COUNT(*) FROM farm_snapshots
       WHERE farm_id = $1 AND captured_at >= $2 AND captured_at <= $3`,
      [farmId, from, to]
    );

    // diff-only ranges (public, a snapshot lands every 5 min) are served from the edge for 2 min
    if (!includeData && !includeValue) res.setHeader("Cache-Control", "public, s-maxage=120, stale-while-revalidate=600");
    return res.status(200).json({
      snapshots: result.rows,
      total: parseInt(countResult.rows[0].count),
    });
  } catch (err) {
    console.error("farm-history error:", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
}
