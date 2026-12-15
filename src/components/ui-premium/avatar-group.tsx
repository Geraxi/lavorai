"use client";

import { useId, useState } from "react";
import { CompanyLogo, companyColor } from "@/components/design/company-logo";

export type AvatarGroupMember = {
  id: string;
  name: string;
  url?: string | null;
};

/**
 * Stacked company logos with per-member tooltip and +N overflow.
 * Pattern adapted from 21st avatar-group; uses CompanyLogo (not Base UI).
 */
export function AvatarGroup({
  members,
  max = 3,
  size = 28,
  overflowLabel,
}: {
  members: AvatarGroupMember[];
  max?: number;
  size?: number;
  /** Accessible label for the +N control, e.g. “+2 more companies”. */
  overflowLabel?: (count: number) => string;
}) {
  const unique = dedupe(members);
  const visible = unique.slice(0, max);
  const overflow = Math.max(0, unique.length - visible.length);
  const tipId = useId();
  const [active, setActive] = useState<string | null>(null);
  const activeMember = unique.find((member) => member.id === active) ?? null;

  if (unique.length === 0) return null;

  return (
    <div className="pm-avatar-group" style={{ ["--pm-ag-size" as string]: `${size}px` }}>
      <ul className="pm-avatar-group-list" aria-label="Companies">
        {visible.map((member, index) => (
          <li key={member.id} style={{ zIndex: visible.length - index }}>
            <button
              type="button"
              className="pm-avatar-group-item"
              aria-describedby={active === member.id ? tipId : undefined}
              onMouseEnter={() => setActive(member.id)}
              onMouseLeave={() => setActive((current) => (current === member.id ? null : current))}
              onFocus={() => setActive(member.id)}
              onBlur={() => setActive((current) => (current === member.id ? null : current))}
            >
              <CompanyLogo
                company={member.name}
                color={companyColor(member.name)}
                size={size}
                rounded={999}
                url={member.url}
              />
              <span className="pm-sr-only">{member.name}</span>
            </button>
          </li>
        ))}
        {overflow > 0 ? (
          <li className="pm-avatar-group-more" style={{ zIndex: 0 }} title={overflowLabel?.(overflow)}>
            <span aria-hidden>+{overflow}</span>
            <span className="pm-sr-only">{overflowLabel?.(overflow) ?? `+${overflow}`}</span>
          </li>
        ) : null}
      </ul>
      {activeMember ? (
        <div id={tipId} role="tooltip" className="pm-avatar-group-tip">
          {activeMember.name}
        </div>
      ) : null}
    </div>
  );
}

function dedupe(members: AvatarGroupMember[]): AvatarGroupMember[] {
  const seen = new Set<string>();
  const out: AvatarGroupMember[] = [];
  for (const member of members) {
    const key = member.name.trim().toLocaleLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(member);
  }
  return out;
}
