import { describe, it, expect, beforeEach, vi } from "vitest";
import { useCollectionStore } from "@/stores/collection-store";
import { useTabStore } from "@/stores/tab-store";
import { useUndoStore } from "@/stores/undo-store";
import {
  openCollection as openCollectionApi,
  createRequest as createRequestApi,
  createFolder as createFolderApi,
  duplicateRequest as duplicateRequestApi,
  copyItem as copyItemApi,
  moveItem as moveItemApi,
  saveFolderOrder as saveFolderOrderApi,
  savePersistedState as savePersistedStateApi,
} from "@/lib/tauri-api";

vi.mock("@/lib/tauri-api", () => ({
  openCollection: vi.fn().mockResolvedValue({
    type: "collection",
    name: "Col A",
    path: "C:\\collections\\col-a",
    children: [],
  }),
  createRequest: vi.fn().mockResolvedValue("C:\\collections\\col-a\\auth\\login.yaml"),
  createFolder: vi.fn().mockResolvedValue("C:\\collections\\col-a\\auth"),
  deleteItem: vi.fn().mockResolvedValue("trash-path"),
  renameItem: vi.fn().mockResolvedValue("renamed-path"),
  moveItem: vi.fn().mockResolvedValue("C:\\collections\\col-b\\login.yaml"),
  copyItem: vi.fn().mockResolvedValue("C:\\collections\\col-b\\login.yaml"),
  duplicateRequest: vi.fn().mockResolvedValue("C:\\collections\\col-a\\login-copy.yaml"),
  saveFolderOrder: vi.fn().mockResolvedValue(undefined),
  watchCollection: vi.fn().mockResolvedValue(undefined),
  unwatchCollection: vi.fn().mockResolvedValue(undefined),
  restoreFromTrash: vi.fn().mockResolvedValue(undefined),
  checkCollectionVersion: vi.fn().mockResolvedValue({ needsMigration: false, isNewer: false }),
  migrateCollection: vi.fn().mockResolvedValue(1),
  loadEnvironments: vi.fn().mockResolvedValue([]),
  savePersistedState: vi.fn().mockResolvedValue(undefined),
}));

describe("Collection Store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUndoStore.getState().clearUndo();
    useTabStore.setState({
      tabs: [],
      activeTabId: null,
    });
    useCollectionStore.setState({
      collections: [
        {
          type: "collection",
          name: "Col A",
          path: "C:\\collections\\col-a",
          children: [],
        },
        {
          type: "collection",
          name: "Col B",
          path: "C:\\collections\\col-b",
          children: [],
        },
      ],
      expandedPaths: new Set(),
      readOnlyPaths: new Set(),
      migrationPrompt: null,
      clipboardItem: null,
    });
  });

  it("createRequest auto-expands target directory and collection", async () => {
    const path = await useCollectionStore
      .getState()
      .createRequest("C:\\collections\\col-a\\auth", "login", "Login", "C:\\collections\\col-a");

    expect(path).toBe("C:\\collections\\col-a\\auth\\login.yaml");
    expect(createRequestApi).toHaveBeenCalledWith("C:\\collections\\col-a\\auth", "login", "Login");
    expect(openCollectionApi).toHaveBeenCalledWith("C:\\collections\\col-a");

    const expanded = useCollectionStore.getState().expandedPaths;
    expect(expanded.has("C:\\collections\\col-a")).toBe(true);
    expect(expanded.has("C:\\collections\\col-a\\auth")).toBe(true);
  });

  it("createFolder finds Windows collection path and auto-expands parent", async () => {
    const path = await useCollectionStore
      .getState()
      .createFolder("C:\\collections\\col-a\\users", "v1");

    expect(path).toBe("C:\\collections\\col-a\\auth");
    expect(createFolderApi).toHaveBeenCalledWith("C:\\collections\\col-a\\users", "v1");
    expect(openCollectionApi).toHaveBeenCalledWith("C:\\collections\\col-a");

    const expanded = useCollectionStore.getState().expandedPaths;
    expect(expanded.has("C:\\collections\\col-a")).toBe(true);
    expect(expanded.has("C:\\collections\\col-a\\users")).toBe(true);
  });

  it("duplicateRequest invokes backend command and refreshes collection", async () => {
    const copyPath = await useCollectionStore
      .getState()
      .duplicateRequest("C:\\collections\\col-a\\login.yaml", "C:\\collections\\col-a");

    expect(copyPath).toBe("C:\\collections\\col-a\\login-copy.yaml");
    expect(duplicateRequestApi).toHaveBeenCalledWith("C:\\collections\\col-a\\login.yaml");
    expect(openCollectionApi).toHaveBeenCalledWith("C:\\collections\\col-a");
  });

  it("moveItem across collections updates open tabs, refreshes both collections, and supports undo", async () => {
    useTabStore.setState({
      tabs: [
        {
          id: "tab-1",
          filePath: "C:\\collections\\col-a\\login.yaml",
          collectionPath: "C:\\collections\\col-a",
          name: "Login",
          protocol: "http",
          method: "GET",
          url: "https://example.com",
          params: [],
          headers: [],
          body: { type: "none", content: "" },
          auth: { type: "none" },
          preRequestScript: "",
          postResponseScript: "",
          tests: "",
          assertionsYaml: "",
          isDirty: false,
          isPreview: false,
          isPinned: false,
          loading: false,
          response: null,
          error: null,
          conflictState: null,
          history: [],
          historyIndex: -1,
        } as never,
      ],
      activeTabId: "tab-1",
    });

    const newPath = await useCollectionStore
      .getState()
      .moveItem(
        "C:\\collections\\col-a\\login.yaml",
        "C:\\collections\\col-b",
        "C:\\collections\\col-a",
        "C:\\collections\\col-b",
      );

    expect(newPath).toBe("C:\\collections\\col-b\\login.yaml");
    expect(moveItemApi).toHaveBeenCalledWith(
      "C:\\collections\\col-a\\login.yaml",
      "C:\\collections\\col-b",
    );

    const updatedTab = useTabStore.getState().tabs[0];
    expect(updatedTab.filePath).toBe("C:\\collections\\col-b\\login.yaml");
    expect(updatedTab.collectionPath).toBe("C:\\collections\\col-b");

    expect(openCollectionApi).toHaveBeenCalledWith("C:\\collections\\col-a");
    expect(openCollectionApi).toHaveBeenCalledWith("C:\\collections\\col-b");

    // Undo should move it back to Col A
    vi.mocked(moveItemApi).mockResolvedValueOnce("C:\\collections\\col-a\\login.yaml");
    await useCollectionStore.getState().undoLastAction();
    expect(moveItemApi).toHaveBeenLastCalledWith(
      "C:\\collections\\col-b\\login.yaml",
      "C:\\collections\\col-a",
    );
    expect(useTabStore.getState().tabs[0].filePath).toBe("C:\\collections\\col-a\\login.yaml");
    expect(useTabStore.getState().tabs[0].collectionPath).toBe("C:\\collections\\col-a");
  });

  it("reorderItems optimistically reorders requests up/down, persists order, and rolls back on failure", async () => {
    useCollectionStore.setState({
      collections: [
        {
          type: "collection",
          name: "Col A",
          path: "C:\\collections\\col-a",
          children: [
            { type: "folder", name: "auth", path: "C:\\collections\\col-a\\auth", children: [] },
            { type: "request", name: "Req 1", method: "GET", path: "C:\\collections\\col-a\\req-1.yaml" },
            { type: "request", name: "Req 2", method: "POST", path: "C:\\collections\\col-a\\req-2.yaml" },
            { type: "request", name: "Req 3", method: "DELETE", path: "C:\\collections\\col-a\\req-3.yaml" },
          ],
        },
      ],
    });

    vi.mocked(openCollectionApi).mockResolvedValueOnce({
      type: "collection",
      name: "Col A",
      path: "C:\\collections\\col-a",
      children: [
        { type: "folder", name: "auth", path: "C:\\collections\\col-a\\auth", children: [] },
        { type: "request", name: "Req 3", method: "DELETE", path: "C:\\collections\\col-a\\req-3.yaml" },
        { type: "request", name: "Req 1", method: "GET", path: "C:\\collections\\col-a\\req-1.yaml" },
        { type: "request", name: "Req 2", method: "POST", path: "C:\\collections\\col-a\\req-2.yaml" },
      ],
    });

    // Move Req 3 up to Req 1
    await useCollectionStore
      .getState()
      .reorderItems(
        "C:\\collections\\col-a",
        "C:\\collections\\col-a\\req-3.yaml",
        "C:\\collections\\col-a\\req-1.yaml",
        "C:\\collections\\col-a",
      );

    expect(saveFolderOrderApi).toHaveBeenCalledWith("C:\\collections\\col-a", [
      "auth",
      "req-3",
      "req-1",
      "req-2",
    ]);
    const names = useCollectionStore.getState().collections[0].children.map((c) => c.name);
    expect(names).toEqual(["auth", "Req 3", "Req 1", "Req 2"]);

    // Rollback on error
    vi.mocked(saveFolderOrderApi).mockRejectedValueOnce(new Error("disk error"));
    await expect(
      useCollectionStore
        .getState()
        .reorderItems(
          "C:\\collections\\col-a",
          "C:\\collections\\col-a\\req-3.yaml",
          "C:\\collections\\col-a\\req-2.yaml",
          "C:\\collections\\col-a",
        ),
    ).rejects.toThrow("disk error");

    const namesAfterRollback = useCollectionStore.getState().collections[0].children.map((c) => c.name);
    expect(namesAfterRollback).toEqual(["auth", "Req 3", "Req 1", "Req 2"]);

    // Cross-type reorder (folder onto request) should be ignored
    vi.mocked(saveFolderOrderApi).mockClear();
    await useCollectionStore
      .getState()
      .reorderItems(
        "C:\\collections\\col-a",
        "C:\\collections\\col-a\\auth",
        "C:\\collections\\col-a\\req-1.yaml",
        "C:\\collections\\col-a",
      );
    expect(saveFolderOrderApi).not.toHaveBeenCalled();
  });

  it("copyItemToClipboard and pasteItem copy item to target dir and refresh collection", async () => {
    expect(await useCollectionStore.getState().pasteItem("C:\\collections\\col-b", "C:\\collections\\col-b")).toBeNull();
    expect(copyItemApi).not.toHaveBeenCalled();

    useCollectionStore.getState().copyItemToClipboard({
      path: "C:\\collections\\col-a\\login.yaml",
      type: "request",
      name: "Login",
      collectionPath: "C:\\collections\\col-a",
    });

    const pasted = await useCollectionStore
      .getState()
      .pasteItem("C:\\collections\\col-b\\auth", "C:\\collections\\col-b");

    expect(pasted).toBe("C:\\collections\\col-b\\login.yaml");
    expect(copyItemApi).toHaveBeenCalledWith(
      "C:\\collections\\col-a\\login.yaml",
      "C:\\collections\\col-b\\auth",
    );
    expect(openCollectionApi).toHaveBeenCalledWith("C:\\collections\\col-b");
    expect(useCollectionStore.getState().expandedPaths.has("C:\\collections\\col-b")).toBe(true);
    expect(useCollectionStore.getState().expandedPaths.has("C:\\collections\\col-b\\auth")).toBe(true);
  });

  it("reorderCollections changes collection order and persists state", async () => {
    useCollectionStore.setState({
      collections: [
        { type: "collection", name: "Col A", path: "C:\\collections\\col-a", children: [] },
        { type: "collection", name: "Col B", path: "C:\\collections\\col-b", children: [] },
        { type: "collection", name: "Col C", path: "C:\\collections\\col-c", children: [] },
      ],
    });

    useCollectionStore
      .getState()
      .reorderCollections("C:\\collections\\col-c", "C:\\collections\\col-a");

    expect(useCollectionStore.getState().collections.map((c) => c.name)).toEqual([
      "Col C",
      "Col A",
      "Col B",
    ]);

    await vi.waitFor(() => {
      expect(savePersistedStateApi).toHaveBeenCalledWith(
        expect.objectContaining({
          collections: [
            "C:\\collections\\col-c",
            "C:\\collections\\col-a",
            "C:\\collections\\col-b",
          ],
        }),
      );
    });
  });
});
