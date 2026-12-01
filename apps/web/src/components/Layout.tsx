import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Boxes, FileText, Gauge, LogOut, Radar, Settings as SettingsIcon, ShieldAlert, Target } from "lucide-react";
import { NavLink, Outlet } from "react-router";
import { useAuth } from "../auth";
import { api } from "../lib/api";
import { isActive } from "../lib/hooks";
import type { Scan } from "../lib/types";

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden>
        <path d="M3 12h4l2.5-6 5 12 2.5-6H21" fill="none" stroke="#35d0b0" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" />
      </svg>
      {!compact && (
        <span className="text-[14px] font-semibold tracking-[-0.01em]">
          Recon<span className="text-fg-3">Flow</span>
        </span>
      )}
    </span>
  );
}

interface NavItem {
  to: string;
  label: string;
  icon: typeof Gauge;
  end?: boolean;
  count?: number | undefined;
  live?: boolean;
}

export function Layout() {
  const { status, signOut } = useAuth();
  const facets = useQuery({
    queryKey: ["facets", "all"],
    queryFn: () => api<{ byStatus: Record<string, number> }>("/api/findings/facets"),
    refetchInterval: 30_000,
  });
  const scans = useQuery({
    queryKey: ["scans", "nav"],
    queryFn: () => api<Scan[]>("/api/scans?limit=20"),
    refetchInterval: (q) => (q.state.data?.some(isActive) ? 3000 : 30_000),
  });
  const active = scans.data?.filter(isActive).length ?? 0;

  const groups: { label: string; items: NavItem[] }[] = [
    {
      label: "Monitor",
      items: [
        { to: "/", label: "Overview", icon: Gauge, end: true },
        { to: "/assets", label: "Assets", icon: Boxes },
        { to: "/findings", label: "Findings", icon: ShieldAlert, count: facets.data?.byStatus.open },
      ],
    },
    {
      label: "Operate",
      items: [
        { to: "/scans", label: "Scans", icon: Radar, count: active || undefined, live: active > 0 },
        { to: "/scopes", label: "Scopes", icon: Target },
      ],
    },
    { label: "Deliver", items: [{ to: "/reports", label: "Reports", icon: FileText }] },
  ];

  const link = ({ to, label, icon: Icon, end, count, live }: NavItem) => (
    <NavLink
      key={to}
      to={to}
      end={end ?? false}
      className={({ isActive: on }) =>
        clsx(
          "relative flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-[13px] transition-colors",
          on ? "bg-surface-2 text-fg before:absolute before:top-1.5 before:bottom-1.5 before:-left-2 before:w-[2px] before:bg-signal" : "text-fg-2 hover:bg-surface-2/60 hover:text-fg",
        )
      }
    >
      <Icon className="size-[15px] shrink-0 opacity-80" aria-hidden />
      <span className="flex-1">{label}</span>
      {count !== undefined && (
        <span className={clsx("tnum font-mono text-[11px]", live ? "text-signal" : "text-fg-3")} aria-label={live ? `${count} active` : `${count} open`}>
          {live && <span className="mr-1 inline-block size-1.5 animate-pulse rounded-full bg-signal align-middle" aria-hidden />}
          {count}
        </span>
      )}
    </NavLink>
  );

  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-sm focus:bg-signal focus:px-3 focus:py-1.5 focus:text-signal-ink">
        Skip to content
      </a>
      <aside aria-label="Sidebar" className="hidden w-[212px] shrink-0 flex-col border-r border-line bg-nav lg:flex">
        <div className="flex h-12 items-center border-b border-line px-4">
          <Logo />
        </div>
        <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4" aria-label="Main">
          {groups.map((g) => (
            <div key={g.label}>
              <div className="mb-1 px-2.5 text-[10px] font-semibold tracking-[0.12em] text-fg-3 uppercase">{g.label}</div>
              <div className="space-y-px">{g.items.map(link)}</div>
            </div>
          ))}
        </nav>
        <nav aria-label="Account" className="space-y-px border-t border-line px-3 py-3">
          {link({ to: "/settings", label: "Settings", icon: SettingsIcon })}
          <button onClick={() => void signOut()} className="flex h-8 w-full items-center gap-2.5 rounded-sm px-2.5 text-[13px] text-fg-2 hover:bg-surface-2/60 hover:text-fg">
            <LogOut className="size-[15px] opacity-80" aria-hidden />
            <span className="flex-1 text-left">Sign out</span>
            <span className="max-w-[80px] truncate font-mono text-[11px] text-fg-3" title={status?.user?.username}>
              {status?.user?.username}
            </span>
          </button>
          <div className="flex items-center gap-1.5 px-2.5 pt-2 font-mono text-[10px] text-fg-3" title="This instance only listens on the local loopback interface">
            <span className="size-1.5 rounded-full bg-ok" aria-hidden /> {window.location.host} · local
          </div>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-line bg-nav lg:hidden">
          <div className="flex h-11 items-center justify-between px-4">
            <Logo />
            <button onClick={() => void signOut()} aria-label="Sign out" className="rounded-xs p-1.5 text-fg-2 hover:bg-surface-2">
              <LogOut className="size-4" />
            </button>
          </div>
          <nav className="flex gap-1 overflow-x-auto px-3 pb-2" aria-label="Main mobile">
            {[...groups.flatMap((g) => g.items), { to: "/settings", label: "Settings", icon: SettingsIcon }].map(({ to, label, end }) => (
              <NavLink key={to} to={to} end={end ?? false} className={({ isActive: on }) => clsx("shrink-0 rounded-xs px-2.5 py-1 text-xs", on ? "bg-surface-3 text-fg" : "text-fg-2")}>
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
        <main id="main" className="min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
