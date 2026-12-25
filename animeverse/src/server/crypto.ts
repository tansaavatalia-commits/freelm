import { createHash, createHmac, createPrivateKey, randomBytes, scrypt, sign, timingSafeEqual } from "node:crypto";

const N = 2 ** 15, R = 8, P = 1;
const derive = (pw: string, salt: Buffer, n: number, r: number, p: number, len: number) =>
  new Promise<Buffer>((ok, ko) => scrypt(pw.normalize("NFKC"), salt, len, { N: n, r, p, maxmem: 256 * n * r }, (e, k) => (e ? ko(e) : ok(k))));

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${(await derive(pw, salt, N, R, P, 32)).toString("base64url")}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64url");
  return timingSafeEqual(await derive(pw, Buffer.from(salt, "base64url"), Number(n), Number(r), Number(p), want.length), want);
}
export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest();
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const hmac = (secret: string, msg: string) => createHmac("sha256", secret).update(msg).digest("base64url");
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
/** JWT RS256 per Mux e Cloudflare Stream. `key` è un PEM oppure un PEM in base64. */
export function signRs256(payload: object, kid: string, key: string): string {
  const pem = key.includes("BEGIN") ? key.replace(/\\n/g, "\n") : Buffer.from(key, "base64").toString("utf8");
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const body = `${enc({ alg: "RS256", typ: "JWT", kid })}.${enc(payload)}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), createPrivateKey(pem)).toString("base64url")}`;
}
