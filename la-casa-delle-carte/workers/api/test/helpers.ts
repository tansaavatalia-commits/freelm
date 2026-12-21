import { applyD1Migrations, reset, type D1Migration } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import type { CardDetail } from "@lcdc/shared";
import { afterEach, beforeEach, expect } from "vitest";
import app from "../src/index";
import type { Env } from "../src/http";

export const env = rawEnv as unknown as Env & { TEST_MIGRATIONS: D1Migration[] };

export function useCleanStorage() {
  beforeEach(() => applyD1Migrations(env.DB, env.TEST_MIGRATIONS));
  afterEach(() => reset());
}

/** Chiama l'API con il token; un oggetto semplice come `body` diventa JSON. */
export async function api(method: string, path: string, body?: unknown, bindings: Env = env) {
  const headers = new Headers({ Authorization: `Bearer ${env.API_TOKEN}` });
  if (body !== undefined && !(body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const payload = body === undefined || body instanceof FormData ? body : JSON.stringify(body);
  return app.request(`https://api.test${path}`, { method, headers, body: payload }, bindings);
}

export async function createCard(fields: Record<string, unknown> = {}): Promise<CardDetail> {
  const res = await api("POST", "/cards", { language: "fr", condition: "near_mint", ...fields });
  expect(res.status).toBe(201);
  return res.json();
}

export const jpeg = (marker = 0) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, marker, 0xff, 0xd9]);

export function photoForm(...files: Uint8Array<ArrayBuffer>[]) {
  const form = new FormData();
  files.forEach((bytes, i) => form.append("photo", new File([bytes], `${i}.jpg`)));
  return form;
}

export async function expectError(res: Response, status: number, code: string) {
  expect(await res.json()).toEqual({ error: { code, message: expect.any(String) } });
  expect(res.status).toBe(status);
}
