import { getPool } from "./_db.js";
import ITEM_NAMES from "./_item-names.js";

/*
 * price_changes covers the collected resource list (MARKET_RESOURCES). The orderbook collector has
 * every marketplace book hourly in ob_last / ob_snap, so the items neither that list nor the NFT
 * tracker shows are added from there, priced at the cheapest listing, their history read from
 * ob_snap (?ob=collection-id). An item that joined the list later (Truffle, 2026-12-28) keeps its
 * older history: ?item continues in ob_snap before its first price_changes row.
 */
const MARKET_ONLY_SQL =
  `SELECT o.collection, o.item_id, o.name, o.best_listing, o.best_offer, o.ts
     FROM ob_last o
    WHERE o.collection = 'collectibles' AND o.best_listing IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM last_known_nft_values v
                       WHERE v.collection = o.collection AND v.nft_id = o.item_id)`;

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.method === "OPTIONS") return res.status(200).end();

  const pool = getPool();

  try {
    // Latest prices mode (all items, most recent price each)
    if (req.query.latest) {
      const result = await pool.query(
        "SELECT item_name, price, updated_at FROM last_known_prices ORDER BY item_name"
      );
      const prices = result.rows;
      const seen = new Set(prices.map((p) => p.item_name.toLowerCase()));
      const market = await pool.query(MARKET_ONLY_SQL);
      for (const r of market.rows) {
        const name = r.name || (ITEM_NAMES[r.collection] || {})[r.item_id];
        if (!name || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        prices.push({ item_name: name, price: r.best_listing, best_offer: r.best_offer,
          updated_at: r.ts, ob: `${r.collection}-${r.item_id}` });
      }
      return res.status(200).json({ prices });
    }

    // Floor history of a marketplace-only item, shaped like price_changes rows.
    if (req.query.ob) {
      const m = /^([a-z]+)-(\d+)$/.exec(String(req.query.ob));
      if (!m) return res.status(400).json({ error: "ob must be collection-id" });
      const from = req.query.from || "1970-01-01";
      const to = req.query.to || "2100-01-01";
      const limit = Math.min(parseInt(req.query.limit) || 500, 5000);
      const result = await pool.query(
        `SELECT best_listing AS price, ts AS captured_at
           FROM ob_snap
          WHERE collection = $1 AND item_id = $2 AND best_listing IS NOT NULL
            AND ts >= $3 AND ts <= $4
          ORDER BY ts DESC
          LIMIT $5`,
        [m[1], +m[2], from, to, limit]
      );
      return res.status(200).json({ changes: result.rows });
    }

    // Single item or multiple items
    const items = req.query.items
      ? req.query.items.split(",").map((s) => s.trim())
      : req.query.item
        ? [req.query.item.trim()]
        : null;

    if (!items || items.length === 0) {
      return res.status(400).json({ error: "Provide ?item=Name or ?items=A,B or ?latest=1" });
    }

    if (items.length > 20) {
      return res.status(400).json({ error: "Max 20 items per query" });
    }

    const from = req.query.from || "1970-01-01";
    const to = req.query.to || "2100-01-01";
    const limit = Math.min(parseInt(req.query.limit) || 500, 5000);

    const result = await pool.query(
      `SELECT item_name, price, previous_price, captured_at
       FROM price_changes
       WHERE item_name = ANY($1) AND captured_at >= $2 AND captured_at <= $3
       ORDER BY captured_at DESC
       LIMIT $4`,
      [items, from, to, limit]
    );

    const changes = result.rows;
    for (const name of items) {
      const left = limit - changes.length;
      const id = Object.keys(ITEM_NAMES.collectibles).find((i) => ITEM_NAMES.collectibles[i].toLowerCase() === name.toLowerCase());
      if (!id || left <= 0) continue;
      const older = await pool.query(
        `SELECT $1::text AS item_name, best_listing AS price, ts AS captured_at
           FROM ob_snap
          WHERE collection = 'collectibles' AND item_id = $2 AND best_listing IS NOT NULL
            AND ts >= $3 AND ts <= $4
            AND ts < (SELECT MIN(captured_at) FROM price_changes WHERE item_name = $1)
          ORDER BY ts DESC
          LIMIT $5`,
        [name, +id, from, to, left]
      );
      changes.push(...older.rows);
    }
    return res.status(200).json({ changes });
  } catch (err) {
    console.error("price-history error:", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
}
