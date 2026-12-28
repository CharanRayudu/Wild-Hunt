import { NavLink, Outlet, useLocation, Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Activity, BookOpenCheck, ChevronLeft, ChevronRight, ClipboardList, FileBarChart2, FileSearch, History, LayoutDashboard, Lock, LogOut, Scale, Settings, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { api, getToken } from "./lib/api";
import { useAuth, useEngagement } from "./lib/auth";
import { Badge, Button } from "./components/ui/primitives";
import { clsx } from "clsx";

const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard },
  { to: "/engagements", label: "Engagements", icon: ClipboardList },
  { to: "/scope", label: "Scope Ledger", icon: BookOpenCheck },
  { to: "/findings", label: "Findings", icon: ShieldCheck },
  { to: "/evidence", label: "Evidence", icon: FileSearch },
  { to: "/review", label: "Review Workbench", icon: Scale },
  { to: "/knowledge", label: "Knowledge", icon: BookOpenCheck },
  { to: "/reports", label: "Reports", icon: FileBarChart2 },
  { to: "/audit", label: "Audit History", icon: History },
  { to: "/settings", label: "Settings", icon: Settings },
];

export default function Shell() {
  const { session, logout } = useAuth();
  const { engagementId } = useEngagement();
  const [collapsed, setCollapsed] = useState(false);
  const loc = useLocation();
  const health = useQuery({ queryKey: ["health"], queryFn: api.health, refetchInterval: 15000, retry: false });
  if (!getToken()) return <Navigate to="/login" replace />;
  const crumb = NAV.find((n) => n.to === loc.pathname)?.label ?? "Workspace";
  return (
    <div className="flex min-h-screen">
      <aside aria-label="Primary" className={clsx("flex flex-col border-r border-slate-800 bg-graphite-900 transition-all", collapsed ? "w-16" : "w-16 lg:w-60")}>
        <div className="flex items-center gap-2 p-4">
          <ShieldCheck className="text-accent-500" />
          {!collapsed && <div className="hidden lg:block"><p className="font-semibold leading-tight">HORSE</p><p className="text-xs text-slate-400">Assurance Workspace</p></div>}
        </div>
        <nav className="flex-1 space-y-1 px-2">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => clsx("flex items-center gap-3 rounded-md px-3 py-2 text-sm", isActive ? "bg-graphite-800 text-white" : "text-slate-300 hover:bg-slate-800/60")}>
              <Icon size={17} />{!collapsed && <span className="hidden lg:inline">{label}</span>}
            </NavLink>
          ))}
        </nav>
        <button className="m-2 hidden items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-400 hover:bg-slate-800 lg:flex" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronRight size={16} /> : <><ChevronLeft size={16} /> Collapse</>}
        </button>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-slate-800 bg-graphite-900/70 px-5 py-3">
          <div className="min-w-0">
            <p className="text-xs text-slate-400">Workspace / {crumb}</p>
            <p className="truncate font-mono text-xs text-slate-300">{engagementId ? `Engagement ${engagementId}` : "No engagement selected"}</p>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span className="flex items-center gap-2 text-sm" role="status">
              <Activity size={15} className={health.isSuccess ? "text-emerald-400" : "text-red-400"} />
              {health.isSuccess ? "Backend connected" : health.isLoading ? "Connecting" : "Backend offline"}
            </span>
            {session ? <Badge tone="teal">{session.actor} - {session.role}</Badge> : <Badge tone="amber">Validating session</Badge>}
            <Button variant="ghost" onClick={logout}><LogOut size={15} /> Sign out</Button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-5">
          <div className="mb-1 flex items-center gap-2 text-xs text-slate-500"><Lock size={12} /> Server-enforced authorization applies to every record below.</div>
          <Outlet />
        </main>
        <footer className="px-5 py-3 text-xs text-slate-500"><SlidersHorizontal size={12} className="mr-1 inline" />Controlled pilot - experimental capabilities are labeled and are not the deployed default.</footer>
      </div>
    </div>
  );
}
