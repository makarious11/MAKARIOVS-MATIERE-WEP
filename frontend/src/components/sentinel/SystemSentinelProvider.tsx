'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';

export type UxSignalDetail =
  | { type: 'slow_response'; route: string; elapsedMs?: number }
  | { type: 'load_settled'; route: string }
  | { type: 'error_faced'; route: string; status?: number; hint?: string };

export function emitUxSignal(detail: UxSignalDetail): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<UxSignalDetail>('lv:ux-signal', { detail }));
  } catch {}
}

function scrubClientMessage(msg: string): string {
  return String(msg || '')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email]')
    .replace(/(?:\+?20|0)?1[0125]\d{8}\b/g, '[phone]')
    .slice(0, 320);
}

function sendSentinelBeacon(payload: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  try {
    const body = JSON.stringify(payload);
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      const queued = navigator.sendBeacon('/api/v1/sentinel/report', blob);
      if (queued) return;
    }
    void fetch('/api/v1/sentinel/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {}
}

export function SystemSentinelProvider() {
  const pathname = usePathname() || '/';
  const pathnameRef = useRef(pathname);
  const queryClient = useQueryClient();
  const recentCacheRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const shouldSend = (key: string): boolean => {
      const now = Date.now();
      const last = recentCacheRef.current.get(key) || 0;
      if (now - last < 30_000) return false;
      recentCacheRef.current.set(key, now);
      if (recentCacheRef.current.size > 40) {
        const firstKey = recentCacheRef.current.keys().next().value;
        if (firstKey) recentCacheRef.current.delete(firstKey);
      }
      return true;
    };

    const handleChunkRecovery = (message: string) => {
      if (!/chunkloaderror|loading chunk|failed to fetch dynamically imported module/i.test(message)) {
        return false;
      }
      try {
        // Clear ONLY temporary non-sensitive UI caches (preserve cart, theme, patron)
        queryClient.clear();
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
          const k = sessionStorage.key(i);
          if (k && k.startsWith('lv_temp_')) sessionStorage.removeItem(k);
        }
        const lastReload = Number(sessionStorage.getItem('lv_chunk_heal_ts') || 0);
        const canReloadOnce = Date.now() - lastReload > 120_000;
        sendSentinelBeacon({
          layer: 'frontend',
          severity: 'warning',
          errorType: 'ChunkLoadError',
          route: pathnameRef.current,
          message: scrubClientMessage(message),
          healed: true,
          healAction: {
            action: 'clear_temp_cache',
            target: pathnameRef.current,
            outcome: 'success',
            reason: canReloadOnce
              ? 'Cleared stale React Query/temp cache and triggered safe single reload.'
              : 'Cleared stale temp cache (reload throttled to prevent loop).',
          },
        });
        if (canReloadOnce) {
          sessionStorage.setItem('lv_chunk_heal_ts', String(Date.now()));
          window.location.reload();
        }
        return true;
      } catch {
        return false;
      }
    };

    const onError = (event: ErrorEvent) => {
      const msg = event.message || event.error?.message || 'Runtime window error';
      if (handleChunkRecovery(msg)) return;
      if (!shouldSend(`err:${msg}`)) return;

      sendSentinelBeacon({
        layer: 'frontend',
        severity: 'error',
        errorType: event.error?.name || 'RuntimeError',
        route: pathnameRef.current,
        message: scrubClientMessage(msg),
        stackPreview: typeof event.error?.stack === 'string' ? scrubClientMessage(event.error.stack.slice(0, 350)) : undefined,
        context: {
          source: event.filename ? scrubClientMessage(event.filename.split('/').slice(-2).join('/')) : 'window',
          line: event.lineno || 0,
        },
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';

      if (handleChunkRecovery(msg)) return;
      if (!shouldSend(`rej:${msg}`)) return;

      sendSentinelBeacon({
        layer: 'frontend',
        severity: 'error',
        errorType: reason instanceof Error ? reason.name : 'UnhandledRejection',
        route: pathnameRef.current,
        message: scrubClientMessage(msg),
        stackPreview: reason instanceof Error && reason.stack ? scrubClientMessage(reason.stack.slice(0, 350)) : undefined,
      });
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);

    // Lightweight non-blocking fetch observer + safe single-retry ONLY for idempotent GETs
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const urlStr = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      const method = (init?.method || (input instanceof Request ? input.method : 'GET') || 'GET').toUpperCase();

      const isSentinelCall = urlStr.includes('/api/v1/sentinel/');
      const isInternalApi = urlStr.startsWith('/api/') || urlStr.includes(`${window.location.origin}/api/`);

      if (!isInternalApi || isSentinelCall) {
        return nativeFetch(input, init);
      }

      const routeTag = urlStr.replace(window.location.origin, '').split('?')[0];
      const slowTimer = window.setTimeout(() => {
        emitUxSignal({ type: 'slow_response', route: routeTag, elapsedMs: 2200 });
      }, 2200);

      const attemptOnce = async () => nativeFetch(input, init);

      try {
        let res = await attemptOnce();
        window.clearTimeout(slowTimer);
        emitUxSignal({ type: 'load_settled', route: routeTag });

        // Safe Self-Healing: retry ONCE only for transient 502/503/504 on idempotent GET requests
        if (method === 'GET' && (res.status === 502 || res.status === 503 || res.status === 504)) {
          await new Promise((r) => setTimeout(r, 450));
          const retryRes = await attemptOnce();
          sendSentinelBeacon({
            layer: 'backend',
            severity: retryRes.ok ? 'warning' : 'error',
            errorType: `HTTP_${res.status}_GET_RETRY`,
            route: routeTag,
            message: `Transient ${res.status} on GET ${routeTag}; single retry ${retryRes.ok ? 'succeeded' : `returned ${retryRes.status}`}`,
            healed: retryRes.ok,
            healAction: {
              action: 'retry_once',
              target: routeTag,
              outcome: retryRes.ok ? 'success' : 'skipped',
              reason: `Idempotent GET auto-retry after HTTP ${res.status}`,
            },
          });
          res = retryRes;
        }

        if (res.status >= 500 && shouldSend(`http5:${routeTag}:${res.status}`)) {
          sendSentinelBeacon({
            layer: 'backend',
            severity: 'error',
            errorType: `HTTP_${res.status}`,
            route: routeTag,
            message: `${method} ${routeTag} responded with HTTP ${res.status}`,
          });
        }

        if (
          !res.ok &&
          !routeTag.startsWith('/api/v1/admin/') &&
          !routeTag.includes('payment-status') &&
          res.status !== 401
        ) {
          emitUxSignal({ type: 'error_faced', route: routeTag, status: res.status });
        }

        return res;
      } catch (err: any) {
        window.clearTimeout(slowTimer);
        emitUxSignal({ type: 'load_settled', route: routeTag });

        // Safe Self-Healing: retry ONCE only for idempotent GET network drops
        if (method === 'GET') {
          try {
            await new Promise((r) => setTimeout(r, 450));
            const retryRes = await attemptOnce();
            sendSentinelBeacon({
              layer: 'frontend',
              severity: 'warning',
              errorType: 'NetworkDropGetRecovered',
              route: routeTag,
              message: `Recovered GET ${routeTag} after transient network failure`,
              healed: true,
              healAction: {
                action: 'retry_once',
                target: routeTag,
                outcome: 'success',
                reason: 'Recovered idempotent GET request with 1 safe retry.',
              },
            });
            return retryRes;
          } catch {}
        }

        if (shouldSend(`net:${routeTag}`)) {
          sendSentinelBeacon({
            layer: 'frontend',
            severity: 'error',
            errorType: err?.name || 'FetchNetworkError',
            route: routeTag,
            message: scrubClientMessage(err?.message || `Network failure calling ${method} ${routeTag}`),
          });
        }

        if (!routeTag.startsWith('/api/v1/admin/')) {
          emitUxSignal({ type: 'error_faced', route: routeTag, status: 0 });
        }
        throw err;
      }
    };

    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
      window.fetch = nativeFetch;
    };
  }, [queryClient]);

  return null;
}
