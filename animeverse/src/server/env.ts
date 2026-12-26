import { z } from "zod";

const opt = z.string().trim().optional().transform((v) => v || undefined);
const list = z.string().optional().transform((v) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean));
const flag = z.string().optional().transform((v) => v === "true");

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  APP_URL: z.url().default("http://localhost:3000").transform((u) => u.replace(/\/$/, "")),
  APP_SECRET: z.string().min(32, "APP_SECRET deve avere almeno 32 caratteri"),
  TRUST_PROXY: flag,
  DEFAULT_COUNTRY: z.string().regex(/^[A-Z]{2}$/).default("IT"),
  DATA_DIR: z.string().default(".data"),
  MEDIA_HOSTS: list,
  MUX_SIGNING_KEY_ID: opt, MUX_SIGNING_PRIVATE_KEY: opt,
  CF_STREAM_CUSTOMER_CODE: opt, CF_STREAM_KEY_ID: opt, CF_STREAM_PRIVATE_KEY: opt,
  AI_BASE_URL: opt, AI_API_KEY: opt, AI_MODEL: list, AI_EMBEDDING_MODEL: opt,
  RESEND_API_KEY: opt, EMAIL_FROM: z.string().default("ANIMENITROX <no-reply@example.com>"),
  LEGAL_OWNER: opt, LEGAL_EMAIL: opt,
  ADSENSE_CLIENT: z.string().regex(/^(ca-pub-\d{16})?$/, "deve essere del tipo ca-pub-1234567890123456").optional().transform((v) => v || undefined), ADSENSE_SLOT: opt,
  STRIPE_SECRET_KEY: opt, STRIPE_WEBHOOK_SECRET: opt, STRIPE_PRICE_PREMIUM: opt, STRIPE_PRICE_PREMIUM_YEAR: opt, STRIPE_ALLOW_LIVE: flag,
});
export type Env = z.infer<typeof schema>;

let cached: Env | undefined;
/** Letto alla prima richiesta, non in fase di import: `next build` non ha bisogno dei segreti. */
export function env(): Env {
  if (!cached) {
    const r = schema.safeParse(process.env);
    if (!r.success) throw new Error("Configurazione non valida:\n" + r.error.issues.map((i) => `- ${i.path}: ${i.message}`).join("\n"));
    cached = r.data;
  }
  return cached;
}
export const resetEnv = () => { cached = undefined; };
