import { getTr } from "@/i18n/server";
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { getViewer } from "@/server/auth";
import { env } from "@/server/env";
import { offer } from "@/server/revenue";
import { logout } from "@/actions/auth";
import { Mark, Icon } from "@/components/icons";
import { LangSwitch, Menu, MobileSearch, NavLinks, Search, TabBar } from "@/components/nav";
import { LangProvider } from "@/i18n/client";
import { Avatar } from "@/components/ui";
import { Pwa } from "@/components/pwa";

export async function generateMetadata(): Promise<Metadata> { const tr = await getTr(); return ({
  metadataBase: new URL(env().APP_URL),
  title: { default: tr("ANIMENITROX: anime in streaming gratis e legale"), template: "%s · ANIMENITROX" },
  description: tr("Guarda anime in streaming gratis dai canali ufficiali, molti doppiati o sottotitolati in italiano. Salva dove sei arrivato e parlane con altri appassionati."),
  applicationName: "ANIMENITROX", appleWebApp: { capable: true, title: "ANIMENITROX", statusBarStyle: "black-translucent" },
  openGraph: { siteName: "ANIMENITROX", locale: tr.lang === "it" ? "it_IT" : "en_GB", type: "website" }, twitter: { card: "summary_large_image" }, formatDetection: { telephone: false }, other: env().ADSENSE_CLIENT ? { "google-adsense-account": env().ADSENSE_CLIENT! } : undefined,
}); };
export const viewport: Viewport = { themeColor: "#06141a", colorScheme: "dark", viewportFit: "cover", width: "device-width", initialScale: 1 };

const LINKS: [string, string][] = [["/guarda", "Guarda"], ["/catalogo", "Catalogo"], ["/guides", "Guide"], ["/calendario", "Calendario"], ["/community", "Community"], ["/ai", "Chiedi un consiglio"]];
const FOOT: [string, string][] = [["/guides", "Guide"], ["/richieste", "Richiedi un titolo"], ["/premium", "Premium"], ["/pubblicita", "Pubblicità"], ["/legale/fonti", "Fonti e licenze"], ["/legale/copyright", "Segnala una violazione"], ["/legale/termini", "Termini"], ["/legale/privacy", "Privacy"]];

export default async function Layout({ children }: LayoutProps<"/">) { const tr = await getTr();
  const v = await getViewer(), support = (await offer().catch(() => null))?.support;
  return (
    <html lang={tr.lang}>
      <body className="flex flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:pb-0"><LangProvider lang={tr.lang}>
        <a href="#contenuto" className="btn btn-koi fixed left-3 top-3 z-[60] -translate-y-24 focus:translate-y-0">{tr("Vai al contenuto")}</a>
        <header className="sticky top-0 z-40 border-b border-line/60 bg-abyss/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
          <div className="wrap flex h-16 items-center gap-6">
            <Link href="/" className="display flex items-center gap-2.5 text-lg" aria-label={tr("ANIMENITROX, pagina iniziale")}><Mark />ANIMENITROX</Link>
            <nav aria-label={tr("Principale")} className="hidden items-center gap-4 lg:flex xl:gap-6"><NavLinks links={LINKS.map(([h, l]) => [h, tr(l)])} /></nav>
            <div className="ml-auto flex items-center gap-2">
              <div className="hidden w-52 xl:block 2xl:w-80"><Search /></div>
              <MobileSearch />
              {v ? <>
                <Link href="/notifiche" aria-label={v.unread ? tr("Notifiche, {0} da leggere", v.unread) : tr("Notifiche")} className="relative grid size-11 place-items-center"><Icon name="bell" size={22} />{v.unread > 0 && <span className="absolute right-1 top-1 min-w-4 rounded-full bg-koi px-1 text-center text-xs font-bold leading-4 text-koi-ink">{v.unread > 99 ? "99+" : v.unread}</span>}</Link>
                <Menu label={tr("Menu di {0}", v.displayName)} trigger={<Avatar name={v.displayName} hue={v.avatarHue} url={v.avatarUrl} />}>
                  <Link href={`/u/${v.username}`}>{tr("Il mio profilo")}</Link><Link href="/libreria">{tr("Libreria")}</Link><Link href="/libreria?vista=cronologia">{tr("Cronologia")}</Link><Link href="/statistiche">{tr("Statistiche")}</Link><Link href="/premium">{tr("Premium")}</Link><Link href="/impostazioni">{tr("Impostazioni")}</Link>
                  {v.role !== "user" && <Link href="/admin" className="text-mint">{tr("Control Center")}</Link>}
                  <form action={logout} className="border-t border-line pt-1"><button className="w-full rounded px-3 py-2.5 text-left hover:bg-tide">{tr("Esci")}</button></form>
                </Menu>
              </> : <Link href="/accedi" className="btn btn-koi btn-sm">{tr("Accedi")}</Link>}
            </div>
          </div>
        </header>
        <main id="contenuto" className="flex-1">{children}</main>
        <footer className="mt-20 border-t border-line/60 py-8 text-sm text-mist">
          <div className="wrap flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <p className="max-w-md">{tr("Qui guardi solo video autorizzati: contenuti con licenza ed episodi pubblicati dai titolari sui loro canali YouTube. Per tutto il resto trovi il collegamento alle piattaforme ufficiali.")}</p>
            <nav aria-label={tr("Informazioni")} className="flex flex-wrap gap-x-5 gap-y-2">{FOOT.map(([h, l]) => <Link key={h} href={h} className="hover:text-paper" prefetch={false}>{tr(l)}</Link>)}<LangSwitch />{support && <a href={support} target="_blank" rel="noopener noreferrer" className="hover:text-paper">{tr("Sostieni il progetto")}</a>}</nav>
          </div>
        </footer>
        <TabBar profile={v ? "/libreria" : "/accedi"} />
        <Pwa />
      </LangProvider></body>
    </html>
  );
}
