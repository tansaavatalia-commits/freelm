// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildAutofillScript, type AutofillPayload } from '../src/lib/autofill';

// jsdom has no DataTransfer: minimal polyfill backed by a real FileList-like array.
class FakeDataTransfer {
  private list: File[] = [];
  items = { add: (f: File) => this.list.push(f) };
  get files() {
    return Object.assign([...this.list], { item: (i: number) => this.list[i] }) as unknown as FileList;
  }
}

const messages: any[] = [];

beforeEach(() => {
  messages.length = 0;
  (globalThis as any).DataTransfer = FakeDataTransfer;
  (window as any).ReactNativeWebView = { postMessage: (m: string) => messages.push(JSON.parse(m)) };
  // jsdom refuses assigning arbitrary objects to input.files; emulate the browser.
  Object.defineProperty(HTMLInputElement.prototype, 'files', {
    configurable: true,
    get() { return (this as any)._files ?? null; },
    set(v) { (this as any)._files = v; },
  });
});

const payload: AutofillPayload = {
  title: 'Maglione Zara M',
  description: 'Morbido e caldo',
  price: 12,
  brand: 'Zara',
  size: 'M',
  color: 'Grigio',
  photos: [btoa('jpeg-1'), btoa('jpeg-2')],
};

function run(platform: Parameters<typeof buildAutofillScript>[0]) {
  // eslint-disable-next-line no-eval
  (0, eval)(buildAutofillScript(platform, payload, { maxTries: 1, intervalMs: 10 }));
}

describe('autofill script', () => {
  it('fills Vinted by its own selectors, uploads every photo and reports back', () => {
    document.body.innerHTML = `
      <input type="file" multiple accept="image/*" data-testid="add-photos-input">
      <input data-testid="title--input">
      <textarea data-testid="description--input"></textarea>
      <input data-testid="price-input--input">`;
    const events: string[] = [];
    document.querySelector('textarea')!.addEventListener('input', () => events.push('input'));
    run('vinted');
    expect((document.querySelector('[data-testid="title--input"]') as HTMLInputElement).value).toBe('Maglione Zara M');
    expect(document.querySelector('textarea')!.value).toBe('Morbido e caldo');
    expect((document.querySelector('[data-testid="price-input--input"]') as HTMLInputElement).value).toBe('12');
    expect(events).toContain('input'); // React sees the change
    const files = (document.querySelector('input[type=file]') as HTMLInputElement).files!;
    expect(files.length).toBe(2);
    expect(files[0].name).toBe('foto1.jpg');
    expect(files[0].type).toBe('image/jpeg');
    const last = messages.at(-1);
    expect(last.type).toBe('autofill');
    expect(last.filled).toEqual(expect.arrayContaining(['title', 'description', 'price', 'photos']));
    expect(last.finished).toBe(true);
  });

  it('falls back to labels / placeholders on an unknown layout (incl. brand and size)', () => {
    document.body.innerHTML = `
      <input type="file" accept="image/jpeg">
      <label for="a">Titolo dell'annuncio</label><input id="a">
      <textarea placeholder="Descrivi il tuo articolo"></textarea>
      <input aria-label="Prezzo in euro">
      <label>Marca <input class="x"></label>
      <input name="item_size">`;
    run('todocoleccion');
    expect((document.getElementById('a') as HTMLInputElement).value).toBe('Maglione Zara M');
    expect(document.querySelector('textarea')!.value).toBe('Morbido e caldo');
    expect((document.querySelector('[aria-label="Prezzo in euro"]') as HTMLInputElement).value).toBe('12');
    expect((document.querySelector('.x') as HTMLInputElement).value).toBe('Zara');
    expect((document.querySelector('[name=item_size]') as HTMLInputElement).value).toBe('M');
    // single-file input gets only the cover
    expect((document.querySelector('input[type=file]') as HTMLInputElement).files!.length).toBe(1);
  });

  it('understands Spanish and Catalan labels (Facebook ES, Wallapop, Milanuncios layouts)', () => {
    document.body.innerHTML = `
      <input type="file" multiple accept="image/png,image/jpeg">
      <label for="t">Título</label><input id="t">
      <label for="d">Descripción</label><textarea id="d"></textarea>
      <input placeholder="Precio (€)">
      <label for="s">Talla</label><input id="s">
      <input aria-label="Color">`;
    run('facebook');
    expect((document.getElementById('t') as HTMLInputElement).value).toBe('Maglione Zara M');
    expect((document.getElementById('d') as HTMLTextAreaElement).value).toBe('Morbido e caldo');
    expect((document.querySelector('[placeholder^=Precio]') as HTMLInputElement).value).toBe('12');
    expect((document.getElementById('s') as HTMLInputElement).value).toBe('M');
    expect((document.querySelector('[aria-label=Color]') as HTMLInputElement).value).toBe('Grigio');
    expect((document.querySelector('input[type=file]') as HTMLInputElement).files!.length).toBe(2);

    document.body.innerHTML = `<label for="c">Títol</label><input id="c"><input placeholder="Preu">`;
    run('wallapop');
    expect((document.getElementById('c') as HTMLInputElement).value).toBe('Maglione Zara M');
    expect((document.querySelector('[placeholder=Preu]') as HTMLInputElement).value).toBe('12');
  });

  it('never uses an <input> as the description and skips the title on Depop', () => {
    document.body.innerHTML = `
      <input name="description_short">
      <textarea id="description"></textarea>
      <input id="price">
      <input name="title">`;
    run('depop');
    expect((document.querySelector('[name=description_short]') as HTMLInputElement).value).toBe('');
    expect(document.querySelector('textarea')!.value).toBe('Morbido e caldo');
    expect((document.querySelector('[name=title]') as HTMLInputElement).value).toBe('');
  });

  it('reports missing fields when the form is not there yet (e.g. login page)', () => {
    document.body.innerHTML = `<input type="email" name="email" placeholder="Email">`;
    run('milanuncios');
    const last = messages.at(-1);
    expect(last.missing).toEqual(expect.arrayContaining(['title', 'description', 'price', 'photos']));
    expect((document.querySelector('[name=email]') as HTMLInputElement).value).toBe('');
  });

  it('produces a script that ends with true; for react-native-webview', () => {
    expect(buildAutofillScript('vinted', payload).trim().endsWith('true;')).toBe(true);
  });
});

describe('auto publish', () => {
  function auto(platform: Parameters<typeof buildAutofillScript>[0], choices: string[] = []) {
    // eslint-disable-next-line no-eval
    (0, eval)(buildAutofillScript(platform, payload, { maxTries: 5, intervalMs: 10, autoSubmit: true, choices }));
  }
  const tick = (ms: number) => vi.advanceTimersByTime(ms);

  beforeEach(() => {
    vi.useFakeTimers();
    history.replaceState(null, '', '/items/new');
  });
  afterEach(() => {
    (window as any).__rivendoAutofill?.stop();
    vi.useRealTimers();
  });

  const form = (button: string) => `
    <input type="file" multiple accept="image/*">
    <input name="title"><textarea name="description"></textarea><input name="price">
    <ul><li>Nuevo con etiquetas</li><li id="cond">Muy bueno</li></ul>
    <button id="go">${button}</button>`;

  it('fills, taps the condition, presses Publicar and reports the new page', () => {
    document.body.innerHTML = form('Publicar');
    let picked = false;
    document.getElementById('cond')!.addEventListener('click', () => { picked = true; });
    document.getElementById('go')!.addEventListener('click', () => history.pushState(null, '', '/items/123-maglione'));
    auto('vinted', ['Muy bueno']);
    tick(200);
    expect(picked).toBe(true);
    expect(messages.some((m) => m.type === 'submit')).toBe(true);
    expect(messages.find((m) => m.type === 'published')?.url).toContain('/items/123');
  });

  it('walks a multi-step form with Siguiente before publishing', () => {
    document.body.innerHTML = form('Siguiente');
    const go = document.getElementById('go')!;
    go.addEventListener('click', () => {
      if (go.textContent === 'Siguiente') { go.textContent = 'Subir producto'; return; }
      document.body.insertAdjacentHTML('beforeend', '<p>¡Enhorabuena! Tu producto ya está en venta</p>');
    });
    auto('wallapop');
    tick(300);
    expect(messages.some((m) => m.type === 'published')).toBe(true);
  });

  it('hands over to the user when the site refuses to publish', () => {
    document.body.innerHTML = form('Publicar'); // click does nothing: e.g. a required menu is empty
    auto('vinted');
    tick(1000);
    expect(messages.filter((m) => m.type === 'submit')).toHaveLength(2); // retried once
    expect(messages.at(-1)).toMatchObject({ type: 'needs-user', reason: 'refused' });
    expect(messages.some((m) => m.type === 'published')).toBe(false);
  });

  it('on a page with no form (login) waits instead of asking the user', () => {
    document.body.innerHTML = '<input type="email" name="email"><button>Iniciar sesión</button>';
    auto('vinted');
    tick(2000);
    expect(messages.at(-1)).toMatchObject({ type: 'needs-user', reason: 'no-form' });
    expect(messages.some((m) => m.type === 'submit')).toBe(false);
  });

  it('never presses anything without autoSubmit', () => {
    document.body.innerHTML = form('Publicar');
    let clicked = false;
    document.getElementById('go')!.addEventListener('click', () => { clicked = true; });
    // eslint-disable-next-line no-eval
    (0, eval)(buildAutofillScript('vinted', payload, { maxTries: 5, intervalMs: 10 }));
    tick(500);
    expect(clicked).toBe(false);
  });
});

describe('Vinted Croatia', () => {
  beforeEach(() => { vi.useFakeTimers(); history.replaceState(null, '', '/items/new'); });
  afterEach(() => { (window as any).__rivendoAutofill?.stop(); vi.useRealTimers(); });

  it('fills a Croatian form by its labels, taps "Vrlo dobro" and presses Objavi', () => {
    document.body.innerHTML = `
      <input type="file" multiple accept="image/*">
      <label for="a">Naslov</label><input id="a">
      <label for="b">Opis</label><textarea id="b"></textarea>
      <label for="c">Cijena</label><input id="c">
      <div role="option" id="cond">Vrlo dobro</div>
      <button id="go">Objavi</button>`;
    let picked = false;
    document.getElementById('cond')!.addEventListener('click', () => { picked = true; });
    document.getElementById('go')!.addEventListener('click', () => history.pushState(null, '', '/items/987-dzemper'));
    // eslint-disable-next-line no-eval
    (0, eval)(buildAutofillScript('vinted', payload, { maxTries: 5, intervalMs: 10, autoSubmit: true, choices: ['Vrlo dobro'] }));
    vi.advanceTimersByTime(300);
    expect((document.getElementById('a') as HTMLInputElement).value).toBe('Maglione Zara M');
    expect((document.getElementById('c') as HTMLInputElement).value).toBe('12');
    expect(picked).toBe(true);
    expect(messages.find((m) => m.type === 'published')?.url).toContain('/items/987');
  });
});
