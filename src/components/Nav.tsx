"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Home", short: "Home", icon: "home" },
  { href: "/transactions", label: "Spending", short: "Spending", icon: "receipt" },
  { href: "/trips", label: "Trips", short: "Trips", icon: "plane" },
  { href: "/subscriptions", label: "Subscriptions", short: "Subs", icon: "loop" },
  { href: "/accounts", label: "Money", short: "Money", icon: "wallet" },
] as const;

function isActive(path: string, href: string) {
  if (href === "/") return path === "/";
  return path === href || path.startsWith(`${href}/`) || (href === "/transactions" && path.startsWith("/budgets"));
}

export function TopNav() {
  const path = usePathname();
  if (path === "/login") return null;
  return (
    <header className="topnav mx-auto flex max-w-4xl items-center gap-1 px-4 pt-5">
      <Link href="/" aria-current={path === "/" ? "page" : undefined} className="press-soft display mr-4 flex items-center gap-2 text-xl font-semibold">
        <Logo />
        pitwall
      </Link>
      <nav className="hidden items-center gap-1 sm:flex">
        {LINKS.slice(1).map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={isActive(path, l.href) ? "page" : undefined}
            className={`press-soft whitespace-nowrap rounded-full border-2 px-3 py-1 text-sm font-semibold ${isActive(path, l.href) ? "border-ink bg-surface text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}
          >
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

/** Phone tab bar: five equal tabs above the home indicator. */
export function TabBar() {
  const path = usePathname();
  if (path === "/login") return null;
  return (
    <nav className="tabbar sm:hidden" aria-label="Main">
      {LINKS.map((l) => {
        const on = isActive(path, l.href);
        return (
          <Link key={l.href} href={l.href} aria-current={on ? "page" : undefined} className="tab">
            <span className={`tab-pill flex h-8 w-14 items-center justify-center rounded-full border-2 ${on ? "border-ink bg-sun" : "border-transparent"}`}>
              <Icon name={l.icon} />
            </span>
            <span className={on ? "font-extrabold" : ""}>{l.short}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function Icon({ name }: { name: (typeof LINKS)[number]["icon"] }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
      {name === "home" ? <path {...p} d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z" /> : null}
      {name === "receipt" ? <path {...p} d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3" /> : null}
      {name === "plane" ? <path {...p} d="M3 12l18-8-6 17-3-7zM12 14l3-3" /> : null}
      {name === "loop" ? <path {...p} d="M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4" /> : null}
      {name === "wallet" ? <path {...p} d="M3 7a2 2 0 0 1 2-2h12v4M3 7v10a2 2 0 0 0 2 2h14V9H5a2 2 0 0 1-2-2zM16 14h1" /> : null}
    </svg>
  );
}

/** A little bar-chart face: three bars, two eyes. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <rect x="1" y="1" width="26" height="26" rx="8" fill="var(--sun)" stroke="var(--ink)" strokeWidth="2" />
      <rect x="6" y="14" width="4" height="8" rx="1.5" fill="var(--ink)" />
      <rect x="12" y="10" width="4" height="12" rx="1.5" fill="var(--ink)" />
      <rect x="18" y="6" width="4" height="16" rx="1.5" fill="var(--bar)" stroke="var(--ink)" strokeWidth="1.5" />
    </svg>
  );
}
