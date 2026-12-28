// Every Auctioneer drop (past, live, scheduled) and the outcome of the ended ones. One request for
// the list; one per auction for its result, so a run reads the results it is missing, newest first,
// inside a time budget. A finished result never changes and is read once.
const { getPool } = require("../shared/db");
const { fetchAuctions, fetchAuctionResult } = require("../shared/api");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PACE_MS = 6000;               // the community API allows about one request per 5 s
const BUDGET_MS = 4 * 60000;        // starts at :40, done before the :45 price run on the same API key

async function saveAuctions(pool, list) {
  const rows = list.filter((a) => a.auctionId && a.startAt && a.endAt).map((a) => ({
    auction_id: a.auctionId, type: a.type, item: a.collectible || a.wearable || a.nft || a.auctionId,
    supply: a.supply ?? null, sfl: a.sfl ?? null, ingredients: a.ingredients || {}, chapter_limit: a.chapterLimit ?? null,
    start_id: a.startId ?? null, start_at: new Date(a.startAt).toISOString(), end_at: new Date(a.endAt).toISOString(),
  }));
  if (!rows.length) throw new Error("auctions: empty list");
  const cols = ["type", "item", "supply", "sfl", "ingredients", "chapter_limit", "start_id", "start_at", "end_at"];
  const r = await pool.query(
    `INSERT INTO auctions (auction_id, ${cols.join(", ")})
     SELECT auction_id, ${cols.join(", ")} FROM jsonb_to_recordset($1::jsonb) AS x(auction_id text, type text, item text,
       supply integer, sfl double precision, ingredients jsonb, chapter_limit integer, start_id integer, start_at timestamptz, end_at timestamptz)
     ON CONFLICT (auction_id) DO UPDATE SET ${cols.map((c) => `${c} = EXCLUDED.${c}`).join(", ")}, updated_at = NOW()
      WHERE (${cols.map((c) => `auctions.${c}`).join(", ")}) IS DISTINCT FROM (${cols.map((c) => `EXCLUDED.${c}`).join(", ")})`,
    [JSON.stringify(rows)]
  );
  return { total: rows.length, changed: r.rowCount };
}

/** Results still missing. A result the API refuses (4xx) is asked for again after a week. */
async function readResults(pool, { budgetMs = BUDGET_MS, paceMs = PACE_MS, log = () => {} } = {}) {
  const todo = (await pool.query(
    `SELECT a.auction_id FROM auctions a LEFT JOIN auction_results r USING (auction_id)
      WHERE a.end_at < NOW() - INTERVAL '5 minutes'
        AND (r.auction_id IS NULL OR r.status = 'pending' OR (r.status = 'unavailable' AND r.fetched_at < NOW() - INTERVAL '7 days'))
      ORDER BY a.end_at DESC`)).rows.map((r) => r.auction_id);
  const started = Date.now();
  let saved = 0, i = 0;
  while (i < todo.length && Date.now() - started < budgetMs) {
    await sleep(paceMs);
    let d;
    try { d = await fetchAuctionResult(todo[i]); } catch (err) {
      if (err.status === 429) { await sleep(paceMs); continue; }      // same auction again
      if (!(err.status >= 400 && err.status < 500)) throw err;
      d = { status: "unavailable" };
    }
    await pool.query(
      `INSERT INTO auction_results (auction_id, status, participants, supply, leaderboard) VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (auction_id) DO UPDATE SET status = EXCLUDED.status, participants = EXCLUDED.participants,
         supply = EXCLUDED.supply, leaderboard = EXCLUDED.leaderboard, fetched_at = NOW()`,
      [todo[i], d.status || "pending", d.participantCount ?? null, d.supply ?? null, JSON.stringify(d.leaderboard || [])]);
    saved++; i++;
    if (saved % 50 === 0) log(`${saved} of ${todo.length} results`);
  }
  return { saved, left: todo.length - i };
}

module.exports = async function (context) {
  const pool = getPool();
  let error = null;
  try {
    const a = await saveAuctions(pool, await fetchAuctions());
    const r = await readResults(pool);
    context.log(`auctions: ${a.total} listed, ${a.changed} new or changed, ${r.saved} results read, ${r.left} left`);
  } catch (err) {
    error = err.message;
    context.log.error(`auctions error: ${err.message}`);
  }
  // Auctions change rarely, so the health check reads the run itself.
  await pool.query(
    `INSERT INTO collector_runs (name, last_run, last_ok, last_error) VALUES ('auctions', NOW(), CASE WHEN $1::text IS NULL THEN NOW() END, $1)
     ON CONFLICT (name) DO UPDATE SET last_run = NOW(), last_ok = COALESCE(EXCLUDED.last_ok, collector_runs.last_ok), last_error = EXCLUDED.last_error`,
    [error]);
};
module.exports.saveAuctions = saveAuctions;
module.exports.readResults = readResults;
