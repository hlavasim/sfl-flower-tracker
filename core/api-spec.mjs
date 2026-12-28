// The OpenAPI 3.1 contract for GET /api/compute, hand-written (no npm validator — see
// task-14a brief: repo has one dependency, `pg`). Pinned to the real handler by
// tests/core/api-spec.test.mjs, which diffs this document's section enum and parameter
// list against `section === "..."` / `req.query.X` occurrences scraped straight out of
// api/compute.mjs. If this file and the handler disagree, that test fails — keep them
// in lockstep rather than "fixing" the test.
export const API_SPEC = {
  openapi: "3.1.0",
  info: {
    title: "SFL Flower Tracker — compute API",
    version: "1.0.0",
    description:
      "Server-side game-economy compute layer for the SFL Flower Tracker. GET-only, " +
      "read-only (no state is mutated on the server) and requires no authentication. " +
      "Exists so the economy math is callable by any external consumer that cannot run " +
      "the app's client-side JS, not only the app's own DOM-based frontend.",
  },
  servers: [{ url: "https://sunflower.sajmonium.quest" }],
  paths: {
    "/api/compute": {
      get: {
        summary: "Compute a section of derived game data for a Sunflower Land farm.",
        description:
          "`section` selects which computation runs. `constants` and `openapi` describe " +
          "the API/game tables themselves and need no `farm`; every other section computes " +
          "against a specific farm's live state and requires `farm`.",
        parameters: [
          {
            name: "section",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["ascension", "buds", "constants", "cooking", "diff", "eff", "leveling", "openapi", "pets", "plan", "power", "prices", "roadmap", "roi", "tickets", "treasury", "widget", "wishlist"], default: "cooking" },
            description:
              "Which computation to run. `constants`: the canonical core/data game tables " +
              "plus flowers.html migration-coverage status, no farm needed. `cooking`: " +
              "per-building cooking XP/time/cost for the given farm. `leveling`: days and FLOWER to a " +
              "target ascension level from kitchens and the fish route, the inputs to recompute it " +
              "and each unowned boost's impact (LEVELING page). `prices`: precomputed " +
              "item-value maps for the given farm — `marketValue` (what an item is WORTH: " +
              "market price first, derived only when the market has none; farm-independent) " +
              "and `productionCost` (what it costs YOU to make: e.g. Salt is derived from " +
              "the Salt Rake's cost and deliberately ignores its market price, so this map " +
              "is per-farm — it depends on skills and salt/fish yield). An item neither can " +
              "price is ABSENT from that map rather than `0`, so a consumer can tell " +
              "\"unpriced\" from \"free\". `diff`: POST-only — VALUES a batch of already-fetched " +
              "farm-snapshot delta maps (from /api/farm-history or /api/farm-diff-agg) into " +
              "per-item SFL contributions + a net total, using the `marketValue` map priced " +
              "with the posted `rates`. Body: `{ snapshots: [{ diff }, ...] }`; response " +
              "`data.snapshots[]` carries `{ netSfl, items }` (+ a `trace` when `explain=1`). " +
              "`power`: the POWER/ROADMAP pages' shared boost state for the given farm — " +
              "`boostItems` (every boost collectible/wearable/skill with parsed effects, " +
              "categories, floor price and ownership), `capacity` (per-category plot/node/animal " +
              "counts), `p2pPrices` (incl. the derived Oil price), `skillCostInfo`, " +
              "`exchangeRates` (Betty coins rate + gems + USD), `stockMods`, `season`, " +
              "`categories` (per-category production + cost summary — the page's former " +
              "renderPowerContent pipeline: base/boosted SFL/day, seed/tool/feed/sickness " +
              "costs, honoring the `products` selections), `boostValues` (per-boost-per-category " +
              "solo/synergy/ROI from the roadmap engine; roi Infinity → null on the wire), and " +
              "a slim `nftData` ({collectibles, wearables} with name/floor/boost_text/supply). " +
              "`effUnmeasured: true` when no measured efficiency applies (no history posted, or " +
              "nothing could be measured) — every figure is then at theoretical 100 % throughput. " +
              "`cropMachine` (farms with a Crop Machine): plots, oil/h, speed multiplier and per-crop " +
              "`rows` whose `yieldPerSeed` is crops per seed after the game's yield boosts " +
              "(harvestCropMachine.ts); the roadmap and the Shrines page price the machine with it. " +
              "Fetches the sfl.world NFT " +
              "list server-side; a failed NFT fetch is a 502 like a failed farm fetch. " +
              "`roi`: the ROI-vs-login-frequency page's state — its own boost-item list " +
              "(with quantCats/isSellable flags), `pets`, `capacity`, `p2pPrices`, `sflUsd`, " +
              "`btcUsd` (coingecko, best-effort 0), `exchangeRates`, `stockMods`, `season`, and " +
              "`rowsByLogins` (the page's per-category keep-vs-sell rows precomputed for all " +
              "four login frequencies; non-finite roiYears → null on the wire). " +
              "Same NFT-fetch 502 semantics as `power`. " +
              "`buds`: SFL/day valuation of all 2621 bud NFTs against the farm's capacity " +
              "(rows: id/type/stem/aura/owned/sflPerDay/breakdown; `products` query param " +
              "overrides the per-category product like the page's selector). " +
              "`pets`: the pet advisor's per-pet daily economics (level, energy, best fetch, " +
              "SFL/day) + feed boosts + the raw p2p price map its tables use. Each pet also " +
              "carries `feeding`: today's food requests after the game's own level filter, " +
              "each with the energy and XP that feed grants THIS pet (level bonuses, NFT aura, " +
              "Pet Bowls, Beast Shoes, Hound Shrine, Walrus Onesie), the farm's cost to cook " +
              "the dish (the `prices` productionCost map) and the resulting energy/XP per " +
              "FLOWER, ranked best-value first. " +
              "`eff`: POST-only — measured harvest efficiency per category from farm-history " +
              "snapshot rows the client posts (body `{ snapshots: [{ captured_at, diff }] }`); " +
              "returns `{ effByCat, meta, meanRatio }` with theoretical cycles from the same " +
              "boosted engine as `power`. `meta.measured` is false and `meanRatio` is `null` " +
              "when nothing could be measured (no or too little history): read that as " +
              "unmeasured (theoretical 100 %), never as 0 % or a 50 % default. " +
              "`treasury`: full-farm liquidation valuation — `td` (nft floors + p2p + coin/gem/" +
              "USD/BTC rates) and `value` (computeFarmValue: resources/treasures/collectibles/" +
              "wearables/pets/listings/liquid + totals) for the requested `coinMode`. " +
              "`tickets`: the chapter's ticket sources on this farm (deliveries, chores, " +
              "bounties, animal bounties) with each one's FLOWER cost, the plans \"do everything " +
              "up to X FLOWER a ticket\" and which auction lot each reaches (lots priced at today's " +
              "NFT floor, last chapter's winning ticket bids), `rounds` (FLOWER / Gem round and " +
              "last sale against today's floor) and `rates`. Optional POST body `{ weeks }` from " +
              "`/api/farm-history?type=ticket-weeks` adds `history`: every recorded week through " +
              "the same model at today's prices, per-chapter medians and the tickets-per-week cost curve. " +
              "`widget`: the phone widget's data — `items`: every node's NEXT harvest (trees, rocks, " +
              "oil, crops, fruit, greenhouse, flowers) with `readyAt` and its EXACT `amount`, computed " +
              "by the game's own reducers replayed on a copy of the farm (the game seeds its rolls, so " +
              "the next harvest is fixed), priced in `flower` (p2p, POWER's map) and `czk`; " +
              "`pigLevels` (a pig's claim by level) and `recipes` (a Myco Bin batch), `rates` " +
              "(FLOWER USD, USD→CZK). " +
              "`roadmap`: POST-only — the roadmap page's computed layer: measured efficiency " +
              "(body `{ snapshots }` like `eff`), `currentProd` (net income by category at " +
              "real efficiency), and `sim` (the reinvestment-ordered buy path: timeline, " +
              "ranked list, core/cosmetic/tail splits; non-finite roi/atDay → null), plus " +
              "`effUnmeasured` (as in `power`: true = every figure is theoretical). Honors " +
              "the `roadmap` and `products` query params. " +
              "`ascension`: POST-only prestige-loop calculator — pending upgrade/expansion steps " +
              "with game-formula costs/levels/crystals, node-aware production simulation " +
              "(eff/theo), stock frontier + bottleneck, continuous-expand build slots. " +
              "Query `grinx=1` halves Crimstone/Oil/Obsidian costs, `max` caps ascensions. " +
              "Body `{ snapshots }` like `eff`. " +
              "`wishlist`: boosted-NFT catalog (floor/lastSale/supply/boost + owned/active from " +
              "the farm) and the wishlist's per-priority cumulative costs vs the FLOWER " +
              "balance; `list` query param carries the client's priorities; placed/worn " +
              "items auto-prune. Rows carry FLOWER/day + ROI, theoretical and at measured " +
              "efficiency (`effUnmeasured: true` when none was measured). Optional body " +
              "`{ snapshots, budFloors }`: snapshots like `eff` " +
              "(absent → measured collapses onto theoretical), `budFloors` = the whole " +
              "{ \"<bud id>\": floor } marketplace map, since per-id asks live in the DB and " +
              "this endpoint stays DB-free. `list` accepts `buds:<id>` for one bud and " +
              "`budboost:<filter>` for a category from the game's Bud NFTs → Boost taxonomy " +
              "(e.g. `budboost:Minerals`), which resolves to the CHEAPEST bud listed with " +
              "that boost; the response `catalog` offers every filter with its own `key`. " +
              "`openapi`: this document, no farm needed. Defaults to `cooking` when omitted.",
          },
          {
            name: "farm",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "Sunflower Land farm ID. Required for data sections (currently `cooking` and " +
              "`prices`); NOT required for `constants` or `openapi`, whose branches run before the " +
              "farm-required guard. Omitting it for a section that needs it returns 400.",
          },
          {
            name: "coinsPerSFL",
            in: "query",
            required: false,
            schema: { type: "number" },
            description:
              "Optional override for the coins-per-SFL exchange rate used to price " +
              "coin-costed recipe ingredients. When absent, the server derives the Betty " +
              "rate from live sfl.world P2P prices instead.",
          },
          {
            name: "recipes",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "URL-encoded JSON object mapping building name to the selected recipe name " +
              "for that building, e.g. `{\"Fire Pit\":\"Pizza Margherita\"}`. Any building " +
              "omitted from the map falls back to BUMPKIN_DEFAULT_RECIPES. Absent entirely " +
              "→ BUMPKIN_DEFAULT_RECIPES is used for every building.",
          },
          {
            name: "products",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "URL-encoded JSON object mapping power-category id to the selected product " +
              "name (e.g. `{\"crops\":\"Kale\"}`), used by `section=buds` and `section=power` (its `categories` block) to price " +
              "product-specific boosts the way the page's product selectors do. Any " +
              "category omitted falls back to that category's default product. Ignored " +
              "by other sections.",
          },
          {
            name: "formulaFor",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "section=power only: name of ONE boost item whose expandable derivation " +
              "panel to compute — the response gains `data.formulaHtml` (the page's " +
              "formula explainer, rendered server-side). Absent → no panel is computed.",
          },
          {
            name: "formulaCat",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "section=power only: the category the requested formula panel is opened " +
              "under (a power category id, or `qual` for the qualitative list). Used " +
              "with `formulaFor`.",
          },
          {
            name: "list",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "section=wishlist only: URL-encoded JSON { \"collection:name\": priority(1|2|3) } — the client's wishlist.",
          },
          {
            name: "scenarios",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "section=roadmap only: comma-separated categories the farm does NOT run yet "
              + "(e.g. \"greenhouse,chickens\"). Each one folds the purchases that would make that "
              + "activity profitable into the buy path itself, so the ranking and the cumulative "
              + "FLOWER/day account for starting it — it changes the simulation, not just the view.",
          },
          {
            name: "grinx",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["1"] },
            description: "section=ascension only: \"1\" halves Crimstone/Oil/Obsidian costs (Grinx's Hammer).",
          },
          {
            name: "max",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "section=ascension only: how many ascensions to project (1-10, default 10).",
          },
          {
            name: "coinMode",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["betty", "api", "off"] },
            description:
              "section=treasury only: which coins→SFL rate values the coin balance — " +
              "`betty` (best crop sale, default), `api` (exchange tier), anything else = 0.",
          },
          {
            name: "petprices",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "section=treasury only: URL-encoded JSON of user-entered NFT pet purchase " +
              "prices keyed `nft-<id>` (the page's localStorage sfl_pet_prices_v1); a pet " +
              "without an entry is valued at the flat 2000 fallback.",
          },
          {
            name: "multicat",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "URL-encoded JSON mapping multi-category NFT name → the category its sale " +
              "value is attributed to (the roi page's localStorage assignment), consumed " +
              "by `section=roi`'s precomputed rows. Absent → each NFT's first quantifiable " +
              "category. Ignored by other sections.",
          },
          {
            name: "share",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 0, maximum: 100, default: 50 },
            description: "section=plan only: the % of the income taken out every day; the rest buys the next item.",
          },
          {
            name: "leveling",
            in: "query",
            required: false,
            schema: { type: "number", minimum: 0 },
            description: "section=plan only: FLOWER a day spent on XP, taken off the income first. Absent: what the farm eats now (POST weeks), at the cheapest food.",
          },
          {
            name: "roadmap",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "URL-encoded JSON of the client's roadmap settings (the page's localStorage " +
              "`sfl_roadmap_settings`), consumed by `section=power`'s boostValues engine — " +
              "marketFee, coinsFree, miningCostMode, excludeCats etc. shift per-boost " +
              "valuations. Absent or unparseable → defaults (a fresh browser). Ignored by " +
              "other sections.",
          },
          {
            name: "rates",
            in: "query",
            required: false,
            schema: { type: "string" },
            description:
              "URL-encoded JSON object of rate-profile overrides, forwarded verbatim to " +
              "the item-value resolver for `section=prices` — e.g. " +
              "`{\"coinsPerSFL\":1061,\"sflPerXP\":0.0001,\"treasureBoost\":1.2,\"gemsPerSFL\":4000,\"season\":\"summer\"}`. " +
              "Exists because different consumers legitimately need different profiles: " +
              "some pass no rates at all, others pass only coinsPerSFL/gemsPerSFL, others " +
              "the full set — and the resulting values differ (e.g. treasure items scale " +
              "by `treasureBoost`, and some fish are only priceable once `sflPerXP` is " +
              "given). Any key also matches a field `coinsPerSFL` derives server-side " +
              "(below) overrides it. Absent or unparseable → falls back to `{}`, so " +
              "omitting it reproduces the map exactly as when this parameter did not " +
              "exist.",
          },
          {
            name: "petSimulate",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["1"] },
            description:
              "Set to \"1\" to simulate an active pet-streak XP multiplier (×1.5) " +
              "regardless of the farm's real streak state. Any other value (or absence) " +
              "leaves the real streak state in effect.",
          },
          {
            name: "fishReels",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["1"] },
            description:
              "section=cooking only. Set to \"1\" to price every fish as one plain cast — " +
              "rod plus the cheapest no-chum worm it bites on — divided by the fish a cast " +
              "yields (skills and NFTs), ignoring the odds of a named fish, chum and Fish " +
              "Market baits. Absent: fish are priced as before.",
          },
          {
            name: "explain",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["1"] },
            description:
              "`1` attaches per-item derivation traces to section=prices; off by default. " +
              "When set, the response's `data` also carries `marketTrace`/`productionTrace` " +
              "— maps keyed by item name, each value a trace node `{item, method, formula, " +
              "value, steps?}` describing how that item's `marketValue`/`productionCost` " +
              "entry was derived, produced by the SAME resolver call that computed the map " +
              "value (so the trace's `value` always equals the map's). Bounded to DERIVED " +
              "items (`method !== \"market price\"`) — a bare market lookup needs no " +
              "explanation. Ignored by every other section. Any value other than \"1\", or " +
              "omitting it, reproduces today's payload with no trace keys at all.",
          },
        ],
        responses: {
          200: {
            description:
              "The response shape depends on `section` — there are THREE, and they are not " +
              "variations of one envelope:\n" +
              "- `section=cooking` and `section=prices` → `{ farm, computedAt, section, data }`. " +
              "`section=prices` additionally carries `pricesOk: boolean` — false when the " +
              "server's own upstream P2P prices fetch failed and `data.marketValue` is " +
              "therefore near-empty (best-effort, not a 4xx/5xx); true when it loaded.\n" +
              "- `section=constants` → `{ computedAt, section, data }` — no `farm` (it needs none).\n" +
              "- `section=openapi` → **this document itself, unwrapped**: top-level `openapi`, " +
              "`info`, `servers`, `paths`. There is NO `data`/`section`/`computedAt` key — reading " +
              "`.data` gives `undefined`. It is served raw because a Swagger UI `url:` must resolve " +
              "to the OpenAPI document itself.\n" +
              "Every farm-computed response (the first shape) also carries a freshness envelope " +
              "beside `data`, never inside it: `farmFetchedAt` (ISO time the farm used was fetched " +
              "from the game API) and `stale` (boolean). The farm and the NFT list fall back to " +
              "their last good copy when the live fetch fails; then `stale` is true and " +
              "`staleSources` (e.g. `[\"farm\"]`, `[\"nfts\"]`), `staleAgeMin` (age of the oldest " +
              "fallback in minutes) and `staleFetchedAt` (its fetch time) say what was served, and a " +
              "stale farm adds `farmAgeSec`. `pricesOk` (on `prices`, `diff` and `treasury`) is false " +
              "when the upstream P2P price fetch failed; `section=treasury` also returns " +
              "`data.status` `{ pricesOk, nftsStale, exchangeOk, btcOk }`.",
            content: {
              "application/json": {
                // Deliberately unconstrained: the three shapes above differ at the top level, and
                // OpenAPI cannot key a schema off a query parameter's value. The prose is the
                // contract here — keep it accurate. (An earlier wording said constants/openapi
                // merely "omit farm", which was true word-by-word and still misled: it implied
                // openapi keeps the envelope. It does not.)
                schema: { type: "object" },
                examples: {
                  cooking: {
                    summary: "section=cooking",
                    value: {
                      farm: "155498",
                      computedAt: "2026-07-16T00:00:00.000Z",
                      section: "cooking",
                      data: {
                        totalXpPerDay: 1278649.777,
                        buildings: {
                          "Fire Pit": {
                            recipe: "Mashed Potato",
                            cookMinutes: 0.5,
                            xpPerCook: 3,
                            buildingCount: 1,
                            xpPerDay: 232509.8,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          400: {
            description:
              "`farm` was required for the requested section but missing, or `section` is " +
              "not a recognized value.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { error: { type: "string" } },
                  required: ["error"],
                },
                examples: {
                  farmRequired: { summary: "missing farm", value: { error: "farm required" } },
                  unknownSection: {
                    summary: "unrecognized section",
                    value: { error: "unknown section: nope" },
                  },
                },
              },
            },
          },
          502: {
            description:
              "The upstream Sunflower Land farm API fetch failed. It rate-limits " +
              "aggressively, so this most commonly surfaces as a 429.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { error: { type: "string" } },
                  required: ["error"],
                },
                examples: {
                  rateLimited: {
                    summary: "upstream rate limit",
                    value: { error: "farm fetch failed: 429" },
                  },
                },
              },
            },
          },
          500: {
            description: "Unexpected server error while computing the section.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { error: { type: "string" } },
                  required: ["error"],
                },
              },
            },
          },
        },
      },
    },
    // The endpoints below are documented for their query modes only; they are not pinned to
    // their handlers the way /api/compute is (tests/core/revize-leftovers.test.mjs checks the
    // modes named here exist in this document).
    "/api/farm-history": {
      get: {
        summary: "Stored farm snapshots (diffs, optionally the farm itself) for an allowed farm.",
        parameters: [
          { name: "farm", in: "query", required: true, schema: { type: "string" }, description: "Farm ID (only the tracked farms are allowed)." },
          { name: "from", in: "query", required: false, schema: { type: "string" }, description: "Range start (ISO date/time)." },
          { name: "to", in: "query", required: false, schema: { type: "string" }, description: "Range end (ISO date/time)." },
          { name: "bucket_hours", in: "query", required: false, schema: { type: "integer" }, description: "Keep only the latest snapshot per N-hour bucket (1-720)." },
          { name: "limit", in: "query", required: false, schema: { type: "integer" }, description: "Row cap: 1000 for diff-only rows, 100 when `include` is set." },
          { name: "latest", in: "query", required: false, schema: { type: "integer" }, description: "Latest N snapshots instead of a range (max 100)." },
          {
            name: "include", in: "query", required: false, schema: { type: "string", enum: ["game_data", "game_value"] },
            description:
              "`game_data`: the whole farm per row (~180 KB each). `game_value`: only what a farm " +
              "valuation reads (inventory, wardrobe, balance, coins, gems, bank, pets.nfts, " +
              "trades.listings, and the first placement of each collectible in all four placement " +
              "maps), returned under the same `game_data` key. Range queries only; `latest` " +
              "honours `game_data` alone. Absent: diffs only.",
          },
        ],
        responses: { 200: { description: "`{ snapshots: [{ id, farm_id, captured_at, diff, game_data }] }`, newest first." } },
      },
    },
    "/api/farm-diff-agg": {
      get: {
        summary: "Snapshot diffs summed per period.",
        parameters: [
          { name: "farm", in: "query", required: true, schema: { type: "string" }, description: "Farm ID (only the tracked farms are allowed)." },
          { name: "group", in: "query", required: true, schema: { type: "string", enum: ["hour", "day", "week", "month", "year"] }, description: "Period size." },
          { name: "days", in: "query", required: false, schema: { type: "integer" }, description: "Look-back when no `from` is given (default per group, max 3650)." },
          { name: "from", in: "query", required: false, schema: { type: "string" }, description: "Explicit window start." },
          { name: "to", in: "query", required: false, schema: { type: "string" }, description: "Explicit window end." },
        ],
        responses: {
          200: {
            description:
              "`{ from, to, truncated, periods: [{ period, count, diff }] }`, oldest period first. " +
              "At most 500 periods: past that the OLDEST are dropped and `truncated` is true, so the " +
              "newest data is always present.",
          },
        },
      },
    },
    "/api/marketplace-orderbook": {
      get: {
        summary: "Marketplace order books, plus the catalogue-wide top of book and the flips list.",
        parameters: [
          {
            name: "book", in: "query", required: false, schema: { type: "string", enum: ["1"] },
            description:
              "`1`: the top of the book for the whole catalogue from the game's marketplaceActivity " +
              "feed, `{ at, day, flowerPrice, items: { <name>: { c, id, f, b, lc, oc, ls } } }` " +
              "(collection, id, floor, best offer, listing/offer counts, latest sale). Cached 5 " +
              "minutes; when the game does not answer, the last copy (or the collector's hourly one) with `stale: true`.",
          },
          {
            name: "feed", in: "query", required: false, schema: { type: "string", enum: ["prices", "nfts", "exchange"] },
            description:
              "The same feed shaped for the valuations. `prices`: `{ at, prices: { <resource>: FLOWER } }`; " +
              "`nfts`: `{ at, collectibles, wearables }` rows with id, name, floor, lastSalePrice, boost_text; " +
              "`exchange`: `{ at, sfl: { usd }, gems, coins }`.",
          },
          {
            name: "flips", in: "query", required: false, schema: { type: "string", enum: ["1"] },
            description: "`1`: offer/listing spreads worth flipping after the 10 % fee (see the 200 response).",
          },
          { name: "sort", in: "query", required: false, schema: { type: "string", enum: ["score", "margin", "spread", "liquidity", "pressure", "net", "floor"] }, description: "flips=1 only: sort key." },
          { name: "minprice", in: "query", required: false, schema: { type: "number" }, description: "flips=1 only: minimum item price." },
          { name: "q", in: "query", required: false, schema: { type: "string" }, description: "flips=1 only: name filter." },
        ],
        responses: {
          200: {
            description:
              "Depends on the mode. flips=1: `{ sort, maxAgeHours, count, items }` — only books the " +
              "collector confirmed within `maxAgeHours` hours are listed, so an emptied book no " +
              "longer shows a spread nobody can trade.",
          },
        },
      },
    },
  },
};
