"use client";

/**
 * Client-only sub-componente di CompanyLogo: prova a caricare il logo
 * reale dell'azienda, provando più domini candidati in sequenza, e
 * ripiega sulle iniziali colorate se nessuno risponde.
 *
 * DuckDuckGo risponde 404 con un PNG valido per i domini sconosciuti: il
 * browser emette onLoad (non onError) e mostrerebbe quel placeholder.
 * Usiamo /api/company-icon (che inoltra solo risposte 2xx) e mostriamo
 * sempre le iniziali finché un'icona non ha caricato con successo.
 */

import { useEffect, useRef, useState } from "react";

const iconUrl = (domain: string) =>
  `/api/company-icon?domain=${encodeURIComponent(domain)}`;

/** Cache di modulo: domini che hanno già fallito (evita 404 ripetuti nella stessa sessione). */
const failed = new Set<string>();

export function CompanyLogoImage({
  domains,
  initials,
  color,
  size,
  rounded,
}: {
  domains: string[];
  initials: string;
  color: string;
  size: number;
  rounded: number;
}) {
  const candidates = domains.filter((d) => !failed.has(d));
  const [i, setI] = useState(0);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setI(0);
    setLoaded(false);
  }, [domains.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const domain = candidates[i];

  // A cached icon can finish loading before React attaches onLoad (hydration /
  // client-nav race): the <img> is `complete` but the reveal never fires, so the
  // logo stays hidden behind the initials. Re-check completion after each domain.
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) setLoaded(true);
  }, [domain]);

  return (
    <div
      className="company-logo"
      style={{
        background: color,
        width: size,
        height: size,
        fontSize: Math.max(10, size * 0.42),
        borderRadius: rounded,
        boxShadow: loaded ? "0 1px 2px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.06)" : undefined,
      }}
      title={domain}
    >
      <span className="company-logo__initials" aria-hidden={loaded || undefined}>
        {initials}
      </span>
      {domain ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={domain}
          ref={imgRef}
          className="company-logo__img"
          src={iconUrl(domain)}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          referrerPolicy="no-referrer"
          data-loaded={loaded ? "true" : undefined}
          onLoad={() => setLoaded(true)}
          onError={() => {
            failed.add(domain);
            setLoaded(false);
            setI((x) => x + 1);
          }}
          style={{
            padding: Math.max(2, size * 0.1),
          }}
        />
      ) : null}
    </div>
  );
}
