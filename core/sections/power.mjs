// section=power — the POWER/ROADMAP page's shared state, extracted VERBATIM from
// flowers.html buildPowerState (15878-16087). The page function did three upstream
// fetches (marketplace-orderbook?feed=nfts / prices / exchange) and then pure assembly; the fetches move
// to api/compute.mjs and arrive here as parameters, the assembly is unchanged.
//
// Differences from the page (all mechanical, no math changes):
//   - `inventory` is derived as farm.inventory (the page's `data.inventory` is exactly
//     that — see fetchFarmData).
//   - `savedProducts` (localStorage) is NOT here — the client re-attaches it.
//   - `catBoosts` is built for internal use (oil price derivation) but NOT returned:
//     serializing it would duplicate every boostItem per category and sever the shared
//     object identity the page relies on. The client rebuilds it from boostItems with
//     the same filter loop.
//   - The returned object therefore carries { boostItems, capacity, p2pPrices,
//     skillCostInfo, exchangeRates, stockMods, season, nftData } and NOT farm/inventory
//     (the client already has both).
//   - nftData is SLIM: same {collectibles, wearables} shape but only the four fields the
//     page's consumers (roadmapBuildMissing, nftFloor) actually read.
import {
  parseBoostEffects, classifyToCategories, SKILL_FEED_EFFECTS,
  CROP_GROW_DATA, PRODUCT_TO_CATEGORY,
} from "../engine/power-boosts.mjs";
import { computeBettyRate, pickCoinsPerSFL } from "../engine/prices.mjs";
import { SIDE_MODELS, noValueReason, farmPigs, farmBins } from "../engine/side-values.mjs";
import { CHAPTER_BOOST_ITEMS, CHAPTER_TICKET } from "../data/chapter-items.mjs";
import { SEED_COSTS } from "../data/economy.mjs";
import {
  cropMachinePlots, cropMachineOilPerHour, cropMachineCrops, cropMachineSpeedMult, farmHasCropMachine,
  CROP_MACHINE_NFTS,
} from "../engine/crop-machine.mjs";
import {
  findCollectible, getCount, getFactionMarkCost, marksToSfl, isWearableEquipped,
  calcSkillPointCost, SKILL_TREE_DATA, POWER_CATEGORIES, CROP_TIERS, getBaseYield,
  detectFarmCapacity, detectStockModifiers, isAnimalCat,
  getEffectsForCategory, applyBoosts, calcToolCostPerDay, gameExtraEffects,
  getDefaultProduct, getCapacityCount, ANIMAL_CAT_MAP,
} from "../engine/power-helpers.mjs";
import {
  unitToSfl, calcSeedCostPerDay, calcAnimalFeedCost, calcSicknessCost,
  calcLavaPitCostPerDay, getAnimalCatSfl, getPriceProduct, activeShrineEffects,
  buildQueueData, shrineStatuses, weatherProtection,
} from "../engine/power-costs.mjs";
import { _setPowerContext, calcBoostValue, roadmapEffFactor, getRoadmapSettings, roadmapSideRankDelta, roadmapCavePigs, roadmapCoinsFree, valuedProduct } from "../engine/roadmap.mjs";
import { SKILL_UPGRADES, powerSkillRankVals, skillEffectsAtRank, skillRankText, skillUpgradeCost, powerCooldownEffects } from "../engine/skill-ranks.mjs";
import { buildFormulaHTML } from "../engine/power-formula.mjs";
// A composter is a PERIODIC action — cycle + inputs — so it is served as a per-day net here
// rather than folded into the permanent-upgrade valuations.
import { composterVerdicts, compostSkillValues } from "../engine/compost.mjs";
// Digging, answered from the farm's own dug grid rather than a treasure-probability model.
import { diggingVerdict } from "../engine/digging.mjs";

export function buildPowerSection(farm, p2p, nftData, exchange, settings = {}) {
  const inventory = farm.inventory || {};
  const wardrobe = farm.wardrobe || {};
  const skills = farm.bumpkin?.skills || {};

  // ── page 15883-15925 (fetch block): rate assembly on the passed responses ──
  const p2pPrices = {};
  const exchangeRates = { coinsPerSFL: 0, gemsPerSFL: 0, sflUsd: 0 };
  for (const [k, v] of Object.entries(p2p || {})) {
    p2pPrices[k] = parseFloat(v) || 0;
  }
  // Coins→SFL: the Betty rate (more accurate than the API exchange), else the exchange's best
  // tier, else 0 = unpriced — pickCoinsPerSFL, the one rule the valuation pages use.
  const betty = computeBettyRate(p2pPrices);
  if (betty.rate > 0) exchangeRates.bettyItem = betty.item;
  let apiCoinRate = 0;
  const rateResp = exchange || null;
  if (rateResp) {
    const coinTiers = Object.values(rateResp?.coins || rateResp?.data?.coins || {});
    const gemTiers = Object.values(rateResp?.gems || rateResp?.data?.gems || {});
    if (coinTiers.length > 0) {
      const best = coinTiers.reduce((a, b) => (b.coin / b.sfl) > (a.coin / a.sfl) ? b : a);
      apiCoinRate = best.coin / best.sfl;
    }
    if (gemTiers.length > 0) {
      const best = gemTiers.reduce((a, b) => (b.gem / (b.sfl * 0.7)) > (a.gem / (a.sfl * 0.7)) ? b : a);
      exchangeRates.gemsPerSFL = best.gem / (best.sfl * 0.7);
    }
    const _sflUsd = rateResp?.sfl?.usd || rateResp?.data?.sfl?.usd || 0;
    if (_sflUsd > 0) exchangeRates.sflUsd = _sflUsd;
  }
  exchangeRates.coinsPerSFL = pickCoinsPerSFL("betty", betty.rate, apiCoinRate);

  // Detect farm capacity
  const capacity = detectFarmCapacity(farm);

  // Build boost items with parsed effects
  const boostItems = [];
  /*
   * `has` = the boost is ACTIVE on this farm, which is what every valuation reads. The game
   * applies a collectible only while it is PLACED (isCollectibleBuilt — any of the four maps
   * findCollectible reads) and a wearable only while it is EQUIPPED on the bumpkin or a farm
   * hand (isWearableActive). Counting "in inventory / in the wardrobe" as active credited boosts
   * the farm is not getting: Crimstone Armor sitting in the wardrobe added +0.8/day.
   * `owned` keeps plain ownership for the UI — an owned-but-idle item is not something to BUY.
   */
  const collectibleOwned = (n) => getCount(inventory, n) > 0 || findCollectible(farm, n).length > 0;
  const collectibleActive = (n) => findCollectible(farm, n).length > 0;
  const wearableOwned = (n) => (wardrobe[n] || 0) > 0 || isWearableEquipped(farm, n);
  const wearableActive = (n) => isWearableEquipped(farm, n);

  for (const item of (nftData.collectibles || [])) {
    if (!item.have_boost || !item.name || !item.boost_text) continue;
    const has = collectibleActive(item.name);
    const owned = collectibleOwned(item.name);
    const effects = parseBoostEffects(item.boost_text, item.name);
    const categories = classifyToCategories(effects);
    let floor = parseFloat(item.floor) || 0;
    const markCost = getFactionMarkCost(item.name);
    if (markCost > 0) floor = marksToSfl(markCost);
    boostItems.push({
      name: item.name, type: "Collectible", boost: item.boost_text,
      floor, supply: item.supply || 0,
      has, owned, effects, categories, markCost,
    });
  }

  for (const item of (nftData.wearables || [])) {
    if (!item.have_boost || !item.name || !item.boost_text) continue;
    const has = wearableActive(item.name);
    const owned = wearableOwned(item.name);
    const effects = parseBoostEffects(item.boost_text, item.name);
    const categories = classifyToCategories(effects);
    let floor = parseFloat(item.floor) || 0;
    const markCost = getFactionMarkCost(item.name);
    if (markCost > 0) floor = marksToSfl(markCost);
    boostItems.push({
      name: item.name, type: "Wearable", boost: item.boost_text,
      floor, supply: item.supply || 0,
      has, owned, effects, categories, markCost,
    });
  }

  // Inject non-NFT boost items (Helios Blacksmith, event decorations, etc.)
  // cost: { coins, materials } → converted to SFL as floor price
  const EXTRA_BOOST_ITEMS = [
    { name: "Gold Beetle", boost: "+0.1 Gold", type: "Collectible", cost: { coins: 10000, materials: { Gold: 20 } } },
    { name: "Stone Beetle", boost: "+0.1 Stone", type: "Collectible", cost: { coins: 1000, materials: { Stone: 20 } } },
    { name: "Iron Beetle", boost: "+0.1 Iron", type: "Collectible", cost: { coins: 2000, materials: { Iron: 20 } } },
    { name: "Gilded Swordfish", boost: "+0.1 Gold", type: "Collectible", cost: null }, // fishing reward, no craft cost
    { name: "Volcano Gnome", boost: "+0.1 Stone, Iron & Gold (Volcano Island)", type: "Collectible", cost: null }, // free (Volcano Island reward)
    { name: "Macropinna", boost: "+0.1 Obsidian", type: "Collectible", cost: null }, // not in the marketplace feed
  ];
  for (const extra of EXTRA_BOOST_ITEMS) {
    if (boostItems.some(b => b.name === extra.name)) continue;
    const has = collectibleActive(extra.name);
    const owned = collectibleOwned(extra.name);
    const effects = parseBoostEffects(extra.boost, extra.name);
    const categories = classifyToCategories(effects);
    // Calculate craft cost in SFL
    let floor = 0;
    if (extra.cost && exchangeRates.coinsPerSFL > 0) {
      floor = (extra.cost.coins || 0) / exchangeRates.coinsPerSFL;
      if (extra.cost.materials) {
        for (const [mat, qty] of Object.entries(extra.cost.materials)) {
          floor += (p2pPrices[mat] || 0) * qty;
        }
      }
    }
    boostItems.push({
      name: extra.name, type: extra.type, boost: extra.boost,
      floor, supply: 0, has, owned, effects, categories, markCost: 0,
    });
  }

  // Chapter / reward / drop items the marketplace feed does not list (core/data/chapter-items.mjs).
  // An owned one must count; an unowned one is shown with its value, priced only when the game
  // fixes a price (shop tickets × the roadmap's ticket value) — an auction item is never "free".
  const ticketValue = Number((settings.roadmapSettings || {}).ticketValueSfl) || 0;
  const chapterPriced = [];
  for (const c of CHAPTER_BOOST_ITEMS) {
    if (boostItems.some(b => b.name === c.name)) continue;
    const has = c.type === "Wearable" ? wearableActive(c.name) : collectibleActive(c.name);
    const owned = c.type === "Wearable" ? wearableOwned(c.name) : collectibleOwned(c.name);
    // A cooldown item's worth depends on which power skills this farm has.
    const effects = c.powerCooldownMult ? powerCooldownEffects(skills, c.powerCooldownMult) : parseBoostEffects(c.boost, c.name);
    const categories = classifyToCategories(effects);
    let floor = 0, priced = false;
    if (c.source === "shop" && c.ticket && c.ticket.item === CHAPTER_TICKET && ticketValue > 0) {
      priced = true; floor = c.ticket.qty * ticketValue;
    } else if (c.source === "market" && c.id) {
      // The feed's row for this id: its floor, or the last sale when the floor is missing or a
      // joke listing (99,999,999,999,999).
      const row = (nftData[c.type === "Wearable" ? "wearables" : "collectibles"] || []).find((r) => r && Number(r.id) === c.id);
      const f = row ? parseFloat(row.floor) || 0 : 0;
      floor = f > 0 && f < 1e6 ? f : (row ? parseFloat(row.lastSalePrice) || 0 : 0);
      priced = floor > 0;
    }
    boostItems.push({
      name: c.name, type: c.type, boost: c.boost, floor, supply: 0, has, owned, effects, categories, markCost: 0,
      source: c.source, chapter: c.chapter, ticket: c.ticket || null, priceUnknown: !priced,
    });
    if (priced && !owned) chapterPriced.push({ name: c.name, type: c.type, floor, boost_text: c.boost });
  }

  // Add skill boosts from full skill tree
  const skillCostInfo = calcSkillPointCost(farm.bumpkin, p2pPrices, farm);
  /*
   * Free skill points — ONE formula, the game's (choseSkill.ts getAvailableBumpkinSkillPoints):
   * level − points spent. Not level − 1: a level-1 bumpkin already holds one point. Rank-ups
   * (Level 2/3) are bought with points too, so they count as spent. Served here so the roadmap
   * and both page views read the same number instead of three different ones.
   */
  {
    let spent = 0;
    for (const [sn, lvl] of Object.entries(skills)) {
      const sd = SKILL_TREE_DATA[sn];
      if (!sd) continue;
      spent += sd.points || 0;
      const up = SKILL_UPGRADES[sn];
      const rank = Number(lvl) || 1;
      if (up && rank > 1) spent += (rank - 1) * skillUpgradeCost(up.tier).points;
    }
    skillCostInfo.spentPoints = spent;
    skillCostInfo.freePoints = Math.max(0, (skillCostInfo.level || 0) - spent);
  }
  /*
   * Skills that only upgrade a PLACED collectible's area boost (harvest.ts / plant.ts): the game
   * applies them inside the collectible's AOE branch, so with the collectible not placed they do
   * nothing. Horror Mike / Laurie's Gains are +0.1 on top of the crow's +0.2 (gameExtraEffects
   * carries the +0.2); Chonky Scarecrow turns the Basic Scarecrow's ×0.8 basic-crop time into
   * ×0.7, i.e. ×0.875 more (its SKILL_TREE_DATA text).
   */
  const skillNeedsPlaced = { "Horror Mike": "Scary Mike", "Laurie's Gains": "Laurie the Chuckle Crow", "Chonky Scarecrow": "Basic Scarecrow",
    "Loyal Macaw": "Macaw", "Pear Turbocharge": "Immortal Pear" };
  for (const [skillName, skill] of Object.entries(SKILL_TREE_DATA)) {
    const has = skills[skillName] !== undefined;
    const boostText = skill.buff + (skill.debuff ? "\n" + skill.debuff : "");
    const needs = skillNeedsPlaced[skillName];
    const inactive = !!(needs && !collectibleActive(needs));
    let effects = inactive ? [] : parseBoostEffects(boostText, skillName);
    // Feed effects of the named animal skills come from the table alone — the text's own
    // "-25% feed for Chickens" on top of it cut that animal's feed twice.
    if (SKILL_FEED_EFFECTS[skillName]) {
      effects = effects.filter((e) => e.type !== "feed_reduction");
      for (const [cat, value] of Object.entries(SKILL_FEED_EFFECTS[skillName])) {
        effects.push({ type: "feed_reduction", value, cat });
      }
    }
    const categories = classifyToCategories(effects);
    // Add tree-based categories ONLY for skills the parser couldn't classify (ended up as "other" only)
    const hasOnlyOther = categories.length === 1 && categories[0] === "other";
    if (hasOnlyOther) {
      const TREE_TO_CATS = {
        "Animals": ["chickens", "cows", "sheep"],
        "Crops": ["crops"],
        "Fruit Patch": ["fruits"],
        "Greenhouse": ["greenhouse"],
        "Fishing": ["fishing"],
        "Mining": ["stone", "iron", "gold", "crimstone"],
        "Trees": ["trees"],
        "Bees & Flowers": ["bees", "flowers"],
        "Cooking": ["cooking"],
        "Cave": ["cave"],
      };
      const treeCats = TREE_TO_CATS[skill.tree];
      if (treeCats) {
        categories.length = 0; // clear "other"
        categories.push(...treeCats);
      }
    }
    // A taken skill works at the rank the farm has; the text and `rank1Effects` are rank 1.
    const rank1Effects = effects;
    if (has && Number(skills[skillName]) > 1) effects = skillEffectsAtRank(skillName, rank1Effects, skills[skillName]);
    // Skill cost = skill points × SFL per skill point
    const skillFloor = skillCostInfo.sflPerPoint > 0 ? skill.points * skillCostInfo.sflPerPoint : 0;
    boostItems.push({
      name: skillName, type: "Skill", boost: boostText,
      floor: skillFloor, supply: 0, has, effects, categories,
      ...(effects !== rank1Effects ? { rank1Effects } : {}),
      skillPoints: skill.points, skillTree: skill.tree, skillTier: skill.tier,
      isPower: skill.power || false,
      ...(needs ? { requires: needs, requiresActive: !inactive } : {}),
    });
  }

  // A boost no category values carries WHY (side-values noValueReason) — POWER's qualitative rows
  // and ROADMAP's no-value list show it, so nothing drops out without a word.
  for (const b of boostItems) {
    const valued = (b.categories || []).some((c) => POWER_CATEGORIES[c] && (POWER_CATEGORIES[c].quantifiable || POWER_CATEGORIES[c].side));
    if (!valued) b.noValueReason = noValueReason(b.name, b.categories);
  }

  // Process "Disabled if X Active" — mark items superseded by stronger owned items
  for (const b of boostItems) {
    const disabledByEffects = b.effects.filter(e => e.type === "disabled_by");
    if (disabledByEffects.length > 0) {
      b.disabledBy = disabledByEffects.flatMap(e => e.names);
      b.effects = b.effects.filter(e => e.type !== "disabled_by"); // remove meta-effects
      // Check if any superseding item is ACTIVE on this farm (placed / equipped / skill taken)
      // — an unplaced Foreman Beaver does not switch Woody off in the game either.
      const activeSuperseder = b.disabledBy.find(name =>
        collectibleActive(name) || wearableActive(name) || skills[name] !== undefined
      );
      if (activeSuperseder) {
        b.isDisabled = true;
        b.disabledByName = activeSuperseder;
      }
    }
  }

  // Inject boosts the marketplace NFT API doesn't expose but the game applies (faithful port).
  /*
   * ONLY what the feed does not already carry. gameExtraEffects was written when the feed
   * exposed ~6 boosts; it now lists Giant Kale, Sheaf of Plenty, Maximus, Sir Goldensnout,
   * Pharaoh Gnome, Non La Hat, Infernal Pitchfork… with their yield text, so the same boost
   * arrived twice (Giant Kale +4 Kale where the game gives +2). An extra is dropped when an
   * item of the same name already contributes the same kind of effect with the same scope —
   * type/product/tier must match, so Cabbage Girl's feed text (a grow-TIME boost) does not
   * swallow its +0.25 Cabbage yield from the game.
   */
  const _sameScope = (a, b) => a.cat === b.cat && a.type === b.type
    && (a.product || null) === (b.product || null) && (a.cropTier || null) === (b.cropTier || null);
  const _extraEff = gameExtraEffects(farm).filter((e) => !boostItems.some((b) =>
    b.name === e.source && (b.effects || []).some((x) => _sameScope(x, e))));
  if (_extraEff.length) boostItems.push({ name: "Game boosts (API-missing)", type: "Game", boost: _extraEff.map(e => e.raw).join(" · "), floor: 0, supply: 0, has: true, effects: _extraEff, categories: classifyToCategories(_extraEff), markCost: 0 });

  // Build category → boosts mapping
  const catBoosts = {};
  for (const catId of Object.keys(POWER_CATEGORIES)) {
    catBoosts[catId] = boostItems.filter(b => b.categories.includes(catId));
  }

  // Detect stock modifiers for cost calculations
  const stockMods = detectStockModifiers(farm);

  // Detect current season
  const season = (farm.season?.season || "").toLowerCase();

  // Slim nftData for the client — the page kept the WHOLE upstream response on
  // powerState.nftData, but its two remaining consumers (roadmapBuildMissing iterating
  // collectibles/wearables; nftFloor reading floors) touch exactly these four fields.
  // Same shape, so both consumers work verbatim on the slim copy.
  const nftSlim = {};
  for (const tk of ["collectibles", "wearables"]) {
    nftSlim[tk] = (nftData[tk] || []).filter((it) => it && it.name).map((it) => ({
      name: it.name, floor: it.floor, boost_text: it.boost_text, supply: it.supply,
    }));
  }
  // Priced chapter shop items become roadmap candidates like any NFT; unpriced ones stay out.
  for (const c of chapterPriced) {
    const tk = c.type === "Wearable" ? "wearables" : "collectibles";
    nftSlim[tk] = nftSlim[tk].filter((x) => x.name !== c.name).concat({ name: c.name, floor: c.floor, boost_text: c.boost_text, supply: 0 });   // over the feed's row, which has no boost text
  }

  // ── categories: renderPowerContent's per-category summary pipeline (page ~18100-18190),
  // ported VERBATIM with powerState reads parameterized. Runs on the same catBoosts built
  // above; `settings.savedProducts` mirrors the page's product selectors (query `products`).
  const savedProducts = settings.savedProducts || {};
  // Same set as roadmapOwnedEffects and the summary loop's ownedEffects: active AND not
  // disabled. It used to be has-only here, so a Woody the Beaver switched off by Foreman
  // still sped up the tree cycle the tool cost is counted on.
  const roadmapOwnedEff = (cat) => boostItems.filter(b => b.has && !b.isDisabled).flatMap(b => b.effects.filter(e => e.cat === cat)).concat(activeShrineEffects(farm, cat));

  // Derive Oil unit cost from actual drill cost / actual boosted yield
  // Uses farm's real boosts (Infernal Drill = free, yield boosts, speed boosts)
  const oilOwnedEffects = (catBoosts["oil"] || []).filter(b => b.has && !b.isDisabled).flatMap(b => getEffectsForCategory(b, "oil"));
  const oilBoostedResult = applyBoosts("oil", "Oil", capacity, oilOwnedEffects);
  // render-time semantics: powerState was SET on the page here, so the tool calc saw the
  // farm's physical nodes and the roadmap-owned boosted cycle — pass both explicitly.
  const oilToolInfo = calcToolCostPerDay("oil", capacity, exchangeRates, p2pPrices, stockMods, undefined, farm, roadmapOwnedEff("oil"));
  if (oilBoostedResult.unitsPerDay > 0 && oilToolInfo.costPerDay > 0) {
    p2pPrices["Oil"] = oilToolInfo.costPerDay / oilBoostedResult.unitsPerDay;
  } else if (oilBoostedResult.unitsPerDay > 0) {
    p2pPrices["Oil"] = 0; // free drilling (Infernal Drill) → oil is free
  }

  let totalBaseSfl = 0, totalBoostedSfl = 0, totalCostSfl = 0, oilConsumedCost = 0;
  const catSummaries = {};
  for (const [catId, catDef] of Object.entries(POWER_CATEGORIES)) {
    if (!catDef.quantifiable) continue;
    const product = savedProducts[catId] || getDefaultProduct(catId);
    const ownedEffects = catBoosts[catId].filter(b => b.has && !b.isDisabled).flatMap(b => getEffectsForCategory(b, catId)).concat(activeShrineEffects(farm, catId));

    let baseSfl, boostedSfl, boostedUnitsPerDay = 0, boostedCycle = 0;
    let animalBreakdown = null;
    if (isAnimalCat(catId)) {
      const baseInfo = getAnimalCatSfl(catId, capacity, [], p2pPrices);
      const boostedInfo = getAnimalCatSfl(catId, capacity, ownedEffects, p2pPrices);
      baseSfl = baseInfo.totalSfl;
      boostedSfl = boostedInfo.totalSfl;
      animalBreakdown = boostedInfo.breakdown;
    } else {
      const priceProduct = getPriceProduct(catId, product);
      const baseResult = applyBoosts(catId, product, capacity, [], farm);
      baseSfl = unitToSfl(baseResult.unitsPerDay, priceProduct, p2pPrices);
      const boostedResult = applyBoosts(catId, product, capacity, ownedEffects, farm);
      boostedSfl = unitToSfl(boostedResult.unitsPerDay, priceProduct, p2pPrices);
      boostedUnitsPerDay = boostedResult.unitsPerDay;
      boostedCycle = boostedResult.effectiveCycle || 0;
    }

    // Calculate production costs (with and without discounts)
    let costPerDay = 0, restockPerDay = 0, costDetails = null;
    let baseCostPerDay = 0; // cost WITHOUT skill discounts
    if (catId === "crops" || catId === "fruits" || catId === "greenhouse") {
      const c = calcSeedCostPerDay(catId, product, capacity, exchangeRates, stockMods, ownedEffects, p2pPrices);
      costPerDay = c.costPerDay;
      baseCostPerDay = c.costPerDay; // seeds have no skill discount
      restockPerDay = c.restockPerDay;
      costDetails = c;
    } else if (catId === "obsidian") {
      // Check for lava cost reduction effects (e.g., Lava Swimwear -50%)
      const lavaCostMult = ownedEffects
        .filter(e => e.type === "lava_cost_reduction")
        .reduce((acc, e) => acc * (1 - e.value), 1);
      const c = calcLavaPitCostPerDay(capacity, p2pPrices, season, lavaCostMult, boostedCycle); // lit as often as the output above
      const cBase = calcLavaPitCostPerDay(capacity, p2pPrices, season, undefined, boostedCycle);
      costPerDay = c.costPerDay;
      baseCostPerDay = cBase.costPerDay;
      costDetails = c;
    } else if (["trees", "stone", "iron", "gold", "crimstone", "oil"].includes(catId)) {
      const c = calcToolCostPerDay(catId, capacity, exchangeRates, p2pPrices, stockMods, undefined, farm, roadmapOwnedEff(catId));
      const cBase = calcToolCostPerDay(catId, capacity, exchangeRates, p2pPrices, stockMods, true, farm, roadmapOwnedEff(catId));
      costPerDay = c.costPerDay;
      baseCostPerDay = cBase.costPerDay;
      restockPerDay = c.restockPerDay;
      costDetails = c;
      costDetails.baseCostPerDay = cBase.costPerDay;
      costDetails.baseToolSfl = cBase.toolSfl;
    } else if (isAnimalCat(catId)) {
      const c = calcAnimalFeedCost(catId, capacity, p2pPrices, ownedEffects, stockMods);
      const cBase = calcAnimalFeedCost(catId, capacity, p2pPrices, [], stockMods);
      // Add sickness cost — in the CURRENT season: seasonal protection (Frozen Cow…) only
      // counts while its season is on.
      const sc = calcSicknessCost(catId, capacity, p2pPrices, boostItems, skills, undefined, season);
      const scBase = calcSicknessCost(catId, capacity, p2pPrices, [], {}, undefined, season);
      costPerDay = c.costPerDay + sc.costPerDay;
      baseCostPerDay = cBase.costPerDay + scBase.costPerDay;
      costDetails = c;
      costDetails.sicknessCost = sc;
      costDetails.sicknessBaseCost = scBase;
    }
    const totalCatCost = costPerDay + restockPerDay;
    const totalCatBaseCost = baseCostPerDay + restockPerDay;
    /*
     * Oil is counted ONCE in the totals. The oil category already carries the drilling
     * (its tool cost is the whole expense, it grosses nothing because oil is not sellable),
     * and Oil's unit price IS that drilling cost ÷ output — so the greenhouse's oil line is
     * the same FLOWER again. The greenhouse row keeps it (it decides whether growing pays);
     * only the page total drops it.
     */
    oilConsumedCost += (costDetails && costDetails.oilCostPerDay) || 0;
    totalCostSfl += totalCatCost;

    totalBaseSfl += baseSfl;
    totalBoostedSfl += boostedSfl;
    catSummaries[catId] = { baseSfl, boostedSfl, delta: boostedSfl - baseSfl, product, boostedUnitsPerDay, animalBreakdown, costPerDay: totalCatCost, baseCostPerDay: totalCatBaseCost, costSavings: totalCatBaseCost - totalCatCost, costDetails };
    /*
     * Fishing has no price basis: "Fish" is a placeholder product — fish cannot be sold, and the
     * catch is a random species mix per bait, so there is no single FLOWER value to multiply by.
     * (What more fish a cast saves is the side model fishNet, core/engine/side-values.mjs.) It is flagged UNVALUED instead of reading as a real 0/day, and every
     * fishing boost inherits the flag below.
     */
    if (catId === "fishing" && !(p2pPrices[getPriceProduct(catId, product)] > 0)) {
      catSummaries[catId].unvalued = true;
      catSummaries[catId].unvaluedReason = "fish cannot be sold";
    }
  }
  // The oil the greenhouse burns was already paid for as the oil category's drilling (see
  // above) — only when this farm drills it itself, otherwise the greenhouse line is the cost.
  const oilDedup = (catSummaries.oil && catSummaries.oil.costPerDay > 0) ? Math.min(oilConsumedCost, catSummaries.oil.costPerDay) : 0;
  totalCostSfl -= oilDedup;
  // Restock (localStorage settings) stays client-side; totals here cover the per-category
  // pipeline only — exactly the part the page's loop computed before its restock block.
  const categories = { catSummaries, totalBaseSfl, totalBoostedSfl, totalCostSfl, oilPrice: p2pPrices["Oil"], oilCountedInDrilling: oilDedup };

  // ── restockQueues: buildQueueData verbatim (page ~18114). The page's restock
  // SETTINGS (mode/trigger/activeQueues) are localStorage-only interactive state and
  // calcRestockCost on them is trivial — queues are the computed part, so THEY ship;
  // the client keeps calcRestockCost so toggles stay instant with no refetch.
  const restockQueues = buildQueueData(savedProducts, capacity, exchangeRates, stockMods, catBoosts, p2pPrices, farm);

  // ── boostValues: per-(boost, category) solo/synergy/ROI via the roadmap engine
  // (core/engine/roadmap.mjs), replacing renderPowerContent's three calcBoostValue call
  // sites. Placed AFTER the categories block so the engine sees the render-time Oil
  // price mutation, exactly like the page. `roadmapSettingsRaw` = the client's
  // localStorage sfl_roadmap_settings (query `roadmap`) — marketFee/coinsFree/… feed
  // into the valuations even though calcBoostValue forces effMode theoretical.
  // roi: Infinity is JSON-unrepresentable → null on the wire (client maps back).
  // Held in a variable because it is re-published at the end of this function: skillRanks is not
  // built until after boostValues, and the roadmap needs it to price Level 2 / Level 3 upgrades.
  const powerCtx = { farm, inventory, capacity, exchangeRates, stockMods, p2pPrices, boostItems, savedProducts, season, nftData: nftSlim, skillCostInfo, roadmapSettingsRaw: settings.roadmapSettings || {}, sideActivity: settings.activity || null, xpBudget: settings.xpBudget || null };
  _setPowerContext(powerCtx);
  /*
   * `settings.measured` = value everything at this farm's OBSERVED throughput instead of the
   * theoretical ceiling. It only means anything when the caller POSTed farm-history snapshots
   * (api/compute sets the roadmap state from them first); without that roadmapEffFactor falls
   * back and the two bases coincide.
   *
   * Declared HERE, above the first consumer. Putting it after this loop made every
   * calcBoostValue call throw a ReferenceError which the surrounding try/catch swallowed —
   * boostValues came back empty and four tests failed with "cannot read synergy of undefined"
   * rather than pointing at the real cause.
   */
  const effMode = settings.measured ? "measured" : undefined;
  /*
   * Scaling to measured throughput has to happen HERE, not by asking calcBoostValue for it.
   *
   * calcBoostValue takes an effMode, but neither roadmapCatBreakdown nor roadmapMiningChain —
   * the two functions that actually produce its numbers — ever calls roadmapEffFactor. So the
   * flag changes nothing downstream and every value it returns is theoretical — which is why
   * the wishlist's measured column is built by scaling below (boostValuesEff), not by the flag.
   *
   * So the per-category value is multiplied by that category's measured ratio, which is what
   * the roadmap's own skills view does to its parts. Categories with no harvest signal fall
   * back inside roadmapEffFactor, so animals and obsidian stay at 1 rather than being guessed.
   */
  const effRs = getRoadmapSettings(settings.roadmapSettings || {});
  /*
   * The basis is the user's Efficiency toggle, not "did history happen to be posted".
   *
   * `settings.measured` is set by api/compute purely because a { snapshots } body arrived, so
   * this page went measured while the roadmap — which reads effMode — could be sitting on
   * "100% (theoretical)". The same boost then read one number here and another there, differing
   * by exactly that category's efficiency, with no control anywhere that moved both.
   *
   * roadmapEffFactor resolves the cases on its own: a manual slider override wins, effMode
   * "theoretical" returns 1, and with no measured history in the roadmap state it returns 1.
   * That last case is only true because api/compute SCOPES the roadmap state to the request
   * (reset after every request, set before the pass that reads it). The state is module-level;
   * before that scoping a plain GET on a warm instance was scaled by whatever efficiency the
   * previous roadmap/wishlist request — possibly for another farm — had left behind.
   */
  const effScale = (catId) => roadmapEffFactor(catId, effRs);
  const fishingUnvalued = !!(catSummaries.fishing && catSummaries.fishing.unvalued);
  const boostValues = {};
  for (const [catId, catDef] of Object.entries(POWER_CATEGORIES)) {
    if (!catDef.quantifiable) continue;
    const product = valuedProduct(catId, savedProducts);
    boostValues[catId] = {};
    for (const b of catBoosts[catId]) {
      try {
        const v = calcBoostValue(b, catId, product, capacity, p2pPrices, catBoosts[catId], b.has, effMode);
        delete v.netWith; delete v.netWithout;   // formula-panel detail, not payload
        if (!isFinite(v.roi)) v.roi = null;
        if (!isFinite(v.solo)) v.solo = 0;
        if (!isFinite(v.synergy)) v.synergy = 0;
        // Measured basis: scale to this category's observed throughput, then re-derive the ROI
        // from the scaled value so cost/value stay consistent.
        const f = effScale(catId);
        if (f !== 1) {
          v.solo *= f; v.synergy *= f;
          v.roi = (b.floor > 0 && v.synergy > 0) ? b.floor / v.synergy : null;
        }
        if (catId === "fishing" && fishingUnvalued) v.unvalued = true;   // 0 means "no price", not "worthless"
        boostValues[catId][b.name] = v;
      } catch {}
    }
  }

  /*
   * COMPOST tree, folded into boostValues so the existing skill UI reads it with no render
   * change. calcBoostValue works off the applyBoosts effect stack, and no compost skill has an
   * effect there — a composter's output is not a category boost — so the whole tree came out at
   * exactly 0 and read as worthless.
   *
   * Only the per-DAY rows go in. The three power skills ("Sprout Mix on all plots") are worth a
   * figure per ACTIVATION, and how often you press it is a player habit this app does not
   * measure; putting a guessed daily rate into the same column as measured ones would corrupt
   * the column. They travel in `compostSkills` instead, where the page can show them as what
   * they are.
   */
  const compostSkills = compostSkillValues(farm, p2pPrices, season, { savedProducts, capacity });
  for (const r of compostSkills) {
    if (r.value == null || !isFinite(r.value)) continue;   // unpriced or per-activation only
    const cat = r.item === "Fruitful Blend" ? "fruits" : "crops";
    if (!boostValues[cat]) continue;
    // solo === synergy: a composter's output does not stack with the category's other boosts,
    // so there is no diminishing return to model here.
    boostValues[cat][r.skill] = { solo: r.value, synergy: r.value, roi: null,
      conditional: r.conditional || null, harmful: !!r.harmful };
  }

  /*
   * SIDE categories (salt, …): the game's rule for the activity, run with and without the item
   * on this farm (core/engine/side-values.mjs). A skill not taken yet is valued at rank 1, a taken
   * one at the rank it has. Throughput is the measured activity when the caller posted the weekly
   * records (settings.activity), else what the nodes allow.
   */
  // The value itself is calcBoostValue's side branch — the one valuation the buy path reads too.
  for (const b of boostItems) {
    const m = SIDE_MODELS[b.name];
    if (!m || b.isDisabled) continue;
    let r = null;
    try { r = calcBoostValue(b, m.cat, null, capacity, p2pPrices, catBoosts[m.cat] || [], b.has, effMode); } catch { r = null; }
    if (!r || !isFinite(r.synergy)) continue;
    (boostValues[m.cat] = boostValues[m.cat] || {})[b.name] = { ...r, roi: isFinite(r.roi) ? r.roi : null };
  }

  // A 0 always says why, so "worth nothing here" cannot be mistaken for "the tracker missed it".
  const coinsFreeNow = roadmapCoinsFree(effRs);
  const zeroReason = (b, catId) => {
    const def = POWER_CATEGORIES[catId], what = def.label.toLowerCase();
    const n = def.side ? ({ pigs: farmPigs(farm).length, cave: farmBins(farm), machine: farmHasCropMachine(farm) ? 1 : 0 })[catId]
      : catId === "fishing" ? 1 : getCapacityCount(catId, capacity);
    if (n === 0) return `you have no ${what}`;
    const effs = b.effects.filter((e) => e.cat === catId);
    if (b.name === "Petal Blessed") return "flowers cannot be sold — a flower has no FLOWER price";
    if (b.name === "Grease Lightning") return "refills the wells sooner, but every drill still costs its tool and Oil cannot be sold";
    if (b.requires && !b.requiresActive) return `works only with ${b.requires} placed`;
    if (catId === "fishing" && effs.some((e) => e.type === "daily_flat")) return "more reels a day — each costs a rod and a worm, and a fish is worth no more than that; the LEVELING page has the XP";
    if (catId === "flowers") return "flowers cannot be sold — a flower has no FLOWER price";
    if (catId === "obsidian" && effs.some((e) => /^speed/.test(e.type))) return "only lights the pits faster: each Obsidian costs the same fuel and cannot be sold";
    if (effs.some((e) => /^feed_reduction$|^free_feed$/.test(e.type)) && (capacity.goldenAnimals || {})[ANIMAL_CAT_MAP[catId]]) return `your ${what} already eat for free`;
    if (coinsFreeNow && (effs.some((e) => /^(cost_reduction|seed_cost_pct)$/.test(e.type)) || ["Cheap Rakes", "Alchemist Apron"].includes(b.name))) return "saves coins only, and you have enough of them (coins count as free)";
    if (def.side && !settings.activity && ["aging", "xp", "compost"].includes(catId)) return "needs the farm history (tracked farms only)";
    if (catId === "cave") return "the cave costs more than it gives at today's prices — a boost only makes the loss smaller";
    if (effs.length && effs.every((e) => e.type === "qualitative")) return noValueReason(b.name, [catId]);
    return "adds nothing with your current setup and prices";
  };
  for (const [catId, vals] of Object.entries(boostValues)) for (const [name, v] of Object.entries(vals)) {
    if (Math.abs(v.synergy) > 1e-9 || v.disabled || v.redundantFreeTool || v.ifGrown) continue;
    const b = boostItems.find((x) => x.name === name);
    if (b) v.zeroReason = zeroReason(b, catId);
  }

  /*
   * Ascension RANKS (Level 2 / Level 3), computed here rather than on the page.
   *
   * The rank layer used to live inline in flowers.html only, so anything else that wanted
   * "what is Level 2 worth" had nothing to read and re-derived it — the roadmap priced Frugal
   * Miner at +10.00/day where this says +0.31. Serving it means one number, one engine.
   *
   * A rank's value is the MARGINAL of the rank-up: calcBoostValue re-run with the effects
   * scaled to that rank, minus the same at the rank below. A skill can pay out in several
   * categories, so `delta` sums them, exactly as a multi-category boost is summed elsewhere.
   *
   * Cost prices the SKILL POINTS only (points × the farm's cheapest XP recipe). Ascension
   * Shards are reported but not valued: they are not tradable, so there is no price to use.
   */
  const skillRanks = {};
  for (const b of boostItems) {
    if (b.type !== "Skill" || !SKILL_UPGRADES[b.name]) continue;
    const cats = (b.categories || []).filter((c) => POWER_CATEGORIES[c] && POWER_CATEGORIES[c].quantifiable);
    let info = null;
    const byLvl = new Map();
    for (const catId of cats) {
      const product = valuedProduct(catId, savedProducts);
      let r = null;
      try { r = powerSkillRankVals(b, catId, product, capacity, p2pPrices, catBoosts[catId] || [], b.has, effMode); } catch { r = null; }
      if (!r || !r.rows.length) continue;
      info = info || r;
      for (const row of r.rows) {
        const cur = byLvl.get(row.lvl) || { lvl: row.lvl, delta: 0, byCat: {}, points: row.points, shards: row.shards };
        const d = (isFinite(row.delta) ? row.delta : 0) * effScale(catId);
        if (d !== 0) { cur.delta += d; cur.byCat[catId] = d; }
        byLvl.set(row.lvl, cur);
      }
    }
    if (!info) continue;
    const sflPerPoint = skillCostInfo.sflPerPoint || 0;
    const rows = [...byLvl.values()].sort((x, y) => x.lvl - y.lvl).map((r) => {
      const sflCost = sflPerPoint * r.points;
      // roi: Infinity is JSON-unrepresentable → null on the wire, same rule as boostValues.
      const roi = (r.delta > 0.0001 && sflCost > 0) ? sflCost / r.delta : null;
      return { ...r, text: skillRankText(info.up, r.lvl), sflCost, roi };
    });
    /*
     * `level` is the rank the farm is ALREADY at — bumpkin.skills stores it as a number, not a
     * flag. Ranks are sequential, so the only one that can be bought next is level + 1; a
     * consumer building a buy order must not offer Level 3 before Level 2. The full rows[] is
     * still served because the Power page lists every rank as reference.
     */
    const level = Number(skills[b.name]) || 0;
    skillRanks[b.name] = {
      tier: info.up.tier, maxLevel: info.up.maxLevel, kind: info.up.kind,
      priceable: info.priceable, cost: info.cost,
      skillTree: b.skillTree || null, has: !!b.has, level,
      nextLevel: b.has && level < info.up.maxLevel ? level + 1 : null,
      rows,
    };
  }

  // Side skills (salt, …): the same ladder, each rank's marginal from the side model.
  for (const b of boostItems) {
    const m = SIDE_MODELS[b.name];
    const up = SKILL_UPGRADES[b.name];
    if (b.type !== "Skill" || !m || !m.skill || !up || !(up.maxLevel > 1) || skillRanks[b.name]) continue;
    const cost = skillUpgradeCost(up.tier);
    const sflPerPoint = skillCostInfo.sflPerPoint || 0;
    const rows = [];
    for (let l = 2; l <= up.maxLevel; l++) {
      let d = 0;
      try { d = roadmapSideRankDelta(b.name, l) || 0; } catch { d = 0; }
      const sflCost = sflPerPoint * cost.points;
      rows.push({ lvl: l, delta: d, byCat: { [m.cat]: d }, points: cost.points, shards: cost.shards,
        text: skillRankText(up, l), sflCost, roi: d > 0.0001 && sflCost > 0 ? sflCost / d : null });
    }
    const level = Number(skills[b.name]) || 0;
    skillRanks[b.name] = { tier: up.tier, maxLevel: up.maxLevel, kind: up.kind, priceable: true, cost,
      skillTree: b.skillTree || null, has: !!b.has, level,
      nextLevel: b.has && level < up.maxLevel ? level + 1 : null, rows };
  }

  // Re-publish with the rank layer attached, so roadmapSkillCandidates can price L2/L3 without
  // rebuilding it. Same object identity for everything else.
  powerCtx.skillRanks = skillRanks;
  _setPowerContext(powerCtx);
  // Pigs and the cave as the farm stands — POWER's PIGS / CAVE panels.
  let cavePigs = null;
  try { cavePigs = roadmapCavePigs(); } catch { cavePigs = null; }

  /*
   * The wishlist's two columns, for a named subset only: THEORETICAL (every node harvested the
   * moment it respawns) and at this farm's MEASURED efficiency.
   *
   * boostValues above follows the user's Efficiency toggle, so on the default "real" setting it
   * is already the measured figure — and the old second pass asked calcBoostValue for
   * "measured", which (see effScale above) returns the THEORETICAL number. The wishlist then
   * printed them swapped (Scarecrow "theo" 0.41 / "eff" 1.04). Here both are built from one
   * calcBoostValue: theo unscaled, eff × this farm's measured ratio (effMode forced "real" —
   * the column is "measured" whatever the toggle says; manual overrides still apply). Only the
   * named items, because the full catalogue is ~380 boosts across every category.
   */
  let boostValuesEff, boostValuesTheo;
  const effFor = Array.isArray(settings.effectiveFor) ? new Set(settings.effectiveFor) : null;
  if (effFor && effFor.size) {
    boostValuesEff = {}; boostValuesTheo = {};
    const measRs = Object.assign({}, effRs, { effMode: "real" });
    for (const [catId, catDef] of Object.entries(POWER_CATEGORIES)) {
      if (!catDef.quantifiable) continue;
      const product = valuedProduct(catId, savedProducts);
      const f = roadmapEffFactor(catId, measRs);
      for (const b of catBoosts[catId]) {
        if (!effFor.has(b.name)) continue;
        try {
          const v = calcBoostValue(b, catId, product, capacity, p2pPrices, catBoosts[catId], b.has);
          delete v.netWith; delete v.netWithout;
          if (!isFinite(v.solo)) v.solo = 0;
          if (!isFinite(v.synergy)) v.synergy = 0;
          const theo = { ...v, roi: (b.floor > 0 && v.synergy > 0) ? b.floor / v.synergy : null };
          const eff = { ...v, solo: v.solo * f, synergy: v.synergy * f };
          eff.roi = (b.floor > 0 && eff.synergy > 0) ? b.floor / eff.synergy : null;
          (boostValuesTheo[catId] = boostValuesTheo[catId] || {})[b.name] = theo;
          (boostValuesEff[catId] = boostValuesEff[catId] || {})[b.name] = eff;
        } catch {}
      }
    }
  }

  /*
   * ── CROP MACHINE ──────────────────────────────────────────────────────────────────────
   *
   * The machine grows a fixed PACK of one crop across its plots, and the model differs from a
   * normal crop plot in two ways verified against the game:
   *
   *  1. TIME does not respond to ordinary crop speed boosts. A cycle is pack × base_grow / plots
   *     using the crop's BASE time — only crop-machine-specific speed (Groovy Gramophone, and the
   *     machinery skills Rapid Rig / Crop Processor Unit) shortens it, which is what
   *     cropMachineSpeedMult already isolates.
   *  2. QUANTITY does respond to the ordinary crop YIELD boosts (Acre Farm's ±, faction quivers,
   *     yield NFTs) — the same ones a plot gets. applyBoosts separates yield from speed, so the
   *     yield multiplier is taken and the speed multiplier from it is discarded.
   *
   * The old calcCropMachineDaily applied yield=1, so it overstated a basic crop under Acre Farm's
   * -0.5 by a third. The roadmap now reads this panel's crops per seed (powerCtx.cropMachineYields).
   *
   * PACK sizes are the game's fixed per-crop machine batch, read off the crops the machine can
   * grow (Sunflower 960 … Broccoli 216) — confirmed by the cycle time matching pack×base/plots on
   * every crop.
   */
  const CROP_MACHINE_PACK = {
    Sunflower: 960, Potato: 480, Pumpkin: 360,
    Rhubarb: 480, Zucchini: 480, Carrot: 240, Cabbage: 216, Yam: 216, Broccoli: 216,
  };
  // Every crop the machine can EVER grow, with the module skill that unlocks it (basic three
  // need nothing). Locked crops are shown too, so you can see what a module would add.
  const CROP_MACHINE_UNLOCK = {
    Sunflower: null, Potato: null, Pumpkin: null,
    Rhubarb: "Crop Extension Module I", Zucchini: "Crop Extension Module I",
    Carrot: "Crop Extension Module II", Cabbage: "Crop Extension Module II",
    Yam: "Crop Extension Module III", Broccoli: "Crop Extension Module III",
  };
  // CROP_MACHINE_NFTS (crop-machine.mjs): the crop-yield NFTs that reach the machine — shared
  // with the roadmap, which values the unowned ones in the buy path.
  let cropMachine = null;
  if (farmHasCropMachine(farm)) {
    const cmPlots = cropMachinePlots(farm);
    const cmOilPerHour = cropMachineOilPerHour(farm);
    const cmSpeed = cropMachineSpeedMult(farm, false);
    const oilPrice = p2pPrices["Oil"] || 0;
    const oilCostPerDay = cmOilPerHour * 24 * oilPrice;   // runs continuously, so the same for every crop
    const coinsPerSFL = (exchangeRates && exchangeRates.coinsPerSFL) || 0;   // 0 = no rate: seeds unpriced
    const cropBase = getBaseYield("crops");
    const skills = (farm.bumpkin && farm.bumpkin.skills) || {};
    const tierOf = (crop) => Object.keys(CROP_TIERS).find((t) => CROP_TIERS[t].includes(crop)) || null;
    const nftOwned = (n) => findCollectible(farm, n).length > 0;
    const wearableActive = (n) => { try { return isWearableEquipped(farm, n); } catch { return false; } };
    // All crop boost ITEMS (owned + not) from the catalogue, for the skill side of the lists.
    // Plot-only AOE boosts are dropped (see CROP_MACHINE_NFTS): by item name for feed items and
    // skills, by the `aoe` tag for the game-injected ones.
    const plotOnly = new Set(["Sir Goldensnout", "Scary Mike", "Horror Mike", "Laurie the Chuckle Crow", "Laurie's Gains", "Queen Cornelia", "Gnome"]);
    const machineEff = (b) => plotOnly.has(b.name) ? [] : getEffectsForCategory(b, "crops").filter((e) => !e.aoe);
    const allCropItems = (catBoosts["crops"] || []);
    const owned = allCropItems.filter((b) => b.has && !b.isDisabled);
    const ownedCropEff = owned.flatMap(machineEff).concat(activeShrineEffects(farm, "crops"));
    const applies = (eff, crop) => {
      if (eff.cat !== "crops") return false;
      if (eff.product && PRODUCT_TO_CATEGORY[eff.product] === "crops" && eff.product !== crop) return false;
      if (eff.cropTier && CROP_TIERS[eff.cropTier] && !CROP_TIERS[eff.cropTier].includes(crop)) return false;
      return true;
    };
    const yieldLabel = (eff) => eff.type === "yield_pct" ? `${eff.value >= 0 ? "+" : ""}${eff.value}%`
      : eff.type === "chance" ? `+${eff.pct}%×${eff.extra}` : `${eff.value >= 0 ? "+" : ""}${eff.value}`;
    const nftScopeHits = (nft, crop) => nft.scope === "all"
      || (nft.scope.tier && tierOf(crop) === nft.scope.tier)
      || (nft.scope.product && nft.scope.product === crop);

    const rows = Object.keys(CROP_MACHINE_PACK).map((crop) => {
      const baseSec = CROP_GROW_DATA[crop], pack = CROP_MACHINE_PACK[crop];
      if (!baseSec || !pack) return null;
      const unlockSkill = CROP_MACHINE_UNLOCK[crop];
      const locked = !!(unlockSkill && !skills[unlockSkill]);
      let ab; try { ab = applyBoosts("crops", crop, capacity, ownedCropEff, farm); } catch { return null; }
      const yieldPerSeed = cropBase * (ab.yieldMult || 1) + (ab.yieldFlat || 0);
      const cycleSec = pack * baseSec * cmSpeed / cmPlots;
      const cyclesPerDay = cycleSec > 0 ? 86400 / cycleSec : 0;
      const cropsPerDay = cyclesPerDay * pack * yieldPerSeed;
      const price = p2pPrices[crop] || 0;
      const revenue = cropsPerDay * price;
      const seedCostPerDay = coinsPerSFL > 0 ? (cyclesPerDay * pack) * (SEED_COSTS[crop] || 0) / coinsPerSFL : 0;

      // The two lists this crop cares about: what is ACTIVE on it now, and what could still be
      // added (skills you have not taken, NFTs you do not own) — each with its effect.
      const active = [], available = [];
      for (const b of allCropItems) {
        // SKILLS (clean, complete via the tree) and the game-injected crop boosts (faction
        // quiver, AOE) only. The marketplace catalogue's crop collectibles/wearables are excluded
        // here: most are SPEED boosts, which do not apply to the machine, and their boost text
        // parses noisily (Cabbage Girl's grow-TIME text once read as a -50% yield). Curated crop
        // yield NFTs come from CROP_MACHINE_NFTS below instead.
        if (b.type !== "Skill" && b.name !== "Game boosts (API-missing)") continue;
        for (const eff of machineEff(b)) {
          if (eff.type !== "yield_pct" && eff.type !== "yield_flat" && eff.type !== "chance") continue;
          if (!applies(eff, crop)) continue;
          // The game-injected boosts share one synthetic item name; the real source travels
          // on the effect so it de-dups against the NFT catalogue below by that name.
          const name = (b.name === "Game boosts (API-missing)")
            ? (eff.source || (eff.raw || "").replace(/\s*[+\-−][\d.].*$/, "").trim()) : b.name;
          const entry = { name, kind: b.type === "Skill" ? "Skill" : "NFT", label: yieldLabel(eff), debuff: (eff.value || 0) < 0 };
          (b.has ? active : available).push(entry);
        }
      }
      for (const nft of CROP_MACHINE_NFTS) {
        if (!nftScopeHits(nft, crop)) continue;
        const val = nft.value;
        const on = nft.kind === "wearable" ? wearableActive(nft.name) : nftOwned(nft.name);
        const entry = { name: nft.name, kind: "NFT", label: `+${val}`, debuff: false };
        (on ? active : available).push(entry);
      }
      // De-dup by name (a boost injected by the game AND listed in the catalogue would appear
      // twice); a name that is active is never also offered as available.
      const dedup = (list) => { const m = new Map(); for (const e of list) if (!m.has(e.name)) m.set(e.name, e); return [...m.values()]; };
      const activeD = dedup(active);
      const activeNames = new Set(activeD.map((e) => e.name));
      const availableD = dedup(available).filter((e) => !activeNames.has(e.name));

      return {
        crop, tier: tierOf(crop), locked, unlockSkill, pack,
        yieldPerSeed: +yieldPerSeed.toFixed(3), base: cropBase,
        cycleSec: Math.round(cycleSec), oilPerCycle: +(cmOilPerHour * cycleSec / 3600).toFixed(3),
        cyclesPerDay: +cyclesPerDay.toFixed(2), cropsPerDay: +cropsPerDay.toFixed(2),
        price, revenue: +revenue.toFixed(4), oilCost: +oilCostPerDay.toFixed(4), seedCost: +seedCostPerDay.toFixed(4),
        net: +(revenue - oilCostPerDay - seedCostPerDay).toFixed(4),
        active: activeD, available: availableD,
      };
    }).filter(Boolean);
    // Unlocked crops ranked by net; locked ones after, so the live choice leads.
    rows.sort((a, b) => (a.locked - b.locked) || (b.net - a.net));
    // Crops per seed on the power context, so the roadmap's machine rows (calcCropMachineDaily)
    // price the same yield this panel does instead of 1 crop per seed.
    powerCtx.cropMachineYields = {};
    for (const r of rows) powerCtx.cropMachineYields[r.crop] = r.yieldPerSeed;
    cropMachine = { plots: cmPlots, oilPerHour: cmOilPerHour, speedMult: cmSpeed, oilPrice, oilFlowerPerDay: +oilCostPerDay.toFixed(4), rows };
  }

  /*
   * Boosts you OWN but are not getting — a wearable sitting in the wardrobe unequipped, a
   * collectible sitting in inventory unplaced. Their boost only applies once active, so an
   * unactivated one is FLOWER/day left on the table, and the user found a +0.1 crimstone
   * wearable that had never been equipped.
   *
   * `has` is ACTIVE (placed / equipped) and `owned` is plain ownership, so dormant = owned and
   * not active. The income figures no longer count these (they used to, when `has` meant owned).
   *
   * Value is the marginal each would add, read from boostValues (best across its categories).
   * Disabled items are skipped: one superseded by a stronger active boost adds nothing.
   */
  const bestValue = (name) => {
    let v = 0;
    for (const cat of Object.keys(boostValues)) {
      const e = boostValues[cat][name];
      if (e && isFinite(e.synergy) && e.synergy > v) v = e.synergy;
    }
    return v;
  };
  const dormantBoosts = [];
  for (const b of boostItems) {
    if (b.type === "Skill" || b.isDisabled || !b.effects || !b.effects.length) continue;
    if (!(b.owned && !b.has)) continue;
    dormantBoosts.push({ name: b.name, type: b.type, boost: (b.boost || "").split("\n")[0], value: +bestValue(b.name).toFixed(2) });
  }
  dormantBoosts.sort((a, b) => b.value - a.value);

  // On-demand formula panel (the page's buildFormulaHTML, now in core): computed only
  // for the one requested boost — precomputing all ~380 panels would be megabytes.
  let formulaHtml;
  if (settings.formulaFor) {
    const isQual = settings.formulaCat === "qual";
    const bi = isQual
      ? boostItems.find(b => b.name === settings.formulaFor)
      : (catBoosts[settings.formulaCat] || []).find(b => b.name === settings.formulaFor);
    if (bi) {
      const fc = isQual ? ((bi.categories || ["other"])[0]) : settings.formulaCat;
      // On the best mix the derivation needs one product to show: the one the boost is for.
      const own = bi.effects.find((e) => e.cat === fc && (e.product || e.cropTier)) || {};
      const onMix = !savedProducts[fc] && valuedProduct(fc, savedProducts) === null;
      const product = savedProducts[fc] || (onMix && (own.product || (CROP_TIERS[own.cropTier] || [])[0])) || getDefaultProduct(fc);
      /*
       * The panel explains the number the value list SHOWS: boostValues[fc][name] (net, same
       * engine, same efficiency scale) plus the with/without nets it is the difference of. It
       * used to re-derive its own gross yield delta, so Tiki Totem's panel said 1.289/day · 75 d
       * next to a list reading 1.160/day · 84 d.
       */
      let explain = null;
      try {
        const raw = calcBoostValue(bi, fc, valuedProduct(fc, savedProducts), capacity, p2pPrices, catBoosts[fc] || [], bi.has, effMode);
        explain = { shown: (boostValues[fc] || {})[bi.name] || null, netWith: raw.netWith, netWithout: raw.netWithout,
          rawSynergy: raw.synergy, mixExample: onMix ? product : null, effFactor: effScale(fc), marketFee: effRs.marketFee };
      } catch {}
      try { formulaHtml = buildFormulaHTML(bi, fc, product, capacity, p2pPrices, catBoosts[fc] || [], explain); } catch {}
    }
  }

  // effUnmeasured: no measured efficiency applies to this response (no history posted, or the
  // history had no harvest signal) — every figure is at theoretical (100 %) throughput.
  const effUnmeasured = !(settings.effMeta && settings.effMeta.measured);
  return { boostItems, capacity, p2pPrices, skillCostInfo, exchangeRates, stockMods, season, nftData: nftSlim, categories, boostValues, skillRanks, cavePigs, composters: composterVerdicts(farm, p2pPrices, season, { savedProducts }), shrines: shrineStatuses(farm), weather: weatherProtection(farm), compostSkills, digging: diggingVerdict(farm, p2pPrices, exchangeRates, { coinsFree: false }), valueBasis: settings.measured ? "measured" : "theoretical", effUnmeasured, restockQueues, dormantBoosts, ...(cropMachine ? { cropMachine } : {}), ...(boostValuesEff ? { boostValuesEff, boostValuesTheo } : {}), ...(formulaHtml !== undefined ? { formulaHtml } : {}) };
}
