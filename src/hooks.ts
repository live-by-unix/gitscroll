import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Repo } from './types';

interface FeedState {
  items: Repo[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  reload: () => void;
  loadMore: () => void;
  sentinelRef: (el: HTMLDivElement | null) => void;
}

/** Paginated feed hook. `pathFor(cursor)` builds the API path; `depKey` retriggers loading when it changes. */
export function useFeed(pathFor: (cursor: string | null) => string, depKey = ''): FeedState {
  const [items, setItems] = useState<Repo[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [sentinelEl, setSentinelEl] = useState<HTMLDivElement | null>(null);
  const cursorRef = useRef<string | null>(null);
  const pathForRef = useRef(pathFor);
  pathForRef.current = pathFor;

  const fetchPage = useCallback(async (cursor: string | null, append: boolean) => {
    const data = await api<{ items: Repo[]; next_cursor: string | null; has_more: boolean }>(
      pathForRef.current(cursor),
    );
    cursorRef.current = data.next_cursor;
    setHasMore(data.has_more);
    setItems((prev) => {
      if (!append) return data.items;
      const seen = new Set(prev.map((r) => r.repo_key));
      return [...prev, ...data.items.filter((r) => !seen.has(r.repo_key))];
    });
  }, []);

  const reload = useCallback(() => {
    cursorRef.current = null;
    setLoading(true);
    setError(null);
    fetchPage(null, false)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false));
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    fetchPage(cursorRef.current, true)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load more'))
      .finally(() => setLoadingMore(false));
  }, [fetchPage, hasMore, loadingMore]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reload, [depKey]);

  // IntersectionObserver infinite scroll
  useEffect(() => {
    if (!sentinelEl) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMore();
      },
      { rootMargin: '600px' },
    );
    io.observe(sentinelEl);
    return () => io.disconnect();
  }, [loadMore, sentinelEl]);

  return {
    items, loading, loadingMore, error, hasMore, reload, loadMore,
    sentinelRef: useCallback((el: HTMLDivElement | null) => setSentinelEl(el), []),
  };
}
