// Avvio in produzione. Il server di Next cambia cartella di lavoro: i percorsi relativi si risolvono prima.
import { existsSync } from "node:fs";
import path from "node:path";

if (existsSync(".env")) process.loadEnvFile(".env"); // le variabili già presenti nell'ambiente vincono
process.env.DATA_DIR = path.resolve(process.env.DATA_DIR || ".data");
await import("../.next/standalone/server.js");
