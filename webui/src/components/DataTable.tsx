import { flexRender, getCoreRowModel, getFilteredRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { useState } from "react";
import { Input } from "./ui/primitives";

interface Props<T> {
  data: T[];
  columns: ColumnDef<T, any>[];
  searchPlaceholder?: string;
  filterHint?: string;
  onRowClick?: (row: T) => void;
  selectedKey?: (row: T) => boolean;
  ariaLabel: string;
}

export function DataTable<T>({
  data,
  columns,
  searchPlaceholder = "Search records",
  filterHint = "Search filters the records currently loaded in this table, not a server-side global search.",
  onRowClick,
  selectedKey,
  ariaLabel,
}: Props<T>) {
  const [globalFilter, setGlobalFilter] = useState("");
  const table = useReactTable({
    data,
    columns,
    state: { globalFilter },
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });
  const rows = table.getRowModel().rows;
  return (
    <div>
      <div className="mb-3 max-w-sm">
        <Input
          aria-label={searchPlaceholder}
          placeholder={searchPlaceholder}
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
        />
        <p className="mt-1 text-xs text-slate-400">{filterHint}</p>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-700/70">
        <table className="w-full text-left text-sm" aria-label={ariaLabel}>
          <thead className="bg-graphite-850 text-slate-300">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => (
                  <th key={h.id} className="whitespace-nowrap px-3 py-2.5 font-medium">
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-6 text-center text-sm text-slate-400">
                  No matching records on this page.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const isSelected = selectedKey?.(row.original) ?? false;
                return (
                  <tr
                    key={row.id}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={() => onRowClick?.(row.original)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        if (onRowClick) {
                          e.preventDefault();
                          onRowClick(row.original);
                        }
                      }
                    }}
                    className={`border-t border-slate-800 transition ${
                      isSelected ? "bg-teal-950/50" : "hover:bg-slate-800/50 focus:bg-slate-800/70"
                    } ${onRowClick ? "cursor-pointer" : ""}`}
                  >
                    {row.getVisibleCells().map((c) => (
                      <td key={c.id} className="px-3 py-2.5 align-top">
                        {flexRender(c.column.columnDef.cell, c.getContext())}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
