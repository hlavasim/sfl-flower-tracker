import * as cooking from "../data/cooking.mjs";
import * as crafting from "../data/crafting.mjs";
import * as fishing from "../data/fishing.mjs";
import * as prices from "../data/prices.mjs";
import * as recipes from "../data/recipes.mjs";
import * as economy from "../data/economy.mjs";
import * as pets from "../data/pets.mjs";
import * as expansions from "../data/expansions.mjs";
import * as chapterItems from "../data/chapter-items.mjs";
import * as levelingItems from "../data/leveling-items.mjs";
import * as marketItems from "../data/market-items.mjs";
// Engine modules whose EXPORTED tables are duplicated core copies of page tables (the
// power migration duplicates its closure's tables into engine files rather than data/
// files — same scoreboard semantics: exported table present here = "duplicated").
import * as powerBoosts from "../engine/power-boosts.mjs";
import * as powerHelpers from "../engine/power-helpers.mjs";
import * as powerCosts from "../engine/power-costs.mjs";
import * as roadmapEngine from "../engine/roadmap.mjs";
import * as roiCalc from "../engine/roi-calc.mjs";
import * as petsEngine from "../engine/pets.mjs";
import * as budsEngine from "../engine/buds.mjs";
import { TABLE_INVENTORY } from "../data/_inventory.mjs";

// Every core/data module. Adding one here is the ONLY manual step; the test in
// tests/core/constants.test.mjs scans the directory and fails if a module is forgotten.
const MODULES = {
  "core/data/cooking.mjs": cooking,
  "core/data/crafting.mjs": crafting,
  "core/data/fishing.mjs": fishing,
  "core/data/prices.mjs": prices,
  "core/data/recipes.mjs": recipes,
  "core/data/economy.mjs": economy,
  "core/data/expansions.mjs": expansions,
  "core/data/pets.mjs": pets,
  "core/data/chapter-items.mjs": chapterItems,
  "core/data/leveling-items.mjs": levelingItems,
  "core/data/market-items.mjs": marketItems,
  "core/engine/power-boosts.mjs": powerBoosts,
  "core/engine/power-helpers.mjs": powerHelpers,
  "core/engine/power-costs.mjs": powerCosts,
  "core/engine/roadmap.mjs": roadmapEngine,
  "core/engine/roi-calc.mjs": roiCalc,
  "core/engine/pets.mjs": petsEngine,
  "core/engine/buds.mjs": budsEngine,
};

export function buildConstantsSection() {
  const tables = {};
  const fileOf = {};
  for (const [file, mod] of Object.entries(MODULES)) {
    for (const [name, value] of Object.entries(mod)) {
      if (typeof value === "function") continue; // helpers, not tables
      tables[name] = value;
      fileOf[name] = file;
    }
  }
  const coverage = TABLE_INVENTORY.map((t) => {
    const inCore = t.name in tables;
    const inPage = true; // the inventory IS the list of tables present in flowers.html
    return {
      name: t.name,
      lines: t.lines,
      inCore,
      inPage,
      status: inCore ? (inPage ? "duplicated" : "core") : "inline",
      file: inCore ? fileOf[t.name] : "flowers.html",
    };
  });
  // Tables that live ONLY in core/ (nothing inline left) never appear in the inventory.
  for (const name of Object.keys(tables)) {
    if (!coverage.some((c) => c.name === name)) {
      coverage.push({ name, lines: null, inCore: true, inPage: false, status: "core", file: fileOf[name] });
    }
  }
  coverage.sort((a, b) => a.name.localeCompare(b.name));
  const summary = {
    total: coverage.length,
    core: coverage.filter((c) => c.status === "core").length,
    inline: coverage.filter((c) => c.status === "inline").length,
    duplicated: coverage.filter((c) => c.status === "duplicated").length,
  };
  return { tables, coverage, summary };
}
