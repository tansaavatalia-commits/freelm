/**
 * Auto-fill for marketplace "sell" pages opened in the in-app browser.
 *
 * The user is logged in to their own account inside the WebView; this script only
 * types into the form what they would type themselves (photos, title, description,
 * price, brand, size, colour) and never presses "Publish": the final tap is theirs.
 *
 * Selectors per platform are tried first, then a generic heuristic that reads
 * name / id / placeholder / aria-label / <label> text, so a redesign of a site
 * degrades gracefully instead of breaking. Pages are SPAs that render late, so the
 * script retries for ~30 s and reports progress back with postMessage.
 *
 * NOTE: the runtime is a string literal on purpose — Hermes release builds do not
 * keep function source, so `fn.toString()` cannot be used to inject code.
 */
import type { PlatformId } from './types';

export interface AutofillPayload {
  title: string;
  description: string;
  price: number;
  brand: string;
  size: string;
  color: string;
  /** base64 JPEGs, cover first. */
  photos: string[];
}

export type FieldKind = 'title' | 'description' | 'price' | 'brand' | 'size' | 'color';

export const PLATFORM_SELECTORS: Record<PlatformId, Partial<Record<FieldKind | 'photos', string[]>>> = {
  wallapop: {
    title: ['#summary', 'input[name="summary"]', 'input[name="title"]'],
    description: ['#description', 'textarea[name="description"]'],
    price: ['#sale_price', 'input[name="sale_price"]', 'input[name="price"]'],
  },
  vinted: {
    title: ['[data-testid="title--input"]', '#title', 'input[name="title"]'],
    description: ['[data-testid="description--input"]', '#description', 'textarea[name="description"]'],
    price: ['[data-testid="price-input--input"]', '#price', 'input[name="price"]'],
    photos: ['[data-testid="add-photos-input"]', 'input[type="file"][accept*="image"]'],
  },
  milanuncios: {
    title: ['input[name="title"]', '#title', 'input[name="titulo"]'],
    description: ['textarea[name="description"]', '#description', 'textarea[name="descripcion"]'],
    price: ['input[name="price"]', '#price', 'input[name="precio"]'],
  },
  facebook: {
    title: ['input[aria-label="Título"]', 'input[aria-label="Title"]'],
    description: ['textarea[aria-label="Descripción"]', 'textarea[aria-label="Description"]'],
    price: ['input[aria-label="Precio"]', 'input[aria-label="Price"]'],
  },
  depop: {
    description: ['#description', 'textarea[name="description"]'],
    price: ['#price', 'input[name="priceAmount"]', 'input[name="price"]'],
  },
  todocoleccion: {
    title: ['input[name="titulo"]', '#titulo', 'input[name="title"]'],
    description: ['textarea[name="descripcion"]', '#descripcion', 'textarea[name="description"]'],
    price: ['input[name="precio"]', '#precio', 'input[name="price"]'],
  },
};

/** Words that identify a field in Spanish, Catalan, English and Italian. */
export const FIELD_PATTERNS: Record<FieldKind, string> = {
  title: 't[ií]tulo|t[ií]tol|title|summary|qu[eé] vendes|nombre del art|what are you selling|nome articolo',
  description: 'descri',
  price: 'precio|preu|price|prezz',
  brand: 'marca|brand|marque',
  size: 'talla|size|tagli',
  color: 'colou?r|colore',
};

const RUNTIME = String.raw`
(function (CFG) {
  if (window.__rivendoAutofill) { window.__rivendoAutofill.stop(); }
  var done = {}; var tries = 0; var timer = null; var finished = false;
  function post(msg) {
    try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(msg)); } catch (e) {}
  }
  function visible(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.type === 'file') return true;
    var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    var style = window.getComputedStyle ? window.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    return !r || r.width > 0 || r.height > 0 || !document.body.getBoundingClientRect().width;
  }
  function labelText(el) {
    var parts = [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.getAttribute('data-testid')];
    if (el.id) { var l = document.querySelector('label[for="' + el.id + '"]'); if (l) parts.push(l.textContent); }
    var by = el.getAttribute('aria-labelledby');
    if (by) by.split(' ').forEach(function (id) { var n = document.getElementById(id); if (n) parts.push(n.textContent); });
    var wrap = el.closest && el.closest('label'); if (wrap) parts.push(wrap.textContent);
    return parts.filter(Boolean).join(' ').toLowerCase();
  }
  function find(kind) {
    var sels = (CFG.selectors[kind] || []);
    for (var i = 0; i < sels.length; i++) {
      try { var el = document.querySelector(sels[i]); if (el && visible(el)) return el; } catch (e) {}
    }
    if (!CFG.patterns[kind]) return null;
    var re = new RegExp(CFG.patterns[kind], 'i');
    var nodes = document.querySelectorAll('input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]), textarea, [contenteditable=true]');
    for (var j = 0; j < nodes.length; j++) {
      var n = nodes[j];
      if (!visible(n)) continue;
      if (kind === 'description' && n.tagName === 'INPUT') continue;
      if (re.test(labelText(n))) return n;
    }
    return null;
  }
  function setValue(el, value) {
    el.focus && el.focus();
    if (el.isContentEditable) {
      el.textContent = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      var proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      var setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    el.blur && el.blur();
  }
  function toFile(b64, i) {
    var bin = atob(b64); var bytes = new Uint8Array(bin.length);
    for (var k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
    return new File([bytes], 'foto' + (i + 1) + '.jpg', { type: 'image/jpeg' });
  }
  function uploadPhotos() {
    if (!CFG.photos.length) return true;
    var input = null; var sels = CFG.selectors.photos || [];
    for (var i = 0; i < sels.length && !input; i++) { try { input = document.querySelector(sels[i]); } catch (e) {} }
    if (!input) {
      var all = document.querySelectorAll('input[type=file]');
      for (var j = 0; j < all.length; j++) { var a = (all[j].accept || '').toLowerCase(); if (!a || a.indexOf('image') >= 0 || a.indexOf('jp') >= 0) { input = all[j]; break; } }
    }
    if (!input) return false;
    var dt = new DataTransfer();
    var files = CFG.photos.map(toFile);
    var max = input.multiple ? files.length : 1;
    for (var f = 0; f < max; f++) dt.items.add(files[f]);
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function step() {
    tries++;
    var kinds = ['title', 'description', 'price', 'brand', 'size', 'color'];
    kinds.forEach(function (kind) {
      var v = CFG.values[kind];
      if (done[kind] || v === undefined || v === null || v === '') return;
      var el = find(kind);
      if (el) { try { setValue(el, String(v)); done[kind] = true; } catch (e) {} }
    });
    if (!done.photos) { try { if (uploadPhotos()) done.photos = true; } catch (e) { post({ type: 'autofill-error', error: String(e) }); done.photos = true; } }
    var wanted = kinds.filter(function (k) { var v = CFG.values[k]; return v !== undefined && v !== null && v !== ''; });
    if (CFG.photos.length) wanted.push('photos');
    var filled = wanted.filter(function (k) { return done[k]; });
    var core = ['title', 'description', 'price', 'photos'].filter(function (k) { return wanted.indexOf(k) >= 0; });
    var coreDone = core.every(function (k) { return done[k]; });
    post({ type: 'autofill', filled: filled, missing: wanted.filter(function (k) { return !done[k]; }), finished: coreDone || tries >= CFG.maxTries });
    if (coreDone || tries >= CFG.maxTries) { stop(); }
  }
  function stop() { finished = true; if (timer) { clearInterval(timer); timer = null; } }
  window.__rivendoAutofill = { stop: stop, step: step };
  step();
  if (!finished) timer = setInterval(step, CFG.intervalMs);
})
`;

export function buildAutofillScript(
  platform: PlatformId,
  payload: AutofillPayload,
  opts: { maxTries?: number; intervalMs?: number } = {},
): string {
  const values: Partial<Record<FieldKind, string>> = {
    title: payload.title,
    description: payload.description,
    price: payload.price > 0 ? String(payload.price) : '',
    brand: payload.brand,
    size: payload.size,
    color: payload.color,
  };
  // Depop has no title field: the description already starts with it.
  if (platform === 'depop') delete values.title;
  const cfg = {
    values,
    photos: payload.photos,
    selectors: PLATFORM_SELECTORS[platform],
    patterns: FIELD_PATTERNS,
    maxTries: opts.maxTries ?? 30,
    intervalMs: opts.intervalMs ?? 1000,
  };
  // `true;` at the end is required by react-native-webview's injectJavaScript.
  return `${RUNTIME}(${JSON.stringify(cfg)});\ntrue;`;
}
