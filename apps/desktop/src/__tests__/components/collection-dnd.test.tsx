import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CollectionTree } from "@/components/collection/collection-tree";
import { SidePanel } from "@/components/layout/side-panel";
import { useCollectionStore } from "@/stores/collection-store";
import type { CollectionNode } from "@apiark/types";

const mockDragState: {
  active: { id: string; data: { current: unknown } } | null;
  over: { id: string; data: { current: unknown } } | null;
  transform: { x: number; y: number; scaleX: number; scaleY: number } | null;
  capturedOnDragEnd: ((event: { active: unknown; over: unknown }) => void) | null;
} = {
  active: null,
  over: null,
  transform: null,
  capturedOnDragEnd: null,
};

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 28,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 28,
        size: 28,
      })),
  }),
}));

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    DndContext: ({
      children,
      onDragEnd,
    }: {
      children: React.ReactNode;
      onDragEnd?: (event: { active: unknown; over: unknown }) => void;
    }) => {
      mockDragState.capturedOnDragEnd = onDragEnd ?? null;
      return <div>{children}</div>;
    },
    DragOverlay: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  };
});

vi.mock("@dnd-kit/sortable", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/sortable")>();
  return {
    ...actual,
    SortableContext: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    useSortable: ({ id, data }: { id: string; data: unknown }) => ({
      attributes: {},
      listeners: {},
      setNodeRef: vi.fn(),
      transform: mockDragState.transform,
      transition: "transform 200ms ease",
      isDragging: mockDragState.active?.id === id,
      active: mockDragState.active,
      over: mockDragState.over,
      data: { current: data },
    }),
  };
});

vi.mock("@/lib/tauri-api", () => ({
  openCollection: vi.fn(),
  createRequest: vi.fn(),
  createFolder: vi.fn(),
  deleteItem: vi.fn(),
  renameItem: vi.fn(),
  moveItem: vi.fn(),
  copyItem: vi.fn().mockResolvedValue("C:\\col\\system\\health.yaml"),
  duplicateRequest: vi.fn(),
  saveFolderOrder: vi.fn().mockResolvedValue(undefined),
  watchCollection: vi.fn().mockResolvedValue(undefined),
  unwatchCollection: vi.fn().mockResolvedValue(undefined),
  restoreFromTrash: vi.fn(),
  checkCollectionVersion: vi.fn(),
  migrateCollection: vi.fn(),
  loadEnvironments: vi.fn().mockResolvedValue([]),
  savePersistedState: vi.fn().mockResolvedValue(undefined),
  getCollectionDefaults: vi.fn().mockResolvedValue({}),
  updateCollectionDefaults: vi.fn().mockResolvedValue(undefined),
  createCollection: vi.fn(),
  saveEnvironment: vi.fn(),
}));

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  mockDragState.active = null;
  mockDragState.over = null;
  mockDragState.transform = null;
  mockDragState.capturedOnDragEnd = null;
});

describe("Collection DnD", () => {
  it("preserves virtualizer translateY offset on outer wrapper when useSortable applies transform", () => {
    const req1: CollectionNode = {
      type: "request",
      name: "Req 1",
      method: "GET",
      path: "C:\\col\\req-1.yaml",
    };
    const req2: CollectionNode = {
      type: "request",
      name: "Req 2",
      method: "POST",
      path: "C:\\col\\req-2.yaml",
    };

    mockDragState.active = {
      id: req2.path,
      data: {
        current: {
          kind: "node",
          node: req2,
          collectionPath: "C:\\col",
          collectionName: "Col",
          parentDir: "C:\\col",
        },
      },
    };
    mockDragState.over = {
      id: req1.path,
      data: {
        current: {
          kind: "node",
          node: req1,
          collectionPath: "C:\\col",
          collectionName: "Col",
          parentDir: "C:\\col",
        },
      },
    };
    mockDragState.transform = { x: 0, y: 28, scaleX: 1, scaleY: 1 };

    render(
      <CollectionTree
        nodes={[req1, req2]}
        collectionPath={"C:\\col"}
        collectionName="Col"
        externalDnd
      />,
    );

    const row2Text = screen.getByText("Req 2");
    const innerSortableDiv = row2Text.closest("[style*='height: 100%']") as HTMLElement;
    const outerVirtualDiv = innerSortableDiv?.parentElement as HTMLElement;

    expect(outerVirtualDiv.style.transform).toBe("translateY(28px)");
    expect(innerSortableDiv.style.transform || innerSortableDiv.getAttribute("style")).toContain(
      "translate3d(0px, 28px, 0)",
    );
  });

  it("renders collection reorder handles and reorders collections on drag end", () => {
    const colA: CollectionNode = {
      type: "collection",
      name: "Collection A",
      path: "C:\\collections\\col-a",
      children: [],
    };
    const colB: CollectionNode = {
      type: "collection",
      name: "Collection B",
      path: "C:\\collections\\col-b",
      children: [],
    };

    useCollectionStore.setState({
      collections: [colA, colB],
      expandedPaths: new Set(),
    });

    render(<SidePanel activeView="collections" />);

    const handles = screen.getAllByRole("button", { name: "Reorder collection" });
    expect(handles).toHaveLength(2);

    expect(mockDragState.capturedOnDragEnd).toBeTypeOf("function");
    mockDragState.capturedOnDragEnd?.({
      active: {
        id: `collection:${colB.path}`,
        data: {
          current: {
            kind: "collection",
            targetDir: colB.path,
            collectionPath: colB.path,
            collectionName: colB.name,
          },
        },
      },
      over: {
        id: `collection:${colA.path}`,
        data: {
          current: {
            kind: "collection",
            targetDir: colA.path,
            collectionPath: colA.path,
            collectionName: colA.name,
          },
        },
      },
    });

    expect(useCollectionStore.getState().collections.map((c) => c.name)).toEqual([
      "Collection B",
      "Collection A",
    ]);
  });

  it("indents level-2 folders and level-3 items beneath expanded collection header", () => {
    const nestedReq: CollectionNode = {
      type: "request",
      name: "Get Users",
      method: "GET",
      path: "C:\\collections\\col-a\\users\\get-users.yaml",
    };
    const lv2Folder: CollectionNode = {
      type: "folder",
      name: "Users",
      path: "C:\\collections\\col-a\\users",
      children: [nestedReq],
    };
    const colA: CollectionNode = {
      type: "collection",
      name: "Collection A",
      path: "C:\\collections\\col-a",
      children: [lv2Folder],
    };

    useCollectionStore.setState({
      collections: [colA],
      expandedPaths: new Set([colA.path, lv2Folder.path]),
    });

    render(<SidePanel activeView="collections" />);

    const lv2Row = screen.getByText("Users").closest("[data-depth]") as HTMLElement;
    const lv3Row = screen.getByText("Get Users").closest("[data-depth]") as HTMLElement;

    expect(lv2Row.getAttribute("data-depth")).toBe("1");
    expect(lv2Row.style.paddingLeft).toBe("24px");
    expect(lv3Row.getAttribute("data-depth")).toBe("2");
    expect(lv3Row.style.paddingLeft).toBe("40px");
  });

  it("hides drag handles when searchQuery disables drag", () => {
    const req: CollectionNode = {
      type: "request",
      name: "Health Check",
      method: "GET",
      path: "C:\\col\\health.yaml",
    };
    const folder: CollectionNode = {
      type: "folder",
      name: "System",
      path: "C:\\col\\system",
      children: [req],
    };

    render(
      <CollectionTree
        nodes={[folder]}
        collectionPath={"C:\\col"}
        collectionName="Col"
        searchQuery="health"
        externalDnd
        baseDepth={1}
      />,
    );

    expect(screen.queryByRole("button", { name: "Move folder" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reorder request" })).toBeNull();
  });

  it("shows Copy and Paste in context menu for requests and folders", async () => {
    const req: CollectionNode = {
      type: "request",
      name: "Health Check",
      method: "GET",
      path: "C:\\col\\health.yaml",
    };
    const folder: CollectionNode = {
      type: "folder",
      name: "System",
      path: "C:\\col\\system",
      children: [],
    };
    const col: CollectionNode = {
      type: "collection",
      name: "Col",
      path: "C:\\col",
      children: [folder, req],
    };

    useCollectionStore.setState({
      collections: [col],
      expandedPaths: new Set([col.path]),
      clipboardItem: null,
    });

    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });

    const { copyItem } = await import("@/lib/tauri-api");

    render(
      <CollectionTree
        nodes={[folder, req]}
        collectionPath={"C:\\col"}
        collectionName="Col"
        externalDnd
        baseDepth={1}
      />,
    );

    // Right-click request: Copy is enabled, Paste is disabled initially
    fireEvent.contextMenu(screen.getByText("Health Check"));
    const copyBtn = await screen.findByRole("menuitem", { name: "Copy" });
    const pasteBtn = screen.getByRole("menuitem", { name: "Paste" });
    expect(pasteBtn).toBeDisabled();

    fireEvent.click(copyBtn);
    expect(useCollectionStore.getState().clipboardItem?.path).toBe("C:\\col\\health.yaml");

    // Right-click folder: Paste is now enabled and calls copyItem into folder path
    fireEvent.contextMenu(screen.getByText("System"));
    const folderPasteBtn = await screen.findByRole("menuitem", { name: "Paste" });
    expect(folderPasteBtn).not.toBeDisabled();

    fireEvent.click(folderPasteBtn);
    expect(copyItem).toHaveBeenCalledWith("C:\\col\\health.yaml", "C:\\col\\system");

    vi.unstubAllGlobals();
  });
});
