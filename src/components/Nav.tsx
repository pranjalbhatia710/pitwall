import Link from "next/link";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/transactions", label: "Spending" },
  { href: "/subscriptions", label: "Subscriptions" },
  { href: "/trips", label: "Trips" },
  { href: "/accounts", label: "Banks" },
];

export function Nav() {
  return (
    <header className="mx-auto flex max-w-4xl items-center gap-1 overflow-x-auto px-4 pt-5">
      <Link href="/" className="display mr-4 flex items-center gap-2 text-xl font-semibold">
        <Logo />
        pitwall
      </Link>
      {LINKS.slice(1).map((l) => (
        <Link key={l.href} href={l.href} className="whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold text-ink-2 hover:bg-surface hover:text-ink">
          {l.label}
        </Link>
      ))}
    </header>
  );
}

/** A little bar-chart face: three bars, two eyes. */
function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden>
      <rect x="1" y="1" width="26" height="26" rx="8" fill="var(--sun)" stroke="var(--ink)" strokeWidth="2" />
      <rect x="6" y="14" width="4" height="8" rx="1.5" fill="var(--ink)" />
      <rect x="12" y="10" width="4" height="12" rx="1.5" fill="var(--ink)" />
      <rect x="18" y="6" width="4" height="16" rx="1.5" fill="var(--bar)" stroke="var(--ink)" strokeWidth="1.5" />
    </svg>
  );
}
