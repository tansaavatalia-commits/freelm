import { withActor } from "@/server/db";
export async function GET() {
  try { await withActor(null, (tx) => tx.one("select 1")); return Response.json({ stato: "ok" }, { headers: { "cache-control": "no-store" } }); }
  catch { return Response.json({ stato: "database non raggiungibile" }, { status: 503 }); }
}
