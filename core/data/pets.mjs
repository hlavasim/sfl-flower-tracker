// Fetch resources per species/type: { res, level, energy }
// Energy: Acorn=100, Moonfur=1000, Fossil Shell=300, all others=200
export const PET_FETCH_DATA = {
  // Common species (4 resources, Lv 1/3/7/20)
  "Dog":     [{res:"Acorn",level:1,energy:100},{res:"Chewed Bone",level:3,energy:200},{res:"Ribbon",level:7,energy:200},{res:"Fossil Shell",level:20,energy:300}],
  "Cat":     [{res:"Acorn",level:1,energy:100},{res:"Ribbon",level:3,energy:200},{res:"Heart Leaf",level:7,energy:200},{res:"Fossil Shell",level:20,energy:300}],
  "Owl":     [{res:"Acorn",level:1,energy:100},{res:"Heart Leaf",level:3,energy:200},{res:"Dewberry",level:7,energy:200},{res:"Fossil Shell",level:20,energy:300}],
  "Horse":   [{res:"Acorn",level:1,energy:100},{res:"Ruffroot",level:3,energy:200},{res:"Wild Grass",level:7,energy:200},{res:"Fossil Shell",level:20,energy:300}],
  "Bull":    [{res:"Acorn",level:1,energy:100},{res:"Wild Grass",level:3,energy:200},{res:"Frost Pebble",level:7,energy:200},{res:"Fossil Shell",level:20,energy:300}],
  "Hamster": [{res:"Acorn",level:1,energy:100},{res:"Dewberry",level:3,energy:200},{res:"Chewed Bone",level:7,energy:200},{res:"Fossil Shell",level:20,energy:300}],
  "Penguin": [{res:"Acorn",level:1,energy:100},{res:"Frost Pebble",level:3,energy:200},{res:"Ruffroot",level:7,energy:200},{res:"Fossil Shell",level:20,energy:300}],
  // NFT types (6 resources, Lv 1/3/7/12/20/25)
  "Dragon":  [{res:"Acorn",level:1,energy:100},{res:"Frost Pebble",level:3,energy:200},{res:"Chewed Bone",level:7,energy:200},{res:"Moonfur",level:12,energy:1000},{res:"Fossil Shell",level:20,energy:300},{res:"Ruffroot",level:25,energy:200}],
  "Phoenix": [{res:"Acorn",level:1,energy:100},{res:"Heart Leaf",level:3,energy:200},{res:"Wild Grass",level:7,energy:200},{res:"Moonfur",level:12,energy:1000},{res:"Fossil Shell",level:20,energy:300},{res:"Chewed Bone",level:25,energy:200}],
  "Griffin": [{res:"Acorn",level:1,energy:100},{res:"Ruffroot",level:3,energy:200},{res:"Dewberry",level:7,energy:200},{res:"Moonfur",level:12,energy:1000},{res:"Fossil Shell",level:20,energy:300},{res:"Wild Grass",level:25,energy:200}],
  "Ram":     [{res:"Acorn",level:1,energy:100},{res:"Ribbon",level:3,energy:200},{res:"Ruffroot",level:7,energy:200},{res:"Moonfur",level:12,energy:1000},{res:"Fossil Shell",level:20,energy:300},{res:"Heart Leaf",level:25,energy:200}],
  "Warthog": [{res:"Acorn",level:1,energy:100},{res:"Wild Grass",level:3,energy:200},{res:"Frost Pebble",level:7,energy:200},{res:"Moonfur",level:12,energy:1000},{res:"Fossil Shell",level:20,energy:300},{res:"Ribbon",level:25,energy:200}],
  "Wolf":    [{res:"Acorn",level:1,energy:100},{res:"Chewed Bone",level:3,energy:200},{res:"Ribbon",level:7,energy:200},{res:"Moonfur",level:12,energy:1000},{res:"Fossil Shell",level:20,energy:300},{res:"Dewberry",level:25,energy:200}],
  "Bear":    [{res:"Acorn",level:1,energy:100},{res:"Dewberry",level:3,energy:200},{res:"Heart Leaf",level:7,energy:200},{res:"Moonfur",level:12,energy:1000},{res:"Fossil Shell",level:20,energy:300},{res:"Frost Pebble",level:25,energy:200}],
};

// The pool a pet's daily food requests are drawn from, one per difficulty —
// verbatim from the game's PET_REQUESTS (src/features/game/types/pets.ts).
// flowers.html carries the same lists as PET_FOOD_CATEGORIES for the Power page's
// Paw Aura estimate; this is the copy the feeding table computes from.
export const PET_REQUESTS = {
  easy: [
    "Mashed Potato", "Rhubarb Tart", "Pumpkin Soup", "Reindeer Carrot", "Bumpkin Broth",
    "Popcorn", "Sunflower Crunch", "Roast Veggies", "Club Sandwich", "Fruit Salad",
    "Cheese", "Quick Juice", "Carrot Juice", "Purple Smoothie",
  ],
  medium: [
    "Boiled Eggs", "Cabbers n Mash", "Fried Tofu", "Kale Stew", "Cauliflower Burger",
    "Bumpkin Salad", "Goblin's Treat", "Pancakes", "Bumpkin ganoush", "Tofu Scramble",
    "Sunflower Cake", "Cornbread", "Pumpkin Cake", "Potato Cake", "Apple Pie",
    "Orange Cake", "Carrot Cake", "Fermented Carrots", "Blueberry Jam", "Sauerkraut",
    "Fancy Fries", "Orange Juice", "Apple Juice", "Power Smoothie", "Bumpkin Detox", "Sour Shake",
  ],
  hard: [
    "Kale Omelette", "Rice Bun", "Antipasto", "Pizza Margherita", "Bumpkin Roast",
    "Goblin Brunch", "Steamed Red Rice", "Caprese Salad", "Spaghetti al Limone",
    "Cabbage Cake", "Wheat Cake", "Cauliflower Cake", "Radish Cake", "Beetroot Cake",
    "Parsnip Cake", "Eggplant Cake", "Honey Cake", "Lemon Cheesecake", "Blue Cheese",
    "Honey Cheddar", "Banana Blast", "Grape Juice", "Slow Juice", "The Lot",
    "Ember-Roasted Truffle Potatoes", "Truffle Cake", "Creamy Truffle Risotto",
  ],
};

// Base XP of each request food (types/pets.ts, :533). feedPet.ts passes the same number in as
// basePetEnergy, so base energy == base XP.
export const PET_FOOD_XP = {
  "Mashed Potato": 10, "Rhubarb Tart": 10, "Pumpkin Soup": 10, "Reindeer Carrot": 15, "Bumpkin Broth": 20,
  "Popcorn": 30, "Sunflower Crunch": 15, "Roast Veggies": 25, "Club Sandwich": 25, "Fruit Salad": 30,
  "Cheese": 10, "Quick Juice": 20, "Carrot Juice": 30, "Purple Smoothie": 30, "Apple Juice": 95,
  "Apple Pie": 110, "Blueberry Jam": 95, "Boiled Eggs": 50, "Bumpkin Detox": 130, "Bumpkin Salad": 70,
  "Bumpkin ganoush": 135, "Cabbers n Mash": 65, "Carrot Cake": 115, "Cauliflower Burger": 65,
  "Cornbread": 105, "Fancy Fries": 130, "Fermented Carrots": 65, "Fried Tofu": 85, "Goblin's Treat": 95,
  "Kale Stew": 85, "Orange Cake": 115, "Orange Juice": 80, "Pancakes": 135, "Potato Cake": 105,
  "Power Smoothie": 115, "Pumpkin Cake": 105, "Sauerkraut": 95, "Sour Shake": 130, "Sunflower Cake": 95,
  "Tofu Scramble": 130, "Antipasto": 275, "Banana Blast": 175, "Beetroot Cake": 175, "Blue Cheese": 385,
  "Bumpkin Roast": 250, "Cabbage Cake": 150, "Caprese Salad": 385, "Cauliflower Cake": 170,
  "Creamy Truffle Risotto": 515, "Eggplant Cake": 185, "Ember-Roasted Truffle Potatoes": 160,
  "Goblin Brunch": 250, "Grape Juice": 285, "Honey Cake": 315, "Honey Cheddar": 515, "Kale Omelette": 175,
  "Lemon Cheesecake": 515, "Parsnip Cake": 180, "Pizza Margherita": 515, "Radish Cake": 175,
  "Rice Bun": 255, "Slow Juice": 430, "Spaghetti al Limone": 515, "Steamed Red Rice": 275, "The Lot": 195,
  "Truffle Cake": 515, "Wheat Cake": 165,
};

// The average of each difficulty's pool — for the "what a day brings" estimates, where the
// actual request is not known.
export const PET_REQUEST_XP = { easy: 20, medium: 100, hard: 300 };
