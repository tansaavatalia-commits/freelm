import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "./env";
import { AppError } from "./errors";

export const mailReady = () => Boolean(env().RESEND_API_KEY) || process.env.NODE_ENV !== "production" || process.env.MAIL_OUTBOX === "true";

export async function sendMail(to: string, subject: string, text: string) {
  const { RESEND_API_KEY, EMAIL_FROM, DATA_DIR } = env();
  if (RESEND_API_KEY) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: EMAIL_FROM, to, subject, text }),
    });
    if (!r.ok) { console.error("[mail] Resend", r.status); throw new AppError("Invio email non riuscito. Riprova più tardi.", 502); }
    return;
  }
  if (!mailReady()) throw new AppError("Il servizio email non è ancora configurato.", 503);
  const dir = path.resolve(DATA_DIR, "outbox");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${Date.now()}.json`), JSON.stringify({ to, subject, text }, null, 2));
}
