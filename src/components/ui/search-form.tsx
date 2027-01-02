"use client";

import { Search, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
  type SyntheticEvent,
} from "react";

import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { cn } from "@/lib/utils";

export interface SearchDraftState {
  syncedDefault: string;
  value: string;
  pendingEchoes: string[];
  externalSyncCount: number;
}

export function createSearchDraftState(defaultValue: string): SearchDraftState {
  return {
    syncedDefault: defaultValue,
    value: defaultValue,
    pendingEchoes: [],
    externalSyncCount: 0,
  };
}

export function recordSearchEmission(state: SearchDraftState, query: string): SearchDraftState {
  const lastExpected = state.pendingEchoes[state.pendingEchoes.length - 1] ?? state.syncedDefault;
  if (query === lastExpected) return state;
  return {
    ...state,
    pendingEchoes: [...state.pendingEchoes, query].slice(-10),
  };
}

export function reconcileSearchDraft(state: SearchDraftState, nextDefault: string): SearchDraftState {
  if (state.syncedDefault === nextDefault) return state;
  const echoIndex = state.pendingEchoes.indexOf(nextDefault);
  if (echoIndex !== -1) {
    return {
      ...state,
      syncedDefault: nextDefault,
      pendingEchoes: state.pendingEchoes.slice(echoIndex + 1),
    };
  }
  return {
    syncedDefault: nextDefault,
    value: nextDefault,
    pendingEchoes: [],
    externalSyncCount: state.externalSyncCount + 1,
  };
}

interface SearchFormIdentityProps {
  inputId?: string;
}

interface SearchFormInputProps {
  defaultValue?: string;
  placeholder?: string;
  hiddenParams?: Record<string, string>;
}

interface SearchFormLayoutProps {
  size?: "md" | "lg";
  className?: string;
  locale?: Locale;
}

interface SearchFormQueryProps {
  onSubmitQuery?: (query: string) => void;
  debounceMs?: number;
  onDebouncedQuery?: (query: string) => void;
}

export interface SearchFormProps
  extends SearchFormIdentityProps,
    SearchFormInputProps,
    SearchFormLayoutProps,
    SearchFormQueryProps {
  action: string;
}

export function SearchForm({
  action,
  inputId,
  defaultValue = "",
  placeholder,
  size = "md",
  className,
  hiddenParams,
  onSubmitQuery,
  debounceMs,
  onDebouncedQuery,
  locale: explicitLocale,
}: SearchFormProps) {
  const generatedId = useId();
  const id = inputId ?? generatedId;
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommonMessages(locale).searchForm;

  const [draft, setDraft] = useState<SearchDraftState>(() => createSearchDraftState(defaultValue));
  const reconciled = reconcileSearchDraft(draft, defaultValue);
  if (reconciled !== draft) {
    setDraft(reconciled);
  }
  const value = reconciled.value;

  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isComposingRef = useRef(false);
  const lastCommittedRef = useRef(defaultValue.trim());
  const lastHandledExternalSyncRef = useRef(0);
  const onDebouncedQueryRef = useRef(onDebouncedQuery);

  const debounceEnabled = Boolean(onDebouncedQuery && debounceMs && debounceMs > 0);

  const cancelPendingDebounce = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    onDebouncedQueryRef.current = onDebouncedQuery;
  }, [onDebouncedQuery]);

  useEffect(() => cancelPendingDebounce, [cancelPendingDebounce]);

  useEffect(() => {
    if (reconciled.externalSyncCount === lastHandledExternalSyncRef.current) return;
    lastHandledExternalSyncRef.current = reconciled.externalSyncCount;
    cancelPendingDebounce();
    lastCommittedRef.current = reconciled.syncedDefault.trim();
  }, [reconciled.externalSyncCount, reconciled.syncedDefault, cancelPendingDebounce]);

  function scheduleDebouncedQuery(rawValue: string) {
    cancelPendingDebounce();
    if (!debounceEnabled) return;
    const delay = debounceMs ?? 0;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (isComposingRef.current) return;
      const nextQuery = rawValue.trim();
      if (nextQuery === lastCommittedRef.current) return;
      lastCommittedRef.current = nextQuery;
      setDraft((prev) => recordSearchEmission(prev, nextQuery));
      onDebouncedQueryRef.current?.(nextQuery);
    }, delay);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value;
    setDraft((prev) => ({ ...prev, value: nextValue }));
    if (!isComposingRef.current) {
      scheduleDebouncedQuery(nextValue);
    }
  }

  function handleCompositionStart() {
    isComposingRef.current = true;
    cancelPendingDebounce();
  }

  function handleCompositionEnd(event: CompositionEvent<HTMLInputElement>) {
    isComposingRef.current = false;
    const nextValue = event.currentTarget.value;
    setDraft((prev) => ({ ...prev, value: nextValue }));
    scheduleDebouncedQuery(nextValue);
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    cancelPendingDebounce();
    if (!onSubmitQuery) return;
    event.preventDefault();
    const nextQuery = value.trim();
    lastCommittedRef.current = nextQuery;
    setDraft((prev) => recordSearchEmission(prev, nextQuery));
    onSubmitQuery(nextQuery);
  }

  function handleClear() {
    cancelPendingDebounce();
    const hadCommitted = lastCommittedRef.current !== "" || defaultValue.trim() !== "";
    lastCommittedRef.current = "";
    if (onSubmitQuery) {
      setDraft((prev) => ({ ...(hadCommitted ? recordSearchEmission(prev, "") : prev), value: "" }));
      if (hadCommitted) {
        onSubmitQuery("");
      }
      inputRef.current?.focus();
      return;
    }
    setDraft((prev) => ({ ...prev, value: "" }));
    if (inputRef.current) {
      inputRef.current.value = "";
    }
    if (defaultValue.trim() !== "") {
      const form = formRef.current;
      if (form) {
        if (typeof form.requestSubmit === "function") {
          form.requestSubmit();
        } else {
          form.submit();
        }
        return;
      }
    }
    inputRef.current?.focus();
  }

  const large = size === "lg";
  const isDirectorySearch = action.includes("/directory");
  const webMcpToolName = isDirectorySearch ? "filter_directory_form" : "search_site_form";
  const webMcpToolDescription = isDirectorySearch
    ? "Filter verified local AI tools in the EvoLocal Lab directory by keyword."
    : "Search verified local AI tools, blog articles, and curated open-source updates across EvoLocal Lab.";

  return (
    <form
      ref={formRef}
      action={action}
      role="search"
      toolname={webMcpToolName}
      tooldescription={webMcpToolDescription}
      onSubmit={handleSubmit}
      className={cn("flex items-stretch", className)}
    >
      {hiddenParams &&
        Object.entries(hiddenParams).map(([name, paramValue]) => (
          <input key={name} type="hidden" name={name} value={paramValue} />
        ))}
      <label htmlFor={id} className="sr-only">
        {t.label}
      </label>
      <div className="relative min-w-0 flex-1">
        <Search
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3",
            large ? "left-4" : "left-3",
          )}
          strokeWidth={1.5}
        />
        <input
          ref={inputRef}
          id={id}
          name="q"
          type="search"
          toolparamdescription="Keywords or tool/model name to search for on EvoLocal Lab."
          value={value}
          onChange={handleChange}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          placeholder={placeholder ?? t.defaultPlaceholder}
          autoComplete="off"
          className={cn(
            "w-full rounded-none border border-ink bg-transparent text-ink",
            large
              ? "h-12 pl-11 text-[15px] leading-12"
              : "h-9 pl-9 text-sm leading-9",
            value.length > 0
              ? large
                ? "pr-11"
                : "pr-9"
              : large
                ? "pr-inset-control-x"
                : "pr-inset-control-compact-x",
            "placeholder:text-ink-3 focus:outline-none focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-seal",
            "[&::-webkit-search-cancel-button]:appearance-none",
          )}
        />
        {value.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            aria-label={t.clear}
            title={t.clear}
            className={cn(
              "absolute top-1/2 z-20 inline-flex -translate-y-1/2 cursor-pointer items-center justify-center rounded-none text-ink-3 transition-colors duration-100 hover:bg-seal-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ink",
              large ? "right-2 h-8 w-8" : "right-1 h-7 w-7",
            )}
          >
            <X className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          </button>
        )}
      </div>
      <button
        type="submit"
        className={cn(
          "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-none border border-l-0 border-ink font-mono text-[13px] leading-none tracking-[0.06em] whitespace-nowrap transition-colors duration-100 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
          large
            ? "h-12 bg-ink px-6 text-paper hover:border-seal hover:bg-seal"
            : "h-9 bg-transparent px-inset-control-compact-x text-ink hover:bg-ink hover:text-paper",
        )}
      >
        {t.submit}
      </button>
    </form>
  );
}
