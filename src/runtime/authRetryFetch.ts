import type { AuthHeadersContext } from "./auth";
import { injectedAuthRequests } from "./installAuthInterceptor";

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
 * Requests are only retried when at least one headers hook is registered. A request that
 * carries an Authorization header the auth interceptor did not inject (explicit caller
 * credentials) is never retried, so a retry can never run under a different identity.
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
    if (
      input.headers.has("Authorization") &&
      !injectedAuthRequests.has(input)
    ) {
      return doFetch(input);
    }
    // Only small, replayable bodies are retried; streaming uploads (multipart, binary) are
    // sent as is, so a teed copy never buffers a large upload.
    if (input.body !== null && !isReplayableBody(input)) return doFetch(input);
    // Read a replayable body once; both attempts are built from the same bytes, with no
    // unread stream branch left behind on any exit.
    const bytes = input.body !== null ? await input.arrayBuffer() : undefined;
    const replay = (headers?: Headers) =>
      new Request(input, { body: bytes, headers: headers ?? input.headers });
    const response = await doFetch(replay());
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
    const h = new Headers(input.headers);
    h.set("Authorization", auth);
    return doFetch(replay(h));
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

/** JSON / text / form-urlencoded bodies: small, already serialised by the client. */
function isReplayableBody(req: Request): boolean {
  const ct = (req.headers.get("content-type") ?? "").toLowerCase();
  return (
    ct.includes("json") ||
    ct.startsWith("text/") ||
    ct.startsWith("application/x-www-form-urlencoded")
  );
}
