import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Legal, Owner } from "@/components/legal";
export const metadata: Metadata = { title: "Privacy", alternates: { canonical: "/legale/privacy" } };
export default async function Privacy() {
  await connection();
  return <Legal title="Privacy"><h2 className="!mt-0">Chi tratta i dati</h2><Owner />
    <h2>Cosa conserviamo</h2><ul><li>Account: email, nome utente, password in forma non leggibile (hash scrypt).</li><li>Uso: liste, voti, progressi e cronologia di visione. La cronologia si spegne o cancella quando vuoi.</li><li>Ciò che pubblichi: recensioni, commenti, discussioni, messaggi nelle stanze di gruppo.</li><li>Abbonamento: stato e identificativo Stripe. I dati della carta li gestisce Stripe e non passano da noi.</li><li>Richieste di pubblicità: attività, email, sito e messaggio che ci scrivi. Le usiamo solo per risponderti.</li></ul>
    <h2>Perché</h2><p>Per far funzionare il servizio che chiedi (contratto), per sicurezza e prevenzione degli abusi (legittimo interesse) e per gli obblighi di legge.</p>
    <h2>Cookie</h2><p>Un solo cookie tecnico, <code>av_session</code>, che tiene aperto il tuo accesso. Nessun cookie pubblicitario o di profilazione, perciò non trovi un banner. Le statistiche contano le pagine per giorno, senza indirizzi IP né identificativi.</p>
    <h2>Link affiliati e sponsor</h2><p>Se apri un link affiliato contiamo il clic senza sapere chi sei. Il sito di destinazione può usare propri cookie per attribuirci la commissione: vale la sua informativa.</p>
    <h2>Assistente AI</h2><p>Le domande all&apos;assistente possono essere elaborate da un fornitore esterno di modelli. Inviamo la domanda, i messaggi recenti della conversazione e titoli del catalogo; mai email o nome. Non scrivere dati personali nella domanda.</p>
    <h2>Video di YouTube</h2><p>Molti episodi e i trailer usano il player di YouTube (Google) in modalità di privacy avanzata. Gli episodi si collegano a YouTube solo dopo che premi play la prima volta: da quel momento YouTube riceve il tuo indirizzo IP e i dati tecnici del dispositivo, può mostrare pubblicità e salvare informazioni nel browser, secondo i suoi <a className="link" href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">Termini</a> e l&apos;<a className="link" href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">informativa di Google</a>. La scelta resta su questo dispositivo finché non cancelli i dati del sito. Le anteprime passano dal nostro server, quindi sfogliare il sito non contatta YouTube.</p><p>Se non hai un account, il punto in cui sei arrivato resta solo nel tuo browser. Quando un video non parte contiamo l&apos;errore e il Paese, senza sapere chi sei.</p>
    <h2>Per quanto tempo</h2><p>Finché hai l&apos;account. Eliminandolo cancelliamo dati personali, liste e contenuti pubblicati. Le richieste di pubblicità si cancellano dopo 12 mesi. Le copie di sicurezza vengono sovrascritte a rotazione.</p>
    <h2>I tuoi diritti</h2><p>Dalle <Link className="link" href="/impostazioni">impostazioni</Link> puoi scaricare i tuoi dati, correggerli ed eliminare l&apos;account. Puoi anche rivolgerti al Garante per la protezione dei dati personali.</p></Legal>;
}
