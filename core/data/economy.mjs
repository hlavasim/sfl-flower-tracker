// ── Seed costs (coins per seed) ──
export const SEED_COSTS = {
  "Sunflower": 0.01, "Potato": 0.10, "Rhubarb": 0.15, "Pumpkin": 0.20,
  "Carrot": 0.50, "Cabbage": 1.0, "Soybean": 1.5, "Beetroot": 2.0,
  "Cauliflower": 3.0, "Parsnip": 5.0, "Eggplant": 6.0, "Corn": 7.0,
  "Radish": 7.0, "Wheat": 5.0, "Kale": 7.0, "Turnip": 5.0,
  "Onion": 7.0, "Pepper": 2.0, "Zucchini": 0.20, "Yam": 0.50,
  "Broccoli": 1.0, "Artichoke": 7.0, "Barley": 10.0,
  // Fruits
  "Tomato": 5, "Blueberry": 30, "Orange": 50, "Apple": 70,
  "Banana": 70, "Lemon": 15,
  // Greenhouse
  "Grape": 160, "Rice": 240, "Olive": 320,
};

// Eins (Potion House) buy price in Potion Tickets — from SFL collectibles.ts
// POTION_HOUSE_EXOTIC_CROPS. This is the *acquisition* cost (player → NPC,
// you pay tickets to GET the item), which is what matters when valuing what
// you'd give to a bounty. The sellPrice (NPC → player) from beans.ts
// EXOTIC_CROPS would be the wrong direction — what you'd get if you JUST
// sold, not what it cost to acquire.
// C7 (audit 2026-07-19): the old hardcoded 15 c/ticket overstated every exotic crop
// ~2x. Proven from the sunflower-land source (startPotion.ts GAME_FEE=320,
// Experiment.tsx SINGLE_MULTIPLIER_MAX_REWARD=50, multiplier cancels): perfect play
// costs 320/50 = 6.4 coins/ticket — a hard floor. The per-farm cost is derived from
// farm.potionHouse.history (item-value.mjs computePotionTicketCoinCost); this floor is
// the fallback for farms with no history.
export const POTION_TICKET_COIN_FLOOR = 6.4;
export const EXOTIC_CROPS_TICKET_COST = {
  "Black Magic":         8000,
  "Golden Helios":       4000,
  "Chiogga":             2000,
  "Purple Cauliflower":  800,
  "Adirondack Potato":   600,
  "Warty Goblin Pumpkin":400,
  "White Carrot":        200,
};
// Giant fruits aren't sold at Eins — they're a random chance from growing
// fruit trees. Use sellPrice as the closest proxy for "value to a farmer".
export const GIANT_FRUIT_SELL_PRICES = {
  "Giant Orange": 800,
  "Giant Apple":  2000,
  "Giant Banana": 5000,
};

export const TOOL_COSTS = {
  "Axe":            { coins: 20 },
  "Pickaxe":        { coins: 20, materials: { Wood: 3 } },
  "Stone Pickaxe":  { coins: 20, materials: { Wood: 3, Stone: 5 } },
  "Iron Pickaxe":   { coins: 80, materials: { Wood: 3, Iron: 5 } },
  "Gold Pickaxe":   { coins: 100, materials: { Wood: 3, Gold: 3 } },
  "Oil Drill":      { coins: 100, materials: { Wood: 20, Iron: 9, Leather: 10 } },
  "Rod":            { coins: 20, materials: { Wood: 3, Stone: 1 } },
  "Crab Pot":       { coins: 250, materials: { Feather: 5, Wool: 3 } },
  "Mariner Pot":    { coins: 500, materials: { Feather: 10, "Merino Wool": 10 } },
  "Sand Shovel":    { coins: 20, materials: { Wood: 2, Stone: 1 } },
  "Sand Drill":     { coins: 40, materials: { Oil: 1, Crimstone: 1, Wood: 3, Leather: 1 } },
};

export const FLOWER_SEED_COIN_COSTS = {
  "Sunpetal Seed": 16, "Bloom Seed": 32, "Lily Seed": 48,
  "Celestine Seed": 300, "Lunara Seed": 750, "Duskberry Seed": 1250, "Clover Seed": 96, "Edelweiss Seed": 96,
  "Lavender Seed": 96, "Gladiolus Seed": 96,
};

// ── Fish/food XP values (for XP-based pricing) ──
export const ITEM_XP_VALUES = {
  // Fish (base XP from types/consumables.ts, the same as FISH_BASE_XP)
  "Anchovy": 80, "Butterflyfish": 110, "Blowfish": 170, "Clownfish": 210,
  "Sea Bass": 140, "Sea Horse": 240, "Horse Mackerel": 250, "Halibut": 220,
  "Squid": 250, "Porgy": 250, "Muskellunge": 250,
  "Red Snapper": 100, "Moray Eel": 220, "Olive Flounder": 180,
  "Napoleanfish": 180, "Surgeonfish": 210, "Angelfish": 250,
  "Zebra Turkeyfish": 220, "Ray": 430, "Hammerhead Shark": 750,
  "Barred Knifejaw": 580, "Walleye": 210, "Rock Blackfish": 320,
  "Tilapia": 190, "Tuna": 200, "Mahi Mahi": 200, "Blue Marlin": 200,
  "Oarfish": 220, "Football Fish": 200, "Sunfish": 200,
  "Coelacanth": 410, "Parrotfish": 440, "Whale Shark": 1370,
  "Saw Shark": 1920, "White Shark": 2000, "Cobia": 310,
  "Trout": 330, "Weakfish": 210,
  // Cakes/foods not in COOKING_RECIPES_DATA
  "Pirate Cake": 3000,
};

// ── Giant item coin sell prices ──
export const GIANT_ITEM_COIN_PRICES = {
  "Giant Apple": 1500, "Giant Orange": 500, "Giant Banana": 4000,
};
