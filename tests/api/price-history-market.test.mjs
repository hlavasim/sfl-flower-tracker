import { test } from "node:test";
import assert from "node:assert";
import { getPool } from "../../api/_db.js";
import handler from "../../api/price-history.js";
import { fakePool, mockRes } from "./fake-pool.mjs";

// SALES → P2P PRICE TRACKER listed only sfl.world's fixed 65-item feed: no Pig Bristles, Truffle
// or beetles, although the orderbook collector has had their books hourly since 2026-10-23.
function usePool(fake) {
  const pool = getPool();
  pool.query = fake.query;
  pool.connect = fake.connect;
  return fake;
}

test("latest=1 adds marketplace-only items, named from the id table, after the sfl.world feed", async () => {
  const fake = usePool(fakePool((sql) => {
    if (/FROM last_known_prices/.test(sql)) return [{ item_name: "Wood", price: 0.02, updated_at: "t" }, { item_name: "Heart Leaf", price: 1, updated_at: "t" }];
    if (/FROM ob_last/.test(sql)) return [
      { collection: "collectibles", item_id: 3089, name: null, best_listing: 0.296, best_offer: 0.268, ts: "t2" },
      { collection: "collectibles", item_id: 3090, name: "Truffle", best_listing: 0.07, best_offer: 0.064, ts: "t2" },
      { collection: "collectibles", item_id: 601, name: null, best_listing: 0.021, best_offer: 0.02, ts: "t2" },
      // The game's table spells it "Heart leaf"; sfl.world "Heart Leaf" — the same item.
      { collection: "collectibles", item_id: 2633, name: null, best_listing: 1.1, best_offer: 1, ts: "t2" },
    ];
    return [];
  }));
  const res = mockRes();
  await handler({ method: "GET", query: { latest: "1" } }, res);
  assert.equal(res._status, 200);
  const byName = Object.fromEntries(res._json.prices.map((p) => [p.item_name, p]));
  assert.equal(byName["Wood"].price, 0.02, "the sfl.world row wins over the market duplicate");
  assert.equal(byName["Wood"].ob, undefined);
  assert.equal(byName["Pig Bristles"].price, 0.296);
  assert.equal(byName["Pig Bristles"].ob, "collectibles-3089");
  assert.equal(byName["Truffle"].best_offer, 0.064);
  assert.equal(res._json.prices.length, 4, "no case-only duplicate");
  // Only items the NFT tracker does not already show.
  assert.match(fake.sqlMatching(/FROM ob_last/)[0].sql, /last_known_nft_values/);
});

test("?ob=collectibles-3089 returns the floor history from ob_snap as price changes", async () => {
  const fake = usePool(fakePool((sql) => {
    if (/FROM ob_snap/.test(sql)) return [{ price: 0.3, captured_at: "2026-12-14T10:00:00Z" }];
    return [];
  }));
  const res = mockRes();
  await handler({ method: "GET", query: { ob: "collectibles-3089", to: "2026-12-15" } }, res);
  assert.equal(res._status, 200);
  assert.deepEqual(res._json.changes, [{ price: 0.3, captured_at: "2026-12-14T10:00:00Z" }]);
  const q = fake.sqlMatching(/FROM ob_snap/)[0];
  assert.match(q.sql, /best_listing IS NOT NULL/);
  assert.deepEqual(q.params.slice(0, 2), ["collectibles", 3089]);
});

test("?ob with a malformed key is a 400", async () => {
  usePool(fakePool(() => []));
  const res = mockRes();
  await handler({ method: "GET", query: { ob: "nonsense" } }, res);
  assert.equal(res._status, 400);
});

test("?item: before its first recorded price change the history continues in the marketplace book", async () => {
  const fake = usePool(fakePool((sql) => {
    if (/FROM ob_snap/.test(sql)) return [{ item_name: "Truffle", price: 0.09, captured_at: "2026-11-20T10:00:00Z" }];
    if (/FROM price_changes/.test(sql)) return [{ item_name: "Truffle", price: 0.05, previous_price: null, captured_at: "2026-12-28T19:30:20Z" }];
    return [];
  }));
  const res = mockRes();
  await handler({ method: "GET", query: { item: "Truffle" } }, res);
  assert.deepEqual(res._json.changes.map((c) => c.price), [0.05, 0.09], "months of floors, not only since the item joined the list");
  const q = fake.sqlMatching(/FROM ob_snap/)[0];
  assert.deepEqual(q.params.slice(0, 2), ["Truffle", 3090]);
  assert.match(q.sql, /MIN\(captured_at\)/);
});
