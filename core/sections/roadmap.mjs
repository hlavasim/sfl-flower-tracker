// section=roadmap — the ROADMAP page's computed layer: measured efficiency (from
// posted farm-history snapshots, like section=eff), current production, and the full
// buy-path simulation (greedy + local-search reinvestment ordering). POST-only.
// Requires the power context to be set first (api/compute.mjs calls buildPowerSection
// before this). Non-finite roi/atDay values are nulled for JSON; the client maps them
// back to Infinity. Clone object references are stripped from the list fields — the
// page renders plain fields only.
import {
  getRoadmapSettings, roadmapComputeEfficiency, _setRoadmapState,
  roadmapCurrentProduction, roadmapSimulate,
  roadmapMiningChain, roadmapCatBreakdown, roadmapProductBreakdown, roadmapSaltBreakdown,
  roadmapEffFactor, roadmapOwnedEffects, roadmapCoinsFree, roadmapInSeason, MINE_RES,
  _getPowerContext,
  roadmapStartupPlans, roadmapBuildClones, roadmapMachineCrops, roadmapCropMachineMix,
  roadmapInputCost, roadmapSkillBreakdown, roadmapSkillExtraFlow,
} from "../engine/roadmap.mjs";
import { calcSkillPointCost, getTotalBumpkinLevel } from "../engine/power-helpers.mjs";
import { getCapacityCount, POWER_CATEGORIES } from "../engine/power-helpers.mjs";
import { getAnimalCatSfl, calcAnimalFeedCost, calcSicknessCost } from "../engine/power-costs.mjs";
import { CROP_GROW_DATA, FRUIT_GROW_DATA, GREENHOUSE_GROW_DATA } from "../engine/power-boosts.mjs";
import { farmHasCropMachine, calcCropMachineDaily } from "../engine/crop-machine.mjs";
import { roadmapPerPlot } from "../engine/roadmap.mjs";
import {
  DEFAULT_FLOWER_POINTS, BUMPKIN_GIFTS_DATA, getFlowerGiftPoints, getFlowerChainHours, detectFlowerBoosts, computeFlowerMultiplier,
  dashCalculateDeliveryTickets, roadmapItemCost, roadmapGiftRewardValue, _setItemCostMaps,
  roadmapGiftRewardLabel, roadmapKeyValue, KEY_CHEST, dashGetCurrentChapter, BUMPKIN_FLOWER_BONUSES,
} from "../engine/gifts-deliveries.mjs";
import { FEED_RECIPES, FEED_XP_TABLE, FEED_QTY, getFeedCostPerUnit } from "../engine/power-costs.mjs";
import { ANIMAL_LEVELS, marksToSfl } from "../engine/power-helpers.mjs";
import { buildPricesSection } from "./prices.mjs";
import { petNetPerDay } from "../engine/pets.mjs";
import { buildPetsSection } from "./pets.mjs";

const _nf = (v) => (typeof v === "number" && !isFinite(v) ? null : v);
const _strip = (m) => ({ name: m.name, type: m.type, floor: m.floor, boost: m.boost, supply: m.supply });

export function buildRoadmapSection(snapshots, settings = {}) {
  const eff = roadmapComputeEfficiency(snapshots || []);
  // Same shape renderRoadmap builds client-side from section=eff. No measurement → null, which
  // roadmapEffFactor reads as theoretical (1.0) — NOT a silent 0.5 on every category.
  const meanRatio = typeof eff.meanRatio === "number" ? eff.meanRatio : null;
  /*
   * The ascension plan travels with the state so its EXPANSIONS and UPGRADES can compete in the
   * buy path. They belong there: an expansion costs materials and hands you profit nodes, which
   * is the same shape as buying a node or an NFT. The caller passes it because building it here
   * would mean this section rebuilding the cooking engine and the power context a second time.
   */
  _setRoadmapState({ effByCat: eff.effByCat || {}, effMeta: eff.meta, meanRatio, ascension: settings.ascension || null });

  const rs = getRoadmapSettings(settings.roadmapSettings || {});
  // Which not-yet-run activities the user switched on. Straight through to the simulator.
  rs.scenarios = Array.isArray(settings.scenarios) ? settings.scenarios : [];
  // Listed buds' marketplace floors, straight through to the simulator's bud candidates.
  rs.budFloors = (settings.budFloors && typeof settings.budFloors === "object") ? settings.budFloors : {};
  if (settings.planRule) { rs.planRule = settings.planRule; rs.withdrawPerDay = 0; rs.horizonYears = 100; }
  const currentProd = roadmapCurrentProduction(rs);
  /*
   * PETS — income the roadmap could not see. The category is in POWER_CATEGORIES but is not
   * `quantifiable` (yield is fetch-energy driven, not node × cycle), so roadmapCurrentProduction
   * skips it — and startIncome prices every ETA and reinvestment date on the page, so all of them
   * ran low by whatever the pets actually fetch. The farm HAS pets; this is not a scenario.
   * Same daily model the PETS page ships (buildPetsSection → petDailyCalc), less what the food
   * costs. The eff factor is the
   * one any category without its own harvest signal gets: pet feeds do not stockpile — a missed
   * login is a lost feed — so overall measured activity is the honest scale, not 1.
   * No try/catch: a throw here is a bug in this file, and swallowing it is how a number ships
   * silently wrong with a green suite.
   */
  {
    const ps = _getPowerContext();
    const petsSfl = buildPetsSection(ps.farm, ps.p2pPrices).pets
      .reduce((s, p) => s + petNetPerDay(p.calc, p.feeding), 0) * roadmapEffFactor("pets", rs);
    if (petsSfl > 0) {
      currentProd.total += petsSfl;
      currentProd.gross += petsSfl;
      currentProd.breakdown.push({ cat: "pets", sfl: petsSfl });
      currentProd.breakdown.sort((a, b) => b.sfl - a.sfl);
    }
  }
  // PLAN: Obsidian is charged where it is spent (node prices), so the lava pits' daily bill is not
  // taken off the income as well.
  const lava = settings.planRule ? -((currentProd.inputs.find((x) => x.cat === "obsidian") || {}).sfl || 0) : 0;
  const startIncome = (rs.startIncome != null) ? rs.startIncome : currentProd.total + lava - ((settings.planRule && settings.planRule.leveling) || 0);
  const sim = roadmapSimulate(rs, startIncome);
  /*
   * "Co koupit, abych s tímhle vůbec mohl začít" — for the categories the buy path structurally
   * cannot answer for: a boost on a dead category is worth nothing until the category is above
   * water, so it sinks to the bottom as CONDITIONAL and the question never gets an answer.
   */
  let startup = [], startupError = null;
  try {
    const { byName, catBoostsW } = roadmapBuildClones();
    startup = roadmapStartupPlans(rs, byName, catBoostsW);
    /*
     * CROP MACHINE, added here rather than inside roadmapStartupPlans because it is NOT a
     * POWER_CATEGORIES entry — it has its own engine (crop-machine.mjs) with its own inputs (oil
     * per hour, seeds in coins) and its own plot count. I wrongly told the owner it "cannot
     * appear"; the model was there all along, it just is not in the table the planner walks.
     *
     * No boost search: the machine has no boost items of its own, so the honest answer is WHICH
     * CROP pays, which is the decision you actually make with it. If the best crop is already
     * positive the row is dropped like any other earning category.
     */
    /*
     * _getPowerContext(), not a bare `powerState` — that identifier does not exist in this module's
     * top-level scope (buildTodo fetches it explicitly for the same reason). Written wrong first
     * time and the try/catch around this block SWALLOWED the ReferenceError, so the whole startup
     * panel would have gone silently empty while the tests stayed green. A catch that hides a
     * programming error is worse than no catch.
     */
    const ps = _getPowerContext();
    if (farmHasCropMachine(ps.farm)) {
      const er = ps.exchangeRates;
      const rows = [];
      for (const crop of roadmapMachineCrops(rs)) {
        const r = calcCropMachineDaily(ps.farm, crop, ps.p2pPrices, er, false, (ps.cropMachineYields || {})[crop]);
        if (!r || !isFinite(r.net)) continue;
        rows.push({ product: crop, net: r.net, gross: r.revenue,
          cost: (r.oilCost || 0) + (r.seedCostPerDay || 0), plots: r.plots });
      }
      rows.sort((a, b) => b.net - a.net);
      if (rows.length && rows[0].net <= 0) {
        startup.push({
          cat: "cropMachine", label: "CROP MACHINE", count: rows[0].plots, atMax: rows[0].plots,
          nowNet: rows[0].net, unpriced: false, picked: [], cost: 0, net: rows[0].net,
          productsBefore: rows, flips: false, blocked: "crop-choice", capacity: null, roomBlocked: false,
        });
      }
    }
  } catch (e) {
    // The panel is optional — the buy path must still render — but a ReferenceError/TypeError here
    // is a bug in this file, not a data problem, and silently swallowing it is how the panel would
    // ship empty with a green suite. Surface it in the payload instead of vanishing.
    startup = [];
    startupError = String((e && e.message) || e);
  }

  // JSON-safe: strip clone refs, null non-finite numbers.
  sim.untradeable = (sim.untradeable || []).map(_strip);
  sim.tail = (sim.tail || []).map(_strip);
  sim.situational = (sim.situational || []).map((m) => ({ ..._strip(m), sitValue: m.sitValue, sitReason: m.sitReason }));
  for (const t of (sim.timeline || [])) { t.roi = _nf(t.roi); t.atDay = _nf(t.atDay); }
  for (const r of (sim.ranked || [])) { r.roi = _nf(r.roi); r.atDay = _nf(r.atDay); }
  sim.totalDays = _nf(sim.totalDays);
  sim.coreDays = _nf(sim.coreDays);

  // ── profitability: roadmapProfitabilityHtml's calc loops (page ~16696-16776) ported
  // verbatim minus the HTML assembly — groups of plain rows; mining rows carry the chain
  // row for the client's expand detail. detail strings are plain text (no markup).
  const profitability = buildProfitability(rs);

  // ── todo: roadmapTodoBranches ported verbatim (page 17287-17347) minus
  // roadmapFlowIcon (DOM) — actions carry iconName, the client wraps them in <img>.
  // roadmapItemCost's PRICES() client cache becomes the same maps built server-side
  // (buildPricesSection priced with the exchangeRates profile) via _setItemCostMaps.
  // roadmapItemCost precedence needs the section=prices maps priced with the
  // exchangeRates profile — built from the RAW p2p (before the Oil injection), exactly
  // what the client cache held. farm/p2p arrive via settings from the handler.
  if (settings.farm && settings.p2p) {
    const _er = _getPowerContext().exchangeRates || {};
    _setItemCostMaps(buildPricesSection(settings.farm, settings.p2p, { ..._er }));
  } else {
    _setItemCostMaps({ productionCost: {}, marketValue: {} });
  }
  const todo = buildTodo(rs);
  // the gifts / deliveries / animal panels' numbers (the widgets roadmap-gifts, -deliveries,
  // -animal-feed, -animal-life render them); after _setItemCostMaps, which item costs read
  const extras = buildExtras(rs, settings.now);
  extras.skills = buildSkills(rs);

  // effUnmeasured: no harvest efficiency could be measured, so every figure is at theoretical
  // (100 %) throughput — the page says so instead of presenting it as "your last 7 days".
  return { eff, effUnmeasured: !(eff.meta && eff.meta.measured), currentProd, startIncome, sim, profitability, todo, extras, startup, startupError };
}

function _fmtFlower(v) {
  if (!isFinite(v)) return "∞";
  if (v >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (v >= 1e4) return Math.round(v).toLocaleString();
  if (v >= 100) return v.toFixed(0);
  if (v >= 1) return v.toFixed(2);
  return v.toFixed(3);
}

function buildTodo(settings) {
  const powerState = _getPowerContext();
  const cap = powerState.capacity, p2p = powerState.p2pPrices, er = powerState.exchangeRates, farm = powerState.farm;
  const branches = [];
  // FARM — best in-season crops to plant
  if (getCapacityCount("crops", cap) > 0) {
    const oeff = roadmapOwnedEffects("crops"), plots = getCapacityCount("crops", cap), cr = [];
    for (const c of Object.keys(CROP_GROW_DATA)) { if (!roadmapInSeason(c)) continue; const pp = roadmapPerPlot("crops", c, oeff, settings); if (pp) cr.push({ c, net: (pp.gpp - pp.cpp) }); }
    cr.sort((a, b) => b.net - a.net);
    const acts = cr.slice(0, 3).map(r => ({ label: "Plant " + r.c, sub: "+" + _fmtFlower(r.net * plots) + "/day", good: r.net > 0, iconName: r.c }));
    if (acts.length) branches.push({ label: "FARM", iconName: "Kale", actions: acts });
  }
  // MINE — resources worth actively harvesting
  const mine = [];
  for (const [catx, prod] of [["trees", "Wood"], ["stone", "Stone"], ["iron", "Iron"], ["gold", "Gold"], ["crimstone", "Crimstone"]]) {
    if (getCapacityCount(catx, cap) <= 0) continue;
    const bd = roadmapCatBreakdown(catx, roadmapOwnedEffects(catx), settings);
    const net = (bd ? bd.net : 0) * roadmapEffFactor(catx, settings);
    if (net > 0.001) mine.push({ label: "Mine " + prod, sub: "+" + _fmtFlower(net) + "/day", good: true, iconName: prod, net });
  }
  mine.sort((a, b) => b.net - a.net);
  if (mine.length) branches.push({ label: "MINE", iconName: "Pickaxe", actions: mine.slice(0, 4) });
  // ANIMALS — feed or skip
  const ani = [];
  for (const [catA, typ, drop] of [["chickens", "Chicken", "Egg"], ["cows", "Cow", "Milk"], ["sheep", "Sheep", "Wool"]]) {
    const animals = (cap.animalDetails && cap.animalDetails[catA]) || []; if (!animals.length) continue;
    const oeff = roadmapOwnedEffects(catA);
    const produce = (getAnimalCatSfl(catA, cap, oeff, p2p).totalSfl) || 0;
    let feed = 0; try { feed = (calcAnimalFeedCost(catA, cap, p2p, oeff, powerState.stockMods).costPerDay) || 0; } catch {}
    const net = produce - feed;
    ani.push({ label: (net > 0 ? "Feed " : "Skip ") + typ + "s", sub: (net > 0 ? "+" : "") + _fmtFlower(net) + "/day", good: net > 0, iconName: drop });
  }
  if (ani.length) branches.push({ label: "ANIMALS", iconName: "Egg", actions: ani });
  // GIFTS — top NPCs to gift flowers
  const hasBB = !!(farm.bumpkin && farm.bumpkin.skills && farm.bumpkin.skills["Blossom Bonding"]);
  const gl = Object.keys(DEFAULT_FLOWER_POINTS), gr = [];
  let flowerMult = 1; try { flowerMult = computeFlowerMultiplier(detectFlowerBoosts(farm)); } catch {}
  for (const [npc, data] of Object.entries(BUMPKIN_GIFTS_DATA)) {
    if (!data.repeats) continue;
    let best = null;
    for (const f of gl) { const p = getFlowerGiftPoints(npc, f, hasBB); let hrs = 0; try { hrs = getFlowerChainHours(f, undefined, flowerMult); } catch {} const days = Math.max(1, (hrs || 24) / 24); const eff = p / days; if (!best || eff > best.eff) best = { f, p, days, eff }; }
    const rv = roadmapGiftRewardValue(data.repeats, () => 0), pd = (rv > 0 && best.eff > 0) ? rv * best.eff / data.repeats.fp : 0;
    if (pd > 0.05) gr.push({ npc, bf: best.f, days: best.days, pd });
  }
  gr.sort((a, b) => b.pd - a.pd);
  if (gr.length) branches.push({ label: "GIFTS", iconName: "Red Pansy", actions: gr.slice(0, 4).map(g => ({ label: "Gift " + g.bf + " → " + g.npc, sub: "+" + _fmtFlower(g.pd) + "/day · " + g.days.toFixed(0) + "d grow", good: true, iconName: g.bf })) });
  // DELIVER — best pending deliveries
  const now = Date.now();
  const estItem = (n) => roadmapItemCost(n);
  const cFree = roadmapCoinsFree(settings), dr = [];
  for (const o of ((farm.delivery && farm.delivery.orders) || [])) {
    if (o.completedAt) continue;
    let cost = 0; for (const [it, q] of Object.entries(o.items || {})) cost += (it === "coins") ? (cFree ? 0 : (er.coinsPerSFL > 0 ? q / er.coinsPerSFL : 0)) : estItem(it) * q;
    const give = Object.entries(o.items || {}).map(([it, q]) => it === "coins" ? (q.toLocaleString() + " coins") : (q + "× " + it)).join(", ");
    const r = o.reward || {}; let rv = (r.sfl || 0) + ((r.coins || 0) > 0 && er.coinsPerSFL > 0 ? r.coins / er.coinsPerSFL : 0);
    let tk = 0; try { tk = dashCalculateDeliveryTickets(o.from, farm, now) || 0; } catch {}
    rv += tk * (typeof settings.ticketValueSfl === "number" ? settings.ticketValueSfl : 1);
    dr.push({ from: o.from, give, cost, rewardVal: rv, tickets: tk, net: rv - cost });
  }
  dr.sort((a, b) => b.net - a.net);
  if (dr.length) branches.push({ label: "DELIVER", iconName: "Pancakes", actions: dr.slice(0, 4).map(d => ({ label: "Deliver → " + d.from, sub: "give " + (d.give || "?") + " · get " + _fmtFlower(d.rewardVal) + (d.tickets ? (" (" + d.tickets + "tk)") : "") + (d.cost > 0.001 ? (" · cost " + _fmtFlower(d.cost)) : "") + " · net " + (d.net >= 0 ? "+" : "−") + _fmtFlower(Math.abs(d.net)), good: d.net > 0 })) });
  return branches;
}


function _fmtFl(v) { return (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)); }

function buildProfitability(settings) {
  const powerState = _getPowerContext();
  const cf = roadmapCoinsFree(settings);
  const _excl = (c) => (settings.excludeCats || []).indexOf(c) >= 0;
  const coins = Math.round(parseFloat(powerState.farm && powerState.farm.coins) || 0);
  const er = cf ? Object.assign({}, powerState.exchangeRates, { coinsPerSFL: Infinity }) : powerState.exchangeRates;
  const cap = powerState.capacity;
  const groups = [];
  const mk = (id, title) => { const g = { id, title, rows: [] }; groups.push(g); return g; };
  const gMine = mk("mine", "MINING & TREES"); gMine.keepOrder = true;
  const gAni = mk("animals", "ANIMALS");
  const gCrop = mk("crops", "CROPS");
  const gGh = mk("greenhouse", "GREENHOUSE");
  const gFruit = mk("fruits", "FRUITS");
  const gCm = mk("cropMachine", "CROP MACHINE");
  const gOther = mk("other", "OTHER");
  const addBd = (g, label, icon, bd, sub) => { if (bd && isFinite(bd.net)) g.rows.push({ label, icon, gross: bd.gross || 0, cost: bd.cost || 0, net: bd.net, sub }); };
  const sBd = (bd, f) => bd ? { gross: (bd.gross || 0) * f, cost: (bd.cost || 0) * f, net: (bd.net || 0) * f } : bd;

  const _miCh = roadmapMiningChain(settings);
  for (const cat of ["trees", "stone", "iron", "gold", "crimstone", "oil"]) {
    if (getCapacityCount(cat, cap) <= 0 || _excl(cat)) continue;
    const r = _miCh.byCat[cat]; if (!r) continue;
    const f = roadmapEffFactor(cat, settings);
    gMine.rows.push({ label: MINE_RES[cat], icon: MINE_RES[cat], cat, gross: r.gross * f, cost: (r.gross - r.dailyProfit) * f, net: r.dailyProfit * f, soloNet: r.soloNet * f, verdict: r.verdict, isPeak: r.isPeak, feeds: r.feeds, eff: f, chain: r });
  }
  // Oil and the lava pits are made for expansions and nodes, never sold: a running cost (the same
  // figure YOUR INCOME RIGHT NOW subtracts), shown in red.
  {
    const oilRow = gMine.rows.find((r) => r.cat === "oil");
    const oilCost = roadmapInputCost("oil", settings);
    if (oilRow && oilCost > 0) Object.assign(oilRow, { gross: 0, cost: oilCost, net: -oilCost, soloNet: undefined, verdict: "input" });
    const lavaCost = roadmapInputCost("obsidian", settings);
    if (lavaCost > 0) gOther.rows.push({ label: "Lava pit", icon: "Obsidian", gross: 0, cost: lavaCost, net: -lavaCost,
      sub: "obsidian for expansions and nodes · not sold" });
  }
  for (const [cat, icon] of [["chickens", "Egg"], ["cows", "Milk"], ["sheep", "Wool"]]) {
    if (getCapacityCount(cat, cap) <= 0 || _excl(cat)) continue;
    const n = (cap.animalDetails && cap.animalDetails[cat]) ? cap.animalDetails[cat].length : 0;
    const oeff = roadmapOwnedEffects(cat);
    const f = roadmapEffFactor(cat, settings);
    const bd = sBd(roadmapCatBreakdown(cat, oeff, settings), f);
    let detail = "";
    try {
      const ani = getAnimalCatSfl(cat, cap, oeff, powerState.p2pPrices);
      const feed = calcAnimalFeedCost(cat, cap, powerState.p2pPrices, oeff, powerState.stockMods);
      const skl = (powerState.farm.bumpkin && powerState.farm.bumpkin.skills) || {};
      const sick = calcSicknessCost(cat, cap, powerState.p2pPrices, powerState.boostItems, skl, undefined, powerState.season);
      const parts = (ani.breakdown || []).filter(b => b.sfl > 0.0001).map(b => `${b.product} +${_fmtFl(b.sfl * f)}`);
      if ((feed.costPerDay || 0) > 0.0001) parts.push(`feed −${_fmtFl(feed.costPerDay * f)}`);
      if ((sick.costPerDay || 0) > 0.0001) parts.push(`sick −${_fmtFl(sick.costPerDay * f)}`);
      detail = parts.join(" · ");
    } catch {}
    if (bd && isFinite(bd.net)) gAni.rows.push({ label: POWER_CATEGORIES[cat].label, icon, gross: bd.gross || 0, cost: bd.cost || 0, net: bd.net, sub: n ? n + "×" : "", detail });
  }
  const rpd = settings.restocksPerDay || 2;
  if (getCapacityCount("crops", cap) > 0) for (const crop of Object.keys(CROP_GROW_DATA)) { if (_excl(crop)) continue;
    const bd = roadmapProductBreakdown("crops", crop, settings);
    if (bd && isFinite(bd.net)) gCrop.rows.push({ label: crop, icon: crop, gross: bd.gross || 0, cost: bd.cost || 0, net: bd.net, fade: !roadmapInSeason(crop) });
  }
  if (getCapacityCount("greenhouse", cap) > 0) for (const gp of Object.keys(GREENHOUSE_GROW_DATA)) { if (_excl(gp)) continue; addBd(gGh, gp, gp, sBd(roadmapProductBreakdown("greenhouse", gp, settings), roadmapEffFactor("greenhouse", settings))); }
  /*
   * CROP MACHINE — one row per checked crop: is it profitable in the machine ON ITS OWN? Each is
   * that crop grown for the share of the day its restocked seeds fill (restocks × seeds per
   * restock), oil charged for that share only — so a loss shows red, like any other row.
   * The last row is YOUR MIX: the checked crops sharing the one queue (roadmapCropMachineMix,
   * richest first, losers left out) — the number YOUR INCOME RIGHT NOW counts. The crop rows are
   * alternatives per crop; only the mix row is the total.
   */
  const cm = roadmapCropMachineMix(settings);
  if (cm) {
    const inMix = new Set(cm.mix.rows.map((r) => r.crop));
    const cropRows = [];
    for (const crop of cm.crops) {
      const r = calcCropMachineDaily(powerState.farm, crop, cm.p2p, cm.er, false, (powerState.cropMachineYields || {})[crop]);
      if (!r || !isFinite(r.net) || !(r.seedsPerDay > 0)) continue;
      const share = Math.min(1, cm.opts.capSeeds(crop) / r.seedsPerDay);
      cropRows.push({ label: crop, icon: crop, gross: r.revenue * share, cost: (r.oilCost + r.seedCostPerDay) * share,
        net: r.net * share, fade: !inMix.has(crop),
        sub: Math.round(share * 100) + "% of machine time · " + Math.round(r.seedsPerDay * share) + " seeds/d" + (inMix.has(crop) ? "" : r.net <= 0 ? " · loses, not in your mix" : " · no time left in your mix") });
    }
    cropRows.sort((a, b) => b.net - a.net);
    gCm.rows.push(...cropRows);
    if (cm.crops.length) {
      gCm.rows.push({ label: "Your mix — in your income", icon: "Crop Machine", gross: cm.mix.gross, cost: cm.mix.cost, net: cm.mix.net,
        sub: cm.mix.rows.map((r) => r.crop + " " + Math.round(r.share * 100) + "%").join(" + ") + (cm.mix.idle > 0.005 ? " · idle " + Math.round(cm.mix.idle * 100) + "%" : "") });
    }
    gCm.keepOrder = true;   // crops, then the mix row last
    if (cm.mix.idle > 0.005 && cm.mix.rows.length) {
      gCm.note = "Machine idle " + Math.round(cm.mix.idle * 100) + "% of the day — your " + rpd + "× daily restocks do not supply more seeds of the crops that pay.";
    }
  }
  if (getCapacityCount("fruits", cap) > 0) for (const fr of Object.keys(FRUIT_GROW_DATA)) { if (_excl(fr)) continue;
    const bd = sBd(roadmapProductBreakdown("fruits", fr, settings), roadmapEffFactor("fruits", settings));
    if (bd && isFinite(bd.net)) gFruit.rows.push({ label: fr, icon: fr, gross: bd.gross || 0, cost: bd.cost || 0, net: bd.net, fade: !roadmapInSeason(fr) });
  }
  for (const [cat, icon] of [["flowers", "Red Pansy"], ["bees", "Honey"], ["fishing", "Fish"]]) {
    if ((cat !== "fishing" && getCapacityCount(cat, cap) <= 0) || _excl(cat)) continue;
    addBd(gOther, POWER_CATEGORIES[cat].label, icon, sBd(roadmapCatBreakdown(cat, roadmapOwnedEffects(cat), settings), roadmapEffFactor(cat, settings)));
    // Fishing has no price basis (see section=power catSummaries.fishing.unvalued): its 0 is
    // "not priced", not "earns nothing".
    if (cat === "fishing" && gOther.rows.length && !((powerState.p2pPrices || {})["Fish"] > 0)) {
      Object.assign(gOther.rows[gOther.rows.length - 1], { unvalued: true, sub: "not priced — fish have no marketplace price" });
    }
  }
  if (!_excl("salt")) addBd(gOther, "Salt Farm", "Salt", sBd(roadmapSaltBreakdown(settings), roadmapEffFactor("salt", settings)), "rake");

  return { groups, coinsFree: cf, coins, miningChain: { byCat: _miCh.byCat, mode: _miCh.mode, fee: _miCh.fee, peak: _miCh.peak } };
}


// ── The ROADMAP panels below the buy path, ported from the page's roadmapGiftsHtml,
// roadmapDeliveriesHtml, roadmapAnimalFeedHtml and roadmapAnimalLifecycleHtml: the same loops,
// plain rows instead of HTML. ──
function buildExtras(settings, now = Date.now()) {
  const ps = _getPowerContext();
  const out = { gifts: giftsOf(ps), ...deliveriesOf(ps, settings, now), animalFeed: animalFeedOf(ps), animalLife: animalLifeOf(ps),
    keys: Object.fromEntries(Object.keys(KEY_CHEST).map((k) => [k, roadmapKeyValue(k)])) };
  return JSON.parse(JSON.stringify(out, (k, v) => (typeof v === "number" && !isFinite(v) ? null : v)));
}

// Flowers → NPC gifts → keys: per NPC the flower with most points per grow-day, the repeat reward's
// value and the FLOWER a day that gifting it once a day earns; beds = how many NPCs one can keep up.
function giftsOf(powerState) {
  const { farm, capacity } = powerState;
  const skills = (farm.bumpkin && farm.bumpkin.skills) || {};
  const hasBB = !!skills["Blossom Bonding"];
  const nftFloor = (name) => { const nd = powerState.nftData || {}; for (const tk of ["collectibles", "wearables"]) for (const it of (nd[tk] || [])) if (it.name === name) return parseFloat(it.floor) || 0; return 0; };
  const flowers = Object.keys(DEFAULT_FLOWER_POINTS);
  // the farm's flower boosts shorten the grow chain (the page had them applied globally)
  let flowerMult = 1; try { flowerMult = computeFlowerMultiplier(detectFlowerBoosts(farm)); } catch {}
  const growH = {}; for (const f of flowers) { let hrs = 0; try { hrs = getFlowerChainHours(f, undefined, flowerMult); } catch {} growH[f] = hrs > 0 ? hrs : 24; }
  const rows = [];
  for (const [npc, data] of Object.entries(BUMPKIN_GIFTS_DATA)) {
    if (!data.repeats) continue;
    let best = null;
    for (const f of flowers) { const pts = getFlowerGiftPoints(npc, f, hasBB); const days = Math.max(1, growH[f] / 24); const eff = pts / days; if (!best || eff > best.eff) best = { f, pts, days, eff }; }
    const bonusMap = BUMPKIN_FLOWER_BONUSES[npc] || {};
    let liked = null; for (const f of Object.keys(bonusMap)) { const pts = getFlowerGiftPoints(npc, f, hasBB); const days = Math.max(1, growH[f] / 24); const eff = pts / days; if (!liked || eff > liked.eff) liked = { f, pts, days, eff }; }
    const repu = data.repeats;
    const repVal = roadmapGiftRewardValue(repu, nftFloor);
    const perGift = repu.fp > 0 ? repVal * best.pts / repu.fp : 0;
    const daysToReward = best.eff > 0 ? repu.fp / best.eff : Infinity;
    const perDay = (repVal > 0 && isFinite(daysToReward) && daysToReward > 0) ? repVal / daysToReward : 0;
    rows.push({ npc, flower: best.f, pts: best.pts, growDays: best.days, liked: liked ? { flower: liked.f, pts: liked.pts, days: liked.days } : null,
      repVal, repLabel: roadmapGiftRewardLabel(repu), perGift, daysToReward, perDay });
  }
  rows.sort((a, b) => b.perDay - a.perDay);
  return { rows, beds: getCapacityCount("flowers", capacity) || 0 };
}

// Deliveries + bounties: the reward (SFL, coins, tickets × the ticket value, marks, keys, items)
// minus what you hand over.
function deliveriesOf(powerState, settings, now) {
  const { farm, p2pPrices, exchangeRates } = powerState;
  const cFree = roadmapCoinsFree(settings);
  const estItem = (name) => roadmapItemCost(name);
  let chapter = {}; try { chapter = dashGetCurrentChapter(now) || {}; } catch {}
  const ticketName = chapter.ticket || "";
  const TV = (typeof settings.ticketValueSfl === "number" ? settings.ticketValueSfl : 0);
  const coinSfl = (c) => (c > 0 && exchangeRates.coinsPerSFL > 0) ? c / exchangeRates.coinsPerSFL : 0;
  const dels = [];
  for (const o of ((farm.delivery && farm.delivery.orders) || [])) {
    if (o.completedAt) continue;
    let cost = 0; for (const [it, q] of Object.entries(o.items || {})) cost += (it === "coins") ? (cFree ? 0 : coinSfl(q)) : estItem(it) * q;
    const r = o.reward || {};
    let rv = (r.sfl || 0) + coinSfl(r.coins || 0);
    let tickets = 0; try { tickets = dashCalculateDeliveryTickets(o.from, farm, now) || 0; } catch {}
    rv += tickets * TV;
    for (const [it, q] of Object.entries(r.items || {})) { if (it === ticketName) continue; rv += (KEY_CHEST[it] ? roadmapKeyValue(it) : (p2pPrices[it] || estItem(it) || 0)) * q; }
    dels.push({ id: o.id || o.from, from: o.from, needs: Object.entries(o.items || {}).map(([item, qty]) => ({ item, qty })), cost, tickets, rv, net: rv - cost });
  }
  dels.sort((a, b) => b.net - a.net);
  const completed = new Set(((farm.bounties && farm.bounties.completed) || []).map((x) => (typeof x === "string" ? x : (x && x.id))));
  const bos = [];
  for (const req of ((farm.bounties && farm.bounties.requests) || [])) {
    if (completed.has(req.id)) continue;
    let rv = coinSfl(req.coins || 0), tickets = 0, marks = 0;
    for (const [it, q] of Object.entries(req.items || {})) {
      if (it === ticketName) { tickets += q; rv += q * TV; }
      else if (it === "Mark") { marks += q; rv += marksToSfl(q); }
      else rv += (KEY_CHEST[it] ? roadmapKeyValue(it) : (p2pPrices[it] || estItem(it) || 0)) * q;
    }
    const cost = estItem(req.name) || 0;
    bos.push({ id: req.id, name: req.name, rv, cost, tickets, marks, net: rv - cost });
  }
  bos.sort((a, b) => b.net - a.net);
  return { deliveries: dels, bounties: bos, ticketName, ticketValue: TV };
}

const ANIMAL_CATS = [["chickens", "Chicken"], ["cows", "Cow"], ["sheep", "Sheep"]];
function foodXpAtLevel(food, lvl) {
  for (const row of FEED_XP_TABLE) if (lvl >= row.min && lvl <= row.max) return row.xp[food] || 0;
  const last = FEED_XP_TABLE[FEED_XP_TABLE.length - 1];
  return (last && last.xp[food]) || 0;
}
// Per pen: produce − sickness − feed for every food (food changes only the feed), the best first.
function animalFeedOf(powerState) {
  const { capacity, p2pPrices, stockMods } = powerState;
  const skills = (powerState.farm.bumpkin && powerState.farm.bumpkin.skills) || {};
  const blocks = [];
  for (const [cat, animalType] of ANIMAL_CATS) {
    const animals = (capacity.animalDetails && capacity.animalDetails[cat]) || [];
    if (!animals.length) continue;
    const oeff = roadmapOwnedEffects(cat);
    const produce = (getAnimalCatSfl(cat, capacity, oeff, p2pPrices).totalSfl) || 0;
    const sick = (calcSicknessCost(cat, capacity, p2pPrices, powerState.boostItems, skills).costPerDay) || 0;
    const fc = calcAnimalFeedCost(cat, capacity, p2pPrices, oeff, stockMods);
    const cyclesPerDay = fc.cyclesPerDay || 0, effFeedQty = fc.effectiveFeedQty || (FEED_QTY[animalType] || 1);
    const lvls = ANIMAL_LEVELS[animalType];
    const golden = !!fc.isGolden;
    const rows = [];
    for (const food of Object.keys(FEED_RECIPES)) {
      let costCycle = 0;
      for (const a of animals) {
        const lvl = a.level;
        const xpPerCycle = lvl >= 15 ? (lvls[15] - lvls[14]) : ((lvls[lvl + 1] || lvls[15]) - lvls[lvl]);
        const foodXp = foodXpAtLevel(food, lvl) || 1;
        const noOfFeed = Math.max(1, Math.ceil(xpPerCycle / foodXp));
        costCycle += noOfFeed * effFeedQty * getFeedCostPerUnit(food, p2pPrices, stockMods);
      }
      const feedDay = golden ? 0 : costCycle * cyclesPerDay;
      rows.push({ food, feedDay, net: produce - sick - feedDay });
    }
    rows.sort((a, b) => b.net - a.net);
    blocks.push({ animalType, count: animals.length, produce, sick, golden, rows });
  }
  return blocks;
}
// One animal at each level 1-15: produce − feed − sickness, your boosts; the peak and the last level
// that pays.
function animalLifeOf(powerState) {
  const { capacity, p2pPrices, stockMods } = powerState;
  const skills = (powerState.farm.bumpkin && powerState.farm.bumpkin.skills) || {};
  const blocks = [];
  for (const [cat, animalType] of ANIMAL_CATS) {
    const have = (capacity.animalDetails && capacity.animalDetails[cat]) || [];
    if (!have.length) continue;
    const oeff = roadmapOwnedEffects(cat);
    const per = [];
    for (let L = 1; L <= 15; L++) {
      const fakeCap = Object.assign({}, capacity, { animalDetails: Object.assign({}, capacity.animalDetails, { [cat]: [{ level: L, experience: 0 }] }) });
      let produce = 0, feed = 0, sick = 0;
      try { produce = (getAnimalCatSfl(cat, fakeCap, oeff, p2pPrices).totalSfl) || 0; } catch {}
      try { feed = (calcAnimalFeedCost(cat, fakeCap, p2pPrices, oeff, stockMods).costPerDay) || 0; } catch {}
      try { sick = (calcSicknessCost(cat, fakeCap, p2pPrices, powerState.boostItems, skills).costPerDay) || 0; } catch {}
      per.push({ L, net: produce - feed - sick });
    }
    let peak = per[0], lastPos = 0;
    for (const p of per) { if (p.net > peak.net) peak = p; if (p.net > 0.0001) lastPos = p.L; }
    const avgL = Math.round(have.reduce((t, a) => t + (a.level || 0), 0) / have.length);
    blocks.push({ animalType, per, peak: peak.L, lastPos, avgL });
  }
  return blocks;
}

// ── Skills: every skill's FLOWER a day on this farm (the ⭐ Skills view's rows, from the same
// roadmapSkillBreakdown + roadmapSkillExtraFlow), plus the level, points and FLOWER a point. ──
function buildSkills(settings) {
  const ps = _getPowerContext();
  let built; try { built = roadmapBuildClones(); } catch (e) { return { rows: [], error: String((e && e.message) || e) }; }
  const { byName, catBoostsW } = built;
  const farm = ps.farm, bumpkin = farm.bumpkin || {};
  let info = {}; try { info = calcSkillPointCost(bumpkin, ps.p2pPrices, farm) || {}; } catch (e) {}
  const ascLvl = (farm.island && farm.island.ascensionLevel) || 0;
  const level = info.level || getTotalBumpkinLevel(bumpkin.experience || 0, ascLvl);
  const autoFree = Math.max(0, (ps.skillCostInfo && ps.skillCostInfo.freePoints) || 0);
  const freePts = (settings.skillPts != null && isFinite(settings.skillPts)) ? Math.max(0, settings.skillPts) : autoFree;
  const rows = Object.values(byName).filter((c) => c.type === "Skill").map((c) => {
    const bd = roadmapSkillBreakdown(c, catBoostsW, settings);
    const ex = roadmapSkillExtraFlow(c, settings);
    const net = bd.net + ex.flow.reduce((t, f) => t + f.delta, 0);
    return { name: c.name, tree: c.skillTree || "Other", tier: Number(c.skillTier) || 1, points: c.skillPoints || 1, has: !!c.has,
      boost: (c.boost || "").split("\n").join(" · "), net,
      parts: bd.parts.concat(ex.flow).map((p) => ({ label: p.label, delta: p.delta, kind: p.kind || "" })),
      cond: (bd.cond || []).map((x) => ({ label: x.label, mining: !!x.mining, sit: x.sit || 0, netWith: x.netWith ?? null })),
      tags: (ex.tags || []).map((t) => ({ group: t.group, text: t.text, ref: t.ref || 0 })) };
  });
  return { rows, level, freePts, autoFree, sflPerPt: info.sflPerPoint || 0, effMode: settings.effMode };
}
