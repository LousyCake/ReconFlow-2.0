import clsx from "clsx";
import { Boxes, FileText, Gauge, LogOut, Radar, Settings as SettingsIcon, ShieldAlert, Target } from "lucide-react";
import { NavLink, Outlet } from "react-router";
import { useAuth } from "../auth";

const NAV = [
  { to: "/", label: "Overview", icon: Gauge, end: true },
  { to: "/assets", label: "Assets", icon: Boxes },
  { to: "/findings", label: "Findings", icon: ShieldAlert },
  { to: "/scans", label: "Scans", icon: Radar },
  { to: "/scopes", label: "Scopes", icon: Target },
  { to: "/reports", label: "Reports", icon: FileText },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];

export function Logo() {
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
        <circle cx="16" cy="16" r="11" fill="none" stroke="#22d3ee" strokeWidth="2" />
        <circle cx="16" cy="16" r="5" fill="none" stroke="#3b82f6" strokeWidth="2" />
        <path d="M16 16 L24.5 7.5" stroke="#22d3ee" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="text-[15px] font-semibold tracking-tight">ReconFlow</span>
    </div>
  );
}

export function Layout() {
  const { status, signOut } = useAuth();
  return (
    <div className="flex h-full">
      <aside className="hidden w-56 shrink-0 flex-col border-r border-line bg-panel md:flex">
        <div className="px-4 py-4">
          <Logo />
          <p className="mt-1 text-[11px] text-fg-dim">Attack surface intelligence</p>
        </div>
        <nav className="flex-1 space-y-0.5 px-2" aria-label="Main">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end ?? false}
              className={({ isActive }) =>
                clsx(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
                  isActive ? "bg-raised font-medium text-fg" : "text-fg-muted hover:bg-raised/60 hover:text-fg",
                )
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-line p-3">
          <div className="mb-2 truncate text-xs text-fg-muted" title={status?.user?.username}>
            Signed in as <span className="text-fg">{status?.user?.username}</span>
          </div>
          <button onClick={() => void signOut()} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-fg-muted hover:bg-raised hover:text-fg">
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-line bg-panel px-4 py-2 md:hidden">
          <Logo />
          <button onClick={() => void signOut()} aria-label="Sign out" className="rounded p-1.5 text-fg-muted hover:bg-raised">
            <LogOut className="size-4" />
          </button>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b border-line bg-panel px-2 py-1.5 md:hidden" aria-label="Main mobile">
          {NAV.map(({ to, label, end }) => (
            <NavLink key={to} to={to} end={end ?? false} className={({ isActive }) => clsx("shrink-0 rounded px-2.5 py-1 text-xs", isActive ? "bg-raised text-fg" : "text-fg-muted")}>
              {label}
            </NavLink>
          ))}
        </nav>
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
