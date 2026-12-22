import { describe, expect, it, vi } from "vitest";
import { withAuthRetry } from "../src/runtime/authRetryFetch";

function pendingCancelResponse(status: number) {
  const cancel = vi.fn(() => new Promise<void>(() => {}));
  const body = new ReadableStream({ cancel });
  return { response: new Response(body, { status }), cancel };
}

describe("withAuthRetry body release", () => {
  it("does not wait for body cancellation before retrying", async () => {
    const first = pendingCancelResponse(401);
    // Simulate a tee'd body whose cancellation never settles.
    const neverCancel = vi
      .spyOn(first.response.body!, "cancel")
      .mockReturnValue(new Promise(() => {}));
    const base = vi
      .fn()
      .mockResolvedValueOnce(first.response)
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const f = withAuthRetry(base, {
      hasHeadersHooks: () => true,
      getAuthHeaders: async () => ({ Authorization: "Bearer x" }),
    });
    const res = await f(new Request("https://example.com/a"));
    expect(res.status).toBe(200);
    expect(neverCancel).toHaveBeenCalled();
  });

  it("cancels the 401 body when the refresh hook rejects", async () => {
    const first = pendingCancelResponse(401);
    const base = vi.fn().mockResolvedValueOnce(first.response);
    const f = withAuthRetry(base, {
      hasHeadersHooks: () => true,
      getAuthHeaders: async () => {
        throw new Error("refresh failed");
      },
    });
    await expect(f(new Request("https://example.com/a"))).rejects.toThrow(
      "refresh failed",
    );
    expect(first.cancel).toHaveBeenCalled();
  });
});
