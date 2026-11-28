import { test } from "node:test";
import assert from "node:assert";
import { PLAY_BOARD, presetItems } from "../../app/board-presets.mjs";
import { WIDGETS } from "../../widgets/registry.mjs";
import { templateById } from "../../ui/glance-templates.mjs";

// 🎮 Play board: every copy must be a widget that exists, with a look the catalogue knows.
test("the Play board lists real widgets with known looks, each once", () => {
  for (const it of PLAY_BOARD.items) {
    assert.ok(WIDGETS[it.type], `${it.type} is a widget`);
    if (it.look) assert.ok(templateById(it.look), `${it.type}: look ${it.look} exists`);
  }
  const types = PLAY_BOARD.items.map((it) => it.type);
  assert.strictEqual(new Set(types).size, types.length, "no widget twice");
  let n = 0;
  const items = presetItems(PLAY_BOARD, () => `id${n++}`);
  assert.deepStrictEqual(items[0], { i: "id0", type: "farm-timers", settings: { look: "timers-4" }, w: 6, h: 0 });
});
