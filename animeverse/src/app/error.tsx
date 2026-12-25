"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <div className="wrap grid min-h-[60vh] place-items-center text-center"><div><h1 className="display text-3xl">Qualcosa si è rotto</h1><p className="mt-3 text-mist">L&apos;errore è stato registrato. Di solito basta riprovare.</p><button type="button" className="btn btn-koi mt-6" onClick={reset}>Riprova</button></div></div>;
}
