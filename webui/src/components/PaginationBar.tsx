import { ChevronLeft, ChevronRight, Info } from "lucide-react";
import { Button } from "./ui/primitives";

interface Props {
  total: number;
  count: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  truncated: boolean;
  onOffsetChange: (nextOffset: number) => void;
  noun?: string;
}

export function PaginationBar({ total, count, limit, offset, hasMore, truncated, onOffsetChange, noun = "records" }: Props) {
  const start = total === 0 ? 0 : offset + 1;
  const end = offset + count;
  const remaining = Math.max(0, total - end);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-800 bg-graphite-900 px-3 py-2 text-xs text-slate-300" role="status">
      <div className="flex items-center gap-2">
        <Info size={14} className={truncated ? "text-amber-300" : "text-slate-400"} />
        {total === 0 ? (
          <span>0 {noun} available.</span>
        ) : truncated ? (
          <span>
            Showing <strong>{start}–{end}</strong> of <strong>{total}</strong> {noun}
            {remaining > 0 ? ` (${remaining} additional ${noun} not shown on this page — bounded to ${limit} per page)` : ` (page size ${limit})`}.
          </span>
        ) : (
          <span>Showing all <strong>{count}</strong> of <strong>{total}</strong> {noun} (complete).</span>
        )}
      </div>
      {(offset > 0 || hasMore) && (
        <div className="flex items-center gap-2">
          <Button variant="outline" className="px-2 py-1 text-xs" disabled={offset <= 0} onClick={() => onOffsetChange(Math.max(0, offset - limit))}>
            <ChevronLeft size={14} /> Previous
          </Button>
          <Button variant="outline" className="px-2 py-1 text-xs" disabled={!hasMore} onClick={() => onOffsetChange(offset + limit)}>
            Next <ChevronRight size={14} />
          </Button>
        </div>
      )}
    </div>
  );
}
