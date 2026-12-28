// What the owner picked on the panels (a filter, a target, a sort), kept in one synced localStorage key:
//   { schema: 1, page: { [panel key]: { opts?, sort?, filters?, all?, more? } } }
// The key is the one the old boards document lived in; whatever else it holds (the boards) is left as it is.
// A malformed document reads as empty: it must never break a page.

export const PANELS_KEY = "sfl_boards";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const plain = (v) => v === null || ["string", "number", "boolean"].includes(typeof v);
const strings = (list) => list.filter((x) => typeof x === "string" || typeof x === "number").map(String);

// Settings arrive from other devices (prefs sync): known keys only, each checked.
export function cleanSettings(raw) {
  if (!isObj(raw)) return {};
  const s = {};
  if (isObj(raw.opts)) {
    s.opts = Object.fromEntries(Object.entries(raw.opts).flatMap(([k, v]) => (plain(v) ? [[k, v]] : Array.isArray(v) ? [[k, strings(v)]] : [])));
  }
  if (isObj(raw.sort) && typeof raw.sort.key === "string" && ["asc", "desc"].includes(raw.sort.dir)) s.sort = { key: raw.sort.key, dir: raw.sort.dir };
  if (isObj(raw.filters)) {
    s.filters = Object.fromEntries(Object.entries(raw.filters).filter(([k, v]) => k && Array.isArray(v)).map(([k, v]) => [k, strings(v)]));
  }
  if (raw.all === true) s.all = true;     // every row, not just the first N
  if (raw.more === true) s.more = true;   // the extra columns too
  return s;
}

export function parsePanels(raw) {
  let d;
  try { d = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { d = null; }
  if (!isObj(d) || d.schema !== 1) return { schema: 1, page: {} };
  const page = Object.fromEntries(Object.entries(isObj(d.page) ? d.page : {}).filter(([, v]) => isObj(v)).map(([k, v]) => [k, cleanSettings(v)]));
  return { ...d, page };
}

export function loadPanels(storage) {
  try { return parsePanels(storage.getItem(PANELS_KEY)); } catch { return { schema: 1, page: {} }; }
}

export function savePanels(storage, doc) {
  storage.setItem(PANELS_KEY, JSON.stringify(doc));
}
