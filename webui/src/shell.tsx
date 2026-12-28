import { NavLink, Outlet, useLocation, Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileBarChart2,
  FileSearch,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Scale,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { api } from "./lib/api";
import { useAuth, useEngagement } from "./lib/auth";
import { canViewAudit } from "./lib/permissions";
import { Badge, Button, Card } from "./components/ui/primitives";
import { clsx } from "clsx";

const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard, requiresAudit: false },
  { to: "/engagements", label: "Engagements", icon: ClipboardList, requiresAudit: false },
  { to: "/scope", label: "Scope Ledger", icon: BookOpenCheck, requiresAudit: false },
  { to: "/findings", label: "Findings", icon: ShieldCheck, requiresAudit: false },
  { to: "/evidence", label: "Evidence", icon: FileSearch, requiresAudit: false },
  { to: "/review", label: "Review Workbench", icon: Scale, requiresAudit: false },
  { to: "/knowledge", label: "Knowledge", icon: BookOpenCheck, requiresAudit: false },
  { to: "/reports", label: "Reports", icon: FileBarChart2, requiresAudit: false },
  { to: "/audit", label: "Audit History", icon: History, requiresAudit: true },
  { to: "/settings", label: "Settings", icon: Settings, requiresAudit: false },
];

export default function Shell() {
  const { session, hasToken, sessionLoading, sessionError, retrySession, logout } = useAuth();
  const { engagementId } = useEngagement();
  const [collapsed, setCollapsed] = useState(false);
  const loc = useLocation();
  const health = useQuery({ queryKey: ["health"], queryFn: api.health, refetchInterval: 15000, retry: false });

  if (!hasToken) return <Navigate to="/login" replace />;

  const crumb = NAV.find((n) => n.to === loc.pathname)?.label ?? "Workspace";

  return (
    <div className="flex min-h-screen bg-graphite-950 text-slate-200">
      <aside
        aria-label="Primary"
        className={clsx(
          "flex shrink-0 flex-col border-r border-slate-800 bg-graphite-900 transition-all",
          collapsed ? "w-16" : "w-16 lg:w-60"
        )}
      >
        <div className="flex items-center gap-2 p-4">
          <ShieldCheck className="shrink-0 text-accent-500" />
          {!collapsed && (
            <div className="hidden min-w-0 lg:block">
              <p className="font-semibold leading-tight text-slate-100">HORSE</p>
              <p className="text-xs text-slate-400">Assurance Workspace</p>
            </div>
          )}
        </div>
        <nav className="flex-1 space-y-1 px-2">
          {NAV.map(({ to, label, icon: Icon, requiresAudit }) => {
            const restricted = requiresAudit && !!session && !canViewAudit(session.role);
            return (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                title={restricted ? `${label} (oversight roles only)` : label}
                aria-label={restricted ? `${label} (restricted to oversight roles)` : label}
                className={({ isActive }) =>
                  clsx(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-accent-500",
                    isActive ? "bg-graphite-800 text-white" : restricted ? "text-slate-400 hover:bg-slate-800/40" : "text-slate-200 hover:bg-slate-800/60"
                  )
                }
              >
                <Icon size={17} className="shrink-0" />
                {!collapsed && (
                  <span className="hidden flex-1 items-center justify-between lg:flex">
                    <span>{label}</span>
                    {restricted && <Lock size={12} className="text-slate-400" aria-hidden="true" />}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
        <button
          className="m-2 hidden items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 lg:flex"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight size={16} /> : <><ChevronLeft size={16} /> Collapse</>}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-slate-800 bg-graphite-900/80 px-5 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-400">Workspace / {crumb}</p>
            <p className="truncate font-mono text-xs text-slate-200">
              {engagementId ? `Engagement ${engagementId}` : "No engagement selected"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-2 text-sm text-slate-200" role="status">
              <Activity size={15} className={health.isSuccess ? "text-emerald-400" : health.isLoading ? "text-amber-300" : "text-red-400"} />
              {health.isSuccess ? "Backend connected" : health.isLoading ? "Connecting…" : "Backend offline"}
            </span>
            {session ? (
              <Badge tone="teal">{session.actor} · {session.role}</Badge>
            ) : sessionLoading ? (
              <Badge tone="amber">Validating session…</Badge>
            ) : (
              <Badge tone="red">Session unverified</Badge>
            )}
            <Button variant="ghost" onClick={() => logout()}>
              <LogOut size={15} /> Sign out
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-5">
          {sessionError && (
            <Card className="mb-4 border-amber-800/70" role="alert">
              <div className="flex flex-wrap items-center gap-3">
                <AlertTriangle size={18} className="text-amber-300" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium text-amber-200">
                    {sessionError.kind === "offline" ? "Backend unreachable — session cannot be verified" : "Session verification failed"}
                  </p>
                  <p className="text-xs text-slate-300">{sessionError.message}</p>
                </div>
                <Button variant="outline" onClick={retrySession}>Retry session</Button>
              </div>
            </Card>
          )}
          <div className="mb-3 flex items-center gap-2 text-xs text-slate-400">
            <Lock size={12} /> Server-enforced authorization applies to every record below.
          </div>
          <Outlet />
        </main>

        <footer className="border-t border-slate-800/60 px-5 py-3 text-xs text-slate-400">
          <SlidersHorizontal size={12} className="mr-1 inline" />
          Controlled pilot — experimental capabilities are labeled and are not the deployed default.
        </footer>
      </div>
    </div>
  );
}
