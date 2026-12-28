/*
 * What the game's marketplace feed (marketplaceActivity: ids, floors, last sales) does not say about
 * an item. Taken over 2026-12-28 from the sfl.world feeds this app used to read; kept by hand since:
 * a new chapter's resources go to MARKET_RESOURCES, its boost items to chapter-items.mjs.
 */

/** The resources valued at their market floor — the p2p price map. Fish are not here: nobody buys them. */
export const MARKET_RESOURCES = [ "Sunflower", "Potato", "Pumpkin", "Carrot", "Cabbage", "Beetroot", "Cauliflower", "Parsnip", "Radish",
  "Wheat", "Kale", "Apple", "Blueberry", "Orange", "Eggplant", "Corn", "Banana", "Soybean", "Grape", "Rice",
  "Olive", "Tomato", "Lemon", "Barley", "Rhubarb", "Zucchini", "Yam", "Broccoli", "Pepper", "Onion", "Turnip",
  "Artichoke", "Duskberry", "Lunara", "Celestine", "Wood", "Stone", "Iron", "Gold", "Egg", "Honey", "Crimstone",
  "Leather", "Wool", "Merino Wool", "Feather", "Milk", "Obsidian", "Salt", "Goblin Emblem", "Bumpkin Emblem",
  "Sunflorian Emblem", "Nightshade Emblem", "Ruffroot", "Chewed Bone", "Heart leaf", "Moonfur", "Ribbon",
  "Dewberry", "Wild Grass", "Frost Pebble", "Capsule Bait", "Umbrella Bait", "Crimson Baitfish", "Saltwort",
  "Truffle", "Pig Bristles", "Green Beetle", "Blue Beetle", "Pink Beetle", "Amber Beetle"
];

/** Collectible ids in the feed that are goods, not NFTs (resources, flowers, fish, dug treasure…). */
export const NOT_NFTS = [201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221,
  222, 223, 224, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239, 240, 241, 242,
  243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 253, 254, 255, 256, 257, 258, 259, 260, 261, 262, 263,
  264, 265, 266, 267, 268, 269, 270, 271, 274, 275, 276, 277, 278, 279, 280, 281, 282, 283, 285, 286, 288,
  306, 465, 475, 601, 602, 603, 604, 605, 614, 636, 641, 642, 643, 644, 645, 650, 651, 652, 653, 655, 656,
  657, 658, 660, 663, 665, 741, 742, 743, 744, 925, 928, 1282, 1283, 1303, 1305, 1306, 1307, 1308, 1309,
  1401, 1402, 1403, 1404, 1405, 1406, 1407, 1408, 1409, 1410, 1411, 1413, 1501, 1502, 1503, 1504, 1505,
  1506, 1507, 1509, 1510, 1511, 1512, 1513, 1514, 1515, 1517, 1518, 1519, 1520, 1521, 1522, 1523, 1524,
  1528, 1534, 1535, 1541, 1542, 1543, 1544, 1545, 1546, 1547, 1548, 2072, 2077, 2118, 2134, 2135, 2291,
  2630, 2631, 2632, 2633, 2634, 2636, 2637, 2638, 2639, 2827, 2831, 2986, 2987, 2988, 3027, 3084, 3085,
  3086, 3087, 3089, 3090, 3091];

/** Boost texts by marketplace id. */
export const BOOST_TEXTS = {
  collectibles: {
    403: "Free Gift at Christmas",   // Christmas Tree
    404: "-15% Crop Growth Time\n+20% Crop Yield\nDisabled if Kuebiko Active",   // Scarecrow
    406: "-25% Sheep Sleep Time",   // Farm Dog
    407: "+10 yield to medium/advanced crops\nAffects plot below\nRequires Clementine & Cobalt",   // Gnome
    408: "+1 Egg\n+5 Base Chickens\n+5 Max Chickens per Hen House Upgrade",   // Chicken Coop
    409: "Feed Chickens for free",   // Gold Egg
    410: "+100% Cauliflower",   // Golden Cauliflower
    413: "+25% FLOWER & Coin Deliveries\n+10% Marks",   // Goblin Crown
    415: "+20% Wood\nDisabled if Apprentice Beaver or Foreman Beaver Active",   // Woody the Beaver
    416: "+20% Wood\n-50% Tree Recovery Time\nDisabled if Foreman Beaver Active",   // Apprentice Beaver
    417: "+20% Wood\n-50% Tree Recovery Time\nChop Trees without Axes",   // Foreman Beaver
    418: "-50% Parsnip Growth Time",   // Mysterious Parsnip
    419: "4x Chance of Mutant Crop",   // Carrot Sword
    420: "-15% Crop Growth Time\nDisabled if Scarecrow or Kuebiko Active",   // Nancy
    421: "-15% Crop Growth Time\n+20% Crop Yield\nFree Seeds",   // Kuebiko
    427: "10% Chance of +2 Stone",   // Rock Golem
    428: "+0.25 Stone",   // Tunnel Mole
    429: "+0.25 Iron",   // Rocky the Mole
    430: "+0.25 Gold",   // Nugget
    432: "+20% Pumpkin",   // Victoria Sisters
    433: "20% Chance for +1 Potato",   // Peeled Potato
    434: "+0.25 Cabbage",   // Cabbage Boy
    435: "-50% Cabbage Plot Growth Time",   // Cabbage Girl
    436: "+0.2 Wood",   // Wood Nymph Wendy
    437: "3% Chance of +10 Sunflower",   // Stellar Sunflower
    438: "3% Chance of +10 Potato",   // Potent Potato
    439: "3% Chance of +10 Radish",   // Radical Radish
    442: "+0.25 Apple",   // Lady Bug
    443: "-50% Orange Growth Time",   // Squirrel Monkey
    444: "+1 Blueberry",   // Black Bearry
    445: "+0.2 Egg",   // Ayam Cemani
    446: "1 Free Food per Day",   // Maneki Neko
    447: "+0.1 Wood",   // Tiki Totem
    448: "-10% Crop Growth Time",   // Lunar Calendar
    450: "+20 daily Desert Dig attempts",   // Heart of Davy Jones
    454: "+1 Iron",   // Iron Idol
    455: "+0.1 Cabbage\nDisabled if Cabbage Boy Active",   // Karkinos
    456: "+0.2 Wild Mushroom",   // Mushroom House
    457: "+0.2 Eggplant",   // Purple Trail
    458: "-25% Eggplant Growth Time",   // Obie
    459: "+1 Eggplant",   // Maximus
    460: "Grants 3 Wishes from the Wish list",   // Genie Lamp
    461: "+0.5 Wheat, Radish, Kale, Rice, Barley",   // Hoot
    463: "+0.5 Stone, Iron, Gold (AOE 3x3)\nAffects plots around (3x3)",   // Emerald Turtle
    464: "+0.1 Stone\nAffects plots around (3x3)",   // Tin Turtle
    466: "+0.5 crop yield\nAffects plots around (4x4)",   // Sir Goldensnout
    469: "+0.5 Pumpkin",   // Freya Fox
    470: "-2h Chicken Sleep Time",   // El Pollo Veloz
    471: "+0.1 Corn",   // Poppy
    472: "+20% Bumpkin XP from Cakes",   // Grain Grinder
    473: "-25% Corn Growth Time",   // Kernaldo
    474: "+1 Corn\nAffects plots around (3x4)",   // Queen Cornelia
    478: "+1 Fish",   // Walrus
    479: "50% Chance of +1 Basic Fish",   // Alba
    480: "Double Sprout Mix Boost Effect",   // Knowledge Crab
    485: "+20% Bumpkin XP from Fish",   // Skill Shrimpy
    486: "-10% Composter Compost Time",   // Soil Krabby
    487: "-10% Banana Growth Time",   // Nana
    488: "+0.1 Banana",   // Banana Chicken
    489: "Halves expansion costs",   // Grinx's Hammer
    490: "20% Chance for +1 Flower",   // Humming Bird
    491: "+1 Honey Production Speed",   // Queen Bee
    492: "-10% Flower Growth Time",   // Flower Fox
    493: "Free Flower Seeds",   // Hungry Caterpillar
    494: "+0.1 Crimstone",   // Crim Peckster
    495: "-50% Growth Time in Greenhouse",   // Turbo Sprout
    496: "+1 Soybean",   // Soybliss
    497: "+1 Grape",   // Grape Granny
    500: "+0.1 Oil",   // Knight Chicken
    610: "-10% Chicken Sleep Time",   // Speed Chicken
    611: "-10% Feed to Chicken",   // Fat Chicken
    612: "+0.1 Egg",   // Rich Chicken
    613: "2x Chance of Mutant Chicken",   // Rooster
    909: "+20% Carrot",   // Easter Bunny
    911: "+5% Bumpkin XP",   // Observatory
    926: "+0.1 Carrot",   // Pablo The Bunny
    938: "Fermented Carrots 2x Bumpkin XP",   // Hungry Hare
    1114: "+0.1 Egg",   // Undead Rooster
    1227: "+0.2 Kale",   // Foliant
    1537: "+0.05 Crimstone",   // Crimson Carp
    1538: "+0.05 Oil",   // Battle Fish
    1539: "+0.2 Lemons",   // Lemon Shark
    1540: "+0.2 Milk",   // Longhorn Cowfish
    1549: "+1 Fish during Winter",   // Super Star
    1551: "+5 daily fishing reels",   // Nautilus
    2016: "+0.25 Grape",   // Vinny
    2034: "+0.25 Rice",   // Rice Panda
    2100: "10% Chance for +1 Flower",   // Desert Rose
    2105: "-25% Tomato Growth Time",   // Cannonball
    2109: "+0.25 Lemon",   // Reveling Lemon
    2114: "-25% Lemon Growth Time",   // Lemon Frog
    2116: "+1 daily Desert Dig attempt",   // Pharaoh Chicken
    2120: "+2 Greenhouse Produce",   // Pharaoh Gnome
    2121: "-50% Lemon Growth Time",   // Lemon Tea Bath
    2122: "-50% Tomato Growth Time",   // Tomato Clown
    2127: "+1 Sand\n+30% Treasure Sale Price",   // Camel
    2128: "+1 Tomato",   // Tomato Bombard
    2129: "+0.1 Stone",   // Stone Beetle
    2152: "+2 Barley",   // Sheaf of Plenty
    2154: "+0.25 Honey per Full Beehive",   // King of Bears
    2155: "+0.25 Leather",   // Moo-ver
    2156: "+500 Bumpkin XP from Cheese Recipes",   // Swiss Whiskers
    2157: "-25% Feed to Chicken",   // Cluckulator
    2159: "10% Chance for +1 Flower",   // Chicory
    2162: "+0.1 Feathers",   // Alien Chicken
    2163: "+0.1 Leather",   // Mootant
    2164: "+0.1 Merino Wool",   // Toxic Tuft
    2178: "Feed cows for free!",   // Golden Cow
    2191: "-25% Cow Sleep Time",   // Mammoth
    2193: "Feed Sheeps for free!",   // Golden Sheep
    2194: "+5 Base Barn Animals\n+5 Max Barn Animals per Upgrade",   // Barn Blueprint
    2199: "Cows cannot get sick during winter",   // Frozen Cow
    2200: "Sheep cannot get sick during winter",   // Frozen Sheep
    2201: "Chickens cannot get sick during summer",   // Summer Chicken
    2203: "+1 Fish during Summer",   // Jellyfish
    2254: "+1 Fish during Spring",   // Pink Dolphin
    2256: "5% less feeding cost for cows",   // Dr Cow
    2257: "Sheep cannot get sick during summer",   // Nurse Sheep
    2259: "Mine stone without pickaxes",   // Quarry
    2260: "+0.5 Obsidian",   // Obsidian Turtle
    2261: "Winter Disaster Protection\nBlessed Winter Events",   // Winter Guardian
    2262: "Summer Disaster Protection\nBlessed Summer Events",   // Summer Guardian
    2263: "Spring Disaster Protection\nBlessed Spring Events",   // Spring Guardian
    2264: "Autumn Disaster Protection\nBlessed Autumn Events",   // Autumn Guardian
    2268: "+0.5 Yams",   // Giant Yam
    2270: "-50% Zucchini Plot Growth Time",   // Giant Zucchini
    2272: "+2 Kale",   // Giant Kale
    2299: "+5 daily fishing reels",   // Reelmaster's Chair
    2301: "-20% Fruit Patch Growth Time",   // Fruit Tune Box
    2303: "+2 Artichokes",   // Giant Artichoke
    2307: "+3 Onions",   // Giant Onion
    2308: "-50% Turnip Growth Time",   // Giant Turnip
    2309: "-50% Growth Time in Crop Machine",   // Groovy Gramophone
    2318: "+1 Fish during Autumn",   // Poseidon
    2335: "+10 Pet XP per food request.",   // Pet Bowls
    2525: "+10 cow xp from animal affection tools",   // Baby Cow
    2528: "-5% chicken sleep time",   // Janitor Chicken
    2530: "Chickens cannot get sick during autumn",   // Sleepy Chicken
    2532: "+0.1 Wool",   // Astronaut Sheep
    2537: "-5% Sheep Feed",   // Mermaid Sheep
    2538: "+0.1 Egg",   // Squid Chicken
    2539: "+1 Fishing minigame attempt",   // Anemone Flower
    2713: "+2 Daily Cheers",   // Giant Gold Bone
    2714: "+1 help progress to player's monuments",   // Lunar Temple
    2715: "-15% Lava Pit Time\n+0.15 Obsidian",   // Magma Stone
    2825: "+0.25 Acorn",   // Oaken
    2826: "+5 daily Desert Digs attempts\n+1 Sand",   // Meerkat
    2828: "-10% Crimstone recovery time\n10% chance for Crimstone to recover instantly",   // Crimstone Clam
    2992: "+100% Map Piece Odds",   // Navigation Table
    2993: "Trap without Trap Pots",   // Royal Crab Pot
    2994: "+2 Crustacean yield",   // Crab House
    2995: "-20% Trap Pot time",   // Speed Trap
    2996: "-2.5% Chicken Sleep Time",   // Flamingo Chicken
    2997: "5% chance for +1 Flower",   // Salt Crystal Flower
    2998: "+0.1 Milk",   // Spa Cow
    2999: "+5 Sheep XP from Animal Affection tools",   // Spa Sheep
    3001: "+5 daily fishing reels\n+1 Worm from Composting",   // Deep Sea Slug
    3018: "Speed up with Coins instead of Gems (50 Coins/Gem, up to 20,000 Coins/day).",   // Dino Egg Trophy
  },
  wearables: {
    16: "+20% Cake Delivery Profit",   // Chef Apron
    27: "+10% Sunflower",   // Sunflower Amulet
    28: "-20% Carrot Plot Growth time",   // Carrot Amulet
    29: "+20% Beetroot",   // Beetroot Amulet
    30: "Chance 10x Crops",   // Green Amulet
    31: "Free Sunflower Seeds",   // Sunflower Shield
    56: "+20% Parsnip",   // Parsnip
    58: "+10% Bumpkin XP",   // Golden Spatula
    72: "30% Chance of Instant Crops",   // Devil Wings
    73: "30% Chance of Instant Crops",   // Angel Wings
    124: "+0.1 Eggplant",   // Eggplant Onesie
    128: "+0.1 Wild Mushroom",   // Mushroom Hat
    161: "-50% Cooking Time",   // Luna's Hat
    162: "+3 Crops",   // Infernal Pitchfork
    164: "+0.25 Animal Produce",   // Cattlegrim
    174: "+0.1 Corn",   // Corn Onesie
    224: "Cast without rod",   // Ancient Rod
    230: "+1 Crab when digging or drilling",   // Crab Trap
    238: "+5 daily fishing reels\n+1 Worm from Composting",   // Saw Fish
    250: "+0.5 Bananas",   // Banana Amulet
    251: "-20% Banana Growth Time",   // Banana Onesie
    257: "-15% Gold recovery time\n10% chance for gold to recover instantly",   // Pickaxe Shark
    276: "+0.1 Honey per Full Beehive",   // Bee Suit
    278: "+0.2 Honey Production Speed",   // Beekeeper Hat
    282: "+0.1 Crimstones",   // Crimstone Armor
    284: "+2 Crimstones on 5th mine",   // Crimstone Hammer
    285: "-20% Crimstone Cooldown Time",   // Crimstone Amulet
    291: "+1 Honey per Full Beehive",   // Honeycomb Shield
    292: "2x base Bee Swarm chance",   // Hornet Mask
    293: "-50% Flower Growth Time",   // Flower Crown
    308: "+2 Oil",   // Oil Can
    309: "+1 Rice",   // Non La Hat
    310: "+1 Olive",   // Olive Shield
    311: "+25% Faction Pet Satiation and Marks Awarded",   // Paw Shield
    314: "+25% Bumpkin XP",   // Pan
    317: "+0.25 Olive",   // Olive Royalty Shirt
    319: "+0.1 Soybean",   // Tofu Mask
    350: "+0.1 Fruit Patch Yield",   // Camel Onesie
    354: "-50% Oil Regeneration Time",   // Dev Wrench
    360: "+10 Oil",   // Oil Overalls
    369: "Dig treasure without Sand Shovel",   // Ancient Shovel
    370: "Drill Oil without Oil Drill",   // Infernal Drill
    371: "+1 Lemon",   // Lemon Shield
    373: "+0.2 Grapes",   // Grape Pants
    400: "-50% Feed to Barn Animal",   // Infernal Bullwhip
    401: "+0.25 Wool",   // White Sheep Onesie
    402: "+2 Wool",   // Black Sheep Onesie
    403: "+1 Feather",   // Chicken Suit
    405: "+1 Merino Wool",   // Merino Jumper
    406: "-20% Sheep Sleep Time",   // Dream Scarf
    407: "+2 Milk",   // Cowbell Necklace
    408: "+0.5 Milk",   // Milk Apron
    410: "-50% Crafting Box Time",   // Sol & Luna
    414: "+2 Wheat",   // Sickle
    422: "-25% Onion Seed coin cost",   // Ladybug Suit
    424: "+1 treasure when fishing",   // Crab Hat
    427: "+1 Acorn",   // Squirrel Onesie
    431: "-50% Plot Crop Time in Summer",   // Solflare Aegis
    432: "+1 Yield to Spring Plot Crop in Spring",   // Blossom Ward
    433: "-50% Plot Crop Time in Autumn",   // Autumn's Embrace
    434: "+1 Yield to Winter Plot Crop in Winter",   // Frozen Heart
    454: "-50% Broccoli Plot Growth Time",   // Broccoli Hat
    456: "-50% Medicine to heal animals",   // Medic Apron
    457: "-50% Lava Pit Time",   // Obsidian Necklace
    458: "-25% Red Pepper Growth Time",   // Red Pepper Onesie
    461: "Heal animals for free",   // Oracle Syringe
    476: "+1 Fertiliser from Composters",   // Turd Topper
    477: "-25% Crafting Box Time",   // Architect Ruler
    479: "+5 Oil",   // Oil Gallon
    481: "-50% Lava Pit resources",   // Lava Swimwear
    501: "+1 Leather",   // Training Whistle
    518: "+5 Pet Energy",   // Walrus Onesie
    519: "Mine crimstone without Gold Pickaxes",   // Crimstone Spikes Hair
    520: "Feed pets for free",   // Paw Aura
    521: "33% chance next reset is free after feeding pet fully.",   // Victoria's Apron
    522: "Pet XP +100/+250 (Med/Hard)",   // Beast Shoes
    526: "+2 Corn",   // Corn Silk Hair
    555: "20% chance to get +1 crustacean yield",   // Pistol Shrimp
    559: "-20% Fish Market processing time\n20% chance for +1 yield from Fish Processing",   // Bubble Aura
    560: "+5 Salt per harvest",   // Deep Sea Salt Cave Background
    562: "+1 random fish every 15th reel",   // Shrimp Onesie
  },
};

/** The game's fixed shop: gem packs in USD, coin packs in FLOWER. */
export const GEM_PACKS_USD = { 100: 1.29, 650: 6.49, 1350: 12.99, 2800: 25.99, 7400: 64.99, 15500: 129.99, 200000: 1299.99 };
export const COIN_PACKS_SFL = { 160: 1, 8640: 30, 64000: 200 };
