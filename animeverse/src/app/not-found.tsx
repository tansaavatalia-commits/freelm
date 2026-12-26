import { useTr } from "#i18n";
import Link from "next/link";
export default function NotFound() { const tr = useTr();
  return <div className="wrap grid min-h-[60vh] place-items-center text-center"><div><p aria-hidden lang="ja" className="display text-7xl text-tide">{tr("迷子")}</p><h1 className="display mt-4 text-3xl">{tr("Pagina non trovata")}</h1><p className="mt-3 text-mist">{tr("Il link è sbagliato oppure il contenuto non c'è più.")}</p><div className="mt-6 flex justify-center gap-3"><Link className="btn btn-koi" href="/catalogo">{tr("Vai al catalogo")}</Link><Link className="btn btn-line" href="/">{tr("Home")}</Link></div></div></div>;
}
