// Glue between a panel (widgets/*.mjs), its frame, the table and the saved settings.
//
// Frame ids: "page:<type>", or "page:<type>@<variant>" when a page shows the same panel twice.
// handle(frameId, action, value) applies one frame/table action, saves the settings when they
// changed, calls onChange(frameId) and returns whether it was handled.
import { renderTable, controlsHtml, applyTableAction, applyOption, TABLE_ACTIONS } from "../ui/table.mjs";
import { renderFrame, freshness } from "../ui/frame.mjs";
import { loadPanels, savePanels } from "./panel-settings.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A 🌸 behind an amount ("1.5 🌸", "<b>5</b> 🌸", "sats/🌸") becomes the game's FLOWER token. A 🌸 that
 * stands for flowers (a label), an attribute and text that holds no image (option, SVG text) stay.
 */
export function flowerIcons(html, token) {
  if (!token || !html || !html.includes("🌸")) return html;
  let last = "", skip = 0;
  return html.replace(/<\/?([a-zA-Z][\w-]*)(?:"[^"]*"|'[^']*'|[^>"'])*>|[^<]+|</g, (m, tag) => {
    if (tag) {
      const close = m[1] === "/";
      if (/^(option|text|title|textarea)$/i.test(tag) && !m.endsWith("/>")) skip = Math.max(0, skip + (close ? -1 : 1));
      if (!close) last = "";
      return m;
    }
    const out = skip ? m : m.replace(/🌸/g, (s, i) => (/(\d[kM]?|\/)$/.test((last + m.slice(0, i)).trimEnd()) ? token : s));
    if (m.trim()) last = m;
    return out;
  });
}

// flower() → the FLOWER token's HTML ("" keeps the emoji)
export function createHost({ registry, storage, onChange = () => {}, onRefresh = () => {}, flower = () => "" }) {
  let doc = loadPanels(storage);
  // options a page fixes for a variant (force): not offered as controls
  const forced = new Map();   // frame id → forced opts

  const saved = (key) => doc.page[key] || {};
  // A panel's own options merge key by key, so an option added later still gets its default.
  const effective = (widget, s = {}) => {
    const d = widget.defaults || {}, out = { ...d, ...s };
    // saved values of an option the panel no longer offers are ignored: nobody could change them back
    const known = new Set((widget.options || []).map((o) => o.key));
    if (d.opts || s.opts) out.opts = { ...(d.opts || {}), ...Object.fromEntries(Object.entries(s.opts || {}).filter(([k]) => known.has(k))) };
    return out;
  };
  const withForce = (settings, force) => (force ? { ...settings, opts: { ...(settings.opts || {}), ...force } } : settings);
  const titleOf = (widget, settings) => (typeof widget.titleFor === "function" ? widget.titleFor(settings.opts || {}) : widget.title);

  function parse(frameId) {
    const s = String(frameId);
    if (!s.startsWith("page:")) return null;
    const key = s.slice(5), [type, variant = ""] = key.split("@");
    return registry[type] ? { type, variant, key, widget: registry[type], force: forced.get(s) || null } : null;
  }

  const emptyMsg = (text) => `<div class="w-empty-msg">${esc(text || "Nothing to show.")}</div>`;
  function body(widget, settings, data, ctx, force) {
    const options = (widget.options || []).filter((o) => !force || !(o.key in force));
    try {
      if (widget.view) {
        // a tile or a chart: its own HTML
        const out = widget.view(data || {}, ctx || {}, settings.opts || {}) || {};
        return { html: out.html || emptyMsg(out.empty), controls: controlsHtml([], [], settings, { options }) };
      }
      const out = widget.build(data || {}, ctx || {}, settings.opts || {});
      return {
        // summary: trusted HTML from the panel above its table (tiles, a big bar)
        html: (out.summary || "") + (out.rows.length
          ? renderTable(widget.columns, out.rows, settings, { rowKey: widget.rowKey, rowClass: widget.rowClass, keepRow: widget.keepRow }) + (out.footer || "")
          : emptyMsg(out.empty)),
        controls: controlsHtml(widget.columns, out.rows, settings, { options }),
      };
    } catch (e) {
      // The controls stay, with a reset: a bad saved setting is never a dead end.
      return { html: `<div class="w-error">The panel failed: ${esc((e && e.message) || e)}</div>`,
        controls: `<button type="button" class="w-link" data-action="reset" data-value="">reset to defaults</button>` };
    }
  }

  function renderPage(type, { data, ctx, fresh, variant = "", force = null } = {}) {
    const widget = registry[type];
    const key = variant ? `${type}@${variant}` : type, id = `page:${key}`;
    if (force) forced.set(id, force); else forced.delete(id);
    const settings = withForce(effective(widget, saved(key)), force);
    const b = body(widget, settings, data, ctx, force);
    return renderFrame({ id, title: titleOf(widget, settings), body: flowerIcons(b.html, flower()), controls: b.controls, fresh });
  }

  function handle(frameId, action, value) {
    const f = parse(frameId);
    if (!f) return false;
    if (action === "refresh") { onRefresh(frameId, f.type, pageOpts(f.type, f.variant, f.force)); return true; }
    const current = effective(f.widget, saved(f.key));
    let next = null;
    if (TABLE_ACTIONS.has(action)) next = applyTableAction(f.widget.columns || [], current, action, value);
    else if (String(action).startsWith("opt:")) next = applyOption(f.widget.options || [], current, String(action).slice(4), value);
    if (!next) return false;
    if (next !== current) {
      update((d) => ({ ...d, page: { ...d.page, [f.key]: next } }));
      onChange(frameId);
    }
    return true;
  }

  // A panel's needs, fetched through the store. data[name] is the entry's data, except that a need
  // named "farm" gets the game farm itself (the farm resource is the proxy's {farm: …} answer).
  // needs(farmId, opts): a panel may ask for different data by its own options.
  const optsFor = (type, s) => (registry[type] ? effective(registry[type], s || {}).opts || {} : {});
  const needList = (type, farmId, opts) => {
    const widget = registry[type];
    return widget && widget.needs ? Object.entries(widget.needs(farmId, opts || optsFor(type))) : [];
  };
  const needsOf = (type, farmId, opts) => needList(type, farmId, opts).map(([, q]) => q);
  const pageOpts = (type, variant = "", force = null) => ({ ...optsFor(type, saved(variant ? `${type}@${variant}` : type)), ...(force || {}) });
  function shape(needs, entries) {
    const data = {};
    needs.forEach(([name], k) => {
      const d = entries[k] ? entries[k].data : null;
      data[name] = name === "farm" ? (d && d.farm) || null : d;
    });
    return data;
  }
  async function loadData(type, farmId, store, opts) {
    const needs = needList(type, farmId, opts);
    if (!needs.length) return { data: {}, entries: [] };
    const entries = await Promise.all(needs.map(([, q]) => store.get(q)));
    return { data: shape(needs, entries), entries };
  }
  // The same from what the store already holds, without waiting. pending = a need the panel cannot
  // do without (not in widget.optional) has no entry yet.
  function peekData(type, farmId, store, opts) {
    const needs = needList(type, farmId, opts);
    const optional = new Set((registry[type] && registry[type].optional) || []);
    const got = needs.map(([, q]) => store.peek(q));
    const pending = needs.some(([name], k) => !got[k] && !optional.has(name));
    return { data: shape(needs, got), entries: got.filter(Boolean), pending };
  }

  // The badge for several entries: any error wins, otherwise the oldest.
  function freshOf(entries, now = Date.now()) {
    if (!entries.length) return freshness(null, now);
    const bad = entries.find((e) => e.status !== "ok");
    if (bad) return freshness(bad, now);
    return freshness(entries.reduce((a, e) => (e.asOf < a.asOf ? e : a)), now);
  }

  // A page-level change of the settings document; saved, no re-render.
  const update = (fn) => { const next = fn(doc); if (next !== doc) { doc = next; savePanels(storage, doc); } return doc; };

  return { doc: () => doc, update, pageOpts, reload: () => { doc = loadPanels(storage); }, registry, renderPage, handle,
    needsOf, loadData, peekData, freshOf };
}
