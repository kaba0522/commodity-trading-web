import { useCallback, useMemo, useState } from "react";

export type SortDirection = "asc" | "desc";

export function useSortableRows<T, K extends string>(
  rows: readonly T[],
  initialKey: K,
  getValue: (row: T, key: K) => string | number | null | undefined,
) {
  const [sortKey, setSortKey] = useState<K>(initialKey);
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");

  const sortedRows = useMemo(() => {
    const direction = sortDirection === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const aValue = getValue(a, sortKey);
      const bValue = getValue(b, sortKey);
      if (typeof aValue === "number" && typeof bValue === "number") {
        return (aValue - bValue) * direction;
      }
      return String(aValue ?? "").localeCompare(String(bValue ?? ""), undefined, {
        numeric: true,
        sensitivity: "base",
      }) * direction;
    });
  }, [getValue, rows, sortDirection, sortKey]);

  const toggleSort = useCallback((key: K) => {
    if (key === sortKey) {
      setSortDirection((current) => current === "asc" ? "desc" : "asc");
      return;
    }
    setSortKey(key);
    setSortDirection("asc");
  }, [sortKey]);

  return { sortedRows, sortKey, sortDirection, toggleSort };
}

export function SortableHeaderButton<K extends string>({
  label,
  sortKey,
  activeSortKey,
  direction,
  onSort,
}: {
  label: string;
  sortKey: K;
  activeSortKey: K;
  direction: SortDirection;
  onSort: (key: K) => void;
}) {
  const active = sortKey === activeSortKey;
  const currentDirection = direction === "asc" ? "ascending" : "descending";

  return (
    <button
      type="button"
      className="sortable-header-button"
      onClick={() => onSort(sortKey)}
      aria-label={`Sort by ${label.toLowerCase()}${active ? `, currently ${currentDirection}` : ""}`}
    >
      {label}
      {active ? (direction === "asc" ? " ↑" : " ↓") : " ↕"}
    </button>
  );
}
