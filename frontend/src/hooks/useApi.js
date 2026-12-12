import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, errorMessage } from '../services/api';

/**
 * Fetches a GET endpoint with loading / error / retry state.
 * `deps` re-trigger the request; `poll` (ms) refreshes in the background.
 */
export function useApi(url, { params, deps = [], poll, enabled = true } = {}) {
  const [data, setData] = useState(null);
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(Boolean(enabled && url));
  const paramsKey = JSON.stringify(params ?? {});
  const alive = useRef(true);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!url || !enabled) return;
      if (!silent) setLoading(true);
      try {
        const res = await api.get(url, { params: JSON.parse(paramsKey) });
        if (!alive.current) return;
        setData(res.data.data);
        setMeta(res.data.meta ?? null);
        setError(null);
      } catch (err) {
        if (alive.current) setError(errorMessage(err));
      } finally {
        if (alive.current && !silent) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url, paramsKey, enabled, ...deps]
  );

  useEffect(() => {
    alive.current = true;
    load();
    if (!poll) return () => {
      alive.current = false;
    };
    const t = setInterval(() => load({ silent: true }), poll);
    return () => {
      alive.current = false;
      clearInterval(t);
    };
  }, [load, poll]);

  return { data, meta, error, loading, reload: load, setData };
}

/** Wraps a mutation with pending state and toast feedback. Returns [run, pending]. */
export function useAction(fn, { success, onSuccess, onError, silentError = false } = {}) {
  const [pending, setPending] = useState(false);
  const run = useCallback(
    async (...args) => {
      setPending(true);
      try {
        const out = await fn(...args);
        if (success) toast.success(typeof success === 'function' ? success(out) : success);
        onSuccess?.(out);
        return out;
      } catch (err) {
        if (!silentError) toast.error(errorMessage(err));
        onError?.(err);
        return undefined;
      } finally {
        setPending(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fn, success, onSuccess, onError, silentError]
  );
  return [run, pending];
}
