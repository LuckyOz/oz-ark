import { afterEach, describe, expect, it, vi } from "vitest";

const originalTauri = (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;

afterEach(() => {
  vi.restoreAllMocks();
  if (originalTauri === undefined) {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  } else {
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = originalTauri;
  }
});

describe("tauri-api web fetch transport", () => {
  it("calls POST /api/invoke/:cmd in web mode", async () => {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([{ name: "dev", variables: {}, secrets: [] }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { loadEnvironments } = await import("@/lib/tauri-api");
    const result = await loadEnvironments("/data/collections/demo");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/invoke/load_environments",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        body: JSON.stringify({ collectionPath: "/data/collections/demo" }),
      }),
    );
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("dev");
  });

  it("parses JSON HttpError payloads returned with HTTP 400", async () => {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    const httpError = { errorType: "timeout", message: "Request timed out" };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: JSON.stringify(httpError) }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { sendRequest } = await import("@/lib/tauri-api");
    await expect(
      sendRequest({
        method: "GET",
        url: "https://example.com",
        headers: [],
        params: [],
        timeoutMs: 1000,
        followRedirects: true,
        verifySsl: true,
      }),
    ).rejects.toEqual(httpError);
  });

  it("dispatches apiark:auth-required on HTTP 401", async () => {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    const handler = vi.fn();
    window.addEventListener("apiark:auth-required", handler);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "Authentication required" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { getSettings } = await import("@/lib/tauri-api");
    await expect(getSettings()).rejects.toBe("Authentication required");
    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener("apiark:auth-required", handler);
  });
});
