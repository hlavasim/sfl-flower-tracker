/*
 * FARM TIMERS — every countdown on the farm, as the game itself counts it.
 *
 * The phone widget (and the DASH "What's ready" list) used to keep their own tables of base times
 * and boost maths; the game's speed-rate timer model (2026-11-11, SPEED_BOOSTS) made all of that
 * wrong. This module asks the game's own code instead (core/game-sim/game.bundle.mjs — the
 * readiness helpers its UI calls: cooking / crafting queues, the Crop Machine, honey, salt charges,
 * temporary collectibles, animal love…). Where the game's UI does the maths inline (a hive's full
 * time, a pet's neglect day, the power-skill cooldown — skillUsed.ts does not load in Node), the
 * same expression is written here, with the file it is copied from.
 *
 * Input: the raw farm, the game bundle, the harvest replay's rows (core/engine/harvest-sim.mjs —
 * nodes with an exact next yield), now, and optional prices. Output: { timers, alerts, ... } —
 * timers grouped like the widget shows them (same name, ready within a minute → one row "xN").
 *
 * Row: { cat, name, icon, readyAt, count, amount?, product?, flower?, note? }
 *   cat = the widget's category switch (tree, crop, cooking, salt_farm, chickenLove, …);
 *   readyAt ≤ now = ready (since then), > now = running; null never (rows without a time are alerts).
 */

const DAY = 86400000, HOUR = 3600000, MIN = 60000;
const dayStart = (ms) => Math.floor(ms / DAY) * DAY; // 00:00 UTC — every daily reset in the game
const placed = (n) => n && ((n.x !== undefined && n.y !== undefined) || n.coordinates);

const HARVEST_CAT = { tree: "tree", stone: "stone", iron: "iron", gold: "gold", crimstone: "crimstone", oil: "oil",
  crop: "crop", fruit: "fruit", greenhouse: "greenhouse", flower: "flower", lava: "lava_pit" };
const ANIMAL_CAT = { Chicken: "chicken", Cow: "cow", Sheep: "sheep", Pig: "pig" };
export const ICONS = {
  tree: "🌳", stone: "🪨", iron: "⛓️", gold: "🥇", crimstone: "💎", sunstone: "☀️", oil: "🛢️", lava_pit: "🌋",
  crop: "🌾", fruit: "🍎", greenhouse: "🏡", flower: "🌸", mushroom: "🍄", beehive: "🍯",
  chicken: "🐔", cow: "🐄", sheep: "🐑", pig: "🐖", chickenLove: "💖", cowLove: "💖", sheepLove: "💖", pigLove: "💖",
  cooking: "🍳", crafting: "🔨", composter: "♻️", crop_machine: "🚜", crab_trap: "🦀", cave: "⛏️", aging_shed: "🐟",
  salt_farm: "🧂", power: "⚡", boosts: "⏳", weather_protection: "🌪️", floating_island: "🏝️", land_expansion: "🗺️",
  daily: "🎁", vip_chest: "💎", bud_box: "👽", pet_feed: "🍖", pet_caress: "💕",
  sick_animal: "🤢", trades: "💰", social_projects: "👷", pet_neglect: "💀",
};
const COOKING_BUILDINGS = ["Fire Pit", "Kitchen", "Bakery", "Deli", "Smoothie Shack"];
const COMPOSTERS = ["Compost Bin", "Turbo Composter", "Premium Composter"];
// Old Weather Shop items (still the protection on mainnet: the new Weather is a testnet flag).
// A used one stays placed looking the same (used: true); one still building has readyAt ahead.
const WEATHER_ITEMS = { "Tornado Pinwheel": "tornado", "Mangrove": "tsunami", "Thermal Stone": "great freeze", "Protective Pesticide": "insect plague" };
// skillUsed.ts COOLDOWN_WEARABLES (not exported): worn by the Bumpkin or a farmhand, they stack.
const COOLDOWN_WEARABLES = { "Luna's Crescent": 0.5, "Ascension Staff": 0.9 };
// VIPGift.tsx MONTHLY_REWARDS_DATES (inline in the game's UI): a gift period starts on each date.
const VIP_GIFT_DATES = ["2025-07-01", "2025-08-04", "2025-09-01", "2025-10-01", "2025-11-03", "2025-12-01", "2026-01-01", "2026-02-02"];
// Floating Island shop items worth an alert (the Telegram watcher in sfl-offer-watch has the same list).
export const FLOATING_TOTEMS = ["Ore Hourglass", "Timber Hourglass", "Time Warp Totem"];

// Every placed instance of a collectible: the farm, the home, and each interior floor
// (interior.ground / level_one…) — no coordinates = in the chest.
function placedCollectibles(farm, name) {
  const maps = [farm.collectibles, (farm.home || {}).collectibles,
    ...Object.values(farm.interior || {}).map((f) => f && f.collectibles)];
  return maps.flatMap((m) => (m && m[name]) || []).filter((c) => c && c.coordinates);
}

/*
 * A daily thing (chest, shake, dig): done today → counts down to the next 00:00 UTC; not yet → ready
 * since today's. Without a last time at all it is not on this farm → no row.
 */
function daily(lastAt, now) {
  if (!lastAt) return null;
  return lastAt >= dayStart(now) ? dayStart(now) + DAY : dayStart(now);
}

export function farmTimers(farm, G, { harvests = [], now = Date.now(), price = () => 0, recipeValue = {} } = {}) {
  const state = G.makeGame(farm);
  const raw = []; // ungrouped rows
  const alerts = [];
  const push = (cat, name, readyAt, extra = {}) => {
    if (Number.isFinite(readyAt)) raw.push({ cat, name, icon: ICONS[cat] || "•", readyAt, count: 1, ...extra });
  };
  const value = (item, qty) => { const p = price(item); return p > 0 && qty > 0 ? +(p * qty).toFixed(4) : null; };

  // ── Nodes with an exact next yield: the harvest replay already asked the game for their ready time.
  for (const h of harvests) {
    const cat = h.kind === "animal" ? ANIMAL_CAT[h.name] : HARVEST_CAT[h.kind];
    if (!cat) continue;
    push(cat, h.name, h.readyAt, { amount: h.amount ?? null, product: h.product, flower: h.flower ?? null, spent: h.spent || undefined });
  }
  // Sunstone (not replayed: one roll, no seeded yield worth showing).
  for (const r of Object.values(state.sunstones || {})) {
    if (placed(r) && r.stone) push("sunstone", "Sunstone Rock", G.getMineReadyAt(r, "Sunstone Rock", state));
  }

  // ── Animals: love while asleep (loveAnimal.ts getNextLoveAvailableAt), sickness as an alert.
  for (const key of ["henHouse", "barn", "pigpen"]) {
    for (const [id, a] of Object.entries((state[key] && state[key].animals) || {})) {
      if (!a || !a.type) continue;
      if (a.state === "sick") alerts.push({ cat: "sick_animal", key: `${key}_${id}`, name: a.type, icon: ICONS.sick_animal });
      const readyAt = G.getAnimalReadyAt(a, state);
      if (!(readyAt > now) || !ANIMAL_CAT[a.type]) continue;
      const loveAt = G.getNextLoveAvailableAt(a, readyAt);
      if (loveAt < readyAt) push(`${ANIMAL_CAT[a.type]}Love`, `${a.type} love`, loveAt);
    }
  }

  // ── Beehives: full when 24 h of honey is made, at the speed it makes it now (Beehive.tsx:212).
  for (const h of Object.values(state.beehives || {})) {
    if (!placed(h)) continue;
    const produced = G.getCurrentHoneyProduced(h, now), speed = G.getCurrentSpeed(h, now);
    const full = G.DEFAULT_HONEY_PRODUCTION_TIME;
    const readyAt = produced >= full ? now : speed > 0 ? now + (full - produced) / speed : null;
    push("beehive", "Beehive", readyAt, { note: h.swarm ? "🐝" : undefined });
  }

  // ── Mushrooms: the server spawns them, the farm only says what is up now.
  const shrooms = Object.values((state.mushrooms && state.mushrooms.mushrooms) || {});
  for (const name of new Set(shrooms.map((m) => m.name))) {
    const n = shrooms.filter((m) => m.name === name).reduce((t, m) => t + (Number(m.amount) || 1), 0);
    push("mushroom", name, now, { count: n, product: name, flower: value(name, n) });
  }

  // ── Cooking queues, live from the cooking windows and the oil tank (cookingReadiness.ts).
  for (const b of COOKING_BUILDINGS) {
    for (const bld of (state.buildings || {})[b] || []) {
      const q = bld.crafting || [];
      if (!q.length) continue;
      const at = G.getCookingQueueReadyAts({ crafting: q, game: state, oil: G.getCookingOil({ building: bld, buildingName: b }) });
      q.forEach((r, i) => { const n = Number(r.amount) || 1; push("cooking", r.name, at[i], { count: n, note: b, product: r.name, flower: value(r.name, n) }); });
    }
  }
  // Fish Market processing: a stored ready time (no windows).
  for (const bld of (state.buildings || {})["Fish Market"] || []) {
    for (const r of bld.processing || []) push("cooking", r.name, r.readyAt, { note: "Fish Market", product: r.name, flower: value(r.name, 1) });
  }
  // Crafting box queue (craftingReadiness.ts).
  const cq = (state.craftingBox && state.craftingBox.queue) || [];
  if (cq.length) {
    const at = G.getCraftingQueueReadyAts({ queue: cq, game: state });
    cq.forEach((r, i) => { const name = r.name || r.collectible || "Crafting"; const n = Number(r.amount) || 1; push("crafting", name, at[i], { count: n, product: name, flower: value(name, n) }); });
  }
  // Composters: stored producing.readyAt.
  for (const c of COMPOSTERS) {
    for (const bld of (state.buildings || {})[c] || []) {
      const p = bld.producing;
      if (!p || !p.readyAt) continue;
      const items = Object.entries(p.items || {});
      push("composter", c, p.readyAt, { note: items.map(([k, v]) => `${v} ${k}`).join(", "),
        flower: items.length ? items.reduce((t, [k, v]) => t + (value(k, Number(v)) || 0), 0) || null : null });
    }
  }
  // Crop Machine: packs re-timed from the oil and the windows (cropMachineReadiness.ts); one still
  // on the old stored model keeps its readyAt. A pack the oil runs out on is paused → when fuel ends.
  for (const m of (state.buildings || {})["Crop Machine"] || []) {
    const queue = m.queue || [];
    if (!queue.length) continue;
    const t = m.oilSettledAt !== undefined ? G.resolveCropMachine({ machine: m, windows: G.getCropMachineBoostWindows(state) }) : null;
    queue.forEach((p, i) => {
      const pt = t ? t.packs[i] || {} : p;
      const n = Number(p.amount) || Number(p.seeds) || 0;
      if (Number.isFinite(pt.readyAt)) push("crop_machine", p.crop, pt.readyAt, { count: 1, amount: n || null, product: p.crop });
      else if (t && Number.isFinite(t.fuelRunsOutAt)) push("crop_machine", `${p.crop} (no oil)`, t.fuelRunsOutAt, { amount: n || null, product: p.crop });
    });
    if (t && Number.isFinite(t.fuelRunsOutAt) && t.fuelRunsOutAt > now) push("crop_machine", "Crop Machine oil", t.fuelRunsOutAt, { note: "runs out" });
  }
  // Crab traps: stored readyAt per trap.
  for (const spot of Object.values((state.crabTraps && state.crabTraps.trapSpots) || {})) {
    const w = spot && spot.waterTrap;
    if (w && w.readyAt) push("crab_trap", w.type || "Crab Pot", w.readyAt);
  }
  // Cave: Myco Bin batches (stored readyAt), the cave's own build / expansion, the merchant's visit.
  for (const mach of Object.values((state.cave && state.cave.machines) || {})) {
    const b = mach && mach.batch;
    if (b && b.readyAt) push("cave", `Myco Bin ${b.recipe}`, b.readyAt, { product: b.recipe, flower: recipeValue[b.recipe] ?? null });
  }
  const cons = state.cave && state.cave.construction;
  if (cons && cons.readyAt) push("cave", "Cave expansion", cons.readyAt);
  const visit = state.cave && state.cave.merchantVisit;
  if (visit) {
    if (visit.opensAt <= now && now < visit.closesAt) push("cave", "Cave merchant", visit.opensAt, { note: "open" });
    else if (visit.nextOpensAt > now) push("cave", "Cave merchant", visit.nextOpensAt);
  }
  // Aging shed racks: stored readyAt.
  const racks = (state.agingShed && state.agingShed.racks) || {};
  for (const r of racks.aging || []) push("aging_shed", r.fish, r.readyAt, { note: "aging" });
  for (const r of racks.fermentation || []) push("aging_shed", r.recipe, r.readyAt, { note: "fermentation" });
  for (const r of racks.spice || []) push("aging_shed", r.recipe, r.readyAt, { note: "spice" });
  // Salt nodes: charges regrow (types/salt.ts); with a charge waiting the node is ready since it came.
  const saltNodes = Object.values((state.saltFarm && state.saltFarm.nodes) || {});
  if (saltNodes.length) {
    const interval = G.getSaltChargeGenerationTime({ gameState: state }).chargeGenerationTimeMs;
    const max = G.getMaxStoredSaltCharges((state.sculptures && state.sculptures["Salt Sculpture"] && state.sculptures["Salt Sculpture"].level) || 0);
    for (const n of saltNodes) {
      if (!n || !n.salt) continue;
      const s = G.materializeSaltRegen(n.salt, now, { chargeIntervalMs: interval, maxCharges: max });
      if (s.storedCharges > 0) push("salt_farm", "Salt Node", s.storedCharges >= max ? s.nextChargeAt - interval * max : s.nextChargeAt - interval * s.storedCharges, { count: 1, amount: s.storedCharges, note: `${s.storedCharges}/${max}` });
      else push("salt_farm", "Salt Node", s.nextChargeAt);
    }
  }
  // Lava pits come with the harvest rows; land expansion is stored.
  const exp = state.expansionConstruction;
  if (exp && exp.readyAt) push("land_expansion", "Land expansion", exp.readyAt);

  // ── Power skills: last use + cooldown (BumpkinProfile.tsx:306, getSkillCooldown rebuilt).
  const skills = (state.bumpkin && state.bumpkin.skills) || {};
  const usedAt = (state.bumpkin && state.bumpkin.previousPowerUseAt) || {};
  const wear = Object.entries(COOLDOWN_WEARABLES).filter(([name]) => G.isWearableActive({ name, game: state })).reduce((m, [, x]) => m * x, 1);
  for (const sk of G.getPowerSkills()) {
    const base0 = sk.requirements && sk.requirements.cooldown;
    if (!skills[sk.name] || !base0) continue;
    let base = base0;
    if (G.isUpgradeableSkillName(sk.name)) {
      const eff = G.SKILL_RANKS[sk.name], level = G.getSkillLevel(skills, sk.name);
      if (eff && eff.kind === "cooldown" && level) base = eff.ranks[level - 1];
    }
    push("power", sk.name, (Number(usedAt[sk.name]) || 0) + base * wear);
  }

  // ── Temporary collectibles (hourglasses, totems, shrines): when each expires (collectibleBuilt.ts).
  for (const name of Object.keys(G.EXPIRY_COOLDOWNS)) {
    for (const c of placedCollectibles(farm, name)) {
      if (!c.createdAt) continue;
      let exp = G.getCollectibleExpiry({ name, collectible: c });
      if (c.removedAt) exp = Math.min(exp, c.removedAt);
      if (exp > now - DAY) push("boosts", name, exp, { note: "expires" });
    }
  }

  // ── Weather protection: only a gap is a row — renew / place / buy — ready since it was seen.
  const inv = state.inventory || {};
  for (const [name, prevents] of Object.entries(WEATHER_ITEMS)) {
    const inst = placedCollectibles(farm, name);
    const working = inst.filter((i) => i.used !== true && (i.readyAt || 0) <= now);
    if (working.length) continue;
    const building = inst.filter((i) => i.used !== true && i.readyAt > now);
    if (building.length) { push("weather_protection", name, Math.min(...building.map((i) => i.readyAt)), { note: `renewing · ${prevents}` }); continue; }
    const what = inst.length ? "renew" : Number(inv[name] || 0) > 0 ? "place" : "buy";
    alerts.push({ cat: "weather_protection", key: `${name}|${what}`, name: `${name}: ${what}`, icon: ICONS.weather_protection, note: prevents });
  }

  // ── Floating Island: each window not over yet (open = ready); none once today's petal puzzle is done.
  const fi = state.floatingIsland || {};
  const windows = (fi.schedule || []).filter((w) => w.endAt > now);
  const shop = fi.shop || {};
  const totems = FLOATING_TOTEMS.filter((n) => shop[n]).map((n) => ({ name: n, cost: (shop[n].cost && shop[n].cost.items) || {} }));
  if (!(fi.petalPuzzleSolvedAt >= dayStart(now))) {
    for (const w of windows) push("floating_island", "Floating Island", w.startAt, { note: w.startAt <= now ? `open until ${new Date(w.endAt).toISOString().slice(11, 16)} UTC` : undefined, endAt: w.endAt, totems: totems.length ? totems.map((t) => t.name) : undefined });
  }

  // ── Daily things (00:00 UTC resets).
  const plaza = state.pumpkinPlaza || {};
  push("daily", "Daily Reward", daily(state.dailyRewards && state.dailyRewards.chest && state.dailyRewards.chest.collectedAt, now), { icon: "🎁" });
  const shaken = Math.max(0, ...placedCollectibles(farm, "Maneki Neko").map((c) => Number(c.shakenAt) || 0));
  push("daily", "Maneki Neko", daily(shaken, now), { icon: "🐱" });
  push("daily", "Pirate Chest", daily(plaza.pirateChest && plaza.pirateChest.openedAt, now), { icon: "🏴‍☠️" });
  const dig = state.desert && state.desert.digging;
  push("daily", "Desert Dig", daily(dig && dig.streak && dig.streak.collectedAt, now), { icon: "🪏" });
  push("daily", "Shipments", daily(state.shipments && state.shipments.restockedAt, now), { icon: "🚢" });
  // VIP gift: the latest gift period started and not opened since → ready (VIPGift.tsx).
  const vipStart = VIP_GIFT_DATES.map((d) => Date.parse(d)).filter((t) => t <= now).pop();
  if (vipStart > now - 31 * DAY && !((plaza.vipChest && plaza.vipChest.openedAt) >= vipStart)) push("vip_chest", "VIP Chest", vipStart);
  // Bud box: today's bud type (budBox.ts getDailyBudBoxType) if a bud of it is owned and not opened today; else tomorrow's.
  const budTypes = new Set(Object.values(state.buds || {}).map((b) => b && b.type));
  const openedToday = (plaza.budBox && plaza.budBox.openedAt) >= dayStart(now);
  const today = G.getDailyBudBoxType(now), tomorrow = G.getDailyBudBoxType(dayStart(now) + DAY);
  if (budTypes.has(today) && !openedToday) push("bud_box", `Bud Box (${today})`, dayStart(now));
  else if (budTypes.has(tomorrow)) push("bud_box", `Bud Box (${tomorrow})`, dayStart(now) + DAY);

  // ── Pets: feeding resets at 00:00 UTC; a petted pet naps after 2 h (types/pets.ts isPetNapping);
  // neglected once more than 3 days (NFT pets 7) have passed since the last feed or cheer.
  const pets = [...Object.values((state.pets && state.pets.common) || {}).map((p) => [p, false]),
    ...Object.values((state.pets && state.pets.nfts) || {}).map((p) => [p, true])];
  for (const [p, nft] of pets) {
    if (!p || !(p.experience > 0)) continue;
    const name = p.name || (p.traits && p.traits.type) || "Pet";
    const req = p.requests || {};
    // a pet not fed at all today is the one to see to (a day without food counts towards neglect);
    // one fed at least once waits for tomorrow's requests, however many of today's are left
    const fedToday = (req.fedAt || 0) >= dayStart(now);
    push("pet_feed", name, fedToday ? dayStart(now) + DAY : dayStart(now), { group: "Pet 🍖" });
    if (p.pettedAt) push("pet_caress", name, p.pettedAt + 2 * HOUR, { group: "Pet 💕" });
    const lastFed = Math.max(req.fedAt || 0, p.cheeredAt || 0);
    if (lastFed) alerts.push({ cat: "pet_neglect", key: name, name, icon: ICONS.pet_neglect, at: dayStart(lastFed) + ((nft ? 7 : 3) + 1) * DAY });
  }

  // ── Trades done, village projects at their cheer limit.
  for (const kind of ["listings", "offers"]) {
    for (const [id, t] of Object.entries((state.trades && state.trades[kind]) || {})) {
      if (t && t.fulfilledAt) alerts.push({ cat: "trades", key: `${kind}_${id}`, name: Object.keys(t.items || {}).join(", ") || kind, icon: ICONS.trades, at: t.fulfilledAt });
    }
  }
  for (const [name, p] of Object.entries((state.socialFarming && state.socialFarming.villageProjects) || {})) {
    if (/^Big |Cooking Pot$/.test(name) && (p.cheers || 0) >= (G.REQUIRED_CHEERS[name] || Infinity))
      alerts.push({ cat: "social_projects", key: name, name, icon: ICONS.social_projects });
  }

  // ── Help limit: the count of helps given today lives only on the game's server (loadSession),
  // so the farm gives the lifetime counter and the limit; the widget keeps the day's start count.
  const help = { limit: G.getHelpLimit({ game: state, now: new Date(now) }), total: Number((state.farmActivity || {})["Farm Helped"]) || 0 };

  const todayIso = new Date(now).toISOString().slice(0, 10);
  const season = { season: state.season && state.season.season, events: ((state.calendar && state.calendar.dates) || []).filter((d) => d.date === todayIso).map((d) => d.name) };

  return { timers: groupTimers(raw), alerts, help, season,
    floating: { windows, totems, loveCharms: Number(inv["Love Charm"] || 0) } };
}

/*
 * One row per name a minute apart, as the widget lists them: "Wheat x21" instead of 21 plots. A
 * group's time is its first row's (the soonest; for ready rows the most overdue), counts and yields
 * add up. Rows with a `group` label (pets) group under it whatever their names.
 */
export function groupTimers(rows, tolMs = MIN) {
  const sorted = [...rows].sort((a, b) => a.readyAt - b.readyAt);
  const out = [];
  const open = new Map();
  for (const r of sorted) {
    const key = `${r.cat}|${r.group || r.name}`;
    const g = open.get(key);
    if (g && r.readyAt - g.readyAt <= tolMs && g.note === r.note) {
      g.count += r.count;
      if (r.amount != null) g.amount = +((g.amount || 0) + r.amount).toFixed(4);
      if (r.flower != null) g.flower = +((g.flower || 0) + r.flower).toFixed(4);
      if (r.spent) { g.spent = { ...(g.spent || {}) }; for (const [k, v] of Object.entries(r.spent)) g.spent[k] = +((g.spent[k] || 0) + v).toFixed(4); }
      continue;
    }
    const row = { ...r, name: r.group || r.name };
    delete row.group;
    out.push(row);
    open.set(key, row);
  }
  return out;
}

export { DAY };
