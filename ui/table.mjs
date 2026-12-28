// The one table every panel renders through. A panel declares its columns; the reader can sort by a
// header, switch values of a filter column off, see every row and the extra columns.
//
// column:   { key, label, get?(row) → raw value, fmt?(value, row) → HTML, extra?, filter?, align? }
//           get defaults to row[key]; fmt output is trusted HTML from the panel, anything else is
//           escaped. extra = shown only with "more columns".
// settings: { sort?: {key, dir: "asc"|"desc"}, rows?: {mode: "all"|"top", top}, all?: every row,
//             filters?: {column: [values off]}, more?: extra columns too, opts?: the panel's own options }

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const valueOf = (col, row) => (col.get ? col.get(row) : row[col.key]);
const isBlank = (v) => v === null || v === undefined || (typeof v === "number" && !Number.isFinite(v));

export const visibleColumns = (columns, settings = {}) => (settings.more ? columns : columns.filter((c) => !c.extra));

function compare(a, b) {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

// Filter, sort (raw values, blanks last either way), then the first N. hidden = how many rows that left out.
export function applyRows(columns, rows, settings = {}, keepRow = null) {
  let out = rows.slice();
  // filters: { columnKey: [values switched off] } on columns marked filter
  for (const c of columns.filter((x) => x.filter)) {
    const off = new Set(((settings.filters || {})[c.key] || []).map(String));
    if (off.size) out = out.filter((r) => !off.has(String(valueOf(c, r))));
  }
  const sort = settings.sort;
  const col = sort && columns.find((c) => c.key === sort.key);
  if (col) {
    const sign = sort.dir === "asc" ? 1 : -1;
    out = out.map((r, i) => ({ r, i, v: valueOf(col, r) })).sort((x, y) => {
      const bx = isBlank(x.v), by = isBlank(y.v);
      if (bx || by) return bx === by ? x.i - y.i : bx ? 1 : -1;
      return sign * compare(x.v, y.v) || x.i - y.i;
    }).map((x) => x.r);
  }
  const sel = settings.rows || {};
  let hidden = 0, kept = [];
  if (sel.mode === "top" && !settings.all) {
    const n = Math.max(1, sel.top || 5);
    // rows the panel wants seen anyway (the viewer's own) stay, below the cut
    kept = keepRow ? out.slice(n).filter(keepRow) : [];
    hidden = Math.max(0, out.length - n - kept.length);
    out = out.slice(0, n);
  }
  return { rows: out, hidden, kept };
}

// column extras: title (header tooltip), labelHtml (trusted header HTML instead of label),
// cumulative (the cell gets the running sum of get() in the order shown).
// opts.rowClass(row) → class names for the row; opts.keepRow(row) → shown even past "top N".
export function renderTable(columns, rows, settings = {}, { rowKey = (r) => r.key, empty = "No rows.", rowClass, keepRow } = {}) {
  const cols = visibleColumns(columns, settings);
  const { rows: shown, hidden, kept } = applyRows(columns, rows, settings, keepRow);
  const sort = settings.sort || {};
  const align = (c) => (c.align ? ` style="text-align:${c.align}"` : "");
  const head = cols.map((c) => {
    const aria = sort.key === c.key ? ` aria-sort="${sort.dir === "asc" ? "ascending" : "descending"}"` : "";
    const mark = sort.key === c.key ? (sort.dir === "asc" ? " ▲" : " ▼") : "";
    const tip = c.title ? ` title="${esc(c.title)}"` : "";
    return `<th data-action="sort" data-value="${esc(c.key)}" data-sort="${esc(c.key)}"${aria}${tip}${align(c)}>${c.labelHtml || esc(c.label)}${mark}</th>`;
  }).join("");
  const sums = new Map(cols.filter((c) => c.cumulative).map((c) => [c.key, 0]));
  const rowHtml = (r) => {
    const cls = rowClass ? rowClass(r) : "";
    return `<tr data-row="${esc(rowKey(r))}"${cls ? ` class="${esc(cls)}"` : ""}>` + cols.map((c) => {
      let v = valueOf(c, r);
      if (c.cumulative) { sums.set(c.key, sums.get(c.key) + (+v || 0)); v = sums.get(c.key); }
      const cell = c.fmt ? c.fmt(v, r) : isBlank(v) ? "" : esc(v);
      return `<td${align(c)}>${cell}</td>`;
    }).join("") + "</tr>";
  };
  const gap = kept.length ? `<tr class="w-gap"><td colspan="${cols.length || 1}">…</td></tr>` + kept.map(rowHtml).join("") : "";
  const body = shown.map(rowHtml).join("") + gap;
  // the first N by default; one click shows the rest, and back
  const toggle = (label) => `<tr><td colspan="${cols.length || 1}" class="w-more"><button type="button" class="w-link" data-action="all" data-value="">${label}</button></td></tr>`;
  const top = (settings.rows || {}).mode === "top" ? settings.rows.top || 5 : 0;
  const more = hidden ? toggle(`show ${hidden} more`) : settings.all && top && shown.length > top ? toggle(`show the first ${top}`) : "";
  const none = shown.length ? more : `<tr><td colspan="${cols.length || 1}" class="w-empty">${esc(empty)}</td></tr>`;
  return `<table class="w-table"><thead><tr>${head}</tr></thead><tbody>${body}${none}</tbody></table>`;
}

// Pure settings update for one table action; never mutates its input.
export const TABLE_ACTIONS = new Set(["sort", "filter", "all", "more", "reset"]);
export function applyTableAction(columns, settings = {}, action, value) {
  const s = { ...settings };
  switch (action) {
    case "sort": {
      const cur = settings.sort;
      if (!cur || cur.key !== value) s.sort = { key: value, dir: "desc" };
      else if (cur.dir === "desc") s.sort = { key: value, dir: "asc" };
      else delete s.sort;
      return s;
    }
    case "filter": {
      // "column|value": switch that value of a filter column off, or back on
      const at = String(value).indexOf("|");
      const k = String(value).slice(0, at), v = String(value).slice(at + 1);
      if (at < 0 || !columns.some((c) => c.key === k && c.filter)) return s;
      const off = ((settings.filters || {})[k] || []).map(String);
      s.filters = { ...(settings.filters || {}), [k]: off.includes(v) ? off.filter((x) => x !== v) : [...off, v] };
      return s;
    }
    case "all": if (settings.all) delete s.all; else s.all = true; return s;
    case "more": if (settings.more) delete s.more; else s.more = true; return s;
    case "reset": return {};
    default: return s;
  }
}

// A widget's own options: [{ key, label, kind: "number"|"bool"|"select"|"checklist", min?, max?,
// choices?: [[value, label]] | (opts) → [[value, label]] }], stored in settings.opts. Pure; an
// unknown key or a value outside the choices leaves the settings as they were.
const choicesOf = (o, opts) => (typeof o.choices === "function" ? o.choices(opts || {}) : o.choices || []);
export function applyOption(options = [], settings = {}, key, value) {
  const o = options.find((x) => x.key === key);
  if (!o) return settings;
  const opts = { ...(settings.opts || {}) };
  const v = String(value ?? "");
  if (o.kind === "number") {
    if (v.trim() === "") delete opts[key];
    else {
      const n = Math.round(Number(v));
      if (!Number.isFinite(n)) return settings;
      opts[key] = Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, n));
    }
  } else if (o.kind === "bool") opts[key] = v === "1" || v === "true";
  else if (o.kind === "select") {
    if (!choicesOf(o, opts).some(([c]) => String(c) === v)) return settings;
    opts[key] = v;
  } else if (o.kind === "checklist") {
    const cur = Array.isArray(opts[key]) ? opts[key].map(String) : [];
    if (cur.includes(v)) opts[key] = cur.filter((x) => x !== v);
    else if (choicesOf(o, opts).some(([c]) => String(c) === v)) opts[key] = [...cur, v];
    else return settings;
  } else return settings;
  return { ...settings, opts };
}

// The controls on a panel, in one line under its title: its own options, a menu of the values of each
// filter column (ticked = shown), and "more columns" when it has extra ones. "" when there is nothing to control.
export function controlsHtml(columns, rows, settings = {}, { options = [] } = {}) {
  const opts = settings.opts || {};
  const own = options.map((o) => {
    const a = `data-action="opt:${esc(o.key)}"`, cur = opts[o.key];
    if (o.kind === "number") {
      const lim = (o.min != null ? ` min="${o.min}"` : "") + (o.max != null ? ` max="${o.max}"` : "");
      return `<label class="w-opt">${esc(o.label)} <input type="number"${lim} value="${cur == null ? "" : esc(cur)}" ${a}></label>`;
    }
    if (o.kind === "bool") return `<button type="button" class="w-chip${cur ? " on" : ""}" aria-pressed="${!!cur}" ${a} data-value="${cur ? "0" : "1"}">${esc(o.label)}</button>`;
    if (o.kind === "select") {
      return `<label class="w-opt">${esc(o.label)} <select ${a}>` + choicesOf(o, opts).map(([v, t]) =>
        `<option value="${esc(v)}"${String(v) === String(cur) ? " selected" : ""}>${esc(t)}</option>`).join("") + `</select></label>`;
    }
    if (o.kind === "checklist") {
      const list = choicesOf(o, opts);
      if (!list.length) return "";
      const on = new Set((Array.isArray(cur) ? cur : []).map(String));
      return menu(`${esc(o.label)} (${on.size})`, o.key, list.map(([v, t]) =>
        `<label><input type="checkbox" ${a} data-value="${esc(v)}"${on.has(String(v)) ? " checked" : ""}> ${esc(t)}</label>`));
    }
    return "";
  });
  const filters = columns.filter((c) => c.filter).map((c) => {
    const off = new Set(((settings.filters || {})[c.key] || []).map(String));
    const vals = [...new Set([...rows.map((r) => String(valueOf(c, r))), ...off])];
    if (vals.length < 2) return "";
    return menu(`${esc(c.label)}${off.size ? ` (${vals.length - off.size} of ${vals.length})` : ""}`, c.key, vals.map((v) =>
      `<label><input type="checkbox" data-action="filter" data-value="${esc(c.key + "|" + v)}"${off.has(v) ? "" : " checked"}> ${esc(c.filterLabel ? c.filterLabel(v) : v)}</label>`));
  });
  const more = columns.some((c) => c.extra) && rows.length
    ? `<button type="button" class="w-chip${settings.more ? " on" : ""}" aria-pressed="${!!settings.more}" data-action="more" data-value="">more columns</button>` : "";
  return own.join("") + filters.join("") + more;
}
// a list too long for the line: a small menu (data-menu keeps it open across a repaint, flowers.html)
const menu = (label, key, items) => `<details class="w-menu" data-menu="${esc(key)}"><summary>${label}</summary><div>${items.join("")}</div></details>`;
