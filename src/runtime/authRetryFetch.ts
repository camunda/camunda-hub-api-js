import type { AuthHeadersContext } from './auth';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * Wraps the transport fetch so that a `401 Unauthorized` on a request whose headers came
 * from an `onAuthHeaders` hook is retried exactly once. Before the retry the hooks run again
 * with `{ reason: 'unauthorized' }`, so a host can force a token refresh (for example when
 * the server revoked a token that has not expired yet). A second `401` is returned as is.
 *
 * Requests are only retried when at least one headers hook is registered.
 */
export function withAuthRetry(
  baseFetch: FetchLike | undefined,
  deps: {
    hasHeadersHooks: () => boolean;
    getAuthHeaders: (ctx?: AuthHeadersContext) => Promise<Record<string, string>>;
  }
): FetchLike {
  const doFetch: FetchLike = (input, init) =>
    baseFetch ? baseFetch(input, init) : fetch(input, init);
  return async (input, init) => {
    if (!deps.hasHeadersHooks() || !(input instanceof Request) || init !== undefined) {
      return doFetch(input, init);
    }
    // Keep an unconsumed copy so the body can be sent again.
    const replay = input.clone();
    const response = await doFetch(input);
    if (response.status !== 401) return response;
    const hdrs = await deps.getAuthHeaders({ reason: 'unauthorized' });
    const auth = hdrs?.Authorization;
    if (!auth) return response;
    // Release the first response before retrying.
    try {
      await response.body?.cancel();
    } catch {
      /* ignore */
    }
    const h = new Headers(replay.headers);
    h.set('Authorization', auth);
    return doFetch(new Request(replay, { headers: h }));
  };
}
