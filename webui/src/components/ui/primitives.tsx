import { type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";
import { clsx } from "clsx";

// shadcn/ui-style primitives (locally implemented, Tailwind-based).
export function Button({ className, variant = "default", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "outline" | "ghost" | "danger" }) {
  return <button className={clsx("inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition disabled:opacity-50",
    variant === "default" && "bg-accent-600 text-white hover:bg-accent-500",
    variant === "outline" && "border border-slate-600 text-slate-200 hover:bg-slate-800",
    variant === "ghost" && "text-slate-300 hover:bg-slate-800",
    variant === "danger" && "bg-red-700 text-white hover:bg-red-600", className)} {...p} />;
}
export function Card({ className, ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div className={clsx("rounded-lg border border-slate-700/60 bg-graphite-900 p-4", className)} {...p} />;
}
export function Badge({ tone = "slate", children }: { tone?: "slate" | "teal" | "amber" | "red" | "green"; children: ReactNode }) {
  const map = { slate: "bg-slate-700/50 text-slate-200", teal: "bg-teal-900/60 text-teal-200", amber: "bg-amber-900/60 text-amber-200", red: "bg-red-900/60 text-red-200", green: "bg-emerald-900/60 text-emerald-200" };
  return <span className={clsx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", map[tone])}>{children}</span>;
}
export function Input(p: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={clsx("w-full rounded-md border border-slate-600 bg-graphite-850 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-accent-500", p.className)} />;
}
export function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-xs text-slate-300">{children}</span>;
}
