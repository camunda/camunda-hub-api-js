import type { AuthHeadersContext } from "./auth";

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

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
    getAuthHeaders: (
      ctx?: AuthHeadersContext,
    ) => Promise<Record<string, string>>;
  },
): FetchLike {
  const doFetch: FetchLike = (input, init) =>
    baseFetch ? baseFetch(input, init) : fetch(input, init);
  return async (input, init) => {
    if (
      !deps.hasHeadersHooks() ||
      !(input instanceof Request) ||
      init !== undefined
    ) {
      return doFetch(input, init);
    }
    // Keep an unconsumed copy so the body can be sent again.
    const replay = input.clone();
    const response = await doFetch(input);
    if (response.status !== 401) return response;
    let hdrs: Awaited<ReturnType<typeof deps.getAuthHeaders>>;
    try {
      hdrs = await deps.getAuthHeaders({ reason: "unauthorized" });
    } catch (err) {
      releaseBody(response);
      throw err;
    }
    const auth = hdrs?.Authorization;
    if (!auth) return response;
    // Release the first response before retrying (never awaited: a cloned body's
    // cancellation can wait on an unread sibling branch indefinitely).
    releaseBody(response);
    const h = new Headers(replay.headers);
    h.set("Authorization", auth);
    return doFetch(new Request(replay, { headers: h }));
  };
}

/** Best-effort, non-blocking cancellation of a response body. */
function releaseBody(response: Response): void {
  try {
    response.body?.cancel().catch(() => {
      /* ignore */
    });
  } catch {
    /* ignore: body locked or already consumed */
  }
}
