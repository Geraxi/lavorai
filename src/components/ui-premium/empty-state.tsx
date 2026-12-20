import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Empty state adapted from 21st Empty State Kit: dashed frame, icon chip,
 * short title + supporting line, optional primary CTA (mint) and secondary link.
 */
export function EmptyState({
  icon: EmptyIcon,
  title,
  text,
  cta,
  secondary,
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  cta?: { href: string; label: string };
  secondary?: { href: string; label: string };
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={["pm-empty", className].filter(Boolean).join(" ")}>
      <span className="pm-empty-icon">
        <EmptyIcon size={18} strokeWidth={1.75} aria-hidden />
      </span>
      <strong>{title}</strong>
      <p>{text}</p>
      {(cta || secondary || children) && (
        <div className="pm-empty-actions">
          {cta ? (
            <Link href={cta.href} className="pm-btn-primary">
              {cta.label}
            </Link>
          ) : null}
          {secondary ? (
            <Link href={secondary.href} className="pm-btn-ghost">
              {secondary.label}
            </Link>
          ) : null}
          {children}
        </div>
      )}
    </div>
  );
}
