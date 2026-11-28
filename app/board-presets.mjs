// Ready-made boards a player adds with one click (the board switcher's 🎮 Play board). A preset is
// only a list of widget copies — type, look, options — so it is the same document a hand-made board
// is: every copy keeps its own ⚙, can be moved, resized, removed or put on the iPhone with 📱.

// 🎮 Play: the board to play from, read top to bottom on a 6-column board —
//   NOW        what is ready and what needs a hand, the timers, today's tickets and fishing
//   PRODUCTION every machine and node that runs on its own: crafting, traps, hives, beds, the Crop Machine, the aging shed
//   PLAN       what to do next: what pays to farm, which deliveries, what to buy with marks, what to sell, the pets
export const PLAY_BOARD = {
  id: "play",
  name: "🎮 Play",
  cols: 6,
  items: [
    // NOW
    { type: "farm-timers", look: "timers-4" },
    { type: "dash-actions", look: "overview-4" },
    { type: "weather-protection" },
    { type: "tickets-today" },
    { type: "petal-blessed" },
    { type: "fishing-today" },
    // PRODUCTION
    { type: "crafting-box" },
    { type: "crab-traps" },
    { type: "beehives" },
    { type: "flower-beds" },
    { type: "power-cm-queue" },
    { type: "fishing-age-now" },
    // PLAN
    { type: "roadmap-profit" },
    { type: "roadmap-deliveries" },
    { type: "marks-shopping" },
    { type: "sales-sellable" },
    { type: "pet-cards" },
    { type: "bumpkin-food" },
  ],
};

// The board document's items for a preset (ids made by the caller's newId).
export function presetItems(preset, newId) {
  return preset.items.map((it) => ({ i: newId(), type: it.type, settings: it.look ? { look: it.look } : {}, w: 6, h: 0 }));
}
