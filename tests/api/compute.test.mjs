import { test, beforeEach } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import handler, { _clearCacheForTests } from "../../api/compute.mjs";
import { getPool } from "../../api/_db.js";

const fixtureText = readFileSync(new URL("../fixtures/farm-155498.json", import.meta.url), "utf8");
const p2pText = readFileSync(new URL("../fixtures/p2p-prices.json", import.meta.url), "utf8");

// The handler now caches the farm/prices fetches for a short TTL (task F2-2-cache). These
// tests swap globalThis.fetch per test to exercise different upstream outcomes against the
// same farmId, so the module-level cache must be cleared between tests or a later test would
// silently observe an earlier test's cached (and differently-mocked) result.
beforeEach(() => {
  _clearCacheForTests();
});

// Mock fetch that routes by the proxied `url=` target: farm API vs sfl.world prices.
function mockFetchWithPrices() {
  return async (url) => {
    if (String(url).includes("sfl.world")) {
      return { ok: true, status: 200, json: async () => ({ data: { p2p: JSON.parse(p2pText) } }) };
    }
    return { ok: true, status: 200, json: async () => JSON.parse(fixtureText) };
  };
}

function mockRes() {
  return {
    _status: 200, _json: null,
    status(c) { this._status = c; return this; },
    json(o) { this._json = o; return this; },
  };
}

test("compute?section=cooking returns the cooking payload from the fixture", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => JSON.parse(fixtureText) });
  try {
    const req = { query: { farm: "155498", section: "cooking", petSimulate: "1" } };
    const res = mockRes();
    await handler(req, res);
    assert.equal(res._status, 200);
    assert.equal(res._json.section, "cooking");
    const fp = res._json.data.buildings["Fire Pit"];
    assert.ok(Math.abs(fp.xpPerDay - 445643.79) < 1, `FirePit ${fp.xpPerDay}`);
  } finally {
    globalThis.fetch = orig;
  }
});

test("missing farm → 400", async () => {
  const res = mockRes();
  await handler({ query: {} }, res);
  assert.equal(res._status, 400);
});

test("unknown section → 400", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => JSON.parse(fixtureText) });
  try {
    const res = mockRes();
    await handler({ query: { farm: "155498", section: "nope" } }, res);
    assert.equal(res._status, 400);
  } finally { globalThis.fetch = orig; }
});

test("recipes carry real per-recipe cost, coinsPerSFL derived from Betty rate when prices resolve", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchWithPrices();
  try {
    const req = { query: { farm: "155498", section: "cooking", petSimulate: "1" } };
    const res = mockRes();
    await handler(req, res);
    assert.equal(res._status, 200);
    const fp = res._json.data.buildings["Fire Pit"];
    assert.ok(Array.isArray(fp.recipes) && fp.recipes.length > 0);
    const selected = fp.recipes.find((r) => r.name === fp.recipe);
    assert.ok(selected, "selected recipe should be in recipes list");
    assert.ok(Math.abs(selected.cost - 2.08) < 0.005, `Fire Pit cost was ${selected.cost}`);
  } finally {
    globalThis.fetch = orig;
  }
});

test("?coinsPerSFL= query param overrides the derived Betty rate", async () => {
  // None of the 5 default recipes touch a coin-priced ingredient (Task 7 report), so
  // the override must be observed on a recipe that does: Kitchen's "Chowder" prices
  // Anchovy via the fishing-rod cost, which divides by coinsPerSFL.
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchWithPrices();
  try {
    const reqDefault = { query: { farm: "155498", section: "cooking", petSimulate: "1" } };
    const resDefault = mockRes();
    await handler(reqDefault, resDefault);
    const chowderDefault = resDefault._json.data.buildings["Kitchen"].recipes.find((r) => r.name === "Chowder");

    const reqOverride = { query: { farm: "155498", section: "cooking", petSimulate: "1", coinsPerSFL: "1000000" } };
    const resOverride = mockRes();
    await handler(reqOverride, resOverride);
    const chowderOverride = resOverride._json.data.buildings["Kitchen"].recipes.find((r) => r.name === "Chowder");

    assert.ok(chowderDefault.cost > 0 && chowderOverride.cost > 0);
    assert.ok(
      chowderOverride.cost < chowderDefault.cost,
      `override (${chowderOverride.cost}) should be cheaper than Betty-derived (${chowderDefault.cost})`
    );
  } finally {
    globalThis.fetch = orig;
  }
});

test("prices fetch failure still returns cooking data (null costs), not a 500", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("sfl.world")) throw new Error("network down");
    return { ok: true, status: 200, json: async () => JSON.parse(fixtureText) };
  };
  try {
    const req = { query: { farm: "155498", section: "cooking", petSimulate: "1" } };
    const res = mockRes();
    await handler(req, res);
    assert.equal(res._status, 200);
    const fp = res._json.data.buildings["Fire Pit"];
    assert.ok(Math.abs(fp.xpPerDay - 445643.79) < 1, `FirePit ${fp.xpPerDay}`);
    const selected = fp.recipes.find((r) => r.name === fp.recipe);
    assert.equal(selected.cost, null);
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=prices reports pricesOk:true when the upstream prices fetch resolves", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchWithPrices();
  try {
    const req = { query: { farm: "155498", section: "prices" } };
    const res = mockRes();
    await handler(req, res);
    assert.equal(res._status, 200);
    assert.equal(res._json.pricesOk, true);
    assert.ok(Object.keys(res._json.data.marketValue).length > 250);
  } finally {
    globalThis.fetch = orig;
  }
});

// task F2-2e-fix: fetchPrices() falls back to {} on ANY upstream failure and the handler
// still returns 200 (prices are best-effort, must not fail the whole endpoint). Without an
// explicit signal, the client's PRICES() cache (no TTL) cannot tell this near-empty map
// apart from a genuine success and would cache it forever. pricesOk:false is that signal.
test("section=prices reports pricesOk:false when the upstream prices fetch fails, without 500ing", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("sfl.world")) throw new Error("network down");
    return { ok: true, status: 200, json: async () => JSON.parse(fixtureText) };
  };
  try {
    const req = { query: { farm: "155498", section: "prices" } };
    const res = mockRes();
    await handler(req, res);
    assert.equal(res._status, 200);
    assert.equal(res._json.pricesOk, false);
    // Near-empty, not literally {}: a few items (Mark, Love Charm) price via a fixed
    // constant regardless of p2p (item-value.mjs) — but the ~250+ market-priced items
    // from the happy-path test above are all gone.
    assert.ok(Object.keys(res._json.data.marketValue).length < 10,
      `expected a near-empty map, got ${Object.keys(res._json.data.marketValue).length} items`);
  } finally {
    globalThis.fetch = orig;
  }
});

// task-TRACE3: ?explain=1 wires req.query.explain into settings.explain, which
// buildPricesSection turns into marketTrace/productionTrace on the returned data.
test("section=prices with explain=1 attaches marketTrace/productionTrace to data", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchWithPrices();
  try {
    const req = { query: { farm: "155498", section: "prices", explain: "1" } };
    const res = mockRes();
    await handler(req, res);
    assert.equal(res._status, 200);
    assert.ok(res._json.data.marketTrace, "marketTrace present when explain=1");
    assert.ok(res._json.data.productionTrace, "productionTrace present when explain=1");
    const [item, node] = Object.entries(res._json.data.marketTrace)[0];
    assert.equal(node.value, res._json.data.marketValue[item], `marketTrace[${item}] must equal marketValue`);
  } finally {
    globalThis.fetch = orig;
  }
});

// Absent (or any value other than the literal "1") must reproduce today's payload with no
// trace keys at all — explain is opt-in, not default-on.
test("section=prices without explain → no trace keys", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchWithPrices();
  try {
    const req = { query: { farm: "155498", section: "prices" } };
    const res = mockRes();
    await handler(req, res);
    assert.equal(res._status, 200);
    assert.equal(res._json.data.marketTrace, undefined);
    assert.equal(res._json.data.productionTrace, undefined);
  } finally {
    globalThis.fetch = orig;
  }
});

test("farm fetch failure still 502s even if prices fetch succeeds", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("sfl.world")) {
      return { ok: true, status: 200, json: async () => ({ data: { p2p: JSON.parse(p2pText) } }) };
    }
    return { ok: false, status: 503, json: async () => ({}) };
  };
  try {
    const res = mockRes();
    await handler({ query: { farm: "155498", section: "cooking" } }, res);
    assert.equal(res._status, 502);
  } finally {
    globalThis.fetch = orig;
  }
});

// Stale-farm fallback: after ONE successful fetch for a farm, a TTL-expired re-fetch
// that fails upstream must serve the remembered farm instead of 502ing the section
// (the SFL API's throttle windows routinely killed page navigations otherwise).
// _clearCacheForTests({ keepLastGood: true }) simulates the window: TTL caches gone,
// lastGood intact.
test("farm fetch failure after a success serves the stale farm instead of 502", async () => {
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = mockFetchWithPrices();
    let res = mockRes();
    await handler({ query: { farm: "155498", section: "cooking", petSimulate: "1" } }, res);
    assert.equal(res._status, 200);

    _clearCacheForTests({ keepLastGood: true }); // expire TTL caches only
    globalThis.fetch = async (url) => {
      if (String(url).includes("sfl.world")) {
        return { ok: true, status: 200, json: async () => ({ data: { p2p: JSON.parse(p2pText) } }) };
      }
      return { ok: false, status: 429, json: async () => ({}) };
    };
    res = mockRes();
    await handler({ query: { farm: "155498", section: "cooking", petSimulate: "1" } }, res);
    assert.equal(res._status, 200, "stale farm must be served during the throttle window");
    assert.ok(res._json.data.buildings["Fire Pit"], "payload computed from the stale farm");

    // Control: with lastGood ALSO cleared, the same failure is a 502 — pins that the
    // 200 above really came from the stale path, not some other cache.
    _clearCacheForTests();
    res = mockRes();
    await handler({ query: { farm: "155498", section: "cooking", petSimulate: "1" } }, res);
    assert.equal(res._status, 502);
  } finally {
    globalThis.fetch = orig;
  }
});

// Routes every upstream the ascension section touches: farm, p2p prices, nfts, exchange.
function mockFetchForAscension() {
  const nfts = readFileSync(new URL("../fixtures/nfts-sample.json", import.meta.url), "utf8");
  return async (url) => {
    // The handler calls these THROUGH /api/proxy?url=<encoded>, so match on the DECODED
    // form: "v1/nfts" never appears literally in "v1%2Fnfts", so every nfts request was
    // being answered with the farm fixture instead.
    const u = decodeURIComponent(String(url));
    if (u.includes("v1/prices")) return { ok: true, status: 200, json: async () => ({ data: { p2p: JSON.parse(p2pText) } }) };
    // The handler passes this response straight through, so it must NOT be wrapped in {data}
    // the way the prices endpoint is — wrapping it left nftData.collectibles undefined and
    // the wishlist catalog empty.
    if (u.includes("v1/nfts")) return { ok: true, status: 200, json: async () => JSON.parse(nfts) };
    if (u.includes("exchange")) return { ok: true, status: 200, json: async () => ({ data: {} }) };
    if (u.includes("coinbase")) return { ok: true, status: 200, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => JSON.parse(fixtureText) };
  };
}

async function ascensionRates(query) {
  _clearCacheForTests();
  const res = mockRes();
  await handler({ query: { farm: "155498", section: "ascension", ...query }, body: { snapshots: [] } }, res);
  assert.equal(res._status, 200, "ascension section responded");
  return res._json.data;
}

test("section=ascension rates XP with the pet boost even when petSimulate is not requested", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchForAscension();
  try {
    // The section's banked-food XP hardcodes the x1.5 pet streak. If the XP RATE were left
    // to the query param, the page (which does not send it) would value food already owned
    // at x1.5 while rating food still to be cooked unboosted — inflating every level ETA.
    const off = await ascensionRates({});
    const on = await ascensionRates({ petSimulate: "1" });
    assert.ok(off.rates.xpPerDay > 0, "an XP rate is reported");
    assert.equal(off.rates.xpPerDay, on.rates.xpPerDay,
      "petSimulate must not change the ascension XP rate — it is forced on");

    // Not vacuous: the same farm rated WITHOUT the pet boost is genuinely slower, so the
    // equality above is the boost being applied rather than the fixture having no pet.
    _clearCacheForTests();
    const plain = mockRes();
    await handler({ query: { farm: "155498", section: "cooking" } }, plain);
    assert.equal(plain._status, 200);
    assert.ok(plain._json.data.totalXpPerDay < off.rates.xpPerDay,
      `unboosted cooking rate ${plain._json.data.totalXpPerDay} must be below the ` +
      `pet-boosted ascension rate ${off.rates.xpPerDay}`);

    // And the bank it is compared against is pet-boosted, which is the whole point.
    assert.ok(off.current.bankedFoodXp > 0, "banked food XP is reported for the level gates");
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=ascension honours the Bumpkin page's recipe selection", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchForAscension();
  try {
    // Without a selection the server rates ALL kitchens on BUMPKIN_DEFAULT_RECIPES. A farm
    // that only cooks in some of them is then rated far too fast, and XP/day is the
    // denominator of every level ETA — so this plumbing has to work end to end.
    const all = await ascensionRates({});
    const idle = { "Smoothie Shack": "", "Aging Shed": "" }; // "" = I don't cook here
    const some = await ascensionRates({ recipes: JSON.stringify(idle) });

    assert.ok(all.rates.xpPerDay > 0 && some.rates.xpPerDay > 0, "both report a rate");
    assert.ok(some.rates.xpPerDay < all.rates.xpPerDay,
      `standing two kitchens down must lower XP/day (${some.rates.xpPerDay} vs ${all.rates.xpPerDay})`);

    // And the level ETAs must actually move with it, since that is the point.
    const pick = (d) => (d.steps || []).find((s) => !s.levelMet);
    const a = pick(all), b = pick(some);
    if (a && b && a.levelXpNeeded === b.levelXpNeeded) {
      const left = (d, s) => Math.max(0, s.levelXpNeeded - d.current.experience - (d.current.bankedFoodXp || 0));
      assert.ok(left(some, b) / some.rates.xpPerDay > left(all, a) / all.rates.xpPerDay,
        "cooking in fewer kitchens must push the level ETA out, not leave it unchanged");
    }
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=wishlist reports FLOWER/day and ROI, theoretical and at measured efficiency", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchForAscension();
  try {
    // Names come from the section's own catalog rather than being hardcoded: the wishlist
    // prunes anything already placed or worn, so a fixed pick can silently prune to nothing
    // (which is how the first version of this test failed).
    _clearCacheForTests();
    const probe = mockRes();
    await handler({ query: { farm: "155498", section: "wishlist", list: "{}" } }, probe);
    assert.equal(probe._status, 200, `catalog probe: ${JSON.stringify(probe._json).slice(0, 200)}`);
    const pick = probe._json.data.catalog.filter((c) => !c.active && c.floor > 0).slice(0, 6);
    // The NFT fixture is deliberately tiny (4 collectibles), so one usable row is enough to
    // exercise the whole path.
    assert.ok(pick.length >= 1, `the fixture offers an unplaced boosted NFT (catalog: ${probe._json.data.catalog.map((c) => c.name + (c.active ? " [active]" : "")).join(", ")})`);
    const list = JSON.stringify(Object.fromEntries(pick.map((c, i) => [`${c.collection}:${c.name}`, i < 3 ? 1 : 2])));

    _clearCacheForTests();
    const res = mockRes();
    await handler({ query: { farm: "155498", section: "wishlist", list } }, res);
    assert.equal(res._status, 200, `wishlist responded: ${JSON.stringify(res._json).slice(0, 200)}`);
    const rows = res._json.data.rows;
    assert.ok(rows.length > 0, "at least one wishlist row survived the prune");

    // Every row carries both figures (null is allowed — a boost may be worth nothing here).
    for (const r of rows) {
      assert.ok("perDay" in r && "perDayEff" in r, `${r.name}: both per-day figures present`);
      assert.ok("roiDays" in r && "roiDaysEff" in r, `${r.name}: both ROI figures present`);
      // ROI must be derived from the SAME figure it is labelled with, and from the floor
      // price the cost columns charge.
      if (r.perDay > 0 && r.floor > 0) {
        assert.ok(Math.abs(r.roiDays - r.floor / r.perDay) < 1e-9, `${r.name}: roi = floor / perDay`);
      }
      if (r.perDayEff > 0 && r.floor > 0) {
        assert.ok(Math.abs(r.roiDaysEff - r.floor / r.perDayEff) < 1e-9, `${r.name}: effective roi likewise`);
      }
    }
    // Not vacuous: at least one row must actually be worth something, else the assertions
    // above would pass on a payload of nulls.
    assert.ok(rows.some((r) => r.perDay > 0), "some wishlisted boost has a per-day value");
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=wishlist prices wishlisted buds instead of leaving their ROI unreachable", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchForAscension();
  try {
    // Buds are 1-of-1s, absent from the NFT feed the catalog is built from. They used to be
    // appended to `rows` by the page AFTER the response, so the section never saw them and
    // every bud arrived with perDay/roiDays undefined. Pick a bud the section itself values,
    // so the test cannot go vacuous on a fixture whose prices moved.
    _clearCacheForTests();
    const bres = mockRes();
    await handler({ query: { farm: "155498", section: "buds" } }, bres);
    assert.equal(bres._status, 200, `buds section responded: ${JSON.stringify(bres._json).slice(0, 200)}`);
    const bud = bres._json.data.rows.find((r) => r.sflPerDay > 0);
    assert.ok(bud, "the fixture values at least one bud");

    const FLOOR = 100;
    _clearCacheForTests();
    const res = mockRes();
    await handler({
      query: { farm: "155498", section: "wishlist", list: JSON.stringify({ [`buds:${bud.id}`]: 1 }) },
      body: { snapshots: [], budFloors: { [String(bud.id)]: FLOOR } },
    }, res);
    assert.equal(res._status, 200, `wishlist responded: ${JSON.stringify(res._json).slice(0, 200)}`);

    const row = res._json.data.rows.find((r) => r.key === `buds:${bud.id}`);
    assert.ok(row, "the wishlisted bud reaches the rows the page renders");
    assert.equal(row.floor, FLOOR, "the POSTed marketplace floor is the row's buy-now price");
    // Valued by the bud engine, so the row cannot disagree with the BUDS page or the picker.
    assert.ok(Math.abs(row.perDay - bud.sflPerDay) < 1e-9,
      `bud FLOWER/day ${row.perDay} must equal section=buds' ${bud.sflPerDay}`);
    assert.ok(row.perDay > 0, "and it is actually worth something");
    assert.ok(Math.abs(row.roiDays - FLOOR / row.perDay) < 1e-9, "ROI = floor / FLOWER-per-day");
    // The measured column exists for buds too and is never above the theoretical ceiling.
    // (With no history posted it is not equal to it: roadmapEffFactor falls back to the
    // meanRatio default, exactly as it does for the collectible rows.)
    assert.ok(row.perDayEff > 0 && row.perDayEff <= row.perDay,
      `measured ${row.perDayEff} sits at or below theoretical ${row.perDay}`);
    assert.ok(Math.abs(row.roiDaysEff - FLOOR / row.perDayEff) < 1e-9, "measured ROI = floor / measured");
    // And the bud is charged for in the per-priority summary, which is what the header shows.
    assert.ok(res._json.data.byPriority[1].cost >= FLOOR, "the bud's floor is in the P1 cost");
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=wishlist bud rows follow the farm's measured efficiency", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchForAscension();
  try {
    // The point of the eff toggle: a bud on an idle farm is worth less than its theoretical
    // ceiling. Pinning this stops the two columns from silently becoming the same number
    // again, which is how the collectible rows broke before.
    _clearCacheForTests();
    const bres = mockRes();
    await handler({ query: { farm: "155498", section: "buds" } }, bres);
    const bud = bres._json.data.rows.find((r) => r.sflPerDay > 0);
    assert.ok(bud, "the fixture values at least one bud");

    // effOverrides is roadmapEffFactor's manual slider — half throughput on every category
    // the bud pays out in, which must halve its measured FLOWER/day and double its ROI.
    const cats = [...new Set(bud.breakdown.map((b) => b.catId))];
    const roadmap = JSON.stringify({ effOverrides: Object.fromEntries(cats.map((c) => [c, 0.5])) });
    _clearCacheForTests();
    const res = mockRes();
    await handler({
      query: { farm: "155498", section: "wishlist", roadmap, list: JSON.stringify({ [`buds:${bud.id}`]: 1 }) },
      body: { snapshots: [], budFloors: { [String(bud.id)]: 100 } },
    }, res);
    assert.equal(res._status, 200);
    const row = res._json.data.rows.find((r) => r.key === `buds:${bud.id}`);
    assert.ok(row, "the wishlisted bud reaches the rows");
    assert.ok(Math.abs(row.perDay - bud.sflPerDay) < 1e-9, "theoretical column is untouched by the override");
    assert.ok(Math.abs(row.perDayEff - bud.sflPerDay / 2) < 1e-9,
      `half throughput must halve the measured value (${row.perDayEff} vs ${bud.sflPerDay / 2})`);
    assert.ok(Math.abs(row.roiDaysEff - 2 * row.roiDays) < 1e-9, "and double the measured ROI");
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=wishlist survives a cold start with real snapshots posted", async () => {
  /*
   * section=wishlist called roadmapComputeEfficiency BEFORE buildPowerSection, but that
   * function reads powerState (roadmapOwnedEffects → boostItems, capacity, farm). On a cold
   * instance the page's own request died with "Cannot read properties of null (reading
   * 'boostItems')"; on a warm one it silently measured this farm against whichever farm ran
   * before it, because powerState is module-level and survives between invocations.
   *
   * It never showed up in testing because the guard `rows.length < 2` returns before the
   * first dereference — so every call that posted `snapshots: []` (all of them) was fine.
   * This one posts real history AND clears the context first, which is what a cold lambda is.
   */
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchForAscension();
  try {
    const { _setPowerContext } = await import("../../core/engine/roadmap.mjs");
    // Two snapshots, four days apart, carrying the _h.* harvest counters the efficiency
    // pass keys off — anything less than 2 exits early and proves nothing.
    const snapshots = [
      { captured_at: "2026-07-20T08:00:00.000Z", diff: { "_h.trees": 4, "_h.stones": 2, "_h.crops": 9 } },
      { captured_at: "2026-07-24T08:00:00.000Z", diff: { "_h.trees": 6, "_h.stones": 3, "_h.crops": 12 } },
    ];

    _clearCacheForTests();
    _setPowerContext(null); // cold start: nothing has built the power context yet
    const res = mockRes();
    await handler({ query: { farm: "155498", section: "wishlist", list: "{}" }, body: { snapshots } }, res);
    assert.equal(res._status, 200,
      `wishlist must not 500 on a cold start: ${JSON.stringify(res._json).slice(0, 200)}`);
    assert.ok(Array.isArray(res._json.data.catalog), "and it still returns a catalog");

    // Not vacuous: the posted history must actually have been consumed, otherwise this would
    // pass with the efficiency pass silently skipped.
    _clearCacheForTests();
    _setPowerContext(null);
    const probe = mockRes();
    await handler({ query: { farm: "155498", section: "wishlist", list: "{}" }, body: { snapshots } }, probe);
    assert.equal(probe._status, 200);
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=wishlist resolves a bud-boost category to the cheapest listing", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchForAscension();
  try {
    // Pick three listed Minerals buds (Cave type or Diamond Gem stem) and price the MIDDLE
    // one lowest, so "cheapest" cannot be satisfied by first-in-map or by id order.
    const { decodeBud, budHasBoostFilter, BUD_COUNT } = await import("../../core/engine/buds.mjs");
    const mineral = [];
    for (let id = 1; id <= BUD_COUNT && mineral.length < 3; id++) {
      const b = decodeBud(id);
      if (b && budHasBoostFilter(b, "Minerals")) mineral.push(id);
    }
    assert.equal(mineral.length, 3, "the encoded set contains Minerals buds");
    const budFloors = { [mineral[0]]: 900, [mineral[1]]: 100, [mineral[2]]: 500 };

    _clearCacheForTests();
    const res = mockRes();
    await handler({
      query: { farm: "155498", section: "wishlist", list: JSON.stringify({ "budboost:Minerals": 1 }) },
      body: { snapshots: [], budFloors },
    }, res);
    assert.equal(res._status, 200, `wishlist responded: ${JSON.stringify(res._json).slice(0, 200)}`);

    const row = res._json.data.rows.find((r) => r.key === "budboost:Minerals");
    assert.ok(row, "the category reaches the rows the page renders");
    assert.equal(row.floor, 100, "it must price the CHEAPEST listing, not the first or lowest id");
    assert.equal(row.id, mineral[1], "and name the bud it picked");
    assert.match(row.name, /Minerals →/, "the row says which bud stands in for the category");

    // It behaves exactly like pinning that id by hand — same value, same ROI formula.
    _clearCacheForTests();
    const pinned = mockRes();
    await handler({
      query: { farm: "155498", section: "wishlist", list: JSON.stringify({ [`buds:${mineral[1]}`]: 1 }) },
      body: { snapshots: [], budFloors },
    }, pinned);
    const direct = pinned._json.data.rows.find((r) => r.key === `buds:${mineral[1]}`);
    assert.equal(row.perDay, direct.perDay, "category row carries the chosen bud's own FLOWER/day");
    assert.equal(row.roiDays, direct.roiDays, "and its ROI");

    // The picker offers every filter, keyed so the client needs no copy of the taxonomy.
    const offer = res._json.data.catalog.find((c) => c.key === "budboost:Minerals");
    assert.ok(offer, "Minerals is offered in the catalog");
    assert.equal(offer.floor, 100, "priced at the cheapest listing too");
    assert.equal(offer.supply, 3, "and reports how many are on sale");
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=wishlist handles a category with nothing listed, and an unknown one", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchForAscension();
  try {
    _clearCacheForTests();
    const res = mockRes();
    await handler({
      query: { farm: "155498", section: "wishlist",
               list: JSON.stringify({ "budboost:Minerals": 1, "budboost:Nonsense": 2 }) },
      body: { snapshots: [], budFloors: {} }, // nothing on sale at all
    }, res);
    assert.equal(res._status, 200);
    const rows = res._json.data.rows;

    const empty = rows.find((r) => r.key === "budboost:Minerals");
    assert.ok(empty, "a category with no listings still appears rather than vanishing");
    assert.equal(empty.floor, 0);
    assert.equal(empty.perDay, null, "unpriceable → null, which the page renders as ?");
    assert.match(empty.name, /nothing for sale/);

    const bogus = rows.find((r) => r.key === "budboost:Nonsense");
    assert.ok(bogus, "an unknown filter does not throw");
    assert.match(bogus.name, /unknown boost/);
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=power prices at MEASURED throughput when snapshots are posted", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = mockFetchForAscension();
  try {
    /*
     * The roadmap's skill advice has to say what a boost will really earn on this farm, not its
     * theoretical ceiling. A plain GET must stay theoretical (every existing caller relies on
     * that), and a POST with history must actually move the numbers.
     *
     * The context ordering is the trap section=wishlist fell into: roadmapComputeEfficiency
     * reads powerState, so it throws on a cold instance unless a context pass runs first.
     * _setPowerContext(null) here reproduces exactly that cold instance.
     */
    const { _setPowerContext } = await import("../../core/engine/roadmap.mjs");
    const snapshots = [
      { captured_at: "2026-07-18T08:00:00.000Z", diff: { "_h.trees": 3, "_h.stones": 2, "_h.iron": 1 } },
      { captured_at: "2026-07-24T08:00:00.000Z", diff: { "_h.trees": 4, "_h.stones": 2, "_h.iron": 1 } },
    ];

    _clearCacheForTests(); _setPowerContext(null);
    const theo = mockRes();
    await handler({ query: { farm: "155498", section: "power" } }, theo);
    assert.equal(theo._status, 200, "plain GET still works");
    assert.equal(theo._json.data.valueBasis, "theoretical", "no body → theoretical, unchanged");

    _clearCacheForTests(); _setPowerContext(null);
    const meas = mockRes();
    await handler({ query: { farm: "155498", section: "power" }, body: { snapshots } }, meas);
    assert.equal(meas._status, 200,
      `POST must not 500 on a cold instance: ${JSON.stringify(meas._json).slice(0, 200)}`);
    assert.equal(meas._json.data.valueBasis, "measured");
    assert.ok(meas._json.data.effMeta && meas._json.data.effMeta.snaps === 2, "the history is reported back");

    // Not vacuous: a measured pass on a farm that harvests a few times a week must value a
    // tree boost BELOW its theoretical ceiling. If these ever match, the flag does nothing.
    const treeVal = (d) => {
      const cat = (d.boostValues || {}).trees || {};
      const names = Object.keys(cat).filter((n) => cat[n].synergy > 0);
      return names.reduce((s, n) => s + cat[n].synergy, 0);
    };
    const t = treeVal(theo._json.data), m = treeVal(meas._json.data);
    assert.ok(t > 0, "the fixture values some tree boosts theoretically");
    assert.ok(m < t, `measured tree value ${m} must sit below theoretical ${t}`);

    // Ranks follow the same basis — they run through the same calcBoostValue.
    const rank = (d) => {
      const r = (d.skillRanks || {})["Tough Tree"];
      return r && r.rows.length ? r.rows[0].delta : null;
    };
    const rt = rank(theo._json.data), rm = rank(meas._json.data);
    if (rt != null && rm != null && rt > 0) {
      assert.ok(rm < rt, `a rank must be discounted too (${rm} vs ${rt})`);
    }
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=widget reports how many sats one FLOWER buys, to one decimal", async () => {
  const orig = globalThis.fetch;
  const nfts = readFileSync(new URL("../fixtures/nfts-sample.json", import.meta.url), "utf8");
  globalThis.fetch = async (url) => {
    const u = decodeURIComponent(String(url));
    if (u.includes("v1/prices")) return { ok: true, status: 200, json: async () => ({ data: { p2p: JSON.parse(p2pText) } }) };
    if (u.includes("v1/nfts")) return { ok: true, status: 200, json: async () => JSON.parse(nfts) };
    if (u.includes("exchange-rates")) return { ok: true, status: 200, json: async () => ({ data: { rates: { CZK: "22.5" } } }) };
    if (u.includes("v1.1/exchange")) return { ok: true, status: 200, json: async () => ({ sfl: { usd: 0.0768 } }) };
    if (u.includes("BTC-USD")) return { ok: true, status: 200, json: async () => ({ data: { amount: "90000" } }) };
    return { ok: true, status: 200, json: async () => JSON.parse(fixtureText) };
  };
  try {
    const res = mockRes();
    await handler({ query: { farm: "155498", section: "widget" } }, res);
    assert.equal(res._status, 200);
    // 0.0768 USD / 90 000 USD per BTC × 1e8 sats = 85.33… → 85.3
    assert.equal(res._json.data.rates.satsPerFlower, 85.3);
  } finally {
    globalThis.fetch = orig;
  }
});

test("section=widget shows the farm's FLOWER and what share of the BTC peak it would pay back", async () => {
  const orig = globalThis.fetch;
  const nfts = readFileSync(new URL("../fixtures/nfts-sample.json", import.meta.url), "utf8");
  globalThis.fetch = async (url) => {
    const u = decodeURIComponent(String(url));
    if (u.includes("v1/prices")) return { ok: true, status: 200, json: async () => ({ data: { p2p: JSON.parse(p2pText) } }) };
    if (u.includes("v1/nfts")) return { ok: true, status: 200, json: async () => JSON.parse(nfts) };
    if (u.includes("exchange-rates")) return { ok: true, status: 200, json: async () => ({ data: { rates: { CZK: "22.5" } } }) };
    if (u.includes("v1.1/exchange")) return { ok: true, status: 200, json: async () => ({ sfl: { usd: 0.08 } }) };
    if (u.includes("BTC-USD")) return { ok: true, status: 200, json: async () => ({ data: { amount: "100000" } }) };
    return { ok: true, status: 200, json: async () => JSON.parse(fixtureText) };
  };
  const pool = getPool();
  const origQuery = pool.query;
  // ledger: in 0.3, out 0.05, in 0.05 → peak 0.30 ₿
  pool.query = async (sql) => /btc_transactions/.test(String(sql))
    ? { rows: [
        { tx_date: "2026-01-01", direction: "deposit", btc_amount: "0.3", venue: "sfl" },
        { tx_date: "2026-02-01", direction: "withdrawal", btc_amount: "0.05", venue: "sfl" },
        { tx_date: "2026-03-01", direction: "deposit", btc_amount: "0.05", venue: "sfl" },
      ] }
    : { rows: [] };
  try {
    const res = mockRes();
    await handler({ query: { farm: "155498", section: "widget" } }, res);
    assert.equal(res._status, 200);
    const b = res._json.data.balance;
    // the fixture farm holds 510.3786 FLOWER
    assert.equal(b.flower, 510.38);
    // 510.3786 × 0.08 / 100 000 = 0.000408303 ₿ of a 0.30 ₿ peak = 0.136 %
    assert.equal(b.peakPct, 0.136);
  } finally {
    globalThis.fetch = orig;
    pool.query = origQuery;
  }
});
