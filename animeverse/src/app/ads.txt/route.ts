import { env } from "@/server/env";
/** Dichiara a chi compra pubblicità che Google può vendere i nostri spazi. */
export const GET = () => { const id = env().ADSENSE_CLIENT; return new Response(id ? `google.com, ${id.replace("ca-", "")}, DIRECT, f08c47fec0942fa0\n` : "", { status: id ? 200 : 404, headers: { "content-type": "text/plain; charset=utf-8" } }); };
