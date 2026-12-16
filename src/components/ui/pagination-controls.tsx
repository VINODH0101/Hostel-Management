"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

export type ServerPaginationMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
};

export function usePagination<T>(
  items: readonly T[],
  defaultPageSize = 10
) {
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(defaultPageSize);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const pagedItems = items.slice(startIndex, startIndex + pageSize);

  const handlePageSizeChange = React.useCallback((nextSize: number) => {
    setPageSize(nextSize);
    setPage(1);
  }, []);

  return {
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
    pagedItems,
    setPage,
    setPageSize: handlePageSizeChange,
  };
}

function getVisiblePageNumbers(
  current: number,
  total: number
): Array<number | "ellipsis"> {
  if (total <= 5) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages = new Set<number>([1, total, current]);
  if (current > 1) pages.add(current - 1);
  if (current < total) pages.add(current + 1);

  const sorted = Array.from(pages).sort((a, b) => a - b);
  const result: Array<number | "ellipsis"> = [];
  for (let i = 0; i < sorted.length; i++) {
    const val = sorted[i]!;
    const prev = sorted[i - 1];
    if (prev !== undefined && val - prev > 1) {
      result.push("ellipsis");
    }
    result.push(val);
  }
  return result;
}

export function PaginationControls({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [5, 10, 25, 50],
  itemLabel = "records",
  serverPagination,
  onServerPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  serverPagination?: ServerPaginationMeta | null;
  onServerPageChange?: (serverPage: number) => void;
}) {
  if (totalItems === 0) return null;

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);
  const pageNumbers = getVisiblePageNumbers(page, totalPages);

  return (
    <nav
      aria-label={`Pagination for ${itemLabel}`}
      className="flex flex-wrap items-center justify-between gap-3 pt-3 mt-1 border-t border-border/70 text-xs text-muted-foreground"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="tabular-nums">
          Showing <strong className="text-foreground">{start}</strong>&ndash;
          <strong className="text-foreground">{end}</strong> of{" "}
          <strong className="text-foreground">{totalItems}</strong> {itemLabel}
        </span>

        {serverPagination && serverPagination.total > totalItems && onServerPageChange && (
          <span className="inline-flex items-center gap-1.5 rounded-lg border bg-muted/40 px-2 py-0.5 text-[11px]">
            <span>
              Batch {serverPagination.page}/{serverPagination.totalPages} ({serverPagination.total} total)
            </span>
            {serverPagination.page > 1 && (
              <button
                type="button"
                onClick={() => onServerPageChange(serverPagination.page - 1)}
                className="font-medium text-primary hover:underline cursor-pointer"
              >
                Prev batch
              </button>
            )}
            {serverPagination.hasMore && (
              <button
                type="button"
                onClick={() => onServerPageChange(serverPagination.page + 1)}
                className="font-medium text-primary hover:underline cursor-pointer"
              >
                Next batch
              </button>
            )}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5">
            <span>Rows</span>
            <Select
              aria-label={`Rows per page for ${itemLabel}`}
              value={String(pageSize)}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="h-8 w-[76px] text-xs"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </Select>
          </div>
        )}

        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 px-2 text-xs"
            disabled={page <= 1}
            aria-label={`Previous page of ${itemLabel}`}
            onClick={() => onPageChange(Math.max(1, page - 1))}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Prev</span>
          </Button>

          {pageNumbers.map((item, idx) =>
            item === "ellipsis" ? (
              <span key={`e-${idx}`} className="px-1 text-muted-foreground">
                &hellip;
              </span>
            ) : (
              <Button
                key={item}
                type="button"
                size="sm"
                variant={item === page ? "default" : "outline"}
                className="h-8 min-w-8 px-2 text-xs tabular-nums"
                aria-current={item === page ? "page" : undefined}
                onClick={() => onPageChange(item)}
              >
                {item}
              </Button>
            )
          )}

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 px-2 text-xs"
            disabled={page >= totalPages}
            aria-label={`Next page of ${itemLabel}`}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </nav>
  );
}
