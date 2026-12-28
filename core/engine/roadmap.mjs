// Roadmap valuation engine + calcBoostValue — extracted VERBATIM from flowers.html
// (ranges marked) so section=power can ship per-boost solo/synergy/ROI values. The
// page's copy STAYS inline: the skill-rank ladder and the roadmap page call it with
// synthetic/rank-scaled boost items that cannot be precomputed server-side.
//
// Deviations (each marked at its site), same policy as power-helpers.mjs:
//   1. Module-level `powerState` + _setPowerContext() replace the page global. The
//      context object also carries `roadmapSettingsRaw` (the page's localStorage
//      sfl_roadmap_settings, passed by the client via the `roadmap` query param).
//   2. getRoadmapSettings normalizes powerState.roadmapSettingsRaw instead of reading
//      localStorage — the normalization body is byte-identical.
//   3. roadmapState (measured-efficiency history) arrives from the caller via _setRoadmapState.
//      It is module-level, so api/compute scopes it to ONE request (reset after every request,
//      set before the first pass that reads it) — otherwise a warm instance hands the previous
//      request's efficiency, possibly another farm's, to the next one.
//   4. activeShrineEffects/miningToolsPerDay get powerState.farm passed explicitly
//      (they read the global on the page).
import {
  RES_FARMKEY, gameResYield, gameResBoostedBase, applyBoosts, miningToolsPerDay, calcToolCostPerDay,
  getCycleSec, getCapacityCount, getDefaultProduct, isAnimalCat, POWER_CATEGORIES,
  getCount, findCollectible, isWearableEquipped,
  getEffectsForCategory, TOOL_TO_CAT, SKILL_POINTS_PER_TIER, getBaseYield, CROP_TIERS,
} from "./power-helpers.mjs";
import {
  unitToSfl, calcSeedCostPerDay, calcAnimalFeedCost, calcSicknessCost,
  calcLavaPitCostPerDay, LAVA_PIT_REQUIREMENTS, getAnimalCatSfl, getPriceProduct, activeShrineEffects,
} from "./power-costs.mjs";
import {
  CROP_GROW_DATA, FRUIT_GROW_DATA, GREENHOUSE_GROW_DATA, FRUIT_HARVEST_COUNT,
} from "./power-boosts.mjs";
import { TOOL_COSTS } from "../data/economy.mjs";
import { planByWealth } from "./wealth-plan.mjs";
import { SALT_RAKE_COST } from "../data/cooking.mjs";
import { fishXpBoost } from "./cooking.mjs";
import { computeSaltYieldPerRake, computeSaltRakeCoinMult } from "./cooking-cost.mjs";
import {
  farmHasCropMachine, cropMachineCrops, cropMachineMix, cropMachineItemGain,
  CROP_MACHINE_NFTS, CROP_MACHINE_SPEED_ITEMS,
} from "./crop-machine.mjs";
import { decodeBud, budSetSfl, budBoostText } from "./buds.mjs";
import { CHAPTER_RESOURCE_PRICES } from "../data/chapter-items.mjs";
import { SIDE_MODELS, sideValue, sideRankDelta, sideState, pigSlot, farmPigs, caveDay, caveBatch, farmBins, sideCavePigsNow, slopFeedPrices } from "./side-values.mjs";

// Deviation 1: the page global, module-scoped. Set before any calc.
let powerState = null;
let roadmapState = null; // deviation 3: per-request, set/reset by the caller
/*
 * Per-context memo. What a farm OWNS (boost items with has && !isDisabled) and which shrines are
 * running do not change while one request is computed: the planners toggle `has` on CLONES
 * (roadmapBuildClones), never on powerState.boostItems, and shrine expiry is read at request time.
 * Rebuilding both for every probe was ~40 % of the roadmap's CPU (the order search asks for them
 * tens of thousands of times). Reset whenever a new context is published.
 */
let _ctxMemo = { owned: new Map(), shrine: new Map() };
export function _setPowerContext(ps) { powerState = ps; _ctxMemo = { owned: new Map(), shrine: new Map() }; }
function _shrineEffectsFor(cat) {
  let v = _ctxMemo.shrine.get(cat);
  if (!v) { v = activeShrineEffects(powerState.farm, cat); _ctxMemo.shrine.set(cat, v); }
  return v;
}
export function _getPowerContext() { return powerState; }
function _setRoadmapState(rs) { roadmapState = rs; } // deviation 3: eff arrives from the caller


    // ── flowers.html 4114-4121: BETTY_RESTOCK_AMOUNT ──
    const BETTY_RESTOCK_AMOUNT = {
      "Sunflower": 800, "Potato": 400, "Rhubarb": 400, "Zucchini": 400,
      "Pumpkin": 300, "Carrot": 200, "Cabbage": 180, "Yam": 180, "Soybean": 180,
      "Broccoli": 180, "Beetroot": 160, "Pepper": 160, "Cauliflower": 160,
      "Parsnip": 120, "Eggplant": 100, "Corn": 100, "Onion": 100,
      "Turnip": 80, "Radish": 80, "Wheat": 80,
      "Kale": 60, "Artichoke": 60, "Barley": 60,
    };

    // ── flowers.html 4122-4130: farmHasWarehouse + cmGetSeedRestockCount ──
    function farmHasWarehouse(farm) {
      return (((farm.buildings || {})["Warehouse"]) || []).length > 0;
    }
    // Effective restock amount per Betty visit: base × 1.2 if Warehouse present.
    function cmGetSeedRestockCount(farm, cropName) {
      const base = BETTY_RESTOCK_AMOUNT[cropName];
      if (!base) return 0;
      return farmHasWarehouse(farm) ? Math.ceil(base * 1.2) : base;
    }

    // ── flowers.html 15850-15862: SEASON_CROPS + roadmapInSeason ──
    const SEASON_CROPS = {
      spring: ["Sunflower","Rhubarb","Carrot","Cabbage","Soybean","Corn","Wheat","Kale","Barley","Tomato","Blueberry","Orange","Rice","Olive","Grape"],
      summer: ["Sunflower","Potato","Zucchini","Pepper","Beetroot","Cauliflower","Eggplant","Radish","Wheat","Lemon","Orange","Banana","Rice","Olive","Grape"],
      autumn: ["Potato","Pumpkin","Carrot","Yam","Broccoli","Soybean","Wheat","Barley","Artichoke","Tomato","Apple","Banana","Rice","Olive","Grape"],
      winter: ["Potato","Cabbage","Beetroot","Cauliflower","Parsnip","Onion","Turnip","Wheat","Kale","Lemon","Blueberry","Apple","Rice","Olive","Grape"],
    };
    function roadmapInSeason(product) {
      const s = ((powerState.farm && powerState.farm.season && powerState.farm.season.season) || "").toLowerCase();
      const list = SEASON_CROPS[s];
      if (!list) return true;
      return list.includes(product);
    }


    // ── flowers.html 15784-15791: gameResUnitsPerDay ──
    function gameResUnitsPerDay(cat, farm, capacity, effects) {
      if (!RES_FARMKEY[cat]) return 0;
      const eff = effects || roadmapOwnedEffects(cat);
      const ab = applyBoosts(cat, getDefaultProduct(cat), capacity, eff, farm); // deviation 4
      return gameResYield(farm, cat, eff) * (ab.cyclesPerDay || 0);
    }
    // Average resource per single node-harvest (per tool used) — for the mining-strategy tool cost.

    // ── flowers.html 15863-15887: getRoadmapSettings ──
    // Deviation 2 (see header): raw object passed in; normalization body unchanged.
    function getRoadmapSettings(raw) {
      let s = raw && typeof raw === "object" ? raw : {};
      return {
        effMode: s.effMode === "theoretical" ? "theoretical" : "real",
        globalActivity: (typeof s.globalActivity === "number") ? s.globalActivity : null,
        startIncome: (typeof s.startIncome === "number" && s.startIncome >= 0) ? s.startIncome : null,
        incCollectibles: s.incCollectibles !== false,
        incWearables: s.incWearables !== false,
        incSkills: s.incSkills !== false,
        excludeCats: Array.isArray(s.excludeCats) ? s.excludeCats.filter(x => typeof x === "string") : [],
        miningCostMode: s.miningCostMode === "production" ? "production" : "market",
        marketFee: (typeof s.marketFee === "number" && s.marketFee >= 0) ? s.marketFee : 10,
        skillPts: (typeof s.skillPts === "number" && s.skillPts >= 0) ? s.skillPts : null,
        showCosmetic: !!s.showCosmetic,
        maxPrice: (typeof s.maxPrice === "number" && s.maxPrice >= 0) ? s.maxPrice : 0,
        coinsFree: (s.coinsFree === true || s.coinsFree === false) ? s.coinsFree : undefined,
        restocksPerDay: (typeof s.restocksPerDay === "number" && s.restocksPerDay > 0) ? s.restocksPerDay : 2,
        horizonYears: (typeof s.horizonYears === "number" && s.horizonYears > 0) ? s.horizonYears : 5,
        // FLOWER/day the repay plan takes to BTC; null = auto (the page fills it from the plan).
        withdrawPerDay: (typeof s.withdrawPerDay === "number" && s.withdrawPerDay >= 0) ? s.withdrawPerDay : null,
        // NFT value change per year for resale at the horizon; null = measured per price bucket.
        nftDriftPerYear: (typeof s.nftDriftPerYear === "number" && s.nftDriftPerYear >= 0) ? s.nftDriftPerYear : null,
        optimizeOrder: s.optimizeOrder !== false,
        effOverrides: (s.effOverrides && typeof s.effOverrides === "object") ? s.effOverrides : {},
        ticketValueSfl: (typeof s.ticketValueSfl === "number" && s.ticketValueSfl >= 0) ? s.ticketValueSfl : 0,
        resourceUseValue: {}, // removed — resources are always p2p
      };
    }

    // Ceiling for the efficiency slider and for a manual effOverrides entry. Above 1 on purpose:
    // the measured ratio is harvests against a one-cycle-per-login model, so a category worked
    // several times a day legitimately measures well over 100%.
    const ROADMAP_EFF_MAX = 2;

    // ── flowers.html 15893-15911: roadmapPrices + roadmapEffFactor ──
    function roadmapPrices(settings) {
      // Resources are ALWAYS valued at p2p (marketplace). No per-resource overrides.
      return powerState.p2pPrices || {};
    }

    function roadmapEffFactor(cat, settings) {
      /*
       * The manual slider used to be capped at 1.00 while the MEASURED path below returns
       * eb[cat].ratio uncapped — and that ratio routinely exceeds 1, because "efficiency" here
       * is harvests against a one-cycle-per-login model, not a percentage of something. A farm
       * mining crimstone at a measured 141% therefore read 141% while on auto and silently
       * dropped to 100% the moment the slider was touched, understating that category's income
       * AND every boost valued against it by the same 29%, with the row still printing
       * "measured 141%" next to the truncated number. Same ceiling as the slider now.
       */
      const ov = settings.effOverrides && settings.effOverrides[cat];
      if (typeof ov === "number" && isFinite(ov)) return Math.max(0, Math.min(ROADMAP_EFF_MAX, ov)); // manual slider
      if (settings.effMode === "theoretical") return 1;
      if (cat === "obsidian") return 1; // obsidian net already capped at 1 sale/week
      if (isAnimalCat(cat)) return 1; // animals are 24h-cycle stockpilers — caught each daily login (~full); _h.* units don't match here
      if (!roadmapState || !roadmapState.effByCat) return 1; // no measured history loaded (e.g. Power page) → theoretical
      const eb = roadmapState.effByCat;
      // Categories with their own harvest signal use the measured throughput ratio.
      if (eb[cat] && eb[cat].measured) return eb[cat].ratio;
      // bees / fishing have no per-category signal → use overall average activity
      return roadmapState.meanRatio || 1;
    }


    // ── flowers.html 15960-16020: roadmapCoinsFree + roadmapPerPlot + roadmapCatMix ──
    function roadmapCoinsFree(settings) {
      if (settings && settings.coinsFree === true) return true;
      if (settings && settings.coinsFree === false) return false;
      return (parseFloat(powerState.farm && powerState.farm.coins) || 0) > 10000;
    }

    // NET FLOWER/day for a category given an effect set: gross production − running costs
    // (feed, sickness, seed, tools, lava). Mirrors the ROI/Power full-cost model — so a
    // loss-making activity (e.g. low-level animals where feed ≥ produce) nets ≤ 0.
    // Per-plot economics of growing product p (one crop/fruit/greenhouse item) under an effect set.
    // Returns per-plot gross & cost (all-plots figure ÷ plots) plus its seed-restock plot cap.
    function roadmapPerPlot(cat, p, effects, settings) {
      const { capacity, exchangeRates, stockMods } = powerState;
      const p2pPrices = roadmapPrices(settings);
      const plots = getCapacityCount(cat, capacity);
      if (!(plots > 0)) return null;
      const er = roadmapCoinsFree(settings) ? Object.assign({}, exchangeRates, { coinsPerSFL: Infinity }) : exchangeRates;
      let ab; try { ab = applyBoosts(cat, p, capacity, effects); } catch { return null; }
      if (!ab || !(ab.unitsPerDay > 0)) return null;
      let grossAll = unitToSfl(ab.unitsPerDay, getPriceProduct(cat, p), p2pPrices) || 0;
      // Fruit-stump boosts (No Axe No Worries / Fruity Woody): wood gained + axe saved each time a
      // tree has given its last harvest — at the boosted pace and harvests per seed.
      if (cat === "fruits") {
        const stumps = plots * (ab.cyclesPerDay || 0) / ((FRUIT_HARVEST_COUNT[p] || 4) + (ab.extraHarvest || 0));
        for (const e of (effects || [])) {
          if (e.type === "fruit_stump_wood") grossAll += stumps * (e.value || 0) * (p2pPrices["Wood"] || 0);
          // Foreman Beaver already chops stumps without an axe (fruitTreeRemoved.ts).
          else if (e.type === "fruit_free_chop" && er.coinsPerSFL > 0 && !(stockMods && stockMods.hasForeman)) grossAll += stumps * TOOL_COSTS["Axe"].coins / er.coinsPerSFL;
        }
      }
      let costAll = 0;
      try { costAll = (calcSeedCostPerDay(cat, p, capacity, er, stockMods, effects, p2pPrices).costPerDay) || 0; } catch {}
      const cyclesPerDay = ab.cyclesPerDay || 0;
      // Seed-restock cap → plots that product p can keep continuously planted from daily Betty restocks.
      let maxPlots = plots;
      const capSeeds = (settings.restocksPerDay || 2) * (cmGetSeedRestockCount(powerState.farm, p) || 0);
      if (capSeeds > 0 && cyclesPerDay > 0) maxPlots = Math.min(plots, capSeeds / cyclesPerDay);
      return { gpp: grossAll / plots, cpp: costAll / plots, plots, maxPlots, cyclesPerDay };
    }

    // Category net for crops/fruits/greenhouse = the OPTIMAL mix over ALL in-season products, filling
    // the farm's plots by descending net-per-plot under each product's 2-restock/day seed cap (so you
    // typically grow a few crops before a restock, exactly as the game forces). A boost that lifts a
    // crop into the profitable mix is captured as a real improvement here. Returns { gross, cost }.
    /*
     * Which products fill the plots, and what that grosses and costs.
     *
     * Two bases. The default is unchanged: only what is in season RIGHT NOW competes, which is
     * the honest answer to "what am I earning this week".
     *
     * `seasonBasis: "annual"` — set by calcBoostValue, the PERMANENT-value path — answers a
     * different question, because a boost is bought once and kept. The in-season gate was wrong
     * there in both directions: a boost tied to Banana (summer + autumn) scored 100% for half a
     * year and 0% for the other half, and the 13 single-season products scored 100% for a
     * quarter of it. Up to a 4x overstatement on the exact number a buy decision is made from.
     *
     * It is annualised by running the selection ONCE PER SEASON and averaging the four results.
     * Not by weighting each product by its share of the year and selecting once — that was the
     * first attempt and it was worse than the bug: a weighted Corn never beats year-round Wheat
     * for a plot, so every Corn-specific boost collapsed to exactly 0 instead of a quarter of
     * its value. In Corn's own season Corn does win, and that value is real.
     *
     * Cost of doing it properly is near zero: roadmapPerPlot does not depend on the season, so
     * it still runs once per product. Only the fill — a sort and a loop — repeats four times.
     */
    function roadmapCatMix(cat, effects, settings) {
      const plots = getCapacityCount(cat, powerState.capacity);
      if (!(plots > 0)) return { gross: 0, cost: 0 };
      const table = cat === "crops" ? CROP_GROW_DATA : (cat === "fruits" ? FRUIT_GROW_DATA : GREENHOUSE_GROW_DATA);
      const rows = [];
      const _exM = (settings.excludeCats || []);
      for (const p of Object.keys(table)) {
        if (_exM.indexOf(p) >= 0) continue;
        const pp = roadmapPerPlot(cat, p, effects, settings); if (!pp) continue;
        rows.push({ p, netPerPlot: pp.gpp - pp.cpp, grossPerPlot: pp.gpp, costPerPlot: pp.cpp, maxPlots: pp.maxPlots });
      }
      // Fill the plots with the best available, richest first. `allow` decides what is available.
      const fill = (allow) => {
        const rs = (allow ? rows.filter((r) => allow(r.p)) : rows).slice().sort((a, b) => b.netPerPlot - a.netPerPlot);
        let rem = plots, gross = 0, cost = 0;
        for (const r of rs) {
          if (rem <= 1e-9 || !(r.netPerPlot > 0)) break;
          const take = Math.min(rem, r.maxPlots); if (take <= 0) continue;
          gross += r.grossPerPlot * take; cost += r.costPerPlot * take; rem -= take;
        }
        return { gross, cost };
      };
      const seasonal = (cat === "crops" || cat === "fruits");
      if (!seasonal) return fill(null);
      if (settings.seasonBasis !== "annual") return fill((p) => roadmapInSeason(p));
      const names = Object.keys(SEASON_CROPS);
      let g = 0, c = 0;
      for (const sName of names) {
        const list = SEASON_CROPS[sName] || [];
        // A product in no season table at all is year-round (greenhouse items reaching here).
        const inAny = (p) => names.some((x) => (SEASON_CROPS[x] || []).indexOf(p) >= 0);
        const r = fill((p) => (list.indexOf(p) >= 0) || !inAny(p));
        g += r.gross; c += r.cost;
      }
      return { gross: g / names.length, cost: c / names.length };
    }

    // Tools are NEVER free: a pickaxe eats real Wood/Iron you could have sold, so mining a resource costs
    // the sell-value of its tool's inputs. Each mining category's net = gross \u2212 full tool cost (materials
    // priced at sell value + coins). If that net is negative the ore is worth LESS than the inputs its pickaxe
    // eats \u2192 you should sell the inputs raw, not mine it (flagged in Mining Strategy). One helper so the
    // income hero and what-to-mine agree.

    // ── flowers.html 16021-16144: ROADMAP_MINING_CATS + mining consts + roadmapMiningChain ──
    const ROADMAP_MINING_CATS = ["trees", "stone", "iron", "gold", "crimstone", "oil"];
    function roadmapMiningNetCost(cat, settings) {
      const { capacity, exchangeRates, stockMods } = powerState;
      const p2p = roadmapPrices(settings);
      const er = roadmapCoinsFree(settings) ? Object.assign({}, exchangeRates, { coinsPerSFL: Infinity }) : exchangeRates;
      try { return (calcToolCostPerDay(cat, capacity, er, p2p, stockMods, false, powerState.farm, roadmapOwnedEffects(cat)).costPerDay) || 0; } catch { return 0; }
    }
    // ── Mining CHAIN model (recursive sell-vs-use) ──────────────────────────────────────────────────
    // Tools are never free: a pickaxe eats real lower resources. Each resource gets a true value
    //   V[R] = max( sell at p2p , use it to feed the next tier ),  solved as a fixed point up the chain.
    // A tier is mined when mining it (inputs valued at V) beats selling those inputs; even a sell-negative
    // tier (Stone) gets mined if a boosted tier above (Iron) makes its USE value exceed its sell price.
    // Income = each resource's sellable surplus (produced - eaten by your mined tools) x p2p; inputs are
    // netted out of their PRODUCER, never double-charged to the consumer. effOverride[cat] swaps a cat's
    // effects (used by the marginal toggle); default = owned.
    const MINE_CHAIN = ["trees", "stone", "iron", "gold", "crimstone", "oil"];
    const MINE_RES = { trees: "Wood", stone: "Stone", iron: "Iron", gold: "Gold", crimstone: "Crimstone", oil: "Oil" };
    const MINE_TOOL = {
      stone:     { chain: { trees: 3 },           mat: {},            coins: 20 },
      iron:      { chain: { trees: 3, stone: 5 },  mat: {},            coins: 20 },
      gold:      { chain: { trees: 3, iron: 5 },   mat: {},            coins: 80 },
      crimstone: { chain: { trees: 3, gold: 3 },   mat: {},            coins: 100 },
      oil:       { chain: { trees: 20, iron: 9 },  mat: { Leather: 10 }, coins: 100 },
    };
    function roadmapMiningChain(settings, effOverride) {
      const farm = powerState.farm, cap = powerState.capacity;
      const p2p = roadmapPrices(settings), sm = powerState.stockMods;
      const cf = roadmapCoinsFree(settings);
      const er = cf ? Object.assign({}, powerState.exchangeRates, { coinsPerSFL: Infinity }) : powerState.exchangeRates;
      const eff = (c) => (effOverride && effOverride[c]) || roadmapOwnedEffects(c);
      const P = {}, tools = {}, price = {}, free = {};
      for (const c of MINE_CHAIN) {
        const e = eff(c);
        P[c] = RES_FARMKEY[c] ? gameResUnitsPerDay(c, farm, cap, e) : (applyBoosts(c, MINE_RES[c], cap, e).unitsPerDay || 0);
        // Tools follow the SAME effect set as the output: a speed boost that makes a node give
        // more per day also makes it eat more tools per day. Counting tools at the owned speed
        // while the override sped the output up made the extra output free (Dev Wrench 11.26/day).
        tools[c] = miningToolsPerDay(c, cap, farm, e); // deviation 4
        // Sell value follows unitToSfl: Oil (like Obsidian) cannot be traded, so mining it is not
        // income — its value is already inside the greenhouse / machine output it feeds.
        price[c] = unitToSfl(1, MINE_RES[c], p2p);
        try { free[c] = !!calcToolCostPerDay(c, cap, er, p2p, sm, false, farm, e).freeTool || (e || []).some(x => x.type === "free_tool"); } catch { free[c] = (e || []).some(x => x.type === "free_tool"); }
      }
      // own (non-chain) tool cost per day: leather/wool + coins
      const ownCost = (c) => {
        if (!MINE_TOOL[c] || free[c]) return 0;
        let mats = MINE_TOOL[c].mat || {};
        if (c === "oil" && sm.oilRigActive) { mats = { Wool: 20 }; }
        let m = 0; for (const k in mats) m += (p2p[k] || 0) * mats[k];
        const coin = cf ? 0 : (er.coinsPerSFL > 0 ? (MINE_TOOL[c].coins || 0) / er.coinsPerSFL : 0);
        return (m + coin) * (tools[c] || 0);
      };
      // EMBEDDED-WOOD valuation. Wood is the base you produce; every ore is made FROM wood through its whole
      // pickaxe chain. To mine an ore you must mine its intermediates yourself, so its true cost is the TOTAL
      // wood baked in. embWood[c] = wood consumed per unit of c (recursive). Mine & sell c only if price > that.
      const woodPrice = price.trees || 0;
      const yieldOf = {}; for (const c of MINE_CHAIN) yieldOf[c] = (tools[c] > 0) ? P[c] / tools[c] : 0;
      const embWood = { trees: 1 };
      for (const c of ["stone", "iron", "gold", "crimstone", "oil"]) {
        const T = MINE_TOOL[c];
        if (!T || free[c] || !(yieldOf[c] > 0)) { embWood[c] = 0; continue; }
        let w = 0; for (const i in T.chain) w += T.chain[i] * (embWood[i] != null ? embWood[i] : (woodPrice > 0 ? (price[i] / woodPrice) : 0));
        embWood[c] = w / yieldOf[c];
      }
      // per-unit net vs selling the embedded wood; per-day profit; mine if positive
      const mined = {}, dailyProfit = {}, netPerUnit = {}, soloNet = {};
      let treeToolCost = 0; try { const _tt = calcToolCostPerDay("trees", cap, er, p2p, sm, false, farm, eff("trees")); treeToolCost = _tt.freeTool ? 0 : (_tt.costPerDay || 0); } catch {}
      for (const c of MINE_CHAIN) {
        // SOLO net: mine c & sell it, buying its DIRECT recipe inputs at p2p (vs the chain's self-mined all-in wood).
        let _inSolo = 0; const _Ts = MINE_TOOL[c]; if (_Ts && !free[c]) for (const i in _Ts.chain) _inSolo += _Ts.chain[i] * price[i] * (tools[c] || 0);
        soloNet[c] = P[c] * price[c] - _inSolo - (c === "trees" ? treeToolCost : ownCost(c));
        if (c === "trees") { netPerUnit[c] = woodPrice; dailyProfit[c] = P[c] * woodPrice - treeToolCost; mined[c] = dailyProfit[c] > 1e-9; continue; }
        const costPerUnit = embWood[c] * woodPrice;          // wood baked in, per unit
        netPerUnit[c] = price[c] - costPerUnit;
        dailyProfit[c] = P[c] * netPerUnit[c] - ownCost(c);   // own = leather/wool + coins per day (≈0 for coins-free)
        mined[c] = dailyProfit[c] > 1e-9;
      }
      // return-on-wood per ore (how much converting Wood this far multiplies it) + the chain PEAK (best stop).
      const rowReturn = { trees: 1 };
      const chainOrder = ["stone", "iron", "gold", "crimstone"];
      for (const c of chainOrder) rowReturn[c] = (embWood[c] > 0 && woodPrice > 0 && P[c] > 0) ? price[c] / (embWood[c] * woodPrice) : 0;
      let peak = null, peakR = 1 + 1e-9;   // 1.0 = just selling Wood
      for (const c of chainOrder) if (P[c] > 0 && rowReturn[c] > peakR) { peakR = rowReturn[c]; peak = c; }
      const peakIdx = peak ? chainOrder.indexOf(peak) : -1;
      const verdict = { trees: "sell" };
      for (let i = 0; i < chainOrder.length; i++) {
        const c = chainOrder[i];
        if (!(P[c] > 0) || peak == null) verdict[c] = "skip";
        else if (i < peakIdx) verdict[c] = "step";   // necessary intermediate (loses on its own)
        else if (i === peakIdx) verdict[c] = "sell";  // best stopping point — sell here
        else verdict[c] = "skip";                      // one step too far
      }
      // ── MARKET (opportunity-cost) net: output & the tool's DIRECT inputs valued at marketplace sell, after
      //    fee. Free tool => no inputs charged (pure profit). Independent of how the inputs were produced.
      const _mode = settings.miningCostMode === "production" ? "production" : "market";
      const _fee = _mode === "market" ? Math.max(0, Math.min(0.6, (settings.marketFee != null ? +settings.marketFee : 10) / 100)) : 0;
      const marketNet = {};
      for (const c of MINE_CHAIN) {
        const _T = MINE_TOOL[c];
        let resCost = 0;
        if (_T && !free[c]) {
          for (const i in _T.chain) resCost += _T.chain[i] * price[i];
          const mats = (c === "oil" && sm.oilRigActive) ? { Wool: 20 } : (_T.mat || {});
          for (const m in mats) resCost += (p2p[m] || 0) * mats[m];
          resCost *= (tools[c] || 0);
        }
        let coin = 0;
        if (c === "trees") coin = treeToolCost;
        else if (_T && !free[c] && !cf && er.coinsPerSFL > 0) coin = ((_T.coins || 0) / er.coinsPerSFL) * (tools[c] || 0);
        marketNet[c] = (P[c] * price[c] - resCost) * (1 - _fee) - coin;
      }
      const byCat = {}; let total = 0;
      for (const c of MINE_CHAIN) {
        let v, net, dp, isP, feedsC;
        if (_mode === "market") {
          dp = marketNet[c]; v = dp > 1e-9 ? "sell" : "skip"; net = dp > 1e-9 ? dp : 0; isP = false; feedsC = null;
        } else {
          v = verdict[c] || "skip"; dp = dailyProfit[c] || 0; net = (v === "sell") ? dailyProfit[c] : 0; isP = (c === peak); feedsC = (v === "step" && peak) ? peak : null;
        }
        byCat[c] = { gross: P[c] * price[c], net, V: price[c], price: price[c], verdict: v,
          feeds: feedsC, mined: v !== "skip", produced: P[c],
          dailyProfit: dp, marketNet: marketNet[c] || 0, prodNet: dailyProfit[c] || 0, soloNet: soloNet[c] || 0,
          embWood: embWood[c] || 0, netPerUnit: netPerUnit[c] || 0,
          woodCostPerUnit: (embWood[c] || 0) * woodPrice, rowReturn: rowReturn[c] || 0, isPeak: isP,
          sellable: (v === "sell") ? P[c] : 0, consumed: 0, inputLimited: false };
        if (v === "sell") total += net;
      }
      return { byCat, total, peak: _mode === "production" ? peak : null, mode: _mode, fee: _fee };
    }

    // ── flowers.html 16175-16229: roadmapCatBreakdown + roadmapCatNet ──
    function roadmapCatBreakdown(cat, effects, settings) {
      const { capacity, savedProducts, exchangeRates, stockMods, season } = powerState;
      const p2pPrices = roadmapPrices(settings);
      const skills = (powerState.farm && powerState.farm.bumpkin && powerState.farm.bumpkin.skills) || {};
      const product = savedProducts[cat] || getDefaultProduct(cat);
      const er = roadmapCoinsFree(settings) ? Object.assign({}, exchangeRates, { coinsPerSFL: Infinity }) : exchangeRates;
      // Obsidian: (1 obsidian − 1 ignition's fuel) / 7 days. The obsidian itself is priced by
      // unitToSfl, i.e. 0 — the game does not let it be traded (tradeLimits.ts), so it is not
      // income; what it is worth shows up in the nodes it buys. The fuel is a real cost.
      if (cat === "obsidian") {
        if (getCapacityCount("obsidian", capacity) <= 0) return { gross: 0, cost: 0, net: 0 };
        const price = unitToSfl(1, "Obsidian", p2pPrices);
        let lavaMult = 1;
        for (const e of (effects || [])) if (e.type === "lava_cost_reduction" && e.cat === "obsidian") lavaMult *= (1 - (e.value || 0));
        let ign = 0;
        try { ign = (calcLavaPitCostPerDay(capacity, p2pPrices, season, lavaMult).costPerIgnition) || 0; } catch {}
        return { gross: price / 7, cost: ign / 7, net: (price - ign) / 7 };
      }
      let gross = 0, cost = 0;
      try {
        if (isAnimalCat(cat)) {
          gross = (getAnimalCatSfl(cat, capacity, effects, p2pPrices).totalSfl) || 0;
          cost += (calcAnimalFeedCost(cat, capacity, p2pPrices, effects, stockMods).costPerDay) || 0;
          // `effects` reaches the sickness calc too — an unowned Sleepy Chicken / Medic Apron only
          // exists in a what-if probe as its effect, and matching owned item names scored them 0.
          cost += (calcSicknessCost(cat, capacity, p2pPrices, powerState.boostItems, skills, effects || [], settings.seasonBasis === "annual" ? "annual" : season).costPerDay) || 0;
        } else if (cat === "crops" || cat === "fruits" || cat === "greenhouse") {
          const mix = roadmapCatMix(cat, effects, settings);
          gross = mix.gross; cost += mix.cost;
        } else if (ROADMAP_MINING_CATS.indexOf(cat) >= 0) {
          // Mining chain (sell-vs-use). effOverride routes a boost toggle through for marginals.
          const r = roadmapMiningChain(settings, { [cat]: effects }).byCat[cat] || { gross: 0, net: 0 };
          gross = r.gross; cost = r.gross - r.net;
        } else {
          gross = unitToSfl(applyBoosts(cat, product, capacity, effects).unitsPerDay, getPriceProduct(cat, product), p2pPrices) || 0;
          if (cat === "flowers") {
            cost += (calcSeedCostPerDay(cat, product, capacity, er, stockMods, effects, p2pPrices).costPerDay) || 0;
          }
        }
      } catch {}
      return { gross, cost, net: gross - cost };
    }
    const PLOT_CATS = { crops: 1, fruits: 1, greenhouse: 1 };
    /*
     * The product a boost is valued on: the one chosen in POWER, else for crops / fruits /
     * greenhouse none at all — the best-paying mix (calcBoostValue). The old fallback to a fixed
     * default (Kale, Blueberry, Grape) read every boost for another crop as 0.
     */
    function valuedProduct(cat, savedProducts) {
      return (savedProducts || {})[cat] || (PLOT_CATS[cat] ? null : getDefaultProduct(cat));
    }
    function roadmapCatNet(cat, effects, settings) { return roadmapCatBreakdown(cat, effects, settings).net; }

    /*
     * Net for ONE named product, not the optimal mix.
     *
     * roadmapCatNet fills the plots with whatever crop pays best, so a boost that only touches
     * one crop still shows its whole value there — which is why Sickle read +3/day no matter
     * which crop was selected, even though it only lifts Wheat. When the caller has a product in
     * mind (the Power page's selector), value the boost against THAT product: applyBoosts inside
     * roadmapPerPlot drops any product-specific effect that does not match, so a Wheat boost on a
     * Kale selection nets exactly zero, which is the honest answer.
     */
    function roadmapProductNetEff(cat, product, effects, settings) {
      const plots = getCapacityCount(cat, powerState.capacity);
      if (!(plots > 0)) return 0;
      const pp = roadmapPerPlot(cat, product, effects, settings);
      if (!pp) return 0;
      const take = Math.min(plots, pp.maxPlots > 0 ? pp.maxPlots : plots);
      /*
       * On the annual basis (calcBoostValue: bought once, kept all year) a seasonal product only
       * earns in the seasons it can be planted — the same per-season averaging roadmapCatMix
       * does for the mix. Without it Giant Kale read 2.80/day for a crop that grows two seasons
       * in four. A product in no season table (greenhouse) is year-round.
       */
      let seasonShare = 1;
      if (settings.seasonBasis === "annual" && (cat === "crops" || cat === "fruits")) {
        const names = Object.keys(SEASON_CROPS);
        const n = names.filter((s) => (SEASON_CROPS[s] || []).indexOf(product) >= 0).length;
        if (n > 0) seasonShare = n / names.length;
      }
      return (pp.gpp - pp.cpp) * take * seasonShare;
    }


    // ── flowers.html (roadmapOwnedEffects; deviation 4: farm passed to shrines) ──
    function roadmapOwnedEffects(cat) {
      // Same filter as the Power summary: an item the game switches off (Woody/Apprentice Beaver
      // under an active Foreman) contributes nothing — has-only here doubled tree income.
      let v = _ctxMemo.owned.get(cat);
      if (!v) {
        v = powerState.boostItems.filter(b => b.has && !b.isDisabled).flatMap(b => b.effects.filter(e => e.cat === cat)).concat(_shrineEffectsFor(cat));
        _ctxMemo.owned.set(cat, v);
      }
      return v.slice();   // callers may extend their copy; the memo stays intact
    }


    // ── flowers.html 15360-15419: calcBoostValue ──
    function calcBoostValue(boostItem, catId, product, capacity, p2pPrices, allCatBoosts, isOwned, effMode) {
      const catEffects = getEffectsForCategory(boostItem, catId);
      // Capacity boosters: the stalls they add (capacityStallGain). The better of that and the
      // item's effects on the herd as it is — nobody has to fill stalls that lose money.
      const _sCap = Object.assign({}, getRoadmapSettings(powerState.roadmapSettingsRaw), effMode === "measured" ? { seasonBasis: "annual" } : { effMode: "theoretical", effOverrides: {}, seasonBasis: "annual" });
      const stallGain = (isOwned || boostItem.isDisabled) ? null : capacityStallGain(boostItem, catId, catEffects,
        (c) => (c === catId ? allCatBoosts : (powerState.boostItems || [])).filter(b => b.has && !b.isDisabled && b.name !== boostItem.name).flatMap(b => getEffectsForCategory(b, c)).concat(_shrineEffectsFor(c)), _sCap);
      if (catEffects.length === 0) {
        if (stallGain > 0) return { solo: stallGain, synergy: stallGain, roi: boostItem.floor > 0 ? boostItem.floor / stallGain : Infinity, capacityStalls: true };
        return { solo: 0, synergy: 0, roi: Infinity };
      }

      // If this boost is disabled by a stronger owned item, it contributes nothing
      if (boostItem.isDisabled) {
        return { solo: 0, synergy: 0, roi: Infinity, disabled: true, disabledByName: boostItem.disabledByName };
      }

      /*
       * SIDE categories (salt, …): the side model's marginal on this farm (core/engine/side-values.mjs),
       * at these prices and the roadmap's coin rule. A skill counts at the rank the farm has, or rank 1
       * when it is not taken; its L2/L3 come from the rank layer. Already at the measured pace, so the
       * callers do not scale it again.
       */
      if (POWER_CATEGORIES[catId] && POWER_CATEGORIES[catId].side) {
        const sm = SIDE_MODELS[boostItem.name];
        if (!sm || sm.cat !== catId) return { solo: 0, synergy: 0, roi: Infinity };
        const cur = Number((((powerState.farm || {}).bumpkin || {}).skills || {})[boostItem.name]) || 0;
        let r = null;
        try { r = sideValue(boostItem.name, roadmapSideCtx(getRoadmapSettings(powerState.roadmapSettingsRaw), p2pPrices), sm.skill ? (isOwned ? Math.max(1, cur) : 1) : null); } catch (e) { r = null; }
        const v = r && isFinite(r.perDay) ? r.perDay : 0;
        return { solo: v, synergy: v, roi: (boostItem.floor > 0 && v > 0) ? boostItem.floor / v : Infinity, side: true,
          ...(sm.power ? { conditional: "power skill — counts on using it every time the cooldown runs out" } : {}) };
      }

      // Handle cost_reduction effects (e.g., Feller's Discount, Frugal Miner)
      const costEffects = catEffects.filter(e => e.type === "cost_reduction");
      if (costEffects.length > 0) {
        // Cost reduction value = base cost - discounted cost for this category
        const { exchangeRates, stockMods } = powerState;
        if (["trees", "stone", "iron", "gold", "crimstone", "oil"].includes(catId)) {
          // If category already has free tools, cost reduction has no effect
          const hasFreeTools = allCatBoosts.some(b => b.has && !b.isDisabled &&
            getEffectsForCategory(b, catId).some(e => e.type === "free_tool"));
          if (hasFreeTools) {
            return { solo: 0, synergy: 0, roi: Infinity, redundantFreeTool: true };
          }
          const baseCost = calcToolCostPerDay(catId, capacity, exchangeRates, p2pPrices, stockMods, true, powerState.farm, roadmapOwnedEffects(catId));
          // Apply only THIS boost's discount
          const discountValue = costEffects[0].value || 0.2;
          const savings = baseCost.costPerDay * discountValue; // 20% of base coin cost portion
          // More precisely: savings = (baseCoins * discountValue / coinsPerSFL) * toolsPerDay
          const toolName = Object.keys(TOOL_TO_CAT).find(t => TOOL_TO_CAT[t] === catId);
          const tool = toolName ? TOOL_COSTS[toolName] : null;
          let solo = 0;
          // The discount only saves COINS. When the roadmap treats coins as free (a big pile,
          // or the toggle), every coin cost in the chain and the income is 0 — so is a coin
          // discount. Pricing it anyway was Frugal Miner's fictitious +0.75/day.
          const coinsFree = roadmapCoinsFree(getRoadmapSettings(powerState.roadmapSettingsRaw));
          if (!coinsFree && tool && baseCost.toolsPerDay > 0 && exchangeRates.coinsPerSFL > 0) {
            const coinSavingsPerUse = tool.coins * discountValue / exchangeRates.coinsPerSFL;
            solo = coinSavingsPerUse * baseCost.toolsPerDay;
          }
          const roi = (boostItem.floor > 0 && solo > 0) ? boostItem.floor / solo : Infinity;
          return { solo, synergy: solo, roi, isCostReduction: true, ...(coinsFree ? { coinsFree: true } : {}) };
        }
        return { solo: 0, synergy: 0, roi: Infinity };
      }

      // Non-animal categories: value via the SHARED roadmap engine (NET — with tool/seed cost + the mining
      // chain — at theoretical efficiency), so the Power page and the roadmap agree on every yield/tool boost.
      /*
       * effMode defaults to "theoretical" — deviations 1+2, so the Power page and the
       * roadmap agree on every yield/tool boost. A caller can ask for "measured" instead to
       * get what the boost is worth at this farm's OBSERVED throughput, which is what the
       * wishlist's efficiency toggle shows. Only the explicit opt-in changes behaviour;
       * every existing caller keeps the theoretical figure it had.
       */
      // seasonBasis "annual": bought once and kept, so valued over the whole year.
      const _s = effMode === "measured"
        ? Object.assign({}, getRoadmapSettings(powerState.roadmapSettingsRaw), { seasonBasis: "annual" })
        : Object.assign({}, getRoadmapSettings(powerState.roadmapSettingsRaw), { effMode: "theoretical", effOverrides: {}, seasonBasis: "annual" });
      const ownedEff = allCatBoosts.filter(b => b.has && !b.isDisabled && b.name !== boostItem.name).flatMap(b => getEffectsForCategory(b, catId)).concat(_shrineEffectsFor(catId)); // deviation 4
      let synergy, solo, netWith, netWithout, ifGrown = null;
      if (ROADMAP_INPUT_CATS.indexOf(catId) >= 0 && roadmapInputActive(catId, _s)) {
        // Oil / lava pits as self-use inputs (see roadmapInputRun): worth the running cost saved
        // for the same output, not the sale value of something that is never sold. At the
        // theoretical basis like every other branch here — callers apply the measured activity
        // (roadmapItemValue, the rank layer's effScale); scaling it here too counted it twice.
        const _sT = Object.assign({}, _s, { effMode: "theoretical", effOverrides: {} });
        synergy = roadmapInputSaving(catId, ownedEff, catEffects, _sT);
        solo = roadmapInputSaving(catId, [], catEffects, _sT);
        const c0 = roadmapInputRun(catId, ownedEff, _sT).cost;
        netWithout = -c0; netWith = -c0 + synergy;   // for the formula panel: the cost, as a negative net
      } else if (ROADMAP_MINING_CATS.indexOf(catId) >= 0) {
        const mk = (ef) => { const o = {}; o[catId] = ef; return roadmapMiningChain(_s, o).total; };
        netWith = mk(ownedEff.concat(catEffects)); netWithout = mk(ownedEff);
        synergy = netWith - netWithout;
        solo = mk(catEffects) - mk([]);
      } else {
        /*
         * Clamp the DIFFERENCE, not each side of it.
         *
         * Clamping both nets first made every boost on a loss-making category read exactly
         * 0. On a real farm chickens net -0.87 FLOWER/day (gross 1.05 vs 1.92 of feed and
         * sickness), so max(0, ·) flattened both sides to 0 and took the marginal with it:
         * Rich Chicken's +0.016/day of extra eggs and Fat Chicken's +0.168/day of saved feed
         * both reported as worthless. It also overstated the reverse case — a boost that
         * turns a loss-maker profitable scored its whole net instead of the part it added.
         *
         * The mining branch above already differences raw nets; this matches it.
         *
         * And the difference is NOT clamped either, as of the unclamp pass: a boost that makes
         * a category worse reports the negative. Measured on a real farm before shipping it —
         * 6 of 277 valued items move, none of them owned, and what they gain is a warning:
         * Acre Farm reads -0.74/day there because its -0.5 Advanced Crop debuff outweighs its
         * buff on that crop mix, where a clamped 0.00 read as merely uninteresting.
         */
        /*
         * Crops / fruits / greenhouse carry a product, and the caller passes the one it means
         * (the Power selector, or the roadmap's saved/default). Value the boost against THAT
         * product rather than the best-paying mix, so a crop-specific boost reads its real value
         * on the crops it touches and zero on the rest — the mix hid that. Categories with no
         * product concept (animals, bees, etc.) keep the mix/category net unchanged.
         */
        const productScoped = product && ["crops", "fruits", "greenhouse"].indexOf(catId) >= 0;
        const net = productScoped
          ? (ef) => roadmapProductNetEff(catId, product, ef, _s)
          : (ef) => roadmapCatNet(catId, ef, _s);
        synergy = net(ownedEff.concat(catEffects)) - net(ownedEff);
        solo = net(catEffects) - net([]);
        // Nothing for the best mix: what it would be worth on the crop it is for, if you grew it.
        if (!product && PLOT_CATS[catId] && Math.abs(synergy) < 1e-9) {
          for (const p of Object.keys(catId === "crops" ? CROP_GROW_DATA : catId === "fruits" ? FRUIT_GROW_DATA : GREENHOUSE_GROW_DATA)) {
            const d = roadmapProductNetEff(catId, p, ownedEff.concat(catEffects), _s) - roadmapProductNetEff(catId, p, ownedEff, _s);
            if (d > (ifGrown ? ifGrown.perDay : 1e-9)) ifGrown = { product: p, perDay: d };
          }
        }
        netWithout = net(ownedEff); netWith = netWithout + synergy;   // for the formula panel
        if (stallGain !== null && stallGain > synergy) { synergy = stallGain; solo = Math.max(solo, stallGain); }
      }
      /*
       * Coin drops per harvest (coin_chance): Money Tree's "1% chance +200 Coins chopping
       * trees". Neither the chain nor roadmapCatNet models coins, so this is additive on top
       * of whatever the category's production came to — it is extra revenue per harvest event,
       * not a change to the yield.
       *
       * Added here because it was the one component the roadmap's skills view priced and this
       * engine did not: Money Tree read 0.756/day there and exactly 0 on the Power page.
       * Converted through coinsPerSFL, and scaled by the harvest rate the same cost model uses
       * for tools, so a category you barely touch earns proportionally less from it.
       */
      const coinEffects = catEffects.filter(e => e.type === "coin_chance");
      if (coinEffects.length) {
        const { capacity, exchangeRates } = powerState;
        const cps = exchangeRates && exchangeRates.coinsPerSFL;
        if (cps > 0) {
          let harvests = 0;
          try { harvests = miningToolsPerDay(catId, capacity, powerState.farm, ownedEff) || 0; } catch (e) { harvests = 0; }
          if (harvests > 0) {
            let add = 0;
            for (const e of coinEffects) add += ((e.pct || 0) / 100) * (e.coins || 0) * harvests / cps;
            synergy += add;
            solo += add;
            if (netWith != null) netWith += add;
          }
        }
      }
      const roi = (boostItem.floor > 0 && synergy > 0) ? boostItem.floor / synergy : Infinity;
      // netWith / netWithout: the two category nets `synergy` is the difference of — the formula
      // panel shows them so it explains the number the value list shows (callers strip them).
      const out = { solo, synergy, roi, netWith, netWithout, ...(ifGrown ? { ifGrown } : {}) };
      if (catEffects.some(e => e.type === "free_tool")) out.isFreeTool = true;
      else if (catEffects.some(e => e.type === "lava_cost_reduction")) out.isLavaCostReduction = true;
      else if (catEffects.some(e => e.type === "fruit_stump_wood" || e.type === "fruit_free_chop")) out.isFruitStump = true;
      return out;
    }


    // ── flowers.html 15843-15847: ROADMAP_EFF_HKEY ──
    const ROADMAP_EFF_HKEY = {
      crops: "_h.crops", flowers: "_h.flowerBeds", fruits: "_h.fruitPatches", greenhouse: "_h.greenhouse",
      trees: "_h.trees", stone: "_h.stones", iron: "_h.iron", gold: "_h.gold", crimstone: "_h.crimstones",
      oil: "_h.oilReserves", obsidian: "_h.lavaPits", chickens: "_h.chickens", cows: "_h.cows", sheep: "_h.sheep",
    };

    // ── flowers.html 17360-17399: roadmapComputeMayEfficiency, fetch removed ──
    // The page fetched /api/farm-history itself; here the caller POSTs those snapshot
    // rows (diff-page pattern — compute stays DB-free). Body verbatim from the `if
    // (!rows...)` guard down; applyBoosts gets powerState.farm (deviation 4).
    /*
     * meanRatio is null — and meta.measured false — whenever nothing was measured (no history,
     * too short a window, or no harvest signal in it). It used to default to 0.5, and because
     * roadmapEffFactor falls back to meanRatio for any category without its own signal, a failed
     * 7-day history fetch silently HALVED every non-animal category. With null the fallback is
     * the theoretical 1.0, and `meta.measured` lets the caller say so.
     */
    function roadmapComputeEfficiency(rows) {
      const out = { effByCat: {}, meanRatio: null, meta: { snaps: 0, days: 0, available: false, measured: false, from: "", to: "" } };
      if (!rows || rows.length < 2) return out;
      const sorted = rows.filter(s => s.captured_at && s.diff && Object.keys(s.diff).some(k => k.startsWith("_h.")))
        .sort((a, b) => new Date(a.captured_at) - new Date(b.captured_at));
      if (sorted.length < 2) return out;
      const pDays = (new Date(sorted[sorted.length - 1].captured_at) - new Date(sorted[0].captured_at)) / 86400000;
      out.meta = { snaps: sorted.length, days: pDays, available: pDays > 1, measured: false, from: sorted[0].captured_at.slice(0, 10), to: sorted[sorted.length - 1].captured_at.slice(0, 10) };
      if (pDays <= 1) return out;
      const measuredRatios = [];
      for (const [catId, hKey] of Object.entries(ROADMAP_EFF_HKEY)) {
        const oeff = roadmapOwnedEffects(catId);
        const nodeCount = getCapacityCount(catId, powerState.capacity);
        // Harvest timestamps (+ cumulative units) from the _h.* history.
        let total = 0; const digTimes = [];
        for (const snap of sorted) { const c = (snap.diff || {})[hKey]; if (c > 0) { total += c; digTimes.push(new Date(snap.captured_at).getTime()); } }
        // Merge digs within 30 min into one session (exactly like the Nodes page).
        const sessions = [];
        if (digTimes.length) { let ss = digTimes[0], se = digTimes[0]; for (let i = 1; i < digTimes.length; i++) { if (digTimes[i] - se <= 1800000) se = digTimes[i]; else { sessions.push(ss); ss = digTimes[i]; se = digTimes[i]; } } sessions.push(ss); }
        // Theoretical cycles/day from the boosted respawn (animals have none → unmeasured; roadmapEffFactor returns 1 for them).
        let theoPerDay = 0;
        try { theoPerDay = applyBoosts(catId, getDefaultProduct(catId), powerState.capacity, oeff, powerState.farm).cyclesPerDay || 0; } catch {}
        const actualPerDay = sessions.length / pDays;
        let ratio = theoPerDay > 0 ? actualPerDay / theoPerDay : 0;
        if (ratio > 1.5) ratio = 1.5; // same clamp as the Nodes page
        const measured = theoPerDay > 0 && sessions.length > 0;
        out.effByCat[catId] = { ratio, total, actualPerDay, theoPerDay, sessions: sessions.length, nodeCount, measured };
        if (measured && catId !== "obsidian") measuredRatios.push(ratio);
      }
      out.meanRatio = measuredRatios.length ? measuredRatios.reduce((a, b) => a + b, 0) / measuredRatios.length : null;
      out.meta.measured = measuredRatios.length > 0;
      return out;
    }



    // ── flowers.html 3934-3945: NODE_PRICES ──
    const NODE_PRICES = {
      trees:       { base: 4,  increase: 3,  farmKey: "trees",       catId: "trees",    label: "Tree" },
      stones:      { base: 4,  increase: 3,  farmKey: "stones",      catId: "stone",    label: "Stone" },
      iron:        { base: 7,  increase: 5,  farmKey: "iron",        catId: "iron",     label: "Iron" },
      gold:        { base: 10, increase: 6,  farmKey: "gold",        catId: "gold",     label: "Gold" },
      crimstones:  { base: 20, increase: 20, farmKey: "crimstones",  catId: "crimstone", label: "Crimstone" },
      oilReserves: { base: 40, increase: 20, farmKey: "oilReserves", catId: "oil",      label: "Oil Reserve" },
      crops:       { base: 3,  increase: 2,  farmKey: "crops",       catId: "crops",    label: "Crop Plot" },
      fruitPatches:{ base: 5,  increase: 5,  farmKey: "fruitPatches", catId: "fruits",  label: "Fruit Patch" },
      flowers:     { base: 30, increase: 25, farmKey: "flowers",     catId: "flowers",  label: "Flower Bed" },
    };


    // ── flowers.html 3959-3973: BASE_NODE_COUNTS + MERGE_COSTS ──
    const BASE_NODE_COUNTS = {
      basic:          { crops:31, trees:9,  stones:7,  iron:4,  gold:2, crimstones:0, oilReserves:0, lavaPits:0, fruitPatches:0, flowers:0 },
      spring:         { crops:45, trees:18, stones:15, iron:9,  gold:6, crimstones:2, oilReserves:0, lavaPits:0, fruitPatches:11, flowers:3 },
      desert:         { crops:65, trees:23, stones:20, iron:12, gold:7, crimstones:4, oilReserves:3, lavaPits:0, fruitPatches:15, flowers:3 },
      volcano:        { crops:65, trees:23, stones:20, iron:13, gold:8, crimstones:5, oilReserves:4, lavaPits:3, fruitPatches:15, flowers:3 },
    };

    // ── Merge costs (4×t1→t2, 4×t2→t3) ──
    const MERGE_COSTS = {
      trees:  { t2: { obsidian:3,  coins:25000  }, t3: { obsidian:5,  coins:50000  }, yieldBonus: { t2:0.5, t3:2.5 } },
      stones: { t2: { obsidian:5,  coins:50000  }, t3: { obsidian:10, coins:100000 }, yieldBonus: { t2:0.5, t3:2.5 } },
      iron:   { t2: { obsidian:10, coins:100000 }, t3: { obsidian:15, coins:200000 }, yieldBonus: { t2:0.5, t3:2.5 } },
      gold:   { t2: { obsidian:15, coins:200000 }, t3: { obsidian:20, coins:350000 }, yieldBonus: { t2:0.5, t3:2.5 } },
    };


    // ── flowers.html 19396-19404: countNodeTiers ──
    function countNodeTiers(resourceObj) {
      let t1 = 0, t2 = 0, t3 = 0;
      for (const node of Object.values(resourceObj || {})) {
        const m = node.multiplier || 1;
        if (m >= 16) t3++; else if (m >= 4) t2++; else t1++;
      }
      return { physical: t1 + t2 + t3, t1, t2, t3, effective: t1 + t2 * 4 + t3 * 16 };
    }


    // ── flowers.html 16216-16227: roadmapCurrentProduction ──
    /*
     * CROP MACHINE — the crops the owner grows in it. Its own checkboxes, stored as "cm:<Crop>" in
     * excludeCats: the machine and the plots are separate production, and sharing the plot
     * checkboxes made a machine crop vanish whenever it was unchecked on the plots (Sunflower,
     * Yam and Rhubarb grown only in the machine never showed up at all).
     */
    function roadmapMachineCrops(settings) {
      const ex = settings.excludeCats || [];
      return cropMachineCrops(powerState.farm).filter((c) => ex.indexOf("cm:" + c) < 0);
    }
    /*
     * The machine's day with the checked crops sharing its queue (cropMachineMix). Taken at full
     * running time, NOT scaled by measured activity: it runs on its own, and the only thing the
     * owner's attention limits is the restocks, which cap the seeds. null = no machine.
     */
    function roadmapCropMachineMix(settings, extra) {
      const farm = powerState.farm;
      if (!farm || !farmHasCropMachine(farm)) return null;
      const rpd = settings.restocksPerDay || 2;
      const er = roadmapCoinsFree(settings)
        ? Object.assign({}, powerState.exchangeRates, { coinsPerSFL: Infinity }) : powerState.exchangeRates;
      const opts = Object.assign({
        yields: powerState.cropMachineYields || {},
        capSeeds: (c) => rpd * (cmGetSeedRestockCount(farm, c) || 0),
      }, extra || {});
      return { crops: roadmapMachineCrops(settings), er, opts, p2p: powerState.p2pPrices,
        mix: cropMachineMix(farm, roadmapMachineCrops(settings), powerState.p2pPrices, er, opts) };
    }

    /*
     * BUDS. The game counts, per resource, only the single best PLACED bud (getBudYieldBoosts:
     * Math.max over the placed buds), so buds never add up on the same resource. A set of buds
     * is valued that way (budSetSfl) and a candidate is worth only what it adds over the owned
     * placed buds plus the ones the plan already bought. Scaled by measured activity like any
     * other boost; 0 on a category or product the owner filtered out.
     */
    let _budCands = [];                     // the buy path's bud clones (set by roadmapSimulate)
    function roadmapOwnedBuds() {
      const buds = (powerState.farm && powerState.farm.buds) || {};
      return Object.values(buds).filter((b) => b && b.coordinates && b.type).map((b) => ({ type: b.type, stem: b.stem, aura: b.aura }));
    }
    function roadmapBudSetValue(buds, settings) {
      const ex = settings.excludeCats || [];
      const scale = (pt) => (ex.indexOf(pt.catId) >= 0 || ex.indexOf(pt.product) >= 0) ? 0 : roadmapEffFactor(pt.catId, settings);
      return budSetSfl(buds, powerState.capacity, powerState.p2pPrices, powerState.savedProducts || {}, scale);
    }
    function roadmapBudMarginal(clone, settings) {
      const have = roadmapOwnedBuds().concat(_budCands.filter((c) => c.has && c !== clone).map((c) => c.bud));
      return Math.max(0, roadmapBudSetValue(have.concat([clone.bud]), settings) - roadmapBudSetValue(have, settings));
    }

    /*
     * SELF-USE INPUTS: Oil and the lava pits' Obsidian. Neither can be sold (unitToSfl prices both
     * at 0) — the owner makes them for expansions and new nodes. So they are not income, they are
     * a running COST: the oil drills, the lava pits' fuel. While checked in WHAT I FARM:
     *   - YOUR INCOME RIGHT NOW is net of that cost (it used to drop out as max(0, loss));
     *   - an item that touches them is worth the cost it SAVES for the same output — a cost cut
     *     directly, a yield boost through fewer drills / ignitions per unit:
     *       saving = cost(owned) - cost(owned + item) x units(owned) / units(owned + item).
     * Unchecked, they count for nothing.
     */
    const ROADMAP_INPUT_CATS = ["oil", "obsidian"];
    function roadmapInputEff(cat, settings) {
      if (cat !== "obsidian") return roadmapEffFactor(cat, settings);
      // roadmapEffFactor pins obsidian to 1 for the old one-sale-a-week model; as a cost what
      // matters is how often the pits are actually lit — the measured ratio, never above full.
      const ov = settings.effOverrides && settings.effOverrides.obsidian;
      if (typeof ov === "number" && isFinite(ov)) return Math.max(0, Math.min(1, ov));
      if (settings.effMode === "theoretical") return 1;
      const eb = roadmapState && roadmapState.effByCat;
      return (eb && eb.obsidian && eb.obsidian.measured) ? Math.max(0, Math.min(1, eb.obsidian.ratio)) : 1;
    }
    // { cost FLOWER/day, units/day } at full activity for an effect set.
    // `units`: run the lava pits only as often as that output needs (a like-for-like comparison).
    function roadmapInputRun(cat, effects, settings, units) {
      const cap = powerState.capacity;
      if (cat === "oil") {
        const o = roadmapMiningChain(settings, { oil: effects }).byCat.oil;
        if (!o) return { cost: 0, units: 0 };
        return { cost: Math.max(0, (o.gross || 0) - (o.dailyProfit || 0)), units: o.produced || 0 };
      }
      const n = getCapacityCount("obsidian", cap);
      if (!(n > 0)) return { cost: 0, units: 0 };
      let lavaMult = 1;
      for (const e of (effects || [])) if (e.type === "lava_cost_reduction" && e.cat === "obsidian") lavaMult *= (1 - (e.value || 0));
      const ab = applyBoosts("obsidian", "Obsidian", cap, effects || [], powerState.farm);
      const cycle = ab.effectiveCycle || getCycleSec("obsidian", "Obsidian");
      const perLightUnits = getBaseYield("obsidian") * (ab.yieldMult || 1) + (ab.yieldFlat || 0);
      const lights = units > 0 && perLightUnits > 0 ? units / perLightUnits : cycle > 0 ? n * 86400 / cycle : 0;
      /*
       * The fuel's Oil is the owner's own when Oil is checked: its drills are already the Oil
       * input's cost, so pricing that oil again here counted it twice (on the owner's farm ~12 of
       * the 27/day). Only oil the pits need BEYOND what the drills make is bought at market.
       */
      const prices = roadmapPrices(settings);
      const ownOil = roadmapInputActive("oil", settings);
      // The fuel changes with the season. A boost bought once and kept (annual basis) meets all four.
      const seasons = settings.seasonBasis === "annual" ? Object.keys(LAVA_PIT_REQUIREMENTS) : [powerState.season];
      let cost = 0;
      for (const season of seasons) {
        let perLight = 0, oilPerLight = 0;
        try {
          const lp = calcLavaPitCostPerDay(cap, ownOil ? Object.assign({}, prices, { Oil: 0 }) : prices, season, lavaMult);
          perLight = lp.costPerIgnition || 0;
          const o = (lp.requirements || []).find((r) => r.item === "Oil");
          oilPerLight = o ? o.qty : 0;
        } catch {}
        let c = perLight * lights;
        if (ownOil && oilPerLight > 0) {
          const made = roadmapInputRun("oil", roadmapOwnedEffects("oil"), settings).units;
          c += Math.max(0, lights * oilPerLight - made) * (prices.Oil || 0);
        }
        cost += c / seasons.length;
      }
      return { cost, units: lights * perLightUnits };
    }
    function roadmapInputActive(cat, settings) {
      return ROADMAP_INPUT_CATS.indexOf(cat) >= 0 && (settings.excludeCats || []).indexOf(cat) < 0
        && getCapacityCount(cat, powerState.capacity) > 0;
    }
    // What running it costs per day now (owned boosts, measured activity). 0 when unchecked.
    function roadmapInputCost(cat, settings) {
      if (!roadmapInputActive(cat, settings)) return 0;
      return roadmapInputRun(cat, roadmapOwnedEffects(cat), settings).cost * roadmapInputEff(cat, settings);
    }
    // FLOWER/day `itemEff` saves on top of `ownedEff`, for the same output.
    function roadmapInputSaving(cat, ownedEff, itemEff, settings) {
      if (!roadmapInputActive(cat, settings) || !itemEff.length) return 0;
      const a = roadmapInputRun(cat, ownedEff, settings), b = roadmapInputRun(cat, ownedEff.concat(itemEff), settings);
      if (!(a.units > 0) || !(b.units > 0)) return 0;
      // Same output with the item: the pits lit only as often as it takes — their Oil shortfall is not
      // proportional to the lights, so scaling the full-pace cost made a pure speed-up read negative.
      const costSame = cat === "obsidian" ? roadmapInputRun(cat, ownedEff.concat(itemEff), settings, a.units).cost : b.cost * a.units / b.units;
      const saved = a.cost - costSame;
      return (Math.abs(saved) < 1e-9 ? 0 : saved) * roadmapInputEff(cat, settings);
    }

    function roadmapCurrentProduction(settings) {
      let total = 0; const breakdown = [];
      for (const [cat, meta] of Object.entries(POWER_CATEGORIES)) {
        if (!meta.quantifiable) continue;
        if (ROADMAP_INPUT_CATS.indexOf(cat) >= 0) continue;   // a cost, below — never sold
        /*
         * Deliberately roadmapCatNet, not the plot-aware roadmapAnyCatNet. A blanket rename caught
         * this call site by accident and it must not change: this is the farm's CURRENT income,
         * which feeds startIncome and therefore every ETA on the page. Making it plot-aware would
         * very likely be an improvement — roadmapCatNet reports 0 for greenhouse — but that is a
         * separate, deliberate change with its own measurement, not a side effect of this one.
         */
        const net = roadmapCatNet(cat, roadmapOwnedEffects(cat), settings);
        const v = Math.max(0, net) * roadmapEffFactor(cat, settings);
        if (v > 0) { total += v; breakdown.push({ cat, sfl: v }); }
      }
      // The Crop Machine is not a POWER_CATEGORIES entry, so the loop above never saw it.
      const cm = roadmapCropMachineMix(settings);
      if (cm && cm.mix.net > 0) { total += cm.mix.net; breakdown.push({ cat: "cropMachine", sfl: cm.mix.net }); }
      // Placed buds: their boosts are not in the boost catalogue the categories above read.
      const budsSfl = roadmapBudSetValue(roadmapOwnedBuds(), settings);
      if (budsSfl > 0) { total += budsSfl; breakdown.push({ cat: "buds", sfl: budsSfl }); }
      breakdown.sort((a, b) => b.sfl - a.sfl);
      // Oil and lava pits burn resources for expansions/nodes: income is net of that.
      const gross = total, inputs = [];
      for (const cat of ROADMAP_INPUT_CATS) {
        const c = roadmapInputCost(cat, settings);
        if (c > 0) { total -= c; inputs.push({ cat, sfl: -c }); }
      }
      return { total, breakdown, gross, inputs };
    }


    // ── flowers.html 16896-16968: roadmapItemValue + roadmapItemSituational ──
    /*
     * ONE valuation, everywhere. This used to hand-roll its own marginal — a whole-chain delta
     * for the mining tiers plus a roadmapCatNet delta for the rest — while the Power page and
     * the wishlist asked calcBoostValue. Two code paths answering "what is this boost worth"
     * drift, and they had: measured across the live catalogue, 73 of the 79 items carried by
     * both (92%) disagreed, the ratio running from 0.00 to 4.92 with a median of 0.80. Crimstone
     * Spikes Hair read 3.93/day in the buy path against 12.89 on Power; a whole cluster —
     * Dev Wrench, Infernal Drill, Oil Overalls, Pharaoh Gnome — sat at exactly 2x apart. So the
     * buy path now asks the same function the pages ask, and the ordering, the ETAs and the
     * cumulative costs all follow from the numbers you can see on Power.
     *
     * The cost of unifying: calcBoostValue overrides ONE category at a time, so an item touching
     * several mining tiers no longer gets a single chain delta across all of them. That
     * cross-tier term is what the old code bought with its duplicate path — and Power never had
     * it either, so keeping it here is exactly what made the two disagree. Correctness of the
     * PLAN depends on the ordering being consistent with what the user is shown; a per-category
     * sum that matches Power beats a truer number nobody else computes.
     */
    /*
     * A CAPACITY BOOSTER (Chicken Coop, Barn Blueprint) is worth the animals it makes room for, not
     * only its yield line: at hen house level 3 the Coop is 20 -> 35 birds, and valuing only its
     * +1 Egg read +0.54/day. Both sides are taken at FULL stalls (stalls you already have would be
     * filled without it), the new animals at the levels the current herd has, and the item's own
     * effects on. Buying the animals (coins) is not charged. In a shared barn the stalls count for
     * the species that gains more from them, never for both. null = not a booster for `cat`, owned,
     * or no herd yet (the startup planner's case). Theoretical basis: callers scale it like any
     * other value. Lives here, in calcBoostValue, so the POWER page, the wishlist and the roadmap
     * all read one number.
     */
    function capacityStallGain(item, cat, itemEff, ownedFor, s) {
      if (!item || item.has || ["chickens", "cows", "sheep"].indexOf(cat) < 0) return null;
      const { capacity } = powerState;
      if (!capacity || !capacity.animalDetails) return null;
      const gainFor = (c, mine) => {
        const cap = roadmapAnimalCapacity(c);
        if (!cap || cap.booster !== item.name) return null;
        const herd = capacity.animalDetails[c] || [];
        if (!herd.length) return null;
        const extra = Math.max(0, cap.boostedTotal - cap.total);
        const room = cap.shared ? (cap.mine || 0) + cap.free : cap.total;
        const cnt0 = capacity[c];
        const fill = (n) => {
          capacity[c] = n;
          capacity.animalDetails[c] = n <= herd.length ? herd : herd.concat(Array.from({ length: n - herd.length }, (_, i) => ({ ...herd[i % herd.length] })));
        };
        const owned = ownedFor(c);
        try {
          fill(Math.max(herd.length, room));
          const before = roadmapCatNet(c, owned, s);
          fill(Math.max(herd.length, room) + extra);
          return roadmapCatNet(c, owned.concat(mine), s) - before;
        } catch (e) { return 0; }
        finally { capacity[c] = cnt0; capacity.animalDetails[c] = herd; }
      };
      const here = gainFor(cat, itemEff);
      if (here === null) return null;
      const cap = roadmapAnimalCapacity(cat);
      if (cap && cap.shared) {
        const other = cat === "cows" ? "sheep" : "cows";
        const there = gainFor(other, (item.effects || []).filter((e) => e.cat === other));
        if (there !== null && there > here) return 0;
      }
      return Math.max(0, here);
    }

    function roadmapSideCtx(settings, prices) {
      const { farm, exchangeRates } = powerState;
      const sci = powerState.skillCostInfo || {};
      // PLAN: only the XP its leveling budget buys counts, and more XP is worth the food it saves (xpCost).
      const xb = powerState.xpBudget;
      const sflPerXP = xb ? xb.marginal : sci.bestRecipe && sci.bestRecipe.boostedXP > 0 ? sci.bestRecipe.cost / sci.bestRecipe.boostedXP : 0;
      const xpBoost = sci.bestRecipe && sci.bestRecipe.xp > 0 ? sci.bestRecipe.boostedXP / sci.bestRecipe.xp : 1;
      // Animal harvests a day — each animal once per boosted cycle, at the measured pace.
      const animalHarvests = {};
      for (const cat of ["chickens", "cows", "sheep"]) {
        try {
          const n = getCapacityCount(cat, powerState.capacity) || 0;
          const cyc = applyBoosts(cat, getDefaultProduct(cat), powerState.capacity, roadmapOwnedEffects(cat), farm).effectiveCycle || 86400;
          animalHarvests[cat] = n * (86400 / cyc) * roadmapEffFactor(cat, settings);
        } catch (e) { animalHarvests[cat] = 0; }
      }
      // The machine's day with a given machine-skill set (side-values machineNet): every crop those
      // skills unlock that the owner has not unticked ("cm:<Crop>"), restock-capped like the income.
      let machineNet = null;
      if (farm && farmHasCropMachine(farm)) {
        const cm = roadmapCropMachineMix(settings);
        const MSK = ["Oil Gadget", "Efficiency Extension Module", "Field Extension Module", "Crop Extension Module I",
          "Crop Extension Module II", "Crop Extension Module III", "Leak-Proof Tank", "Field Expansion Module", "Crop Processor Unit", "Rapid Rig"];
        if (cm) machineNet = (skills, speedFactor = 1) => {
          const base = Object.assign({}, (farm.bumpkin && farm.bumpkin.skills) || {});
          for (const n of MSK) delete base[n];
          const f2 = Object.assign({}, farm, { bumpkin: Object.assign({}, farm.bumpkin, { skills: Object.assign(base, skills) }) });
          const crops = cropMachineCrops(f2).filter((c) => (settings.excludeCats || []).indexOf("cm:" + c) < 0);
          return cropMachineMix(f2, crops, cm.p2p, cm.er, Object.assign({}, cm.opts, { speedFactor })).net;
        };
      }
      const ctxPrices = prices || roadmapPrices(settings), ctxCoins = (exchangeRates && exchangeRates.coinsPerSFL) || 0;
      let feedPrices = null;
      return { farm, prices: ctxPrices, coinsPerSFL: ctxCoins,
        // Fish / crustaceans the market does not price, for the pigs' Slop (built on first use).
        get feedPrices() { return feedPrices || (feedPrices = slopFeedPrices(farm, ctxPrices, ctxCoins)); },
        coinsFree: roadmapCoinsFree(settings), activity: powerState.sideActivity || null, sflPerXP, xpEaten: xb ? xb.xpPerDay : null, xpCost: xb ? xb.costOf : null, xpBoost, fishXpBoost: farm ? fishXpBoost(farm) : 1, animalHarvests, machineNet,
        // Oil drills a day at the measured pace (Oil Rig) and the best medium / advanced crop's
        // price × harvests a day of one plot (Gnome) — built on first use.
        get oilDrills() { try { return miningToolsPerDay("oil", powerState.capacity, farm, roadmapOwnedEffects("oil")) * roadmapInputEff("oil", settings); } catch (e) { return 0; } },
        get bestCropPerPlot() {
          const own = roadmapOwnedEffects("crops");
          return Math.max(0, ...Object.keys(CROP_GROW_DATA).filter((c) => !CROP_TIERS.basic.includes(c)).map((c) => {
            const cyc = applyBoosts("crops", c, powerState.capacity, own, farm).effectiveCycle;
            return cyc > 0 ? (ctxPrices[c] || 0) * (86400 / cyc) : 0;
          }));
        },
        // A category's net with extra effects minus without (power skills' extra cycles), on the
        // owned setup — the roadmap's own category engine, so costs come with it.
        catGain: (cat, effects) => {
          try {
            const own = roadmapOwnedEffects(cat);
            const net = (ef) => (ROADMAP_MINING_CATS.indexOf(cat) >= 0
              ? (roadmapMiningChain(settings, { [cat]: ef }).byCat[cat] || { net: 0 }).net
              : roadmapCatNet(cat, ef, settings));
            return net(own.concat(effects)) - net(own);
          } catch (e) { return 0; }
        },
        isActive: (n) => findCollectible(farm, n).length > 0 || (() => { try { return isWearableEquipped(farm, n); } catch (e) { return false; } })() };
    }

    // A side skill's rank-up (L → L+1 marginal) — the same context calcBoostValue's side branch uses.
    function roadmapSideRankDelta(name, level) {
      return sideRankDelta(name, roadmapSideCtx(getRoadmapSettings(powerState.roadmapSettingsRaw), powerState.p2pPrices), level);
    }

    function roadmapItemValue(clone, catBoostsW, settings) {
      if (!clone) return 0;
      const _exV = (settings.excludeCats || []);
      if (clone.fixedMarginal !== undefined) { // node merge/expand actions, skill ranks, pigpen and cave steps
        const cats = clone.categories || [];
        return cats.length && cats.every((c) => _exV.indexOf(c) >= 0) ? 0 : clone.fixedMarginal;
      }
      if (clone.bud) return roadmapBudMarginal(clone, settings);
      let total = 0;
      const { capacity, p2pPrices, savedProducts } = powerState;
      for (const cat of clone.categories) {
        if (_exV.indexOf(cat) >= 0) continue; // user filtered this activity out
        if (!POWER_CATEGORIES[cat] || !(POWER_CATEGORIES[cat].quantifiable || POWER_CATEGORIES[cat].side)) continue;
        if (!clone.effects.some(e => e.cat === cat)) continue;
        const allCatBoosts = catBoostsW[cat];
        if (!allCatBoosts) continue;
        const product = valuedProduct(cat, savedProducts);
        // A product the user unchecked in the filter is not grown: a boost valued on it (Vinny's
        // +0.25 Grape with Grape unchecked) must not count toward the plan.
        if (_exV.indexOf(product) >= 0) continue;
        let v = 0;
        try {
          const r = calcBoostValue(clone, cat, product, capacity, p2pPrices, allCatBoosts, clone.has);
          v = (r && isFinite(r.synergy)) ? r.synergy : 0;
        } catch (e) { v = 0; }
        // calcBoostValue answers at theoretical throughput (it forces that basis); the measured
        // scaling is applied here, the same way core/sections/power.mjs scales what it displays.
        // Inputs (oil / lava pits) scale by how often they actually run — the same factor their
        // cost in YOUR INCOME RIGHT NOW uses; roadmapEffFactor pins obsidian to 1 for a sale model.
        // Side models already run at the farm's measured pace — no second scaling.
        if (v > 0) total += v * (POWER_CATEGORIES[cat].side ? 1 : ROADMAP_INPUT_CATS.indexOf(cat) >= 0 ? roadmapInputEff(cat, settings) : roadmapEffFactor(cat, settings));
      }
      // What it adds to the Crop Machine's mix — separate production from the plots above, so a
      // crop NFT that helps both (Infernal Pitchfork) is worth both. Unscaled, like the machine's
      // income.
      if (!clone.has && !clone.categories.includes("machine") && (CROP_MACHINE_SPEED_ITEMS[clone.name] || CROP_MACHINE_NFTS.some((n) => n.name === clone.name))) {
        const cm = roadmapCropMachineMix(settings);
        if (cm) total += cropMachineItemGain(clone.name, powerState.farm, cm.crops, cm.p2p, cm.er, cm.opts);
      }
      return total;
    }

    // "Situational" value: what a boost is worth if you DID run the activity it touches, even when that
    // activity isn't in your current profit-optimal setup. Crops/fruits/greenhouse → grow the boosted
    // product on its seed-capped plots and take the best single deployment. Resources/animals → the
    // unfloored category improvement (so a boost to a still-loss-making category like crimstone still
    // registers). Returns { value, reason } — used only to surface 0-marginal boosts, never income.
    function roadmapItemSituational(clone, catBoostsW, settings) {
      if (!clone) return { value: 0, reason: "" };
      let total = 0; const reasons = [];
      for (const cat of clone.categories) {
        if (!POWER_CATEGORIES[cat] || !POWER_CATEGORIES[cat].quantifiable) continue;
        if ((settings.excludeCats || []).indexOf(cat) >= 0) continue;
        const itemEff = clone.effects.filter(e => e.cat === cat);
        if (!itemEff.length) continue;
        const ownedEff = catBoostsW[cat].filter(b => b.has && !b.isDisabled).flatMap(b => b.effects.filter(e => e.cat === cat));
        let v = 0;
        if (cat === "crops" || cat === "fruits" || cat === "greenhouse") {
          const table = cat === "crops" ? CROP_GROW_DATA : (cat === "fruits" ? FRUIT_GROW_DATA : GREENHOUSE_GROW_DATA);
          let prods = Array.from(new Set(itemEff.filter(e => e.product).map(e => e.product)));
          if (!prods.length) prods = Object.keys(table); // AOE/global → best of any product
          prods = prods.filter(p => (settings.excludeCats || []).indexOf(p) < 0); // drop crops/fruits the user filtered out
          let best = 0, bestP = "";
          for (const p of prods) {
            if (!table[p]) continue;
            const a = roadmapPerPlot(cat, p, ownedEff.concat(itemEff), settings);
            const b = roadmapPerPlot(cat, p, ownedEff, settings);
            if (!a || !b) continue;
            const plotsP = Math.min(a.plots, a.maxPlots);
            const d = ((a.gpp - a.cpp) - (b.gpp - b.cpp)) * plotsP;
            if (d > best) { best = d; bestP = p; }
          }
          v = best;
          if (best > 0 && bestP) reasons.push("if you grow " + bestP);
        } else {
          const d = roadmapCatNet(cat, ownedEff.concat(itemEff), settings) - roadmapCatNet(cat, ownedEff, settings);
          v = Math.max(0, d);
          if (v > 0) reasons.push((POWER_CATEGORIES[cat].label || cat) + " (still below break-even)");
        }
        total += v * roadmapEffFactor(cat, settings);
      }
      return { value: total, reason: reasons.join(", ") };
    }

    // ── flowers.html 17344-17373: roadmapBuildClones + roadmapBuildMissing ──
    function roadmapBuildClones() {
      const clones = powerState.boostItems.map(b => Object.assign({}, b));
      const byName = {};
      clones.forEach(c => { byName[c.name] = c; });
      const catBoostsW = {};
      for (const cat of Object.keys(POWER_CATEGORIES)) catBoostsW[cat] = clones.filter(c => c.categories.includes(cat));
      return { byName, catBoostsW };
    }

    function roadmapBuildMissing(byName, settings) {
      const { nftData, inventory, farm } = powerState;
      const wardrobe = farm.wardrobe || {};
      const out = [];
      const seen = new Set();
      const add = (item, type) => {
        const name = item && item.name;
        if (!name || seen.has(name)) return;
        seen.add(name);
        const has = type === "Wearable"
          ? (wardrobe[name] || 0) > 0
          : (getCount(inventory, name) > 0 || findCollectible(farm, name).length > 0);
        if (has) return;
        let clone = byName[name] || null;
        /*
         * A Crop Machine item the boost catalogue does not parse (Groovy Gramophone's "-50% Growth
         * Time in Crop Machine" is qualitative there) would have no clone and drop out as pure
         * decoration. It gets a bare one so roadmapItemValue can price it on the machine.
         */
        if (!clone && (CROP_MACHINE_SPEED_ITEMS[name] || CROP_MACHINE_NFTS.some((n) => n.name === name))) {
          clone = { name, categories: ["crops"], effects: [], has: false, isDisabled: false };
        }
        const floor = (clone && clone.floor != null) ? clone.floor : (parseFloat(item.floor) || 0);
        out.push({ name, type, floor, clone, boost: (item.boost_text || (clone && clone.boost) || ""), supply: item.supply || 0 });
      };
      if (settings.incCollectibles && nftData) for (const it of (nftData.collectibles || [])) add(it, "Collectible");
      if (settings.incWearables && nftData) for (const it of (nftData.wearables || [])) add(it, "Wearable");
      return out;
    }

    /*
     * SKILLS AND ASCENSION RANKS IN THE BUY PATH.
     *
     * They were excluded, and the reason given was that they cost skill POINTS rather than FLOWER
     * so they do not belong in a FLOWER-ordered reinvestment queue. That is half right, and the
     * half that is wrong is the important half: a skill point is BOUGHT, with the FLOWER of the
     * food you cook to earn the XP. skillCostInfo already derives that rate (the cheapest XP
     * recipe on this farm, with the farm's own XP boosts applied), and every skill boostItem
     * already carries `floor = points x sflPerPoint` because the Power page shows it.
     *
     * So there are two kinds of skill action, and collapsing them is what made this look
     * impossible:
     *
     *   1. Points you ALREADY HAVE. Those cost nothing — the XP is spent, the point is sitting
     *      unused — so the skill is free income and belongs at the very FRONT of the order, ahead
     *      of everything you have to save up for. Free points are a fixed budget, so they are
     *      allocated here by value PER POINT before the queue is built; leaving the simulator to
     *      break the tie would hand them out arbitrarily.
     *   2. Points you do not have yet. Those cost points x sflPerPoint, which is a real FLOWER
     *      cost and competes on equal terms with an NFT.
     *
     * Ascension ranks (Level 2 / Level 3) additionally cost Ascension Shards. Shards have no
     * market — they come from ascension crystals — so they are priced by DERIVATION, and it is the
     * owner's: one shard is worth a Gold Pickaxe's material cost. That is an assumption, not a
     * quote, and it is labelled as one everywhere it is used. `shardSfl` is reported so the
     * consumer can show it and so changing it is one edit.
     *
     * Values come from the SAME clone the rest of the path uses, so a skill's synergy with owned
     * items is modelled exactly as an NFT's is. Rank deltas come from the served rank layer, which
     * is the engine the Power page and the Skills tab already read.
     */
    function roadmapShardSfl() {
      // Gold Pickaxe: 100 coins + 3 Wood + 3 Gold (economy.mjs TOOL_COSTS). Coins follow the
      // roadmap's own coins-are-free rule so this cannot contradict the rest of the page.
      const p2pPrices = roadmapPrices(getRoadmapSettings(powerState.roadmapSettingsRaw || {}));
      const t = (typeof TOOL_COSTS !== "undefined" && TOOL_COSTS["Gold Pickaxe"]) || null;
      if (!t) return 0;
      let sfl = 0;
      for (const [item, qty] of Object.entries(t.materials || {})) sfl += (p2pPrices[item] || 0) * qty;
      return sfl;
    }
    function roadmapSkillCandidates(settings, byName, catBoostsW) {
      const out = [];
      const { boostItems, farm, skillCostInfo, skillRanks } = powerState;
      if (!boostItems) return out;
      const sflPerPoint = (skillCostInfo && skillCostInfo.sflPerPoint) || 0;
      const skills = boostItems.filter((b) => b.type === "Skill");
      if (!skills.length) return out;

      /*
       * Tier gates, from the game's getUnlockedTierForTree: a tier only opens once enough points
       * sit in that TREE, and points spent on tier-3 skills never count toward a gate. A gated
       * skill is not buyable yet at any price, so offering it would make the order a fiction.
       */
      const inTree = {};
      for (const b of skills) {
        if (!b.has || (Number(b.skillTier) || 1) === 3) continue;
        inTree[b.skillTree] = (inTree[b.skillTree] || 0) + (b.skillPoints || 1);
      }
      /*
       * A gated skill is not unreachable, it is more expensive: the tier opens once enough points sit
       * in the tree's lower tiers. Dropping every gated skill hid Short Pickings (+0.77/day) from an
       * owner with 22 free points and none in Fruit Patch. So the gap is added to its point cost —
       * those filler points go to lower-tier skills of the same tree, priced like any point and
       * credited with nothing (conservative: some fillers pay on their own, and are offered too).
       * Only when the tree has too few untaken lower-tier points is the skill really out of reach.
       */
      const gateGap = (b) => {
        const tier = Number(b.skillTier) || 1;
        const need = (SKILL_POINTS_PER_TIER[b.skillTree] || {})[tier] || 0;
        const gap = Math.max(0, need - (inTree[b.skillTree] || 0));
        if (!gap) return 0;
        const spare = skills.filter((x) => !x.has && x !== b && x.skillTree === b.skillTree && (Number(x.skillTier) || 1) < tier)
          .reduce((a, x) => a + (x.skillPoints || 1), 0);
        return spare >= gap ? gap : null;
      };

      // Free points: the game's level − spent, served once by section=power (skillCostInfo),
      // or the owner's override.
      let freePts = (settings.skillPts != null && isFinite(settings.skillPts))
        ? Math.max(0, settings.skillPts) : Math.max(0, (skillCostInfo && skillCostInfo.freePoints) || 0);

      const mk = (name, floor, cat, marg, desc, extra) => Object.assign({
        name, type: "Skill", floor, boost: desc, supply: 0,
        clone: { name, categories: [cat], effects: [], fixedMarginal: marg, has: false, isDisabled: false },
      }, extra || {});

      // ── L1: skills not taken yet ──
      const l1 = [];
      for (const b of skills) {
        if (b.has) continue;
        const gap = gateGap(b);
        if (gap === null) continue;                      // the tree cannot open this tier at all
        const clone = byName[b.name];
        if (!clone) continue;
        const marg = roadmapItemValue(clone, catBoostsW, settings);
        if (!(marg > 0)) continue;                       // harmful/zero skills are not a BUY action
        const pts = (b.skillPoints || 1) + gap;          // the skill's own points + the tier unlock
        l1.push({ b, pts, gap, marg, perPoint: marg / pts, cat: (b.categories || [])[0] || "crops" });
      }
      /*
       * A point you already HOLD does not make the skill free.
       *
       * Two earlier versions got this wrong in opposite directions — first "does it fit entirely in
       * the free points?" (so one spare point went to the best 1pt skill instead of discounting the
       * best skill), then partial coverage. Both still zeroed or discounted the cost, and that is
       * the actual error: it is the same mistake as calling an NFT free because you happen to hold
       * enough FLOWER. The buy path prices an NFT at its floor whatever your balance is, and a skill
       * point is no different — it cost XP to earn, and that XP has a FLOWER price.
       *
       * Zeroing it also broke the ordering it was meant to help: cost 0 makes payback 0, so eight
       * +0.03/day skills sorted above every real purchase on the reference farm. So the cost is
       * always points x sflPerPoint, and "you can take this right now" travels as a FLAG instead —
       * which is information the reader wants without it distorting the ROI.
       */
      l1.sort((x, y) => y.perPoint - x.perPoint);
      const shardSfl = roadmapShardSfl();
      let ptsLeft = freePts;
      for (const r of l1) {
        // Which skills the points you hold would actually cover, in best-per-point order. Reported,
        // never subtracted.
        const canTakeNow = ptsLeft >= r.pts;
        if (canTakeNow) ptsLeft -= r.pts;
        /*
         * The FULL ladder for a skill not owned yet ("nemám ještě nic z toho, tak chci vidět L2
         * i L3"): L1 heads the chain and the worthwhile ranks follow it, exactly like an owned
         * skill's ranks and like ascension steps. The chain stops at the first rank that adds
         * nothing — offering L3 without its L2 predecessor would lie about the cost of getting
         * there.
         */
        const sr0 = (skillRanks || {})[r.b.name];
        const ladder = [];
        for (const row of ((sr0 && sr0.rows) || [])) {
          if (!(row.delta > 0)) break;
          const shards = row.shards || 0;
          const floor = (row.points || 0) * sflPerPoint + shards * shardSfl;
          if (!(floor > 0)) break;
          ladder.push({ row, shards, floor });
        }
        const chain = ladder.length ? { chainId: `rank:${r.b.name}`, chainSeq: 0 } : {};
        out.push(mk(r.b.name, r.pts * sflPerPoint, r.cat, r.marg,
          `${r.pts}pt · ${r.b.skillTree || "?"}${r.gap ? ` (${r.pts - r.gap}pt skill + ${r.gap}pt in a lower tier to unlock tier ${r.b.skillTier})` : ""} · ${r.pts} × ${sflPerPoint.toFixed(0)} FLOWER XP${canTakeNow ? " · you have the points, take it now" : ""}`,
          { skillFree: false, skillTakeNow: canTakeNow, skillPoints: r.pts, skillTree: r.b.skillTree || null, ...chain }));
        let cseq = 1;
        for (const { row, shards, floor } of ladder) {
          out.push(mk(`${r.b.name} → Level ${row.lvl}`, floor, r.cat, row.delta,
            `${row.points}pt + ${shards} Ascension Shard · ${row.text || ""}`,
            { skillRank: row.lvl, skillPoints: row.points, shards, shardSfl,
              chainId: `rank:${r.b.name}`, chainSeq: cseq++,
              shardNote: `shard valued by the Gold Pickaxe materials (≈${shardSfl.toFixed(2)} FLOWER) — derived, not a market price` }));
        }
      }

      // ── L2 / L3: the next rank of a skill already owned ──
      /*
       * EVERY remaining rank, not just the next one.
       *
       * This offered only `nextLevel`, on the grounds that ranks are sequential — the same reasoning
       * that once limited the ascension ladder to one row, and wrong for the same reason: sequence is
       * a constraint on the PLAN, not a reason to hide the ladder. Level 2 and Level 3 are one chain
       * per skill, so the planner can never place L3 before L2 and the display cannot show it that
       * way either, while you still get to see what the whole upgrade is worth.
       */
      for (const [name, sr] of Object.entries(skillRanks || {})) {
        if (!sr || !sr.nextLevel) continue;              // not owned, or already maxed
        let cseq = 0;
        for (const row of (sr.rows || [])) {
          if (row.lvl < sr.nextLevel) continue;          // already at or past this rank
          /*
           * Deliberately NO tree-tier gate here (a short-lived one was added and removed the same
           * day — "to jsme schválně dávali pryč"). The tier requirement rises as you buy skills,
           * and the plan IS a sequence of purchases that raises it; hiding a rank because the
           * tree is not there TODAY is the same mistake as hiding the ascension ladder was.
           * Sequence lives in chainId/chainSeq; the ladder stays visible.
           */
          if (!(row.delta > 0)) continue;                // a rank that adds nothing is not a buy
          const cat = Object.keys(row.byCat || {})[0] || "crops";
          const shards = row.shards || 0;
          const floor = (row.points || 0) * sflPerPoint + shards * shardSfl;
          if (!(floor > 0)) continue;
          out.push(mk(`${name} \u2192 Level ${row.lvl}`, floor, cat, row.delta,
            `${row.points}pt + ${shards} Ascension Shard \u00b7 ${row.text || ""}`,
            { skillRank: row.lvl, skillPoints: row.points, shards, shardSfl,
              chainId: `rank:${name}`, chainSeq: cseq++,
              // The assumption travels with the row so a consumer cannot show the number without it.
              shardNote: `shard valued by the Gold Pickaxe materials (\u2248${shardSfl.toFixed(2)} FLOWER) \u2014 derived, not a market price` }));
        }
      }
      return out;
    }

    /*
     * ASCENSION EXPANSIONS AND UPGRADES IN THE BUY PATH.
     *
     * They have exactly the shape the rest of the path has: a cost in materials, and an income,
     * because every expansion hands you profit nodes. Leaving them out meant the page could tell
     * you to buy a gold node while an expansion three steps away would have handed you four of
     * them cheaper — which is the comparison the ascension page makes in isolation and nothing
     * else could see.
     *
     * Costs follow the section's own valuation rule, not the marketplace: anything you can BUY is
     * worth its purchase price, and obsidian and oil (which you cannot) are worth what producing
     * them costs. That rule and the numbers behind it come from nodeAcq.prodCost, so this cannot
     * disagree with the ascension page about what an expansion costs.
     *
     * Income is what the nodes it GRANTS earn, taken from nodeAcq.perType — the same per-node
     * figures the NODES page renders. Steps are strictly ORDERED (you cannot do A2 before A1), so
     * they are offered as a prefix of the plan rather than as free-floating options, and each row
     * says which step it is.
     */
    function roadmapAscensionCandidates(settings) {
      const out = [];
      const asc = roadmapState && roadmapState.ascension;
      if (!asc || !Array.isArray(asc.steps) || !asc.nodeAcq) return out;
      const prodCost = asc.nodeAcq.prodCost || {};
      const perType = asc.nodeAcq.perType || {};
      const p2pPrices = roadmapPrices(settings);
      const coinsFree = roadmapCoinsFree(settings);
      const cps = (powerState.exchangeRates && powerState.exchangeRates.coinsPerSFL) || 0;
      // Same rule as the ascension section: produce-only resources at production cost, everything
      // else at its purchase price. A resource we cannot price at all makes the cost a FLOOR, and
      // a floor must not be allowed to win a comparison, so the step is skipped rather than shown
      // cheap.
      const priceRes = (res) => {
        let sfl = 0, unpriced = false;
        for (const [item, qty] of Object.entries(res || {})) {
          if (!qty) continue;
          if (item === "Coins") { if (!coinsFree && cps > 0) sfl += qty / cps; continue; }
          const unit = prodCost[item] > 0 ? prodCost[item] : (p2pPrices[item] || 0);
          if (!(unit > 0)) { unpriced = true; continue; }
          sfl += unit * qty;
        }
        return { sfl, unpriced };
      };
      /*
       * Every step up to ASC_MAX, not just the next one.
       *
       * It used to emit exactly one row, because ascension steps are strictly SEQUENTIAL and the
       * first version let the payback sort order all 82 of them — producing an order you cannot
       * follow (A2 Expansion 32 above A1 Expansion 31). The fix for that is a constraint in the
       * PLANNER, not a shorter list: greedyOrder below may only take the earliest unplaced step, so
       * the whole ladder can be shown while staying buildable.
       *
       * Each row is its own INCREMENT (not cumulative), so the table's running total stays honest.
       * Steps that grant no earning node — island upgrades, decoration-only expansions — cannot be
       * rows of their own, so their cost is rolled into the next earning step and they are named in
       * its text: reaching that expansion means paying for them too.
       */
      const ASC_MAX = settings.ascMax != null ? settings.ascMax : 3;
      let pending = 0; const via = []; let seq = 0;
      for (const st of asc.steps) {
        if (st.asc > ASC_MAX) break;
        const priced = priceRes(Object.assign({}, st.cost, st.extraCost));
        if (priced.unpriced) break;   // cannot price the ladder past here — a floor must not compete
        pending += priced.sfl;
        let marg = 0; const gained = [];
        for (const [node, n] of Object.entries(st.nodesAdded || {})) {
          const d = perType[node];
          if (!d || !n) continue;
          marg += (d.profitPerDay || 0) * n;
          gained.push(`${n}x ${node}`);
        }
        const label = st.asc === 0
          ? (st.kind === "upgrade" ? `Upgrade to ${st.next || "?"}` : `${st.island || "?"} Expansion ${st.expansion}`)
          : (st.kind === "upgrade" ? `Ascension A${st.asc}` : `A${st.asc} · Expansion ${st.expansion}`);
        if (!(marg > 0)) { via.push(label); continue; }   // no income of its own: roll its cost on
        if (!(pending > 0)) { via.length = 0; pending = 0; continue; }
        out.push({
          name: label, type: "Ascension", floor: pending, supply: 0,
          boost: `${gained.join(" + ")}${via.length ? ` · via ${via.join(", ")}` : ""}${st.absLevel ? ` · level ${st.absLevel}` : ""}`,
          clone: { name: label, categories: ["crops"], effects: [], fixedMarginal: marg, has: false, isDisabled: false },
          /*
           * chainId/chainSeq are the generic sequencing hook: within a chain, step N cannot be
           * taken before N-1. Ascension steps are one chain; each rankable skill is another
           * (Level 2 before Level 3). The planner and the display both honour it.
           */
          chainId: "ascension", chainSeq: seq,
          ascStep: { seq: seq++, asc: st.asc, expansion: st.expansion, kind: st.kind, via: via.slice(), nodesAdded: st.nodesAdded || {} },
        });
        via.length = 0; pending = 0;
      }
      return out;
    }

    /*
     * PIGPEN and CAVE TIERS (Cave Dwellers; buildings.ts, upgradeBuilding.ts, caveTiers.ts).
     *
     * Each is a sequential chain like the ascension ladder: the Pigpen, then its L2 and L3 (+3 pigs
     * each — the build seeds 3 starter pigs, a new pig costs 100 coins); the Cave, then tiers II…VIII
     * (+1 Myco Bin each). A step's income is the side model's own day (core/engine/side-values.mjs):
     * three more pigs at the farm's mean pig level, or the cave's day with one more bin minus without
     * — so a bin that only loses money is never offered. Mud does not trade, so it is priced at what
     * a Mud batch costs per Mud beyond what its mushrooms and beetles are worth; Pig Bristles have
     * no price yet, so the tiers that need them end the chain (a floor must not compete).
     */
    const PIGPEN_STEPS = [
      { level: 1, cost: { Coins: 200, Wood: 150, Iron: 10, Gold: 10, Mud: 10 }, pigs: 3 },
      { level: 2, cost: { Coins: 5000 + 300, Wood: 450, Iron: 45, Gold: 35, Crimstone: 12, Mud: 25 }, pigs: 3 },
      { level: 3, cost: { Coins: 37500 + 300, Wood: 2250, Iron: 135, Gold: 90, Crimstone: 50, Oil: 100, Mud: 100 }, pigs: 3 },
    ];
    const CAVE_STEPS = [
      { tier: 1, cost: { Coins: 200, Wood: 20, Stone: 5 } },
      { tier: 2, cost: { Coins: 500, Mud: 80, Wood: 25, Stone: 10 } },
      { tier: 3, cost: { Coins: 1000, Mud: 160, Wood: 50, Stone: 25, Leather: 10 } },
      { tier: 4, cost: { Coins: 2500, Mud: 320, Wood: 75, Stone: 50, Leather: 15 } },
      { tier: 5, cost: { Coins: 5000, Mud: 640, Wood: 100, Stone: 75, "Pig Bristles": 20 } },
      { tier: 6, cost: { Coins: 10000, Mud: 960, Wood: 150, Stone: 100, "Pig Bristles": 30 } },
      { tier: 7, cost: { Coins: 20000, Mud: 1440, Wood: 200, Stone: 150, "Pig Bristles": 40 } },
      { tier: 8, cost: { Coins: 40000, Mud: 2200, Wood: 250, Stone: 200, "Pig Bristles": 50 } },
    ];
    function roadmapCaveCandidates(settings) {
      const out = [];
      const farm = powerState && powerState.farm;
      if (!farm) return out;
      const ctx = roadmapSideCtx(settings, roadmapPrices(settings));
      const st = sideState(ctx);
      const prodCost = (roadmapState && roadmapState.ascension && roadmapState.ascension.nodeAcq && roadmapState.ascension.nodeAcq.prodCost) || {};
      const mudBatch = caveBatch(ctx, st, "Mud", 0);
      const mudUnit = mudBatch.mud > 0 ? Math.max(0, mudBatch.input + mudBatch.dig - mudBatch.gross) / mudBatch.mud : 0;
      const priceRes = (res) => {
        let sfl = 0, unpriced = false;
        for (const [item, qty] of Object.entries(res)) {
          if (item === "Coins") { if (!ctx.coinsFree && ctx.coinsPerSFL > 0) sfl += qty / ctx.coinsPerSFL; continue; }
          const unit = item === "Mud" ? mudUnit : (prodCost[item] > 0 ? prodCost[item] : (ctx.prices[item] || 0));
          if (!(unit > 0)) { unpriced = true; continue; }
          sfl += unit * qty;
        }
        return { sfl, unpriced };
      };
      const costText = (res) => Object.entries(res).map(([k, q]) => `${q} ${k}`).join(", ");
      // Pigpen chain — a pen slot's long run: keep the pig at L15, or raise and trade it in (pigSlot).
      const pigs = farmPigs(farm);
      const pen = (farm.pigpen && Number(farm.pigpen.level)) || (pigs.length ? 1 : 0);
      const slot = pigSlot(ctx, st);
      const perPig = slot.perDay;
      const play = slot.tradeIn ? `raise to L${slot.best.level} and trade in for Bristles` : "keep at L15 for the truffles";
      let seq = 0;
      for (const step of PIGPEN_STEPS) {
        if (step.level <= pen) continue;
        const pr = priceRes(step.cost);
        if (pr.unpriced) break;
        const marg = step.pigs * perPig;
        if (!(marg > 0)) break;
        const name = step.level === 1 ? "Pigpen" : `Pigpen L${step.level}`;
        out.push({ name, type: "Building", floor: pr.sfl, supply: 0,
          boost: `+${step.pigs} prasata (${play}) · ${costText(step.cost)}`,
          clone: { name, categories: ["pigs"], effects: [], fixedMarginal: marg, has: false, isDisabled: false },
          chainId: "pigpen", chainSeq: seq++ });
      }
      // Cave chain
      const bins = farmBins(farm);
      const tier = (farm.cave && Number(farm.cave.tier)) || 0;
      seq = 0;
      for (const step of CAVE_STEPS) {
        if (step.tier <= tier) continue;
        const pr = priceRes(step.cost);
        if (pr.unpriced) break;
        const extra = step.tier - tier;
        const marg = caveDay(ctx, st, bins + extra).net - caveDay(ctx, st, bins + extra - 1).net;
        if (!(marg > 0)) break;
        const name = step.tier === 1 ? "Cave" : `Cave tier ${step.tier}`;
        out.push({ name, type: "Building", floor: pr.sfl, supply: 0,
          boost: `+1 Myco Bin · ${costText(step.cost)}`,
          clone: { name, categories: ["cave"], effects: [], fixedMarginal: marg, has: false, isDisabled: false },
          chainId: "cave", chainSeq: seq++ });
      }
      return out;
    }

    /** Pigs and cave as the farm stands, at the roadmap's prices and coin rule (POWER's PIGS / CAVE panels). */
    function roadmapCavePigs() {
      const ctx = roadmapSideCtx(getRoadmapSettings(powerState.roadmapSettingsRaw), powerState.p2pPrices);
      const r = sideCavePigsNow(ctx);
      // Which of the prices these panels stand on are the owner's hand-entered fallback (the feed lacks them).
      const pr = powerState.p2pPrices || {};
      const manual = Object.entries(CHAPTER_RESOURCE_PRICES.prices).filter(([k, v]) => pr[k] === v).map(([item, price]) => ({ item, price }));
      return {
        manualPrices: manual.length ? { readAt: CHAPTER_RESOURCE_PRICES.readAt, items: manual } : null,
        pigs: r.pigs, pigsNow: r.pigs.reduce((t, p) => t + p.net, 0), truffleValue: r.truffleValue,
        levels: r.levels.map((l) => ({ level: l.level, truffles: l.truffles, feed: l.feed, net: l.net,
          slop: l.feedPick.slop, crop: l.feedPick.crop, cropQty: l.feedPick.cropQty, feeds: l.feedPick.feeds, beetle: l.beetle })),
        recipes: r.recipes.map((b) => ({ recipe: b.recipe, mushrooms: b.mushrooms, beetles: b.beetles, mud: b.mud, gross: b.gross, input: b.input, dig: b.dig, net: b.net })),
        slot: { keep: r.slot.keep, tradeIn: r.slot.tradeIn, perDay: r.slot.perDay, best: r.slot.best,
          cycles: r.slot.cycles.map((c) => ({ level: c.level, bristles: c.bristles, truffles: c.truffles, perDay: c.perDay, total: c.total })) },
        cave: { net: r.cave.net, batchesPerDay: r.cave.batchesPerDay,
          bins: r.cave.bins.map((b) => ({ recipe: b.recipe, dayNet: b.dayNet, mushrooms: b.mushrooms, beetles: b.beetles, mud: b.mud, input: b.input, dig: b.dig, gross: b.gross })) },
      };
    }

    /*
     * "Co koupit, abych s tímhle vůbec mohl začít."
     *
     * The buy path answers "what next", which is only useful for things you already do. A category
     * you do NOT run — greenhouse, chickens, crop machine, pets — never surfaces there, because a
     * boost for it is worth nothing until the category itself is above water, so every such item
     * sinks to the bottom as CONDITIONAL and the question "how do I start?" is never answered.
     *
     * This answers it directly: for each category that is idle or loss-making, find the cheapest set
     * of unowned boosts that flips it POSITIVE, by adding them in best-value-per-FLOWER order and
     * recomputing the category net after each one — the same synergy-aware recompute the buy path
     * uses, so a set that claims to flip the category really does.
     *
     * Two honest outcomes besides a plan: a category can be structurally impossible to price (no
     * capacity at all, e.g. no Greenhouse built — the app cannot buy you a building), and a category
     * can be unflippable with anything on the market. Both are reported as such rather than omitted,
     * because "nothing will fix this" is an answer and an empty row is not.
     */
    /*
     * Net per day for ONE category, whichever kind it is.
     *
     * roadmapCatNet does not handle PLOT categories — crops, fruits and greenhouse go through
     * roadmapPerPlot instead, which is exactly why roadmapItemSituational carries a separate branch
     * for them. Calling roadmapCatNet for everything silently valued all three at zero, so a
     * greenhouse losing 1.73 FLOWER a day looked idle rather than loss-making.
     *
     * For a plot category the product matters, so every product it can grow is tried and the best
     * net wins — the startup question is "what is the best this could do", not "what is it set to".
     */
    function roadmapAnyCatNet(cat, effects, settings) {
      if (!PLOT_CATS[cat]) return roadmapCatNet(cat, effects, settings);
      const l = roadmapCatProductNets(cat, effects, settings);
      return l.length ? l[0].net : 0;
    }
    /*
     * Every product the category can grow, best first — not just the winner.
     *
     * "Should I run the greenhouse" is really "which of Grape / Olive / Rice pays, and by how
     * much"; one aggregate number hides that Olive nets -0.44 where Grape nets -1.73, which is the
     * difference between a near miss and a dead end. So the whole list travels and the caller can
     * show it.
     */
    function roadmapCatProductNets(cat, effects, settings) {
      if (!PLOT_CATS[cat]) return [];
      const table = cat === "crops" ? CROP_GROW_DATA : (cat === "fruits" ? FRUIT_GROW_DATA : GREENHOUSE_GROW_DATA);
      const out = [];
      for (const prod of Object.keys(table)) {
        if ((settings.excludeCats || []).indexOf(prod) >= 0) continue;
        const a = roadmapPerPlot(cat, prod, effects, settings);
        if (!a) continue;
        const plots = Math.min(a.plots, a.maxPlots);
        out.push({ product: prod, net: (a.gpp - a.cpp) * plots, perPlot: a.gpp - a.cpp, plots,
          gross: a.gpp * plots, cost: a.cpp * plots });
      }
      out.sort((x, y) => y.net - x.net);
      return out;
    }
    /** The product that best net came from, for the row to name what you would grow. */
    function roadmapBestCatProduct(cat, effects, settings) {
      const l = roadmapCatProductNets(cat, effects, settings);
      return l.length ? l[0].product : null;
    }

    /*
     * How many animals the buildings could hold, for the counterfactual "if I actually ran this".
     *
     * Formula from the game: buyAnimal.ts getBaseAnimalCapacity = 10 + (level-1)*5, plus 5*level
     * again for a built Chicken Coop (hen house) or Barn Blueprint (barn).
     *
     * CAVEAT, measured and not resolved: on farm 155498 the barn reports level 3, which the formula
     * turns into capacity 20 — while the barn actually holds 35 sheep. So `barn.level` is not the
     * input the formula wants, or capacity is raised by something not modelled here. Rather than
     * ship a ceiling contradicted by the farm in front of it, the formula is treated as a LOWER
     * BOUND: the capacity used is never below what the building demonstrably holds already.
     *
     * The barn is SHARED between cows and sheep, which matters for exactly the question being
     * asked: a barn full of sheep has no room for a cow, and "buy these boosts" would be the wrong
     * answer when the real blocker is livestock.
     */
    function roadmapAnimalCapacity(cat) {
      const farm = powerState.farm || {};
      const built = (n) => findCollectible(farm, n).length > 0;   // all four placement maps
      const base = (lvl) => 10 + (Math.max(1, Number(lvl) || 1) - 1) * 5;
      if (cat === "chickens") {
        const hh = farm.henHouse || {};
        const lvl = Math.max(1, Number(hh.level) || 1);
        const held = Object.keys(hh.animals || {}).length;
        const total = Math.max(base(lvl) + (built("Chicken Coop") ? 5 * lvl : 0), held);
        // What a Chicken Coop would raise the ceiling to — the item is CAPACITY, not just a boost.
        // At hen house level 3 that is +15 birds (20 → 35), which is most of what the item is for.
        const boostedTotal = built("Chicken Coop") ? total : Math.max(base(lvl) + 5 * lvl, held);
        return { total, held, free: 0, shared: null, booster: "Chicken Coop", boostedTotal };
      }
      if (cat === "cows" || cat === "sheep") {
        const bn = farm.barn || {};
        const lvl = Math.max(1, Number(bn.level) || 1);
        const animals = Object.values(bn.animals || {});
        const held = animals.length;
        const mine = animals.filter((a) => (a.type || "").toLowerCase() === (cat === "cows" ? "cow" : "sheep")).length;
        const total = Math.max(base(lvl) + (built("Barn Blueprint") ? 5 * lvl : 0), held);
        // Same capacity-booster shape as the hen house: Barn Blueprint adds 5 × level stalls.
        const boostedTotal = built("Barn Blueprint") ? total : Math.max(base(lvl) + 5 * lvl, held);
        // Free slots are what the OTHER species has left you.
        return { total, held, free: Math.max(0, total - held), mine, shared: "barn", booster: "Barn Blueprint", boostedTotal };
      }
      return null;
    }

    function roadmapStartupPlans(userSettings, byName, catBoostsW) {
      /*
       * THEORETICAL, always — and this is the whole reason the first version answered nothing.
       *
       * Measured efficiency is "how much of the theoretical maximum did you actually harvest", and
       * for an activity you do not do it is 0 by construction. So every figure in a dead category
       * was multiplied by zero: the category net came out at exactly 0.000, every candidate boost
       * showed a gain of 0, nothing could ever flip anything, and the honest-looking verdict
       * "unflippable" was an artefact of the question being asked in the wrong basis.
       *
       * The question here is counterfactual — "IF I started doing this, would it pay?" — so it has
       * to be asked at full efficiency. effOverrides is dropped too: a manual slider parked at 0 for
       * a category you ignore would defeat the same purpose in the same way.
       */
      /*
       * excludeCats is dropped for the same reason as effMode/effOverrides below: the filter means
       * "hide what I don't run from MY tables" — and what the user does not run is EXACTLY what
       * this planner is about. Honoring it made the bar show only "nelze rozjet": chickens
       * (excluded) vanished entirely, and greenhouse — with Rice/Olive/Grape excluded as products —
       * lost its whole product list, fell back to a single "GREENHOUSE" pass over zero products,
       * and reported unflippable. Reproduced live before the fix.
       */
      const settings = Object.assign({}, userSettings, { effMode: "theoretical", effOverrides: null, excludeCats: [] });
      /*
       * Effects must be read from the CLONES, not from powerState.
       *
       * roadmapOwnedEffects filters powerState.boostItems, and this planner toggles `has` on the
       * clones in catBoostsW — so every "what if I owned this" probe changed nothing the net could
       * see, every gain came out as 0, and every category was declared unflippable. The catalogue
       * had 21 unowned greenhouse boosts available the whole time. Same pattern
       * roadmapItemSituational uses, plus the shrine effects roadmapOwnedEffects also folds in.
       */
      const effectsFor = (cat) => (catBoostsW[cat] || [])
        .filter((b) => b.has && !b.isDisabled)
        .flatMap((b) => b.effects.filter((e) => e.cat === cat))
        .concat(_shrineEffectsFor(cat));
      const out = [];
      const { capacity } = powerState;
      const maxP = (settings.maxPrice && settings.maxPrice > 0) ? settings.maxPrice : Infinity;
      const TROLL = 500000;
      for (const [cat, def] of Object.entries(POWER_CATEGORIES)) {
        if (!def || !def.quantifiable) continue;
        if ((settings.excludeCats || []).indexOf(cat) >= 0) continue;
        const owned = effectsFor(cat);
        let nowNet = 0;
        try { nowNet = roadmapAnyCatNet(cat, owned, settings); } catch (e) { continue; }
        if (nowNet > 0.0001) continue;                 // already earning — the buy path covers it

        // No capacity at all is a different problem: you need the building or the animals first,
        // and no marketplace item substitutes for that.
        let count = 0;
        try { count = getCapacityCount(cat, capacity) || 0; } catch (e) { count = 0; }
        /*
         * "Počty dle maxu, ne dle reality" — the owner is right that the counterfactual needs it:
         * with 0 chickens every figure is 0 whatever you buy, so the honest answer is what a FULL
         * hen house would earn. The capacity is swapped for the building maximum while planning and
         * restored afterwards, so nothing else on the page sees it.
         */
        const animalCap = roadmapAnimalCapacity(cat);
        let atMax = count, capRestore = null, adRestore, adSwapped = false, roomBlocked = false;
        if (animalCap) {
          atMax = animalCap.shared === "barn" ? (animalCap.mine || 0) + animalCap.free : animalCap.total;
          // A barn already full of the other species is the real blocker, and boosts cannot fix it.
          roomBlocked = atMax <= 0;
          if (atMax > count) { capRestore = capacity[cat]; capacity[cat] = atMax; }
          /*
           * SYNTHETIC HERD AT LEVEL 15 ("počítej s chickens jen na 15 levelu"). Swapping the COUNT
           * was not enough: yield AND feed AND sickness all iterate capacity.animalDetails — the
           * REAL animals — so on a farm with zero chickens the counterfactual had 20 birds that ate
           * nothing (yield fell back to the count, feed and sickness saw an empty list). Every
           * feed/sickness item then valued 0 (Gold Egg, Fat Chicken, Cluckulator, Sleepy Chicken…),
           * and the "at max" net was overstated by the whole feed bill. The baseline recomputes
           * after the swap so the micro-roadmap starts from 20 hungry level-15 animals, not from 0.
           */
          if (atMax > 0 && capacity.animalDetails) {
            adRestore = capacity.animalDetails[cat]; adSwapped = true;
            capacity.animalDetails[cat] = Array.from({ length: atMax }, () => ({ level: 15 }));
            try { nowNet = roadmapAnyCatNet(cat, owned, settings); } catch (e) {}
          }
        }

        /*
         * Per PRODUCT where the category is a crop choice ("Greenhouse není správně, protože to by
         * mělo být spíš Rice, Olive, Grape"). Starting the greenhouse is not one decision: Rice,
         * Olive and Grape each have their own economics and their own cheapest set of boosts, and a
         * single "GREENHOUSE" plan answers a question nobody asks. Categories without a crop choice
         * make one pass with prod = null and behave exactly as before.
         */
        let prodList = PLOT_CATS[cat]
          ? (() => { try { return roadmapCatProductNets(cat, owned, settings).map((p) => p.product); } catch (e) { return []; } })()
          : [null];
        if (!prodList.length) prodList = [null];
        const summary = ((powerState.categories || {}).catSummaries || {})[cat] || null;

        for (const prod of prodList) {
          // The number this pass optimizes: the chosen product's plots when there is a choice,
          // the category's best otherwise. The greedy loop values candidates against the same target.
          const netFor = (eff) => {
            if (!prod) return roadmapAnyCatNet(cat, eff, settings);
            const a = roadmapPerPlot(cat, prod, eff, settings);
            return a ? (a.gpp - a.cpp) * Math.min(a.plots, a.maxPlots) : 0;
          };
          const nowNetP = prod ? netFor(owned) : nowNet;

          // Candidates: unowned, priced, boost-bearing items that touch this category.
          const cands = [];
          for (const c of (catBoostsW[cat] || [])) {
            if (c.has || c.owned || c.isDisabled) continue;   // owned-but-idle: place/equip it, do not buy it
            if (!(c.floor > 0) || c.floor > TROLL || c.floor > maxP) continue;
            cands.push(c);
          }

          /*
           * The WHOLE catalogue, not the cheapest flip-set. The first version stopped the moment
           * the net crossed zero, which showed one or two items and answered a question the owner
           * did not ask ("Má tam bejt všechno co tu kategorii boostuje"). So the greedy runs until
           * nothing helps any more; where the running net crosses zero stays marked (`crosses`,
           * `flipCost`) so the "minimum to start" is still readable inside the full list.
           */
          const picked = []; let net = nowNetP; let cost = 0;
          const restore = [];
          /*
           * CAPACITY BOOSTERS (Chicken Coop, Barn Blueprint) add STALLS, not an effect — at hen
           * house level 3 the Coop is +15 birds (20 → 35), which is most of what the item costs
           * money for. So its probe (and its pick) grows the synthetic herd too. The recomputing
           * greedy prices that honestly: more unboosted animals eat more, so early on the extra
           * stalls can be worth little — the item rises once the per-animal net turns positive.
           */
          let herdNow = atMax;
          const herd = (n) => Array.from({ length: n }, () => ({ level: 15 }));
          const capBump = (c) => {
            if (!animalCap || animalCap.booster !== c.name) return 0;
            const others = animalCap.total - atMax;   // stalls the other species keeps in a shared barn
            return Math.max(0, animalCap.boostedTotal - others - herdNow);
          };
          const growHerd = (n) => {
            if (capRestore === null) capRestore = capacity[cat];
            capacity[cat] = n;
            if (capacity.animalDetails) capacity.animalDetails[cat] = herd(n);
          };
          if (atMax > 0) {
            for (let guard = 0; guard < 120 && cands.length; guard++) {
              // Value each remaining candidate by what it adds to THIS category right now, then take
              // the best per FLOWER. Recomputed every round, so stacking effects are not double-counted.
              let bi = -1, bestRatio = 0, bestGain = 0;
              for (let i = 0; i < cands.length; i++) {
                const c = cands[i];
                const bump = capBump(c);
                if (bump) growHerd(herdNow + bump);
                c.has = true;
                let after = net;
                try { after = netFor(effectsFor(cat)); } catch (e) {}
                c.has = false;
                if (bump) growHerd(herdNow);
                const gain = after - net;
                if (!(gain > 0)) continue;
                const ratio = gain / c.floor;
                if (ratio > bestRatio) { bi = i; bestRatio = ratio; bestGain = gain; }
              }
              if (bi < 0) break;                          // nothing left that helps
              const c = cands.splice(bi, 1)[0];
              c.has = true; restore.push(c);
              const bump = capBump(c);
              if (bump) { herdNow += bump; growHerd(herdNow); }
              const netBefore = net;
              const step = { name: c.name, floor: c.floor, gain: bestGain,
                boost: (c.boost || "") + (bump ? ` · +${bump} míst (kapacita ${herdNow})` : ""),
                netBefore, type: c.type || null };
              picked.push(step);
              cost += c.floor;
              try { net = netFor(effectsFor(cat)); } catch (e) {}
              /*
               * The running net after this purchase, so a consumer can show WHERE the category stops
               * losing money instead of only the endpoints. "-0.31/day becomes +0.31/day for 192
               * FLOWER" hides which single item crosses zero, which is the one you would buy first if
               * you only bought one.
               */
              step.netAfter = net;
              step.cumCost = cost;
              step.crosses = step.netBefore <= 0 && net > 0;
            }
          }
          for (const c of restore) c.has = false;         // never leak state into the buy path

          /*
           * "Cannot be flipped" and "cannot be PRICED" are different answers and looked identical.
           * Flowers are the case: the category produces ~8 units a day and no flower has a price in
           * the p2p feed at all, so its FLOWER figure is structurally 0 and no boost can ever move it.
           * Reporting that as unflippable blames the farm for a gap in the price data.
           */
          let produces = 0, grosses = 0;
          try {
            const pr = prod || getDefaultProduct(cat);
            const ab = applyBoosts(cat, pr, capacity, owned);
            produces = (ab && ab.unitsPerDay) || 0;
            grosses = unitToSfl(produces, getPriceProduct(cat, pr), roadmapPrices(settings)) || 0;
          } catch (e) {}
          const unpriced = produces > 0 && !(grosses > 0);

          out.push({
            cat, product: prod || null,
            label: prod ? prod.toUpperCase() : (def.label || cat),
            count, nowNet: nowNetP, unpriced, unitsPerDay: produces,
            // What the figures assume you would run, and where that ceiling comes from.
            atMax, capacity: animalCap, roomBlocked,
            // Which product the figures assume, when the category has a choice.
            // Every product, best first, both as it stands now and after the plan's purchases.
            productsBefore: (() => { try { return roadmapCatProductNets(cat, owned, settings); } catch (e) { return []; } })(),
            picked, cost, net,
            // What the cheapest start costs: cumulative cost at the row where the net crosses zero.
            flipCost: (picked.find((x) => x.crosses) || {}).cumCost ?? null,
            // Why it is not actionable, when it is not.
            blocked: unpriced ? "unpriced" : roomBlocked ? "no-room" : (atMax <= 0 ? "capacity" : (net <= 0 ? "unflippable" : null)),
            flips: net > 0 && picked.length > 0,
          });
        }
        if (capRestore != null) capacity[cat] = capRestore;   // and never leak the inflated capacity
        if (adSwapped) capacity.animalDetails[cat] = adRestore;   // nor the synthetic herd
      }
      // Cheapest route to a working category first — that is the one worth starting.
      out.sort((a, b) => {
        if (a.flips !== b.flips) return a.flips ? -1 : 1;
        if (a.flips) return a.cost - b.cost;
        return (a.blocked === "capacity" ? 1 : 0) - (b.blocked === "capacity" ? 1 : 0);
      });
      return out;
    }

    // ── flowers.html 17378-17431: roadmapNodeCandidates ──
    /*
     * NODE_PRICES is keyed by farm key and LABELLED for display ("Stone", "Gold"), but
     * farmActivity uses the game's node names ("Stone Rock Bought", "Gold Rock Bought"). Reading
     * the label straight would have found nothing and read every count as 0, i.e. quietly quoted
     * every node at its first-purchase price. Verified against farm 155498's farmActivity keys.
     */
    const NODE_ACTIVITY_NAME = {
      trees: "Tree", stones: "Stone Rock", iron: "Iron Rock", gold: "Gold Rock",
      crimstones: "Crimstone Rock", oilReserves: "Oil Reserve", lavaPits: "Lava Pit",
      crops: "Crop Plot", fruitPatches: "Fruit Patch", flowers: "Flower Bed",
    };
    function roadmapNodeCandidates(settings) {
      const out = [];
      const { capacity, exchangeRates, farm } = powerState;
      const p2pPrices = roadmapPrices(settings);
      /*
       * Node income comes from nodeAcq, which the ascension section serves and the NODES page
       * renders. Without it there are NO node rows — deliberately. Falling back to a locally
       * derived margin is what made this page disagree with the other two by up to 3.3x, and a
       * silent wrong number is worse than a visibly missing one.
       */
      const ascNodeAcq = (roadmapState && roadmapState.ascension && roadmapState.ascension.nodeAcq) || null;
      if (!ascNodeAcq || !ascNodeAcq.perType) return out;
      /*
       * Obsidian at the price the NODES page and the ascension plan use: nodeAcq's production
       * cost. This priced it at the p2p listing (~16 FLOWER) while those two used ~1.8, so a Gold
       * node read 1,344 FLOWER and 4.7 years here against ~150 and 193 days there. The listing is
       * not a price you can realise: obsidian sells about once a week, which is why its own income
       * is capped at one sale a week. Surplus obsidian is worth what it costs to make.
       */
      const obsRule = Object.values(ascNodeAcq.perType).find((p) => p && p.buyRule && p.buyRule.obsidianSfl > 0);
      const obsidianP = obsRule ? obsRule.buyRule.obsidianSfl : 0;
      if (!(obsidianP > 0)) return out;               // can't price Obsidian → skip node actions
      const sunstoneP = obsidianP * 3;                 // 1 Sunstone = 3 Obsidian
      const coinsFree = roadmapCoinsFree(settings);
      const er = coinsFree ? Object.assign({}, exchangeRates, { coinsPerSFL: Infinity }) : exchangeRates;
      const coinSfl = (coins) => coinsFree ? 0 : (er.coinsPerSFL > 0 ? coins / er.coinsPerSFL : 0);
      // islandType and BASE_NODE_COUNTS were only here to guess the purchase count; farmActivity
      // carries it, so neither is needed.
      // `obsidian`: how much of it the action consumes — the planner rations it (wealth-plan.mjs).
      const mkItem = (name, cost, cat, marg, desc, obsidian) => ({ name, type: "Node", floor: cost, boost: desc, supply: 0,
        res: obsidian > 0 ? { obsidian } : undefined,
        clone: { name, categories: [cat], effects: [], fixedMarginal: marg, has: false, isDisabled: false } });
      const MERGEKEY_CAT = { trees: "trees", stones: "stone", iron: "iron", gold: "gold" };
      const cyclesFor = (cat) => { const oeff = roadmapOwnedEffects(cat); const ab = applyBoosts(cat, getDefaultProduct(cat), capacity, oeff); return ab.effectiveCycle > 0 ? 86400 / ab.effectiveCycle : 0; };

      /*
       * A. Obsidian merges. The GAIN comes from nodeAcq.merge, not from a local
       * cycles x price x eff product.
       *
       * Measured on farm 155498, the two bases disagreed by 0.19x to 3.33x per node type (Tree
       * 0.43/day here against 2.29 there, Crimstone 1.13 against 0.34), so the buy path was ranking
       * node actions on numbers the NODES page and the ascension plan both contradicted. nodeAcq is
       * the source those two already share, and it derives the figure from the power engine's own
       * category totals instead of re-deriving it.
       */
      const acqMerge = {};
      for (const m of (ascNodeAcq.merge || [])) acqMerge[m.mergeKey] = m;
      for (const [mk, mc] of Object.entries(MERGE_COSTS)) {
        const cat = MERGEKEY_CAT[mk]; const fk = RES_FARMKEY[cat]; if (!cat || !fk) continue;
        const tiers = countNodeTiers(farm[fk] || {});
        const am = acqMerge[mk];
        if (!am) continue;
        const label = (typeof NODE_PRICES !== "undefined" && NODE_PRICES[mk] && NODE_PRICES[mk].label) || cat;
        const nT2 = Math.floor((tiers.t1 || 0) / 4);
        const costT2 = mc.t2.obsidian * obsidianP + coinSfl(mc.t2.coins);
        const gainT2 = (am.merges.find((x) => x.tier === 2) || {}).gainPerDay || 0;
        if (gainT2 > 0) for (let i = 0; i < Math.min(nT2, 20); i++) out.push(mkItem("Merge " + label + " \u2192 tier 2", costT2, cat, gainT2, "4\u00d7 t1 \u2192 t2 \u00b7 +0.5/cycle \u00b7 " + mc.t2.obsidian + " Obsidian" + (coinsFree ? "" : " + " + (mc.t2.coins / 1000) + "k coins"), mc.t2.obsidian));
        const nT3 = Math.floor((tiers.t2 || 0) / 4);
        const costT3 = mc.t3.obsidian * obsidianP + coinSfl(mc.t3.coins);
        const gainT3 = (am.merges.find((x) => x.tier === 3) || {}).gainPerDay || 0;
        if (gainT3 > 0) for (let i = 0; i < Math.min(nT3, 10); i++) out.push(mkItem("Merge " + label + " \u2192 tier 3", costT3, cat, gainT3, "4\u00d7 t2 \u2192 t3 \u00b7 +0.5/cycle \u00b7 " + mc.t3.obsidian + " Obsidian" + (coinsFree ? "" : " + " + (mc.t3.coins / 1000) + "k coins"), mc.t3.obsidian));
      }

      // B. Buy new nodes with Sunstone (next 8 per resource; escalating cost).
      if (typeof NODE_PRICES !== "undefined") for (const [nk, np] of Object.entries(NODE_PRICES)) {
        // mineable/tree nodes only; the PLAN page also buys crop plots and fruit patches
        const cat = np.catId; if (!RES_FARMKEY[cat] && !(settings.planRule && (cat === "crops" || cat === "fruits"))) continue;
        /*
         * Escalation reads the game's own purchase counter, not a guess.
         *
         * This used `tiers.effective - BASE_NODE_COUNTS[island]`, which asks "how many more do I
         * have than a fresh island of this type starts with" and calls the answer "bought". That
         * counts nodes an EXPANSION granted as purchases, and it depends on a hand-maintained
         * base table. getResourcePrice reads farmActivity["<Node> Bought"], so that is what the
         * price escalates on — the same input nodeAcq uses, so the buy path and the NODES page
         * cannot price the same node differently.
         *
         * On farm 155498 the two rules happen to agree for all ten node types (bought ==
         * effective - base there), so this fixes no visible number today; it diverges as soon as
         * expansions hand out nodes at a rate the base table does not predict.
         */
        const purchased = Math.floor(Number((farm.farmActivity || {})[`${NODE_ACTIVITY_NAME[nk] || np.label} Bought`]) || 0);
        // Same source as the merges above and as the NODES page: what ONE node of this category
        // actually nets per day, already carrying the measured efficiency.
        const acqNode = ascNodeAcq.perType[NODE_ACTIVITY_NAME[nk] || np.label];
        const marg = acqNode ? (acqNode.profitPerDay || 0) : 0;
        if (!(marg > 0)) continue;
        // As deep as the NODES page looks (nodeAcq BUY_DEPTH): with obsidian at production cost
        // several purchases per type pay back well inside the horizon, and a cut at three stopped
        // the plan early for no reason. Each costs more than the last, so the plan stops by itself.
        for (let i = 0; i < (settings.planRule ? 25 : 8); i++) {
          const nextSun = np.base + (purchased + i) * np.increase;
          out.push(mkItem("Buy " + np.label + " node", nextSun * sunstoneP, cat, marg, "+1 node \u00b7 " + nextSun + " Sunstone (" + (nextSun * 3) + " Obsidian)", nextSun * 3));
        }
      }
      return out;
    }


    // ── flowers.html 17432-17560: roadmapSimulate ──
    function roadmapSimulate(settings, startIncome) {
      const { byName, catBoostsW } = roadmapBuildClones();
      const missing = roadmapBuildMissing(byName, settings);
      const econ = [], cosmetic = [], untradeable = [], tail = [];
      let noBoostCount = 0;
      const TROLL = 500000; // floors above this are troll listings / no real liquidity (SFL supply ~50M)
      const maxP = (settings.maxPrice && settings.maxPrice > 0) ? settings.maxPrice : Infinity;
      for (const m of missing) {
        if (!(m.floor > 0) || m.floor > TROLL) { untradeable.push(m); continue; }
        if (!m.clone) { noBoostCount++; continue; } // no boost at all (pure decoration) → not part of the profit roadmap
        if (m.floor > maxP) { tail.push(m); continue; }
        const economic = !m.clone.isDisabled && m.clone.categories.some(c => POWER_CATEGORIES[c] && (POWER_CATEGORIES[c].quantifiable || POWER_CATEGORIES[c].side));
        if (economic) econ.push(m); else cosmetic.push(m);
      }
      // Fold in node expansion / Obsidian-merge actions (respect the price cap).
      const nodeCands = roadmapNodeCandidates(settings);
      for (const nc of nodeCands) { if (nc.floor > 0 && nc.floor <= maxP) econ.push(nc); }
      /*
       * Skills and ascension ranks, folded in on the same terms. A skill whose point you
       * ALREADY HAVE has floor 0, so the `> 0` guard the nodes use would drop exactly the rows
       * that matter most — free income belongs at the front of the order, not off it.
       */
      const skillCands = roadmapSkillCandidates(settings, byName, catBoostsW);
      // The PLAN page keeps skills in their own section: points come from levels, not from the wallet.
      if (!settings.planRule) for (const sc of skillCands) { if (sc.floor <= maxP) econ.push(sc); }
      // Ascension expansions and upgrades, on the same terms.
      for (const ac of roadmapAscensionCandidates(settings)) { if (ac.floor <= maxP) econ.push(ac); }
      // Pigpen levels and cave tiers, on the same terms.
      for (const cc of roadmapCaveCandidates(settings)) { if (cc.floor <= maxP) econ.push(cc); }
      // An unchecked activity is out of the plan altogether, not listed as worth 0.
      const _off = settings.excludeCats || [];
      for (let i = econ.length - 1; i >= 0; i--) {
        const cats = econ[i].clone.categories || [];
        if (cats.length && cats.every((c) => _off.indexOf(c) >= 0)) econ.splice(i, 1);
      }
      /*
       * BUDS currently listed on the marketplace (settings.budFloors, { "<id>": floor } — the page
       * fetches it, compute cannot read the marketplace DB). Each is 1-of-1. Only the BUD_CANDIDATES
       * best by FLOWER/day per FLOWER of price are offered: hundreds are listed, most are a worse
       * copy of a better one, and every candidate costs the planner a value call per step.
       */
      _budCands = [];
      {
        const BUD_CANDIDATES = 30;
        const ownedIds = new Set(Object.keys((powerState.farm && powerState.farm.buds) || {}));
        const scored = [];
        for (const [idStr, fl] of Object.entries(settings.budFloors || {})) {
          const floor = parseFloat(fl) || 0;
          if (!(floor > 0) || floor > TROLL || floor > maxP || ownedIds.has(idStr)) continue;
          const bud = decodeBud(parseInt(idStr, 10));
          if (!bud) continue;
          // categories = the planner's re-valuation group: a bud's worth moves only with other buds.
          const clone = { name: "Bud #" + bud.id, categories: ["buds"], effects: [], has: false, isDisabled: false, bud };
          const v = roadmapBudMarginal(clone, settings);
          if (v > 0) scored.push({ v, floor, bud, clone });
        }
        scored.sort((a, b) => (b.v / b.floor) - (a.v / a.floor));
        for (const x of scored.slice(0, BUD_CANDIDATES)) {
          _budCands.push(x.clone);
          econ.push({ name: x.clone.name, type: "Bud", floor: x.floor, supply: 1, budId: x.bud.id,
            boost: budBoostText(x.bud), budTraits: `${x.bud.type} · ${x.bud.stem} · ${x.bud.aura} aura`, clone: x.clone });
        }
      }
      /*
       * SCENARIOS — activities the farm does not run yet, switched on by the user.
       *
       * These rows do not exist in the buy path by construction: a boost on a dead category is
       * worth nothing until the category is above water, so it never becomes a candidate and the
       * question "what do I buy to START this" can never be answered by filtering what is already
       * here. That is why the toggle has to change what goes INTO the simulation.
       *
       * Once folded in they are ordinary rows: same ranking, same cumulative FLOWER/day — which
       * starts lower, because you pay before the activity earns, and climbs as the enabling
       * purchases land. That progression IS the answer.
       */
      const scen = settings.scenarios || [];
      if (scen.length) {
        /*
         * Plans are per PRODUCT now (Rice / Olive / Grape, not one GREENHOUSE), and a category-wide
         * toggle — or two products of the same greenhouse — selects plans whose cheapest sets
         * overlap. The same item must not enter the buy path twice, so first plan wins.
         */
        const scenSeen = new Set();
        for (const plan of roadmapStartupPlans(settings, byName, catBoostsW)) {
          if (!scen.includes(plan.cat) && !scen.includes(plan.product)) continue;
          for (const x of (plan.picked || [])) {
            const src = byName[x.name];
            if (!src || src.has || src.owned || x.floor > maxP) continue;
            if (scenSeen.has(x.name)) continue;
            scenSeen.add(x.name);
            /*
             * A SYNTHETIC clone carrying fixedMarginal, not the real one.
             *
             * Passing the real clone put the row in and the simulator threw it straight back out:
             * roadmapItemValue prices it against the CURRENT farm, where the category is dead, so
             * the marginal is 0 and `m.marginal > 0` drops it — the very reason these rows are
             * missing from the buy path in the first place. The gain that matters is the one the
             * scenario computes (theoretical, at max capacity), which is what x.gain already is.
             */
            econ.push({ name: x.name, type: "Scenario", floor: x.floor, supply: 0,
              boost: `${plan.label}: ${x.boost || ""}`.trim(),
              clone: { name: x.name, categories: [plan.cat], effects: [], fixedMarginal: x.gain,
                has: false, isDisabled: false },
              scenarioCat: plan.cat });
          }
        }
      }
      // Skills are NOT part of the buy path (Visual / Table) — they live in their own Skills tab. They cost
      // skill POINTS, not FLOWER, so they don't belong in a FLOWER reinvestment-ordered buy order.
      tail.sort((a, b) => a.floor - b.floor);
      const tailCost = tail.reduce((s, m) => s + m.floor, 0);
      // Snapshot the original owned state so we can re-simulate any order from scratch.
      const origHas = [];
      for (const cat of Object.keys(catBoostsW)) for (const c of catBoostsW[cat]) origHas.push([c, c.has]);
      for (const nc of nodeCands) origHas.push([nc.clone, nc.clone.has]);
      for (const c of _budCands) origHas.push([c, c.has]);
      const resetClones = () => { for (const [c, h] of origHas) c.has = h; };

      const econPos = [], situational = [];
      for (const m of econ) {
        m.marginal = roadmapItemValue(m.clone, catBoostsW, settings);
        if (m.marginal > 0) { econPos.push(m); continue; }
        const sit = roadmapItemSituational(m.clone, catBoostsW, settings);
        if (sit.value > 0.0001) { m.sitValue = sit.value; m.sitReason = sit.reason; situational.push(m); }
        else cosmetic.push(m);
      }
      situational.sort((a, b) => (a.floor / (a.sitValue || 1e-9)) - (b.floor / (b.sitValue || 1e-9)));

      /*
       * The buy path, by FLOWER IN HAND at the horizon (wealth-plan.mjs). Replaces a payback-greedy
       * order refined by adjacent swaps on GROSS income: it never subtracted what was spent, so the
       * horizon changed nothing and every candidate was bought (133 on the reference farm, 74 of
       * them losing money within five years). Now a purchase has to pay for itself — net of the
       * resale value the NFT still has at the horizon — or it is listed as "not within N years".
       * Income that the repay plan withdraws to BTC is not reinvested.
       */
      const H = (settings.horizonYears || 5) * 365;
      const withdrawPerDay = Math.max(0, settings.withdrawPerDay || 0);
      for (const m of econPos) m.price = m.floor;
      resetClones();
      // Obsidian is made at a limited rate (nodeAcq measures it): node buys and merges are rationed
      // to it, or top up from the market at the p2p price when that leaves more FLOWER.
      const nodeAcqR = (roadmapState && roadmapState.ascension && roadmapState.ascension.nodeAcq) || null;
      const obsRule = nodeAcqR && Object.values(nodeAcqR.perType || {}).find((x) => x && x.buyRule && x.buyRule.obsidianSfl > 0);
      const resources = nodeAcqR ? { obsidian: {
        stock: parseFloat(((powerState.farm || {}).inventory || {}).Obsidian) || 0,
        perDay: nodeAcqR.obsidianPerDay || 0,
        market: (powerState.p2pPrices || {}).Obsidian || 0,
        unitCost: obsRule ? obsRule.buyRule.obsidianSfl : 0,
      } } : {};
      const plan = planByWealth(econPos, {
        startIncome, withdrawPerDay, horizonDays: H, driftOverride: settings.nftDriftPerYear, resources,
        // The PLAN page (core/sections/plan.mjs): by payback, up to its red line, a share taken out.
        ...(settings.planRule || {}),
        // Under +10 % of its price by the horizon does not count as paying back (owner's rule).
        minReturn: 0.1,
        valueOf: (m) => roadmapItemValue(m.clone, catBoostsW, settings),
        buy: (m) => { m.clone.has = true; },
        unbuy: (m) => { m.clone.has = false; },
        // What an item interacts with: its categories. Re-valuation and bundles stay inside them.
        groups: (m) => m.clone.categories,
      });
      resetClones();

      // DISPLAY: +FL/day is each item's value vs your CURRENT farm (m.marginal), so it does not
      // depend on what is bought first. ETA, FL/day and Σ cost follow the plan.
      const itemFields = (m) => ({ skillFree: m.skillFree, skillPoints: m.skillPoints, skillTakeNow: m.skillTakeNow, skillRank: m.skillRank, shards: m.shards, shardSfl: m.shardSfl, shardNote: m.shardNote, skillTree: m.skillTree, skillTier: m.skillTier, chainId: m.chainId, chainSeq: m.chainSeq, scenarioCat: m.scenarioCat, budId: m.budId, budTraits: m.budTraits });
      const timeline = [];
      for (const s of plan.steps) {
        const m = s.c, bm = Math.max(0, m.marginal || 0);
        timeline.push({ name: m.name, type: m.type, boost: m.boost, floor: m.floor, marginal: bm, roi: bm > 0 ? m.floor / bm : Infinity, atDay: s.atDay, rateAfter: s.rate, kind: "econ", horizonGain: s.horizonGain, resale: s.resale, bundle: s.bundle, payback: s.payback, gainThen: s.gain, swept: s.swept, cats: m.clone.categories, ...itemFields(m) });
      }
      let rate = plan.steps.length ? plan.steps[plan.steps.length - 1].rate : (startIncome > 0 ? startIncome : 0);
      let cumDays = plan.days;
      const econSteps = timeline.length;
      const econCost = timeline.reduce((s, t) => s + t.floor, 0);
      const finalRate = rate;
      const optGainPct = 0;

      cosmetic.sort((a, b) => a.floor - b.floor);
      for (const m of cosmetic) {
        const days = rate > 0 ? m.floor / rate : Infinity;
        cumDays += days;
        timeline.push({ name: m.name, type: m.type, boost: m.boost, floor: m.floor, marginal: 0, roi: Infinity, atDay: cumDays, rateAfter: rate, kind: "cosmetic", reason: (m.clone && m.clone.noValueReason) || null });
      }
      const totalCost = timeline.reduce((s, t) => s + t.floor, 0);
      // Worthwhile core: the good-payback buys (the ones actually worth doing) vs the expensive long tail.
      const CORE_ROI_DAYS = 730; // 2 years
      let coreCost = 0, coreMarg = 0, coreCount = 0, coreDays = 0;
      for (const t of timeline) {
        if (t.kind !== "econ") continue;
        if (t.roi <= CORE_ROI_DAYS) { coreCost += t.floor; coreMarg += t.marginal; coreCount++; coreDays = Math.max(coreDays, t.atDay); }
      }
      const coreRate = (startIncome > 0 ? startIncome : 0) + coreMarg;
      // One list in three blocks: the plan in PLAN order, then what does not pay back within the
      // horizon, then the conditional rows (boosts on an activity you do not run profitably yet).
      const planRows = plan.steps.map((s) => {
        const m = s.c, bm = Math.max(0, m.marginal || 0);
        return { name: m.name, type: m.type, boost: m.boost, floor: m.floor, value: bm, roi: bm > 0 ? m.floor / bm : Infinity, status: "plan", horizonGain: s.horizonGain, resale: s.resale, cumCost: s.cumCost, rateAfter: s.rate, atDay: s.atDay, bundle: s.bundle, ...itemFields(m) };
      });
      const rest = [];
      for (const x of plan.left) {
        const m = x.c, bm = Math.max(0, m.marginal || 0);
        rest.push({ name: m.name, type: m.type, boost: m.boost, floor: m.floor, value: bm, roi: bm > 0 ? m.floor / bm : Infinity, status: "beyond", horizonGain: x.horizonGain, gainThen: x.gain, cats: m.clone.categories, ...itemFields(m) });
      }
      rest.sort((a, b) => a.roi - b.roi);
      const conditional = situational.map((m) => ({ name: m.name, type: m.type, boost: m.boost, floor: m.floor, value: m.sitValue, roi: m.sitValue > 0 ? m.floor / m.sitValue : Infinity, status: "conditional", reason: m.sitReason, cats: m.clone.categories }));
      conditional.sort((a, b) => a.roi - b.roi);
      /*
       * Outside the plan a chain still has to read in ladder order (you cannot take a skill's
       * Level 3 before its Level 2, or A2 before A1): each row is placed by its PREFIX payback —
       * cost of every step up to it over the gain of all of them — made strictly increasing along
       * the chain. Each row still displays its own cost, gain and payback.
       */
      const chains = {};
      for (const r of rest) if (r.chainId) (chains[r.chainId] = chains[r.chainId] || []).push(r);
      if (Object.keys(chains).length) {
        for (const rows of Object.values(chains)) {
          rows.sort((a, b) => a.chainSeq - b.chainSeq);
          let cost = 0, gain = 0, worst = 0;
          for (const r of rows) {
            cost += r.floor; gain += r.value;
            const prefix = gain > 0 ? cost / gain : Infinity;
            worst = Math.max(worst, prefix);
            r.sortRoi = worst + r.chainSeq * 1e-9;
            r.prefixRoi = prefix;
            r.prefixCost = cost;
          }
        }
        for (const r of rest) if (r.sortRoi == null) r.sortRoi = r.roi;
        rest.sort((a, b) => a.sortRoi - b.sortRoi);
      }
      const ranked = planRows.concat(rest, conditional);
      return { timeline, ranked, coreCount, coreCost, coreRate, coreDays, econSteps, cosmeticCount: cosmetic.length, econCost, untradeable, tail, tailCost, noBoostCount, situational, startRate: startIncome, finalRate, totalDays: cumDays, totalCost, optGainPct, horizonYears: (settings.horizonYears || 5),
        wealth: plan.wealth, cashAtHorizon: plan.cash, resaleAtHorizon: plan.resale, withdrawPerDay, beyondCount: plan.left.length };
    }


    // ── flowers.html 16144-16166: roadmapProductBreakdown + roadmapProductNet ──
    function roadmapProductBreakdown(cat, product, settings) {
      const { capacity, exchangeRates, stockMods } = powerState;
      const p2pPrices = roadmapPrices(settings);
      const er = roadmapCoinsFree(settings) ? Object.assign({}, exchangeRates, { coinsPerSFL: Infinity }) : exchangeRates;
      const ownedEff = roadmapOwnedEffects(cat);
      if (ROADMAP_MINING_CATS.indexOf(cat) >= 0) return roadmapCatBreakdown(cat, ownedEff, settings);
      let gross = 0, cost = 0;
      try {
        const ab = applyBoosts(cat, product, capacity, ownedEff);
        gross = unitToSfl(ab.unitsPerDay, getPriceProduct(cat, product), p2pPrices) || 0;
        if (cat === "crops" || cat === "fruits" || cat === "greenhouse" || cat === "flowers") {
          cost += (calcSeedCostPerDay(cat, product, capacity, er, stockMods, ownedEff, p2pPrices).costPerDay) || 0;
        }
        // Seed-restock cap: you can only plant restocksPerDay × Betty-restock seeds/day of a crop.
        if (cat === "crops") {
          const theoSeedsPerDay = getCapacityCount("crops", capacity) * (ab.effectiveCycle > 0 ? 86400 / ab.effectiveCycle : 0);
          const capSeeds = (settings.restocksPerDay || 2) * (cmGetSeedRestockCount(powerState.farm, product) || 0);
          if (theoSeedsPerDay > 0 && capSeeds < theoSeedsPerDay) { const sf = capSeeds / theoSeedsPerDay; gross *= sf; cost *= sf; }
        }
      } catch {}
      return { gross, cost, net: gross - cost };
    }
    function roadmapProductNet(cat, product, settings) { return roadmapProductBreakdown(cat, product, settings).net; }


    // ── flowers.html 16182-16206: roadmapSaltBreakdown ──
    function roadmapSaltBreakdown(settings) {
      const { farm, p2pPrices, exchangeRates } = powerState;
      const sf = farm && farm.saltFarm;
      if (!sf || !sf.nodes) return null;
      const nodes = Object.values(sf.nodes);
      if (nodes.length === 0) return null;
      const cyc = nodes.map(x => (x.salt && x.salt.nextChargeAt && x.salt.claimedAt) ? (x.salt.nextChargeAt - x.salt.claimedAt) : 0).filter(v => v > 0).sort((a, b) => a - b);
      let cycleMs = cyc.length ? cyc[Math.floor(cyc.length / 2)] : 6 * 3600000;
      cycleMs = Math.min(48 * 3600000, Math.max(3600000, cycleMs));
      const rakesPerDay = nodes.length * (86400000 / cycleMs);
      let yieldPerRake = 10, coinMult = 1;
      try { yieldPerRake = computeSaltYieldPerRake(farm); } catch {}
      try { coinMult = computeSaltRakeCoinMult(farm); } catch {}
      const gross = rakesPerDay * yieldPerRake * (p2pPrices["Salt"] || 0);
      const coinSFL = roadmapCoinsFree(settings) ? 0 : (exchangeRates.coinsPerSFL > 0 ? (SALT_RAKE_COST.coins * coinMult) / exchangeRates.coinsPerSFL : 0);
      let matSFL = 0;
      for (const [m, q] of Object.entries(SALT_RAKE_COST.materials)) matSFL += (p2pPrices[m] || 0) * q;
      const cost = rakesPerDay * (coinSFL + matSFL);
      return { gross, cost, net: gross - cost };
    }

    // ── flowers.html: roadmapSkillExtraFlow + roadmapSkillBreakdown (moved verbatim; the page and
    // section=roadmap's skills rows both use them) ──
    function roadmapSkillExtraFlow(clone, settings) {
      const flow = [], tags = [];
      if (!clone || !clone.effects) return { flow, tags };
      const er = powerState.exchangeRates || {}, cps = er.coinsPerSFL > 0 ? er.coinsPerSFL : 0;   // 0 = coins unpriced
      const cap = powerState.capacity, p2p = roadmapPrices(settings), sm = powerState.stockMods || {};
      const ef = (cat) => roadmapEffFactor(cat, settings);
      const lblOf = (cat) => (POWER_CATEGORIES[cat] && POWER_CATEGORIES[cat].label) || cat;
      const toolCost = (cat) => { try { const r = calcToolCostPerDay(cat, cap, er, p2p, sm, false); return r.freeTool ? 0 : (r.costPerDay || 0); } catch (e) { return 0; } };
      const catCost = (cat) => { try { return Math.max(0, roadmapCatBreakdown(cat, roadmapOwnedEffects(cat), Object.assign({}, settings, { coinsFree: false })).cost || 0); } catch (e) { return 0; } };
      const chopsPerDay = (cat) => { try { return (miningToolsPerDay(cat, cap) || 0) * ef(cat); } catch (e) { return 0; } };
      const TOOLCAT = { "axe": "trees", "pickaxe": "stone", "stone pickaxe": "stone", "iron pickaxe": "iron", "gold pickaxe": "gold" };
      const SEEDWORD = { "fruit": "fruits", "flower": "flowers", "crop": "crops", "greenhouse": "greenhouse" };
      const tagMisc = (raw) => tags.push({ group: "misc", text: raw });
      for (const e of clone.effects) {
        const raw = (e.raw || "").trim(); let m;
        if (e.type === "cost_reduction" && ROADMAP_MINING_CATS.indexOf(e.cat) >= 0) {
          /*
           * COIN portion only. `toolCost(cat)` is the whole per-day tool bill — coins AND the
           * wood/stone/iron a pickaxe is crafted from — but these skills discount the coin
           * price alone. power-helpers names the variable `coinDiscount` and applies it to
           * `tool.coins`; a Stone Pickaxe is 20 coins + 3 Wood + 5 Stone, so cutting 20% off
           * everything came out ~30x too high. Frugal Miner read +10.00/day here while the
           * Power page's calcBoostValue said +0.31 for the same skill on the same farm.
           */
          let coinsPerDay = 0;
          try {
            const ti = calcToolCostPerDay(e.cat, cap, er, p2p, sm, false);
            if (!ti.freeTool && cps > 0) coinsPerDay = ((ti.baseCoins || 0) * (ti.toolsPerDay || 0)) / cps;
          } catch (err) {}
          const sv = coinsPerDay * (e.value || 0) * ef(e.cat);
          if (sv > 1e-6) flow.push({ label: lblOf(e.cat) + " tools saved", delta: sv, kind: "cost" }); else tagMisc(raw);
          continue;
        }
        if ((m = raw.match(/-\s*(\d+(?:\.\d+)?)\s*%\s*([A-Za-z ]+?)\s*seeds?\s*cost/i))) {
          const pct = parseFloat(m[1]) / 100, cat = SEEDWORD[m[2].trim().toLowerCase().split(" ")[0]] || "crops";
          const sv = catCost(cat) * pct * ef(cat);
          if (sv > 1e-6) flow.push({ label: lblOf(cat) + " seeds saved", delta: sv, kind: "cost" }); else tagMisc(raw);
          continue;
        }
        if ((m = raw.match(/-\s*(\d+(?:\.\d+)?)\s*%\s*([A-Za-z ]+?)\s*cost/i))) {
          const pct = parseFloat(m[1]) / 100, cat = TOOLCAT[m[2].trim().toLowerCase()] || null;
          if (cat) { const sv = toolCost(cat) * pct * ef(cat); if (sv > 1e-6) flow.push({ label: lblOf(cat) + " tools saved", delta: sv, kind: "cost" }); else tagMisc(raw); continue; }
        }
        if (/Coins?/i.test(raw) && (m = raw.match(/(?:(\d+(?:\.\d+)?)\s*%\s*chance\s*)?\+?\s*(\d+)\s*Coins?/i)) && parseFloat(m[2]) > 0 && /chop|tree|mine|rock|stone|iron|gold/i.test(raw)) {
          const chance = m[1] ? parseFloat(m[1]) / 100 : 1, amt = parseFloat(m[2]);
          const cat = /tree|chop/i.test(raw) ? "trees" : (/iron/i.test(raw) ? "iron" : (/gold/i.test(raw) ? "gold" : "stone"));
          const sv = cps > 0 ? (chance * amt * chopsPerDay(cat)) / cps : 0;
          if (sv > 1e-6) flow.push({ label: "Coins (" + lblOf(cat) + ")", delta: sv, kind: "coin" }); else tagMisc(raw);
          continue;
        }
        if (e.type === "qualitative") {
          if (/deliver|deliveries|Bounties|selling[^.]*Market|coins/i.test(raw)) {
            let ref = 0; const pm = raw.match(/(\d+(?:\.\d+)?)\s*%/); if (pm && cps > 0) ref = (parseFloat(pm[1]) / 100) * 1000 / cps;
            tags.push({ group: "coins", text: raw, ref });
          } else if (/XP/i.test(raw)) tags.push({ group: "xp", text: raw });
          else if (/time/i.test(raw)) tags.push({ group: "speed", text: raw });
          else if (/limit|stock|fold|frenzy/i.test(raw)) tags.push({ group: "limit", text: raw });
          else tags.push({ group: "misc", text: raw });
        }
      }
      return { flow, tags };
    }

    function roadmapSkillBreakdown(clone, catBoostsW, settings) {
      if (!clone) return { parts: [], net: 0, cond: [] };
      const parts = [], cond = [];
      const _exV = (settings.excludeCats || []);
      const nm = clone.name;
      const ownedNo = (cat) => (catBoostsW[cat] || []).filter(b => b.has && !b.isDisabled && b.name !== nm).flatMap(b => b.effects.filter(e => e.cat === cat));
      const lbl = (cat) => (POWER_CATEGORIES[cat] && POWER_CATEGORIES[cat].label) || cat;
      // Mining categories: per-resource signed delta via the WHOLE chain (captures tool-cost interplay).
      const mineCats = clone.categories.filter(c => ROADMAP_MINING_CATS.indexOf(c) >= 0 && POWER_CATEGORIES[c] && POWER_CATEGORIES[c].quantifiable && clone.effects.some(e => e.cat === c) && _exV.indexOf(c) < 0);
      if (mineCats.length) {
        const ovNo = {}, ovYes = {};
        for (const cat of MINE_CHAIN) {
          if (_exV.indexOf(cat) >= 0) continue;
          const base = ownedNo(cat);
          ovNo[cat] = base;
          ovYes[cat] = base.concat(clone.effects.filter(e => e.cat === cat));
        }
        const chYes = roadmapMiningChain(settings, ovYes), chNo = roadmapMiningChain(settings, ovNo);
        for (const cat of MINE_CHAIN) {
          if (_exV.indexOf(cat) >= 0) continue;
          const wB = chYes.byCat[cat] || {}, nB = chNo.byCat[cat] || {}, ef = roadmapEffFactor(cat, settings);
          const d = ((wB.net || 0) - (nB.net || 0)) * ef;
          if (Math.abs(d) > 1e-6) { parts.push({ cat, label: lbl(cat), delta: d }); continue; }
          // ore is currently SKIP (not worth mining on this farm) — show the gain IF it were mined
          const sd = ((wB.marketNet || 0) - (nB.marketNet || 0)) * ef;
          if (sd > 1e-6) cond.push({ cat, label: lbl(cat), sit: sd, mining: true });
        }
      }
      // Non-mining: FLOOR each side at 0 — a loss-making category nets 0 in the income engine (you wouldn't
      // run it), so a skill that only SOFTENS a still-negative category adds no real FLOWER. Such cases go to
      // `cond` with the absolute net so the UI can show "still below break-even".
      for (const cat of clone.categories) {
        if (ROADMAP_MINING_CATS.indexOf(cat) >= 0) continue;
        if (_exV.indexOf(cat) >= 0) continue;
        if (!POWER_CATEGORIES[cat] || !POWER_CATEGORIES[cat].quantifiable) continue;
        const itemEff = clone.effects.filter(e => e.cat === cat);
        if (!itemEff.length) continue;
        const base = ownedNo(cat), ef = roadmapEffFactor(cat, settings);
        const nw = roadmapCatNet(cat, base, settings), ni = roadmapCatNet(cat, base.concat(itemEff), settings);
        const real = (Math.max(0, ni) - Math.max(0, nw)) * ef;
        const raw = (ni - nw) * ef;
        if (Math.abs(real) > 1e-6) parts.push({ cat, label: lbl(cat), delta: real });
        else if (Math.abs(raw) > 1e-6 && ni < 0) cond.push({ cat, label: lbl(cat), netWith: ni * ef, netWithout: nw * ef, raw });
      }
      const net = parts.reduce((s, p) => s + p.delta, 0);
      return { parts, net, cond };
    }


export {
  farmHasWarehouse, gameResUnitsPerDay, roadmapPrices, roadmapProductNetEff,
  valuedProduct, roadmapProductBreakdown, roadmapSaltBreakdown, roadmapEffFactor, roadmapSideRankDelta,
  roadmapCoinsFree, roadmapInSeason, MINE_RES,
  roadmapPerPlot,   BASE_NODE_COUNTS, MERGE_COSTS, countNodeTiers, roadmapCurrentProduction,
  roadmapItemValue, roadmapItemSituational, roadmapSimulate, _setRoadmapState,
  // Exported for testing: the node actions the buy path folds in. Its escalation has to match
  // nodeAcq's, and a test that re-derives the rule instead of calling this proves nothing.
  roadmapNodeCandidates, roadmapSkillCandidates, roadmapAscensionCandidates, roadmapStartupPlans, roadmapBuildClones,
  roadmapCaveCandidates, roadmapCavePigs,
  ROADMAP_EFF_HKEY, roadmapComputeEfficiency,
  getRoadmapSettings, roadmapOwnedEffects, roadmapCatBreakdown, roadmapCatNet,
  roadmapMiningChain, roadmapCatMix, ROADMAP_MINING_CATS, roadmapAnimalCapacity, calcBoostValue, cmGetSeedRestockCount,
  roadmapMachineCrops, roadmapCropMachineMix, roadmapOwnedBuds, roadmapBudSetValue, roadmapBudMarginal,
  ROADMAP_INPUT_CATS, roadmapInputRun, roadmapInputCost, roadmapInputSaving, roadmapInputEff,
  roadmapSkillExtraFlow, roadmapSkillBreakdown,
};
