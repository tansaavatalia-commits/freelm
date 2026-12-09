/**
 * Auto-fill for marketplace "sell" pages opened in the in-app browser.
 *
 * The user is logged in to their own account inside the WebView; this script types
 * into the form what they would type themselves (photos, title, description, price,
 * brand, size, colour), taps matching options (condition, size) and — only when
 * `autoSubmit` is on — presses "Next"/"Publish" itself, then watches for the page to
 * change to report the listing as published. If the site refuses (a required menu
 * it could not fill, a captcha) it reports `needs-user` and leaves the page to them.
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

export interface AutofillOptions {
  maxTries?: number;
  intervalMs?: number;
  /** Press Next/Publish automatically once the form is filled. */
  autoSubmit?: boolean;
  /** Visible option texts to tap if found (e.g. the condition label, the size). */
  choices?: string[];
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

/** Button texts that publish the listing (es/ca/en/it). Exact, case-insensitive. */
export const SUBMIT_PATTERN =
  '^(publicar|publicar anuncio|publicar producto|publicar ahora|subir|subir producto|subir anuncio|poner a la venta|publica|publicar article|publish|post|list item|list now|pubblica|carica|objavi|prenesi|objavi oglas|dodaj)$';
/** Button texts that move a multi-step form forward. */
export const NEXT_PATTERN = '^(siguiente|continuar|seg[uü]ent|continua|next|continue|avanti|dalje|nastavi)$';
/** Page text that confirms the listing went live. */
export const SUCCESS_PATTERN =
  'anuncio publicado|ya est[aá] (en venta|publicado)|producto (subido|publicado)|enhorabuena|art[ií]culo (subido|publicado)|your item is (live|listed)|listing (is )?live|annuncio pubblicato|(artikl|oglas) (je )?objavljen|uspje[sš]no objavljen';

/** Words that identify a field in Spanish, Catalan, English and Italian. */
export const FIELD_PATTERNS: Record<FieldKind, string> = {
  title: 't[ií]tulo|t[ií]tol|title|summary|qu[eé] vendes|nombre del art|what are you selling|nome articolo|naslov',
  description: 'descri|opis',
  price: 'precio|preu|price|prezz|cijena',
  brand: 'marca|brand|marque|marka|brend',
  size: 'talla|size|tagli|veli[cč]ina',
  color: 'colou?r|colore|boja',
};

const RUNTIME = String.raw`
(function (CFG) {
  if (window.__rivendoAutofill) { window.__rivendoAutofill.stop(); }
  var done = {}; var tries = 0; var timer = null; var finished = false;
  var phase = 'fill'; var readyTicks = 0; var nextClicks = 0; var submitTries = 0;
  var clickedAt = 0; var hrefAtClick = ''; var successBefore = false; var chosen = {};
  var SUBMIT = new RegExp(CFG.submitPattern, 'i'); var NEXT = new RegExp(CFG.nextPattern, 'i');
  var SUCCESS = new RegExp(CFG.successPattern, 'i');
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
  function norm(t) { return (t || '').replace(/\s+/g, ' ').trim(); }
  function enabled(el) {
    return el && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && visible(el);
  }
  function findButton(re) {
    var nodes = document.querySelectorAll('button, [role=button], input[type=submit], a[role=link][href="#"]');
    for (var i = nodes.length - 1; i >= 0; i--) {
      var b = nodes[i];
      var text = norm(b.tagName === 'INPUT' ? b.value : (b.innerText || b.textContent || b.getAttribute('aria-label')));
      if (re.test(text) && enabled(b)) return b;
    }
    return null;
  }
  function pickChoices() {
    (CFG.choices || []).forEach(function (want) {
      if (!want || chosen[want]) return;
      var w = norm(want).toLowerCase();
      var nodes = document.querySelectorAll('[role=option], [role=radio], [role=menuitem], li, label, button');
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (norm(n.innerText || n.textContent).toLowerCase() === w && visible(n)) { n.click(); chosen[want] = true; return; }
      }
    });
  }
  function bodyText() { return document.body ? (document.body.innerText || document.body.textContent || '') : ''; }
  function submitStep(coreDone) {
    if (phase === 'fill') {
      if (!coreDone) return;
      readyTicks++;
      if (readyTicks < CFG.settleTicks) return; // let photo uploads finish
      phase = 'submit';
    }
    if (phase === 'submit') {
      var pub = findButton(SUBMIT);
      if (pub) {
        successBefore = SUCCESS.test(bodyText());
        hrefAtClick = location.href; clickedAt = tries; submitTries++;
        pub.click(); phase = 'submitted';
        post({ type: 'submit', attempt: submitTries });
        return;
      }
      var nx = findButton(NEXT);
      if (nx && nextClicks < 6) { nx.click(); nextClicks++; readyTicks = 0; phase = 'fill'; return; }
      if (tries - CFG.settleTicks > 15) { phase = 'stopped'; post({ type: 'needs-user', reason: 'no-button' }); }
      return;
    }
    if (phase === 'submitted') {
      var moved = location.href !== hrefAtClick;
      var ok = !successBefore && SUCCESS.test(bodyText());
      if (moved || ok) { phase = 'published'; post({ type: 'published', url: location.href }); stop(); return; }
      if (tries - clickedAt >= 12) {
        if (submitTries < 2) { phase = 'submit'; return; }
        phase = 'stopped'; post({ type: 'needs-user', reason: 'refused' });
      }
    }
  }
  function step() {
    tries++;
    try { pickChoices(); } catch (e) {}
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
    var out = coreDone || tries >= CFG.maxTries;
    if (phase === 'fill' || !CFG.autoSubmit) {
      post({ type: 'autofill', filled: filled, missing: wanted.filter(function (k) { return !done[k]; }), finished: out });
    }
    if (CFG.autoSubmit) {
      if (phase !== 'stopped') submitStep(coreDone);
      if (phase === 'stopped' || tries >= CFG.maxTries + 60) {
        if (phase !== 'stopped' && phase !== 'published') post({ type: 'needs-user', reason: filled.length ? 'timeout' : 'no-form' });
        stop();
      }
    } else if (out) { stop(); }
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
  opts: AutofillOptions = {},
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
    autoSubmit: !!opts.autoSubmit,
    choices: (opts.choices ?? []).filter(Boolean),
    settleTicks: 3,
    submitPattern: SUBMIT_PATTERN,
    nextPattern: NEXT_PATTERN,
    successPattern: SUCCESS_PATTERN,
  };
  // `true;` at the end is required by react-native-webview's injectJavaScript.
  return `${RUNTIME}(${JSON.stringify(cfg)});\ntrue;`;
}
