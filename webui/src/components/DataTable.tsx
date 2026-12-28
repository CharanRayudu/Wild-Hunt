import { flexRender, getCoreRowModel, getFilteredRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { useState } from "react";
import { Input } from "./ui/primitives";

interface Props<T> { data: T[]; columns: ColumnDef<T, any>[]; searchPlaceholder?: string; onRowClick?: (row: T) => void; ariaLabel: string }

export function DataTable<T>({ data, columns, searchPlaceholder = "Search records", onRowClick, ariaLabel }: Props<T>) {
  const [globalFilter, setGlobalFilter] = useState("");
  const table = useReactTable({ data, columns, state: { globalFilter }, onGlobalFilterChange: setGlobalFilter, getCoreRowModel: getCoreRowModel(), getFilteredRowModel: getFilteredRowModel() });
  return (
    <div>
      <div className="mb-3 max-w-sm"><Input aria-label={searchPlaceholder} placeholder={searchPlaceholder} value={globalFilter} onChange={(e) => setGlobalFilter(e.target.value)} /></div>
      <div className="overflow-x-auto rounded-lg border border-slate-700/60">
        <table className="w-full text-left text-sm" aria-label={ariaLabel}>
          <thead className="bg-graphite-850 text-slate-400">
            {table.getHeaderGroups().map((hg) => <tr key={hg.id}>{hg.headers.map((h) => <th key={h.id} className="px-3 py-2 font-medium">{flexRender(h.column.columnDef.header, h.getContext())}</th>)}</tr>)}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} tabIndex={onRowClick ? 0 : undefined} onClick={() => onRowClick?.(row.original)}
                onKeyDown={(e) => { if (e.key === "Enter") onRowClick?.(row.original); }}
                className="border-t border-slate-800 hover:bg-slate-800/40 focus:bg-slate-800/60 cursor-pointer">
                {row.getVisibleCells().map((c) => <td key={c.id} className="px-3 py-2">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
