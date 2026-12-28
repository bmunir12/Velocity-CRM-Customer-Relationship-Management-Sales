'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, apiList, buildQuery, errorMessage, type ListMeta, type RequestOptions } from '@/lib/client/api';

export interface UseApiResult<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
  setData: React.Dispatch<React.SetStateAction<T | null>>;
}

/** GET a JSON endpoint; re-fetches whenever `path` or `query` changes. */
export function useApi<T>(path: string | null, query?: Record<string, string | number | boolean | null | undefined>, opts: { enabled?: boolean } = {}): UseApiResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(path) && opts.enabled !== false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const queryKey = buildQuery(query);
  const enabled = opts.enabled !== false;

  useEffect(() => {
    if (!path || !enabled) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    api<T>(`${path}${queryKey}`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(errorMessage(err));
        setLoading(false);
      });
    return () => controller.abort();
  }, [path, queryKey, enabled, tick]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading, error, refresh, setData };
}

export interface UseListResult<T> {
  rows: T[];
  meta: ListMeta;
  loading: boolean;
  error: string | null;
  refresh: () => void;
  setRows: React.Dispatch<React.SetStateAction<T[]>>;
}

/** GET a paginated list endpoint (`{ data: [], meta }`). */
export function useList<T>(path: string | null, query?: Record<string, string | number | boolean | null | undefined>, opts: { enabled?: boolean } = {}): UseListResult<T> {
  const [rows, setRows] = useState<T[]>([]);
  const [meta, setMeta] = useState<ListMeta>({});
  const [loading, setLoading] = useState<boolean>(Boolean(path) && opts.enabled !== false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const queryKey = buildQuery(query);
  const enabled = opts.enabled !== false;

  useEffect(() => {
    if (!path || !enabled) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    apiList<T>(`${path}${queryKey}`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setRows(res.data);
          setMeta(res.meta);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(errorMessage(err));
        setLoading(false);
      });
    return () => controller.abort();
  }, [path, queryKey, enabled, tick]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { rows, meta, loading, error, refresh, setRows };
}

export function useDebounced<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

/** Form state helper for simple create/edit forms. */
export function useFormState<T extends Record<string, any>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[String(key)]) return prev;
      const next = { ...prev };
      delete next[String(key)];
      return next;
    });
  }, []);

  const reset = useCallback((next?: T) => {
    setValues(next ?? initial);
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { values, setValues, set, errors, setErrors, saving, setSaving, reset };
}

/** Track a boolean open state with optional data payload (for modals/drawers). */
export function useDialog<T = undefined>() {
  const [open, setOpen] = useState(false);
  const [payload, setPayload] = useState<T | undefined>(undefined);
  const show = useCallback((p?: T) => {
    setPayload(p);
    setOpen(true);
  }, []);
  const hide = useCallback(() => {
    setOpen(false);
  }, []);
  return useMemo(() => ({ open, payload, show, hide, setOpen }), [open, payload, show, hide]);
}

export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

export function useClickOutside<T extends HTMLElement>(onOutside: () => void) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const handler = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside();
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [onOutside]);
  return ref;
}

export type { RequestOptions };
