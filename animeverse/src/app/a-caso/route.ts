import { redirect } from "next/navigation";
import { withActor } from "@/server/db";

export async function GET() {
  const a = await withActor(null, (tx) => tx.one<{ slug: string }>("select slug from (select slug from anime where id in (select app.watchable_anime())) x order by random() limit 1"));
  redirect(a ? `/anime/${a.slug}` : "/catalogo");
}
