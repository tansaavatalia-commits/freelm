import { mustViewer } from "@/server/auth";
import { exportData } from "@/server/library";
import { handle, rateLimit } from "@/server/request";

export const GET = () => handle(async () => {
  const v = await mustViewer();
  await rateLimit(`export:${v.id}`, 5, 3600);
  return new Response(JSON.stringify(await exportData(v), null, 2), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="animenitrox-dati.json"', "cache-control": "private, no-store" } });
});
