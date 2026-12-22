import type { Client } from '../gen/client/types.gen';

/**
 * Installs a request interceptor on the provided client that injects the Authorization
 * header using the supplied getAuthHeaders callback while auth strategy is not NONE, or
 * while headers hooks (`onAuthHeaders`) are registered (a host supplying its own token).
 * Errors from getAuthHeaders (e.g. CamundaAuthError TOKEN_FETCH_FAILED) propagate, so the
 * request is never sent unauthenticated.
 * Safe to call multiple times on fresh client instances (e.g., after reconfigure).
 */
export function installAuthInterceptor(
  client: Client,
  getStrategy: () => string,
  getAuthHeaders: () => Promise<Record<string, string>>,
  hasHeadersHooks?: () => boolean
) {
  client.interceptors.request.use(async (request) => {
    if (getStrategy() === 'NONE' && !hasHeadersHooks?.()) return request;
    // Fail closed: a token fetch failure (CamundaAuthError) must reject the operation
    // rather than send the request without credentials.
    const hdrs = await getAuthHeaders();
    const auth = hdrs?.Authorization;
    if (auth && !request.headers.get('Authorization')) {
      const h = new Headers(request.headers);
      h.set('Authorization', auth);
      return new Request(request, { headers: h });
    }
    return request;
  });
}
