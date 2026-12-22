import { describe, expect, it, vi } from "vitest";
import { withAuthRetry } from "../src/runtime/authRetryFetch";

function deps() {
  return {
    hasHeadersHooks: () => true,
    getAuthHeaders: vi.fn(async () => ({ Authorization: "Bearer fresh" })),
  };
}

describe("withAuthRetry body handling", () => {
  it("replays a JSON body on the retry", async () => {
    const bodies: string[] = [];
    let n = 0;
    const base = vi.fn(async (input: RequestInfo | URL) => {
      bodies.push(await (input as Request).text());
      return new Response(null, { status: n++ === 0 ? 401 : 200 });
    });
    const f = withAuthRetry(base as any, deps());
    const res = await f(
      new Request("https://example.com/x", {
        method: "POST",
        body: '{"a":1}',
        headers: { "content-type": "application/json" },
      }),
    );
    expect(res.status).toBe(200);
    expect(bodies).toEqual(['{"a":1}', '{"a":1}']);
  });

  it("does not buffer or retry a multipart upload", async () => {
    const base = vi.fn(async (input: RequestInfo | URL) => {
      await (input as Request).arrayBuffer();
      return new Response(null, { status: 401 });
    });
    const d = deps();
    const fd = new FormData();
    fd.append("file", new Blob(["x"]), "a.txt");
    const req = new Request("https://example.com/x", {
      method: "POST",
      body: fd,
    });
    const res = await withAuthRetry(base as any, d)(req);
    expect(res.status).toBe(401);
    expect(base).toHaveBeenCalledTimes(1);
    expect(d.getAuthHeaders).not.toHaveBeenCalled();
  });
});

describe("withAuthRetry explicit credentials", () => {
  it("does not replace an explicitly supplied Authorization header after a 401", async () => {
    const base = vi.fn(async () => new Response(null, { status: 401 }));
    const d = deps();
    const req = new Request("https://example.com/x", {
      headers: { Authorization: "Bearer explicit" },
    });
    const res = await withAuthRetry(base as any, d)(req);
    expect(res.status).toBe(401);
    expect(base).toHaveBeenCalledTimes(1);
    expect(d.getAuthHeaders).not.toHaveBeenCalled();
  });

  it("retries a request whose Authorization was injected by the interceptor", async () => {
    const { injectedAuthRequests } =
      await import("../src/runtime/installAuthInterceptor");
    let n = 0;
    const base = vi.fn(
      async () => new Response(null, { status: n++ === 0 ? 401 : 200 }),
    );
    const req = new Request("https://example.com/x", {
      headers: { Authorization: "Bearer old" },
    });
    injectedAuthRequests.add(req);
    const res = await withAuthRetry(base as any, deps())(req);
    expect(res.status).toBe(200);
    expect(base).toHaveBeenCalledTimes(2);
  });
});
