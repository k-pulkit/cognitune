import { describe, expect, it, vi } from "vitest";
import { fetchRetry } from "../web/src/lib/retry";

const ok = () => new Response("{}", { status: 200 });
const reset = () => Promise.reject(new TypeError("Failed to fetch"));

describe("fetchRetry", () => {
  it("sends again after a dropped connection and returns the first answer", async () => {
    const send = vi.fn().mockImplementationOnce(reset).mockImplementationOnce(reset).mockImplementation(async () => ok());
    const r = await fetchRetry("/api/x", { method: "POST" }, { waits: [0, 0, 0], fetch: send });
    expect(r.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("gives up after the last wait and throws the connection error", async () => {
    const send = vi.fn().mockImplementation(reset);
    await expect(fetchRetry("/api/x", undefined, { waits: [0, 0], fetch: send })).rejects.toThrow("Failed to fetch");
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("does not retry an HTTP error: the server answered", async () => {
    const send = vi.fn().mockImplementation(async () => new Response("{}", { status: 500 }));
    const r = await fetchRetry("/api/x", undefined, { waits: [0, 0], fetch: send });
    expect(r.status).toBe(500);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not retry an aborted request", async () => {
    const ac = new AbortController();
    ac.abort();
    const send = vi.fn().mockImplementation(() => Promise.reject(new DOMException("aborted", "AbortError")));
    await expect(fetchRetry("/api/x", { signal: ac.signal }, { waits: [0, 0], fetch: send })).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
