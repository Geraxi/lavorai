import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { SiteNav } from "@/components/site-nav";

export default function JobNotFound() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteNav />
      <main className="gd-main flex-1">
        <div className="gd-wrap gd-article">
          <p className="gd-meta">404</p>
          <h1>Annuncio non disponibile</h1>
          <p className="gd-lead">
            L&apos;offerta potrebbe essere scaduta, rimossa o non più presente nel catalogo.
            Puoi continuare la ricerca tra le offerte attive.
          </p>
          <Link href="/lavoro" className="gd-cta-btn" prefetch={false}>
            Vedi le offerte attive
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
