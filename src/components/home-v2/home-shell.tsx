"use client";

/**
 * Chrome del redesign Home: top bar (wordmark · Demo · avatar) + bottom nav
 * glass (Home / Candidature / Messaggi). Il contenuto full-bleed (globo o
 * pagina) vive in <main className="hv2-main">, con la chrome sopra come vetro.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, FileText, MessageSquare, type LucideIcon } from "lucide-react";

const TABS: Array<{ href: string; label: string; Icon: LucideIcon }> = [
  { href: "/home", label: "Home", Icon: Home },
  { href: "/home/candidature", label: "Candidature", Icon: FileText },
  { href: "/home/messaggi", label: "Messaggi", Icon: MessageSquare },
];

export function HomeShell({
  children,
  userName,
  isDemo,
}: {
  children: React.ReactNode;
  userName: string;
  isDemo: boolean;
}) {
  const pathname = usePathname();
  const initial = (userName.trim()[0] ?? "U").toUpperCase();

  return (
    <>
      <header className="hv2-topbar">
        <Link href="/home" className="hv2-brand" aria-label="LavorAI — Home">
          Lavor<i>AI</i>
        </Link>
        <div className="hv2-top-right">
          {isDemo && <span className="hv2-chip">Demo</span>}
          <Link
            href="/home/profilo"
            className="hv2-avatar"
            aria-label="Profilo"
            aria-current={pathname === "/home/profilo" ? "page" : undefined}
          >
            {initial}
          </Link>
        </div>
      </header>

      <main className="hv2-main">{children}</main>

      <nav className="hv2-nav" aria-label="Navigazione principale">
        {TABS.map(({ href, label, Icon }) => {
          const active = href === "/home" ? pathname === "/home" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className="hv2-nav-item"
              aria-current={active ? "page" : undefined}
            >
              <span className="hv2-ico"><Icon size={18} strokeWidth={1.9} aria-hidden="true" /></span>
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
