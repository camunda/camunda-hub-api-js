import { describe, expect, it, vi } from 'vitest';
import type { AuthHeadersContext } from '../src';
import { createHubClient } from '../src';

const BASE = 'https://mock.local';

function makeFetch(statuses: number[]) {
  const seen: { auth: string | null; body: string }[] = [];
  let i = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const req = input as Request;
    seen.push({ auth: req.headers.get('Authorization'), body: await req.text() });
    const status = statuses[Math.min(i++, statuses.length - 1)];
    return new Response(JSON.stringify(status === 200 ? { ok: true } : { title: 'nope' }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return { fetchMock, seen };
}

function hostHook() {
  let n = 0;
  const calls: (AuthHeadersContext | undefined)[] = [];
  const hook = vi.fn((h: Record<string, string>, ctx?: AuthHeadersContext) => {
    calls.push(ctx);
    if (ctx?.reason === 'unauthorized' || n === 0) n++;
    return { ...h, Authorization: `Bearer t${n}` };
  });
  return { hook, calls };
}

describe('onAuthHeaders 401 retry', () => {
  it('re-runs the hook with reason unauthorized and retries once with the new token', async () => {
    const { fetchMock, seen } = makeFetch([401, 200]);
    const client = createHubClient({
      config: { CAMUNDA_HUB_ADDRESS: BASE },
      fetch: fetchMock as any,
    });
    const { hook, calls } = hostHook();
    client.onAuthHeaders(hook);
    await client.getInfo();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(seen.map((s) => s.auth)).toEqual(['Bearer t1', 'Bearer t2']);
    expect(calls).toEqual([undefined, { reason: 'unauthorized' }]);
  });

  it('returns the second 401 to the caller without further retries', async () => {
    const { fetchMock } = makeFetch([401, 401, 401]);
    const client = createHubClient({
      config: { CAMUNDA_HUB_ADDRESS: BASE },
      fetch: fetchMock as any,
    });
    client.onAuthHeaders(hostHook().hook);
    await expect(client.getInfo()).rejects.toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps hooks that ignore the second argument working', async () => {
    const { fetchMock, seen } = makeFetch([401, 200]);
    const client = createHubClient({
      config: { CAMUNDA_HUB_ADDRESS: BASE },
      fetch: fetchMock as any,
    });
    client.onAuthHeaders((h) => ({ ...h, Authorization: 'Bearer static' }));
    await client.getInfo();
    expect(seen.map((s) => s.auth)).toEqual(['Bearer static', 'Bearer static']);
  });

  it('does not retry a 401 when no hook is registered', async () => {
    const { fetchMock } = makeFetch([401, 200]);
    const client = createHubClient({
      config: { CAMUNDA_HUB_ADDRESS: BASE },
      fetch: fetchMock as any,
    });
    await expect(client.getInfo()).rejects.toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
