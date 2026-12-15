import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/lib/tauri-api", () => ({
  sendRequest: vi.fn().mockResolvedValue({}),
  sendRequestWithScripts: vi.fn().mockResolvedValue({}),
  readRequestFile: vi.fn().mockResolvedValue({}),
  saveRequestFile: vi.fn().mockResolvedValue(undefined),
  loadPersistedState: vi.fn().mockResolvedValue({ tabs: [], activeTabId: null }),
  savePersistedState: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/stores/environment-store", () => ({
  useEnvironmentStore: { getState: () => ({ getResolvedVariables: vi.fn().mockResolvedValue({}) }) },
}));

vi.mock("@/stores/settings-store", () => ({
  useSettingsStore: { getState: () => ({ settings: {} }) },
}));

import { readRequestFile, saveRequestFile } from "@/lib/tauri-api";
import { useTabStore } from "@/stores/tab-store";

describe("Tab Store", () => {
  beforeEach(() => {
    useTabStore.setState({
      tabs: [],
      activeTabId: null,
    });
  });

  it("creates a new HTTP tab", () => {
    useTabStore.getState().newTab();
    const state = useTabStore.getState();
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].protocol).toBe("http");
    expect(state.tabs[0].method).toBe("GET");
    expect(state.tabs[0].name).toBe("Untitled Request");
    expect(state.activeTabId).toBe(state.tabs[0].id);
  });

  it("creates a new WebSocket tab", () => {
    useTabStore.getState().newWebSocketTab();
    const state = useTabStore.getState();
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].protocol).toBe("websocket");
    expect(state.tabs[0].name).toBe("Untitled WebSocket");
  });

  it("creates a new GraphQL tab", () => {
    useTabStore.getState().newGraphQLTab();
    const state = useTabStore.getState();
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].protocol).toBe("graphql");
    expect(state.tabs[0].graphql).not.toBeNull();
  });

  it("creates a new gRPC tab", () => {
    useTabStore.getState().newGrpcTab();
    const state = useTabStore.getState();
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].protocol).toBe("grpc");
    expect(state.tabs[0].grpc).not.toBeNull();
  });

  it("creates a new MQTT tab", () => {
    useTabStore.getState().newMqttTab();
    const state = useTabStore.getState();
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].protocol).toBe("mqtt");
  });

  it("creates a new Socket.IO tab", () => {
    useTabStore.getState().newSocketIoTab();
    const state = useTabStore.getState();
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].protocol).toBe("socketio");
  });

  it("closes a tab", () => {
    useTabStore.getState().newTab();
    useTabStore.getState().newTab();
    const firstId = useTabStore.getState().tabs[0].id;
    expect(useTabStore.getState().tabs).toHaveLength(2);

    useTabStore.getState().closeTab(firstId);
    expect(useTabStore.getState().tabs).toHaveLength(1);
    expect(useTabStore.getState().tabs[0].id).not.toBe(firstId);
  });

  it("sets active tab", () => {
    useTabStore.getState().newTab();
    useTabStore.getState().newTab();
    const tabs = useTabStore.getState().tabs;

    useTabStore.getState().setActiveTab(tabs[0].id);
    expect(useTabStore.getState().activeTabId).toBe(tabs[0].id);

    useTabStore.getState().setActiveTab(tabs[1].id);
    expect(useTabStore.getState().activeTabId).toBe(tabs[1].id);
  });

  it("updates method on active tab", () => {
    useTabStore.getState().newTab();
    useTabStore.getState().setMethod("POST");
    expect(useTabStore.getState().tabs[0].method).toBe("POST");
  });

  it("updates URL on active tab", () => {
    useTabStore.getState().newTab();
    useTabStore.getState().setUrl("https://api.example.com/users");
    expect(useTabStore.getState().tabs[0].url).toBe("https://api.example.com/users");
  });

  it("marks tab as dirty after changes", () => {
    useTabStore.getState().newTab();
    expect(useTabStore.getState().tabs[0].isDirty).toBe(false);

    useTabStore.getState().setUrl("https://changed.com");
    expect(useTabStore.getState().tabs[0].isDirty).toBe(true);
  });

  it("supports undo/redo", () => {
    useTabStore.getState().newTab();
    useTabStore.getState().setUrl("https://first.com");
    useTabStore.getState().setUrl("https://second.com");
    expect(useTabStore.getState().tabs[0].url).toBe("https://second.com");

    useTabStore.getState().undoTab();
    expect(useTabStore.getState().tabs[0].url).toBe("https://first.com");

    useTabStore.getState().redoTab();
    expect(useTabStore.getState().tabs[0].url).toBe("https://second.com");
  });

  it("toggles pin on tab", () => {
    useTabStore.getState().newTab();
    const tabId = useTabStore.getState().tabs[0].id;
    expect(useTabStore.getState().tabs[0].pinned).toBe(false);

    useTabStore.getState().togglePin(tabId);
    expect(useTabStore.getState().tabs[0].pinned).toBe(true);

    useTabStore.getState().togglePin(tabId);
    expect(useTabStore.getState().tabs[0].pinned).toBe(false);
  });

  it("duplicates a tab", () => {
    useTabStore.getState().newTab();
    useTabStore.getState().setUrl("https://dup.test");
    const tabId = useTabStore.getState().tabs[0].id;

    useTabStore.getState().duplicateTab(tabId);
    const tabs = useTabStore.getState().tabs;
    expect(tabs).toHaveLength(2);
    expect(tabs[1].url).toBe("https://dup.test");
    expect(tabs[1].id).not.toBe(tabs[0].id);
  });

  it("closes other tabs", () => {
    useTabStore.getState().newTab();
    useTabStore.getState().newTab();
    useTabStore.getState().newTab();
    const keepId = useTabStore.getState().tabs[1].id;

    useTabStore.getState().closeOtherTabs(keepId);
    const tabs = useTabStore.getState().tabs;
    expect(tabs).toHaveLength(1);
    expect(tabs[0].id).toBe(keepId);
  });

  it("closes all tabs", () => {
    useTabStore.getState().newTab();
    useTabStore.getState().newTab();

    useTabStore.getState().closeAllTabs();
    expect(useTabStore.getState().tabs).toHaveLength(0);
    expect(useTabStore.getState().activeTabId).toBeNull();
  });

  it("preserves unchecked headers across save and reopen via disabledHeaders", async () => {
    useTabStore.getState().newTab();
    const tabId = useTabStore.getState().tabs[0].id;
    useTabStore.setState((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              filePath: "/col/auth.yaml",
              collectionPath: "/col",
              url: "https://example.com",
              headers: [
                { id: "1", key: "Content-Type", value: "application/json", enabled: true },
                { id: "2", key: "X-Disabled", value: "secret", enabled: false },
              ],
            }
          : t,
      ),
    }));

    await useTabStore.getState().save();
    expect(saveRequestFile).toHaveBeenCalledWith(
      "/col/auth.yaml",
      expect.objectContaining({
        headers: { "Content-Type": "application/json" },
        disabledHeaders: { "X-Disabled": "secret" },
      }),
    );

    vi.mocked(readRequestFile).mockResolvedValueOnce({
      name: "Auth",
      method: "POST",
      url: "https://example.com",
      headers: { "Content-Type": "application/json" },
      disabledHeaders: { "X-Disabled": "secret" },
    });

    useTabStore.getState().closeAllTabs();
    await useTabStore.getState().openTab("/col/auth.yaml", "/col");
    const reopened = useTabStore.getState().tabs[0];
    expect(reopened.headers).toEqual([
      expect.objectContaining({ key: "Content-Type", value: "application/json", enabled: true }),
      expect.objectContaining({ key: "X-Disabled", value: "secret", enabled: false }),
    ]);
  });

  it("imports parsed cURL command into a new tab or current tab with params, headers, json body, and auth", () => {
    useTabStore.getState().importFromCurl(
      {
        method: "POST",
        url: "https://api.example.com/v1/orders?dryRun=true",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: '{"amount":100}',
        bodyType: "json",
        authBasic: null,
        verifySsl: true,
        followRedirects: false,
      },
      "new",
    );

    const state = useTabStore.getState();
    expect(state.tabs).toHaveLength(1);
    const imported = state.tabs[0];
    expect(imported.name).toBe("orders");
    expect(imported.method).toBe("POST");
    expect(imported.url).toBe("https://api.example.com/v1/orders?dryRun=true");
    expect(imported.params[0]).toMatchObject({ key: "dryRun", value: "true", enabled: true });
    expect(imported.headers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "Authorization", value: "Bearer tok", enabled: true }),
      ]),
    );
    expect(imported.body.type).toBe("json");
    expect(imported.body.content).toContain('"amount": 100');

    useTabStore.getState().importFromCurl(
      {
        method: "PUT",
        url: "https://api.example.com/v1/users",
        headers: {},
        body: null,
        bodyType: null,
        formData: [["avatar", "@photo.png"]],
        authBasic: ["admin", "secret"],
        verifySsl: true,
        followRedirects: false,
      },
      "current",
    );

    const updated = useTabStore.getState().tabs[0];
    expect(useTabStore.getState().tabs).toHaveLength(1);
    expect(updated.method).toBe("PUT");
    expect(updated.auth).toEqual({ type: "basic", username: "admin", password: "secret" });
    expect(updated.body.type).toBe("form-data");
    expect(updated.body.formData[0]).toMatchObject({ key: "avatar", value: "@photo.png", enabled: true });
  });

  it("populates urlencoded formData from cURL import, file load, and syncs edits back to content on save", async () => {
    useTabStore.getState().importFromCurl(
      {
        method: "POST",
        url: "https://api.example.com/rest/merchant/updateexpire",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "uuid=MV{{billNo}}&rq_datetime=2026-12-07 11:10:51&tx_remark=CANCELED",
        bodyType: "urlencoded",
        formData: [],
        authBasic: null,
        verifySsl: true,
        followRedirects: true,
      },
      "new",
    );

    const imported = useTabStore.getState().tabs[0];
    expect(imported.body.type).toBe("urlencoded");
    expect(imported.body.formData).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "uuid", value: "MV{{billNo}}", enabled: true }),
        expect.objectContaining({ key: "rq_datetime", value: "2026-12-07 11:10:51", enabled: true }),
        expect.objectContaining({ key: "tx_remark", value: "CANCELED", enabled: true }),
      ]),
    );

    vi.mocked(saveRequestFile).mockClear();
    vi.mocked(readRequestFile).mockResolvedValueOnce({
      name: "Cancel VA",
      method: "POST",
      url: "https://api.example.com/rest/merchant/updateexpire",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: {
        type: "form-urlencoded" as unknown as "urlencoded",
        content: "uuid=MV{{billNo}}&order_id={{vano}}",
      },
    });

    await useTabStore.getState().openTab("/col/cancel.yaml", "/col");
    const opened = useTabStore.getState().tabs[1];
    expect(opened.body.type).toBe("urlencoded");
    expect(opened.body.formData[0]).toMatchObject({ key: "uuid", value: "MV{{billNo}}", enabled: true });

    useTabStore.getState().setBody({
      type: "urlencoded",
      content: "",
      formData: [
        { id: "1", key: "uuid", value: "MV{{billNo}}", enabled: true },
        { id: "2", key: "order_id", value: "{{vano}}", enabled: true },
      ],
    });
    await useTabStore.getState().save();

    expect(saveRequestFile).toHaveBeenCalledWith(
      "/col/cancel.yaml",
      expect.objectContaining({
        body: {
          type: "urlencoded",
          content: "uuid=MV{{billNo}}&order_id={{vano}}",
        },
      }),
    );
  });

  it("saves, loads, renames, deletes, and persists saved responses per request", async () => {
    vi.mocked(saveRequestFile).mockClear();
    vi.mocked(readRequestFile).mockResolvedValueOnce({
      name: "Token",
      method: "POST",
      url: "https://example.com/auth",
      headers: {},
    });

    await useTabStore.getState().openTab("/col/auth.yaml", "/col");
    useTabStore.setState((state) => ({
      tabs: state.tabs.map((t) => ({
        ...t,
        response: {
          status: 200,
          statusText: "OK",
          headers: [{ id: "h1", key: "Content-Type", value: "application/json", enabled: true }],
          cookies: [],
          body: '{"token":"tok_123"}',
          timeMs: 88,
          sizeBytes: 19,
        },
      })),
    }));

    const saved = await useTabStore.getState().saveCurrentResponse("200 Token Valid");
    expect(saved).not.toBeNull();
    expect(saved?.name).toBe("200 Token Valid");
    expect(saveRequestFile).toHaveBeenCalledWith(
      "/col/auth.yaml",
      expect.objectContaining({
        savedResponses: [
          expect.objectContaining({
            name: "200 Token Valid",
            status: 200,
            body: '{"token":"tok_123"}',
          }),
        ],
      }),
    );

    await useTabStore.getState().renameSavedResponse(saved!.id, "Token OK");
    expect(useTabStore.getState().tabs[0].savedResponses[0].name).toBe("Token OK");

    useTabStore.getState().clearResponse();
    expect(useTabStore.getState().tabs[0].response).toBeNull();

    useTabStore.getState().loadSavedResponse(saved!.id);
    expect(useTabStore.getState().tabs[0].response?.body).toBe('{"token":"tok_123"}');
    expect(useTabStore.getState().tabs[0].activeSavedResponseId).toBe(saved!.id);

    await useTabStore.getState().deleteSavedResponse(saved!.id);
    expect(useTabStore.getState().tabs[0].savedResponses).toHaveLength(0);
    expect(useTabStore.getState().tabs[0].activeSavedResponseId).toBeNull();
  });

  it("reuses single preview tab on single-click and keeps tab permanent on double-click or edit", async () => {
    vi.mocked(readRequestFile)
      .mockResolvedValueOnce({ name: "Req A", method: "GET", url: "https://a.test", headers: {} })
      .mockResolvedValueOnce({ name: "Req B", method: "POST", url: "https://b.test", headers: {} })
      .mockResolvedValueOnce({ name: "Req C", method: "DELETE", url: "https://c.test", headers: {} });

    // Single-click Req A -> opens as preview tab
    await useTabStore.getState().openTab("/col/a.yaml", "/col", { preview: true });
    expect(useTabStore.getState().tabs).toHaveLength(1);
    expect(useTabStore.getState().tabs[0].name).toBe("Req A");
    expect(useTabStore.getState().tabs[0].isPreview).toBe(true);

    // Single-click Req B -> replaces Req A in the same preview tab
    await useTabStore.getState().openTab("/col/b.yaml", "/col", { preview: true });
    expect(useTabStore.getState().tabs).toHaveLength(1);
    expect(useTabStore.getState().tabs[0].name).toBe("Req B");
    expect(useTabStore.getState().tabs[0].isPreview).toBe(true);

    // Double-click Req B -> promotes to permanent (stays open)
    await useTabStore.getState().openTab("/col/b.yaml", "/col", { preview: false });
    expect(useTabStore.getState().tabs).toHaveLength(1);
    expect(useTabStore.getState().tabs[0].isPreview).toBe(false);

    // Single-click Req C -> opens in a new preview tab, keeping Req B open
    await useTabStore.getState().openTab("/col/c.yaml", "/col", { preview: true });
    expect(useTabStore.getState().tabs).toHaveLength(2);
    expect(useTabStore.getState().tabs[0].name).toBe("Req B");
    expect(useTabStore.getState().tabs[1].name).toBe("Req C");
    expect(useTabStore.getState().tabs[1].isPreview).toBe(true);

    // Editing Req C promotes it to permanent too
    useTabStore.getState().setUrl("https://c.test/edited");
    expect(useTabStore.getState().tabs[1].isPreview).toBe(false);
  });
});
