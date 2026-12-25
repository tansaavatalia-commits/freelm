// Completa la build autonoma: Next non copia da solo i file statici. Il .env non deve viaggiare con la build.
import { cp, rm } from "node:fs/promises";

const out = ".next/standalone";
await Promise.all([cp(".next/static", `${out}/.next/static`, { recursive: true, force: true }), cp("public", `${out}/public`, { recursive: true, force: true }), rm(`${out}/.env`, { force: true })]);
