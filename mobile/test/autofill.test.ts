// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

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
