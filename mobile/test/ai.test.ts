import { describe, expect, it, vi } from 'vitest';

import { AiError, analyzeItem, buildPrompt, DEFAULT_PROVIDERS, parseAiJson, providerReady } from '../src/lib/ai';
import type { AiProviderConfig } from '../src/lib/types';

const answer = {
  title: 'Maglione Zara lana grigio M',
  description: 'Maglione caldo.',
  category: 'Donna > Maglioni',
  brand: 'Zara',
  size: 'M',
  color: 'Grigio',
  material: 'Lana',
  condition: 'ottime',
  keywords: ['zara', 'maglione'],
  price: { min: 8, recommended: 12, max: 16 },
  parcel: 'piccolo',
  warnings: [],
  platforms: { vinted: { title: 'Maglione Zara M', description: 'Morbidissimo ✨' } },
};

function ok(body: unknown) {
  return new Response(JSON.stringify({ choices: [{ message: { content: typeof body === 'string' ? body : JSON.stringify(body) } }] }), { status: 200 });
}

const keys = (ids: AiProviderConfig['id'][]): AiProviderConfig[] =>
  DEFAULT_PROVIDERS.map((p) => ({ ...p, apiKey: ids.includes(p.id) ? 'k-' + p.id : '' }));

describe('parseAiJson', () => {
  it('extracts JSON wrapped in prose / code fences', () => {
    const r = parseAiJson('Ecco:\n```json\n' + JSON.stringify(answer) + '\n```');
    expect(r.brand).toBe('Zara');
    expect(r.platforms.vinted?.title).toBe('Maglione Zara M');
  });
  it('repairs bad prices and unknown enums', () => {
    const r = parseAiJson(JSON.stringify({ ...answer, price: '15,5', condition: 'boh', parcel: 'enorme' }));
    expect(r.price.recommended).toBe(16);
    expect(r.price.min).toBeLessThanOrEqual(16);
    expect(r.price.max).toBeGreaterThanOrEqual(16);
    expect(r.condition).toBe('buone');
    expect(r.parcel).toBe('medio');
  });
  it('rejects answers without a title or JSON', () => {
    expect(() => parseAiJson('non so')).toThrow();
    expect(() => parseAiJson(JSON.stringify({ ...answer, title: '' }))).toThrow();
  });
});

describe('buildPrompt', () => {
  it('mentions every platform with its limits', () => {
    const p = buildPrompt(['vinted', 'depop'], 'taglia M');
    expect(p).toContain('"vinted" (Vinted): titolo max 60');
    expect(p).toContain('nessun titolo');
    expect(p).toContain('taglia M');
  });
  it('targets the Spanish market and the chosen listing language', () => {
    expect(buildPrompt(['wallapop'], '')).toContain('mercato spagnolo');
    expect(buildPrompt(['wallapop'], '')).toContain('spagnolo (castellano');
    expect(buildPrompt(['wallapop'], '', 'ca')).toContain('in catalano');
  });
  it('passes the language through analyzeItem', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(answer));
    await analyzeItem(['A'], ['wallapop'], keys(['gemini']), '', { fetch: fetchMock as unknown as typeof fetch, lang: 'en' });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).messages[0].content[0].text).toContain('in inglese');
  });
});

describe('analyzeItem failover', () => {
  it('needs at least one key', async () => {
    await expect(analyzeItem(['b64'], ['vinted'], keys([]))).rejects.toBeInstanceOf(AiError);
  });

  it('skips a rate-limited provider and uses the next', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":{"message":"quota per day"}}', { status: 429 }))
      .mockResolvedValueOnce(ok(answer));
    const out = await analyzeItem(['AAA'], ['vinted'], keys(['gemini', 'openrouter']), '', { fetch: fetchMock as unknown as typeof fetch });
    expect(out.provider).toBe('OpenRouter');
    expect(out.result.title).toBe(answer.title);
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toContain('openrouter.ai');
    const body = JSON.parse(init.body);
    expect(body.messages[0].content[1].image_url.url).toBe('data:image/jpeg;base64,AAA');
    expect(init.headers.Authorization).toBe('Bearer k-openrouter');
  });

  it('moves on when a model returns garbage, and reports every attempt on total failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok('scusa, non posso'))
      .mockResolvedValueOnce(new Response('bad key', { status: 401 }))
      .mockRejectedValueOnce(new Error('network down'));
    const err = await analyzeItem(['A'], ['vinted'], keys(['gemini', 'openrouter', 'groq']), '', { fetch: fetchMock as unknown as typeof fetch }).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err.attempts).toHaveLength(3);
    expect(err.attempts[1]).toContain('chiave non valida');
    expect(err.attempts[0]).toMatch(/JSON/);
  });

  it('respects disabled providers and sends at most 4 photos', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(answer));
    const providers = keys(['gemini', 'groq']).map((p) => (p.id === 'gemini' ? { ...p, enabled: false } : p));
    const out = await analyzeItem(['1', '2', '3', '4', '5', '6'], ['vinted'], providers, '', { fetch: fetchMock as unknown as typeof fetch });
    expect(out.provider).toBe('Groq');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.messages[0].content).toHaveLength(5);
  });
});

describe('built-in AI (no key)', () => {
  it('works with no key at all on the web build, same origin, no Authorization', async () => {
    vi.stubGlobal('location', { origin: 'https://rivendo.example.workers.dev' });
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ title: 'Carta Pokémon Magnezone EX' }) } }] })));
    const out = await analyzeItem(['AAA'], ['vinted'], DEFAULT_PROVIDERS, '', { fetch: fetchMock as unknown as typeof fetch });
    expect(out.provider).toBe('AI integrata (gratis)');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://rivendo.example.workers.dev/api/ai');
    expect(init.headers['x-rivendo']).toBe('1');
    expect(init.headers.Authorization).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it('is not used where its address is unknown (native build without EXPO_PUBLIC_RIVENDO_URL)', () => {
    vi.stubGlobal('location', undefined);
    expect(providerReady({ id: 'rivendo', apiKey: '', model: 'auto', enabled: true })).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('cloud address typed in Settings', () => {
  it('accepts a bare host or a full link and keeps only the origin', async () => {
    const { normalizeBaseUrl, setAppBaseUrl, appBaseUrl } = await import('../src/lib/ai');
    expect(normalizeBaseUrl('rivendo.example.workers.dev')).toBe('https://rivendo.example.workers.dev');
    expect(normalizeBaseUrl(' https://rivendo.example.workers.dev/impostazioni ')).toBe('https://rivendo.example.workers.dev');
    expect(normalizeBaseUrl('ciao')).toBeNull();
    expect(normalizeBaseUrl('')).toBeNull();
    setAppBaseUrl('rivendo.example.workers.dev');
    expect(appBaseUrl()).toBe('https://rivendo.example.workers.dev');
    setAppBaseUrl('');
  });
});
