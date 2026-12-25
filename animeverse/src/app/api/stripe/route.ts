import { handleWebhook } from "@/server/billing";
import { handle, json } from "@/server/request";

export const POST = (req: Request) => handle(async () => json({ esito: await handleWebhook(await req.text(), req.headers.get("stripe-signature") ?? "") }));
