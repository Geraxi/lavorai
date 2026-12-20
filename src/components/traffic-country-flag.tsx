"use client";

export function TrafficCountryFlag({ code }: { code?: string | null }) {
  const iso = code?.trim().toUpperCase();
  if (!iso || !/^[A-Z]{2}$/.test(iso)) return null;

  return (
    <span className="traffic-country-flag" aria-hidden="true">
      {iso}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={iso}
        src={`https://flagcdn.com/${iso.toLowerCase()}.svg`}
        alt=""
        width={23}
        height={16}
        referrerPolicy="no-referrer"
        onError={(event) => { event.currentTarget.hidden = true; }}
      />
    </span>
  );
}
