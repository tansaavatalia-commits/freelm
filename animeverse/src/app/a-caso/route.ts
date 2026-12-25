import { redirect } from "next/navigation";
import { withActor } from "@/server/db";

export async function GET() {
  const a = await withActor(null, (tx) => tx.one<{ slug: string }>("select slug from (select slug from anime where description<>'' order by base_popularity desc limit 600) x order by random() limit 1"));
  redirect(a ? `/anime/${a.slug}` : "/catalogo");
}
