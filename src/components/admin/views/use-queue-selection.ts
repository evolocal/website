"use client";

import { useState } from "react";

import type { AdminQueueItemRow } from "@/modules/admin/client-types";

const MAX_QUEUE_EXCLUDE_IDS = 200;

interface QueueSelectionState {
  filterKey: string;
  mode: "ids" | "all-matching";
  selectedIds: Set<number>;
  excludedIds: Set<number>;
}

function emptySelection(filterKey: string): QueueSelectionState {
  return {
    filterKey,
    mode: "ids",
    selectedIds: new Set(),
    excludedIds: new Set(),
  };
}

export function useQueueSelection(options: {
  filterKey: string;
  items: AdminQueueItemRow[];
  total: number;
}) {
  const { filterKey, items, total } = options;
  const [selectionState, setSelectionState] = useState<QueueSelectionState>(() =>
    emptySelection(filterKey),
  );

  const active =
    selectionState.filterKey === filterKey ? selectionState : emptySelection(filterKey);

  const resetSelection = () => {
    setSelectionState(emptySelection(filterKey));
  };

  const isRowSelected = (id: number) =>
    active.mode === "all-matching"
      ? !active.excludedIds.has(id)
      : active.selectedIds.has(id);

  const pageSelectedCount = items.reduce(
    (acc, item) => acc + (isRowSelected(item.id) ? 1 : 0),
    0,
  );

  const effectiveSelectedCount =
    active.mode === "all-matching"
      ? Math.max(0, total - active.excludedIds.size)
      : active.selectedIds.size;

  const toggleRow = (id: number, checked: boolean) => {
    setSelectionState((prev) => {
      const curr = prev.filterKey === filterKey ? prev : emptySelection(filterKey);
      if (curr.mode === "all-matching") {
        const nextExcluded = new Set(curr.excludedIds);
        if (checked) nextExcluded.delete(id);
        else nextExcluded.add(id);
        if (nextExcluded.size >= total) {
          return emptySelection(filterKey);
        }
        if (nextExcluded.size > MAX_QUEUE_EXCLUDE_IDS) {
          return curr;
        }
        return { ...curr, excludedIds: nextExcluded };
      }
      const nextSelected = new Set(curr.selectedIds);
      if (checked) nextSelected.add(id);
      else nextSelected.delete(id);
      return { ...curr, selectedIds: nextSelected };
    });
  };

  const togglePageAll = (checked: boolean) => {
    setSelectionState((prev) => {
      const curr = prev.filterKey === filterKey ? prev : emptySelection(filterKey);
      if (checked) {
        if (curr.mode === "all-matching") {
          const nextExcluded = new Set(curr.excludedIds);
          for (const item of items) nextExcluded.delete(item.id);
          return { ...curr, excludedIds: nextExcluded };
        }
        const nextSelected = new Set(curr.selectedIds);
        for (const item of items) nextSelected.add(item.id);
        return { ...curr, selectedIds: nextSelected };
      }
      if (curr.mode === "all-matching") {
        const nextExcluded = new Set(curr.excludedIds);
        for (const item of items) nextExcluded.add(item.id);
        if (nextExcluded.size >= total) {
          return emptySelection(filterKey);
        }
        if (nextExcluded.size > MAX_QUEUE_EXCLUDE_IDS) {
          return curr;
        }
        return { ...curr, excludedIds: nextExcluded };
      }
      const nextSelected = new Set(curr.selectedIds);
      for (const item of items) nextSelected.delete(item.id);
      return { ...curr, selectedIds: nextSelected };
    });
  };

  const selectAllMatching = () => {
    setSelectionState({
      filterKey,
      mode: "all-matching",
      selectedIds: new Set(),
      excludedIds: new Set(),
    });
  };

  const selectSpecificIds = (ids: number[]) => {
    setSelectionState({
      filterKey,
      mode: "ids",
      selectedIds: new Set(ids),
      excludedIds: new Set(),
    });
  };

  return {
    mode: active.mode,
    selectedIds: active.selectedIds,
    excludedIds: active.excludedIds,
    isRowSelected,
    pageSelectedCount,
    effectiveSelectedCount,
    toggleRow,
    togglePageAll,
    selectAllMatching,
    selectSpecificIds,
    resetSelection,
  };
}
