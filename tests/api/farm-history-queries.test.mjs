import { test } from "node:test";
import assert from "node:assert";
import { getPool } from "../../api/_db.js";
import handler from "../../api/farm-history.js";
import { buildSeasonCalendar } from "../../core/sections/seasons.mjs";
import { fakePool, mockRes } from "./fake-pool.mjs";

/*
 * Two unbounded GETs of farm-history:
 *   - the SPECULATION calendar read every price change ever recorded for 32 crops;
 *   - Insights' include=game_data pulled ~60 whole farms (~12.7 MB).
 */
function usePool(answer) {
  const fake = fakePool(answer);
  getPool().query = fake.query;
  return fake;
}

test("calendar reads one price per item per UTC day, by one index probe per day, not every change", async () => {
  // DISTINCT ON still sorted all ~620k crop ticks (1.3-1.7 s, growing) and hit the 20 s statement
  // timeout under load (2026-12-19). One LIMIT 1 probe per item and day: 0.2 s, the same 9,440 rows.
  const fake = usePool((sql) => (/FROM price_changes/.test(sql) ? [] : []));
  const res = mockRes();
  await handler({ method: "GET", query: { type: "spec", what: "calendar", farm: "155498" } }, res);
  assert.equal(res._status, 200);
  const sql = fake.sqlMatching(/FROM price_changes/)[0].sql.replace(/\s+/g, " ");
  assert.doesNotMatch(sql, /DISTINCT ON/, "no sort over the whole history");
  assert.match(sql, /generate_series\(date_trunc\('day', f\.captured_at AT TIME ZONE 'UTC'\)/);
  assert.match(sql, /ORDER BY captured_at DESC LIMIT 1\) p/, "the day's last price, one probe");
  assert.match(sql, /price > 0/);
});

test("calendar covers every tradable resource (the game's TRADE_LIMITS), not just crops; new ones without p2p ticks use the market's daily floor", async () => {
  const DAY = 86400000, t0 = Date.UTC(2026, 9, 23);
  const fake = usePool((sql, params) => {
    if (/FROM price_changes/.test(sql)) return [];   // nothing in the p2p feed history
    if (/SELECT item_id, \(EXTRACT/.test(sql))          // the daily floor for the rest
      return params[0].includes(3090) ? Array.from({ length: 60 }, (_, i) => ({ item_id: 3090, t: String(t0 + i * DAY), price: 0.05 + (i % 28 < 7 ? 0.01 : 0) })) : [];
    return [];
  });
  const res = mockRes();
  await handler({ method: "GET", query: { type: "spec", what: "calendar", farm: "155498" } }, res);
  const names = fake.sqlMatching(/FROM price_changes/)[0].params[0];
  for (const n of ["Wood", "Stone", "Iron", "Gold", "Crimstone", "Milk", "Wool", "Merino Wool", "Green Beetle", "Pig Bristles", "Truffle", "Heart Leaf", "Potato"])
    assert.ok(names.includes(n), n);
  assert.ok(!names.includes("Heart leaf"), "the p2p feed spells it Heart Leaf");
  const fb = fake.sqlMatching(/SELECT item_id, \(EXTRACT/)[0];
  assert.match(fb.sql.replace(/\s+/g, " "), /FROM marketplace_daily WHERE collection = 'collectibles' AND item_id = ANY\(\$1\) AND floor > 0/);
  assert.ok(fb.params[0].includes(3090) && fb.params[0].includes(601), "items with no p2p history (Truffle, here Wood too) fall back");
  assert.ok(res._json.items.some((x) => x.item === "Truffle" && x.days >= 56), "Truffle is in the calendar from the floor history");
});

test("buildSeasonCalendar lists what is too new for a pattern (under two cycles) instead of dropping it silently", () => {
  const DAY = 86400000, t0 = Date.UTC(2026, 9, 1);
  const pts = (n) => Array.from({ length: n }, (_, i) => [t0 + i * DAY, 1 + (i % 28) / 100]);
  const c = buildSeasonCalendar({ Old: pts(80), "Pig Bristles": pts(40) }, { now: t0 + 80 * DAY });
  assert.deepEqual(c.items.map((x) => x.item), ["Old"]);
  assert.deepEqual(c.tooNew, [{ item: "Pig Bristles", days: 40 }]);
});

test("calendar takes the farm's resource fee (&fee=), bounded; without it 10 %", async () => {
  usePool(() => []);
  const call = async (fee) => { const res = mockRes(); await handler({ method: "GET", query: { type: "spec", what: "calendar", farm: "155498", ...(fee === undefined ? {} : { fee }) } }, res); return res; };
  assert.equal((await call("0.075"))._json.fee, 0.075);
  assert.equal((await call())._json.fee, 0.10);
  for (const bad of ["abc", "-0.1", "1.5", ""]) assert.equal((await call(bad))._json.fee, 0.10, `fee=${bad}`);
  assert.equal((await call("1"))._json.fee, 1);   // the basic island pays 100 %
});

test("ticket-weeks picks the week's last snapshot by time first, and builds the slim farm only for those rows", async () => {
  // It built the JSON from all ~2,200 snapshots (each ~240 KB) before DISTINCT ON kept 40: 12.5-21 s,
  // sometimes past the 20 s timeout. Picking the ids first: 0.3 s, the same 40 rows.
  const fake = usePool(() => [{ wk: "2026-11-23", ts: "1795000000000", farm: { bounties: {} } }]);
  const res = mockRes();
  await handler({ method: "GET", query: { type: "ticket-weeks", farm: "155498" } }, res);
  assert.equal(res._status, 200);
  assert.deepEqual(res._json.weeks, [{ wk: "2026-11-23", ts: 1795000000000, farm: { bounties: {} } }]);
  const sql = fake.sqlMatching(/FROM farm_snapshots/)[0].sql.replace(/\s+/g, " ");
  const pick = sql.match(/WITH pick AS \((.*?)\) SELECT/);
  assert.ok(pick, "ids picked in a CTE");
  assert.match(pick[1], /SELECT DISTINCT ON \(date_trunc\('week', captured_at\)\) id FROM farm_snapshots WHERE farm_id = \$1/);
  assert.doesNotMatch(pick[1], /game_data/, "the pick never touches game_data");
  assert.match(sql, /WHERE id IN \(SELECT id FROM pick\)/);
  assert.match(sql, /'Rod Casted'/, "measuredActivity reads the casts a day");
});

test("the day-last reduction gives the calendar exactly what every change gives it", () => {
  // Deterministic pseudo-random intraday ticks over ~200 days for two items.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const start = Date.UTC(2026, 1, 1);
  const raw = { Potato: [], Kale: [] };
  for (const item of Object.keys(raw)) {
    for (let d = 0; d < 200; d++) {
      const ticks = 1 + Math.floor(rnd() * 6);
      for (let k = 0; k < ticks; k++) {
        const t = start + d * 86400000 + Math.floor(rnd() * 86400000);
        raw[item].push([t, rnd() < 0.03 ? 0 : 0.01 + rnd() * 0.02 + 0.01 * Math.sin(d / 4.5)]);
      }
    }
  }
  // What the new SQL returns: per item and UTC day, the last positive point.
  const reduced = {};
  for (const [item, pts] of Object.entries(raw)) {
    const byDay = new Map();
    for (const p of pts.filter((x) => x[1] > 0).sort((a, b) => a[0] - b[0])) byDay.set(Math.floor(p[0] / 86400000), p);
    reduced[item] = [...byDay.values()];
  }
  const now = start + 210 * 86400000;
  const full = buildSeasonCalendar(raw, { now });
  assert.equal(full.items.length, 2, "both items are long enough to be scored");
  assert.deepEqual(buildSeasonCalendar(reduced, { now }), full);
});

test("include=game_value returns the valuation projection, not the whole farm", async () => {
  const fake = usePool((sql) => (/COUNT\(\*\)/.test(sql) ? [{ count: "0" }] : []));
  const res = mockRes();
  await handler({ method: "GET", query: { farm: "155498", from: "2026-08-01", bucket_hours: "12", limit: "100", include: "game_value" } }, res);
  assert.equal(res._status, 200);
  const sql = fake.calls[0].sql;
  assert.match(sql, /jsonb_build_object\(\s*'inventory', game_data -> 'inventory'/);
  for (const key of ["wardrobe", "balance", "coins", "gems", "bank", "pets", "trades", "collectibles", "home", "interior"]) {
    assert.ok(sql.includes(`'${key}'`), `projection carries ${key}`);
  }
  assert.doesNotMatch(sql, /THEN game_data ELSE/, "the full farm is not selected");
});

test("rows carrying game_data are capped at 100; diff-only rows keep 1000", async () => {
  const fake = usePool((sql) => (/COUNT\(\*\)/.test(sql) ? [{ count: "0" }] : []));
  await handler({ method: "GET", query: { farm: "155498", limit: "1000", include: "game_data" } }, mockRes());
  assert.equal(fake.calls[0].params[3], 100);
  await handler({ method: "GET", query: { farm: "155498", limit: "1000" } }, mockRes());
  assert.equal(fake.calls[2].params[3], 1000);
});

test("slim=h returns only the _h.* harvest slices (filtered in SQL), and a diff-only range is cached at the edge for 2 min", async () => {
  const fake = usePool((sql) => (/COUNT\(\*\)/.test(sql) ? [{ count: "0" }] : []));
  const res = mockRes();
  await handler({ method: "GET", query: { farm: "155498", from: "2026-11-19", to: "2026-11-27", limit: "2000", slim: "h" } }, res);
  assert.equal(res._status, 200);
  assert.match(fake.calls[0].sql, /jsonb_object_agg\(k, v\) FROM jsonb_each\(diff\) AS e\(k, v\) WHERE k LIKE '\\_h\.%'/);
  assert.equal(res.headers["Cache-Control"], "public, s-maxage=120, stale-while-revalidate=600");
  // a full diff read is unchanged; rows carrying game data are not edge-cached
  const plain = usePool((sql) => (/COUNT\(\*\)/.test(sql) ? [{ count: "0" }] : []));
  await handler({ method: "GET", query: { farm: "155498", limit: "10" } }, mockRes());
  assert.match(plain.calls[0].sql, /SELECT id, farm_id, captured_at, diff,/);
  const withData = mockRes();
  usePool((sql) => (/COUNT\(\*\)/.test(sql) ? [{ count: "0" }] : []));
  await handler({ method: "GET", query: { farm: "155498", limit: "10", include: "game_data" } }, withData);
  assert.notEqual(withData.headers["Cache-Control"], "public, s-maxage=120, stale-while-revalidate=600");
});
