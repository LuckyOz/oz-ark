import { create } from "zustand";
import type { CollectionNode, VersionStatus } from "@apiark/types";
import {
  openCollection as openCollectionApi,
  createRequest as createRequestApi,
  createFolder as createFolderApi,
  deleteItem as deleteItemApi,
  renameItem as renameItemApi,
  moveItem as moveItemApi,
  copyItem as copyItemApi,
  duplicateRequest as duplicateRequestApi,
  saveFolderOrder as saveFolderOrderApi,
  watchCollection,
  unwatchCollection,
  restoreFromTrash,
  checkCollectionVersion,
  migrateCollection as migrateCollectionApi,
} from "@/lib/tauri-api";
import { useUndoStore } from "./undo-store";

export function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}

export function getParentDir(p: string): string {
  const idx = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return idx <= 0 ? p : p.slice(0, idx);
}

export function getBaseName(p: string): string {
  const idx = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return idx === -1 ? p : p.slice(idx + 1);
}

export function isPathInside(child: string, parent: string): boolean {
  const c = normalizePath(child).toLowerCase();
  const p = normalizePath(parent).toLowerCase();
  return c === p || c.startsWith(p + "/");
}

/** Get the order key for a node (file stem for requests, folder name for folders). */
export function getOrderKey(node: CollectionNode): string {
  const path = node.path;
  const idx = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const name = idx === -1 ? path : path.substring(idx + 1);
  if (node.type === "request") {
    return name.replace(/\.(yaml|yml)$/i, "");
  }
  return name;
}

/** Find direct children of a collection or folder node by directory path. */
export function findDirChildren(nodes: CollectionNode[], targetDir: string): CollectionNode[] | null {
  const normTarget = normalizePath(targetDir);
  for (const node of nodes) {
    if (node.type === "request") continue;
    if (normalizePath(node.path) === normTarget) {
      return node.children;
    }
    const found = findDirChildren(node.children, targetDir);
    if (found) return found;
  }
  return null;
}

function replaceDirChildren(
  nodes: CollectionNode[],
  targetDir: string,
  nextChildren: CollectionNode[],
): CollectionNode[] {
  const normTarget = normalizePath(targetDir);
  return nodes.map((node) => {
    if (node.type === "request") return node;
    if (normalizePath(node.path) === normTarget) {
      return { ...node, children: nextChildren };
    }
    const updated = replaceDirChildren(node.children, targetDir, nextChildren);
    return updated === node.children ? node : { ...node, children: updated };
  });
}

function replacePathPrefix(fullPath: string, oldPrefix: string, newPrefix: string): string {
  const normFull = normalizePath(fullPath);
  const normOld = normalizePath(oldPrefix);
  const normNew = normalizePath(newPrefix);
  if (normFull.toLowerCase() === normOld.toLowerCase()) {
    return newPrefix;
  }
  if (normFull.toLowerCase().startsWith(normOld.toLowerCase() + "/")) {
    return normNew + normFull.slice(normOld.length);
  }
  return fullPath;
}

interface MigrationPrompt {
  path: string;
  status: VersionStatus;
}

export interface ClipboardItem {
  path: string;
  type: "request" | "folder";
  name: string;
  collectionPath: string;
}

interface CollectionState {
  collections: CollectionNode[];
  expandedPaths: Set<string>;
  /** Collections opened in read-only mode (version mismatch, user declined migration) */
  readOnlyPaths: Set<string>;
  /** Pending migration prompt — shown as a dialog */
  migrationPrompt: MigrationPrompt | null;
  /** Copied request or folder awaiting paste */
  clipboardItem: ClipboardItem | null;

  openCollection: (path: string) => Promise<void>;
  closeCollection: (path: string) => void;
  refreshCollection: (path: string) => Promise<void>;
  toggleExpand: (path: string) => void;
  expandPath: (path: string) => void;
  createRequest: (
    dir: string,
    filename: string,
    name: string,
    collectionPath: string,
  ) => Promise<string>;
  createFolder: (parent: string, name: string) => Promise<string>;
  duplicateRequest: (path: string, collectionPath: string) => Promise<string>;
  copyItemToClipboard: (item: ClipboardItem) => void;
  pasteItem: (targetDir: string, targetCollectionPath: string) => Promise<string | null>;
  moveItem: (
    sourcePath: string,
    targetDir: string,
    sourceCollectionPath: string,
    targetCollectionPath: string,
  ) => Promise<string>;
  deleteItem: (
    path: string,
    collectionName: string,
    collectionPath: string,
  ) => Promise<void>;
  deleteCollection: (
    path: string,
    name: string,
  ) => Promise<void>;
  renameItem: (
    path: string,
    newName: string,
    collectionPath: string,
  ) => Promise<string>;
  reorderItems: (
    parentDir: string,
    fromPath: string,
    toPath: string,
    collectionPath: string,
  ) => Promise<void>;
  reorderCollections: (fromPath: string, toPath: string) => void;
  undoLastAction: () => Promise<void>;
  dismissMigration: () => void;
  acceptMigration: () => Promise<void>;
  openReadOnly: () => Promise<void>;
}

// Track in-flight openCollection calls to prevent race-condition duplicates
const openingPaths = new Set<string>();

export const useCollectionStore = create<CollectionState>((set, get) => ({
  collections: [],
  expandedPaths: new Set<string>(),
  readOnlyPaths: new Set<string>(),
  migrationPrompt: null,
  clipboardItem: null,

  openCollection: async (path) => {
    // Don't open the same collection twice (or concurrently)
    const existing = get().collections.find(
      (c) => c.type === "collection" && c.path === path,
    );
    if (existing || openingPaths.has(path)) return;
    openingPaths.add(path);

    try {
      // Check version before opening
      const status = await checkCollectionVersion(path);

      if (status.isNewer) {
        // Collection was created with a newer version of ApiArk
        set({ migrationPrompt: { path, status } });
        return;
      }

      if (status.needsMigration) {
        // Collection needs migration — prompt user
        set({ migrationPrompt: { path, status } });
        return;
      }

      // Version matches — open normally
      const tree = await openCollectionApi(path);
      set((state) => ({
        collections: [...state.collections, tree],
        expandedPaths: new Set([...state.expandedPaths, path]),
      }));
      watchCollection(path).catch((err) =>
        console.warn("Failed to start file watcher:", err),
      );
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to open collection: ${err}`),
      );
      throw err;
    } finally {
      openingPaths.delete(path);
    }
  },

  dismissMigration: () => {
    set({ migrationPrompt: null });
  },

  acceptMigration: async () => {
    const prompt = get().migrationPrompt;
    if (!prompt) return;

    try {
      await migrateCollectionApi(prompt.path);
      set({ migrationPrompt: null });
      // Now open the migrated collection
      const tree = await openCollectionApi(prompt.path);
      set((state) => ({
        collections: [...state.collections, tree],
        expandedPaths: new Set([...state.expandedPaths, prompt.path]),
      }));
      watchCollection(prompt.path).catch((err) =>
        console.warn("Failed to start file watcher:", err),
      );
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Collection migration failed: ${err}`),
      );
    }
  },

  openReadOnly: async () => {
    const prompt = get().migrationPrompt;
    if (!prompt) return;

    try {
      set({ migrationPrompt: null });
      const tree = await openCollectionApi(prompt.path);
      set((state) => ({
        collections: [...state.collections, tree],
        expandedPaths: new Set([...state.expandedPaths, prompt.path]),
        readOnlyPaths: new Set([...state.readOnlyPaths, prompt.path]),
      }));
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to open collection: ${err}`),
      );
    }
  },

  closeCollection: (path) => {
    unwatchCollection(path).catch(() => {});
    set((state) => ({
      collections: state.collections.filter(
        (c) => !(c.type === "collection" && c.path === path),
      ),
    }));
    import("./environment-store").then(({ useEnvironmentStore }) => {
      useEnvironmentStore.getState().clearCollectionState(path);
    });
  },

  refreshCollection: async (path) => {
    try {
      const tree = await openCollectionApi(path);
      set((state) => ({
        collections: state.collections.map((c) =>
          c.type === "collection" && c.path === path ? tree : c,
        ),
      }));
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to refresh collection: ${err}`),
      );
    }
  },

  toggleExpand: (path) => {
    set((state) => {
      const newExpanded = new Set(state.expandedPaths);
      if (newExpanded.has(path)) {
        newExpanded.delete(path);
      } else {
        newExpanded.add(path);
      }
      return { expandedPaths: newExpanded };
    });
  },

  expandPath: (path) => {
    set((state) => {
      if (state.expandedPaths.has(path)) return state;
      const newExpanded = new Set(state.expandedPaths);
      newExpanded.add(path);
      return { expandedPaths: newExpanded };
    });
  },

  createRequest: async (dir, filename, name, collectionPath) => {
    const path = await createRequestApi(dir, filename, name);
    set((state) => {
      const next = new Set(state.expandedPaths);
      next.add(collectionPath);
      next.add(dir);
      return { expandedPaths: next };
    });
    await get().refreshCollection(collectionPath);
    return path;
  },

  createFolder: async (parent, name) => {
    const path = await createFolderApi(parent, name);
    const matching = get().collections.find(
      (c) => c.type === "collection" && isPathInside(parent, c.path),
    );
    set((state) => {
      const next = new Set(state.expandedPaths);
      next.add(parent);
      if (matching) next.add(matching.path);
      return { expandedPaths: next };
    });
    if (matching) {
      await get().refreshCollection(matching.path);
    }
    return path;
  },

  duplicateRequest: async (path, collectionPath) => {
    const newPath = await duplicateRequestApi(path);
    await get().refreshCollection(collectionPath);
    return newPath;
  },

  copyItemToClipboard: (item) => {
    set({ clipboardItem: item });
  },

  pasteItem: async (targetDir, targetCollectionPath) => {
    const item = get().clipboardItem;
    if (!item) return null;

    const newPath = await copyItemApi(item.path, targetDir);
    set((state) => {
      const next = new Set(state.expandedPaths);
      next.add(targetCollectionPath);
      next.add(targetDir);
      return { expandedPaths: next };
    });
    await get().refreshCollection(targetCollectionPath);
    return newPath;
  },

  moveItem: async (sourcePath, targetDir, sourceCollectionPath, targetCollectionPath) => {
    const newPath = await performMove(sourcePath, targetDir, sourceCollectionPath, targetCollectionPath, get, set);
    useUndoStore.getState().pushUndo({
      type: "move",
      oldPath: sourcePath,
      newPath,
      collectionPath: sourceCollectionPath,
      sourceCollectionPath,
      targetCollectionPath,
    });
    return newPath;
  },

  deleteItem: async (path, collectionName, collectionPath) => {
    // Close any open tab for this file before deleting, so the file
    // watcher doesn't show a "file deleted externally" conflict.
    const tabStore = (await import("@/stores/tab-store")).useTabStore;
    const openTab = tabStore.getState().tabs.find((t) => t.filePath === path);
    if (openTab) tabStore.getState().closeTab(openTab.id);

    const trashPath = await deleteItemApi(path, collectionName);
    useUndoStore.getState().pushUndo({
      type: "delete",
      path,
      collectionPath,
      collectionName,
      trashPath,
    });
    await get().refreshCollection(collectionPath);
  },

  deleteCollection: async (path, name) => {
    // 1. Close all tabs belonging to this collection
    const tabStore = (await import("@/stores/tab-store")).useTabStore;
    const tabsToClose = tabStore.getState().tabs.filter((t) => t.collectionPath === path);
    for (const tab of tabsToClose) {
      tabStore.getState().closeTab(tab.id);
    }
    // 2. Stop the file watcher and remove from sidebar
    get().closeCollection(path);
    // 3. Now delete the files (after watcher is stopped to avoid race conditions)
    const trashPath = await deleteItemApi(path, name);
    useUndoStore.getState().pushUndo({
      type: "delete",
      path,
      collectionPath: path,
      collectionName: name,
      trashPath,
    });
  },

  renameItem: async (path, newName, collectionPath) => {
    const oldName = getBaseName(path).replace(/\.(yaml|yml)$/i, "");
    const newPath = await renameItemApi(path, newName);
    const isCollectionRename = normalizePath(path) === normalizePath(collectionPath);

    // Update any open tabs pointing to old paths
    const { useTabStore } = await import("@/stores/tab-store");
    const tabStore = useTabStore.getState();

    if (isCollectionRename) {
      // Renaming the collection root folder — update all tabs in this collection
      useTabStore.setState((state) => ({
        tabs: state.tabs.map((t) => {
          if (!t.collectionPath || normalizePath(t.collectionPath) !== normalizePath(collectionPath)) {
            return t;
          }
          return {
            ...t,
            filePath: t.filePath ? replacePathPrefix(t.filePath, path, newPath) : t.filePath,
            collectionPath: newPath,
          };
        }),
      }));
      // Replace collection in-place with the new path instead of close+reopen,
      // to avoid race conditions with persistence and file watchers
      try {
        await unwatchCollection(collectionPath).catch(() => {});
        const tree = await openCollectionApi(newPath);
        set((state) => ({
          collections: state.collections.map((c) =>
            c.type === "collection" && c.path === collectionPath ? tree : c,
          ),
          expandedPaths: new Set(
            [...state.expandedPaths].map((p) => replacePathPrefix(p, collectionPath, newPath)),
          ),
        }));
        watchCollection(newPath).catch(() => {});
        // Persist the updated collections immediately
        useTabStore.getState().persistTabs();
      } catch (err) {
        // If reopen fails, try the close+open approach
        get().closeCollection(collectionPath);
        await get().openCollection(newPath);
      }
    } else {
      // Renaming a request or folder within a collection
      const openTab = tabStore.tabs.find(
        (t) => t.filePath && normalizePath(t.filePath) === normalizePath(path),
      );
      if (openTab) {
        useTabStore.setState((state) => ({
          tabs: state.tabs.map((t) =>
            t.id === openTab.id
              ? { ...t, filePath: newPath, name: newName, isDirty: false, conflictState: null }
              : t,
          ),
        }));
      }
      await get().refreshCollection(collectionPath);
    }

    useUndoStore.getState().pushUndo({
      type: "rename",
      oldPath: path,
      newPath,
      oldName,
      newName,
      collectionPath,
    });
    return newPath;
  },

  reorderItems: async (parentDir, fromPath, toPath, collectionPath) => {
    const previousCollections = get().collections;
    const siblings = findDirChildren(previousCollections, parentDir);
    if (!siblings) return;

    const fromIdx = siblings.findIndex(
      (n) => normalizePath(n.path) === normalizePath(fromPath),
    );
    const toIdx = siblings.findIndex(
      (n) => normalizePath(n.path) === normalizePath(toPath),
    );
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
    // Rust scan_directory always groups folders before requests
    if (siblings[fromIdx].type !== siblings[toIdx].type) return;

    const reordered = [...siblings];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    const order = reordered.map((n) => getOrderKey(n));

    // Optimistic update prevents snap-back flicker while IPC completes
    set((state) => ({
      collections: replaceDirChildren(state.collections, parentDir, reordered),
    }));

    try {
      const { markRecentlySaved } = await import("@/stores/tab-store");
      markRecentlySaved(`${normalizePath(parentDir)}/_folder.yaml`);
      await saveFolderOrderApi(parentDir, order);
      await get().refreshCollection(collectionPath);
    } catch (err) {
      set({ collections: previousCollections });
      throw err;
    }
  },

  reorderCollections: (fromPath, toPath) => {
    const normFrom = normalizePath(fromPath);
    const normTo = normalizePath(toPath);
    if (normFrom === normTo) return;

    const current = get().collections;
    const fromIdx = current.findIndex((c) => normalizePath(c.path) === normFrom);
    const toIdx = current.findIndex((c) => normalizePath(c.path) === normTo);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

    const reordered = [...current];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    set({ collections: reordered });

    import("@/stores/tab-store")
      .then(({ useTabStore }) => useTabStore.getState().persistTabs())
      .catch(() => {});
  },

  undoLastAction: async () => {
    const action = useUndoStore.getState().popUndo();
    if (!action) return;

    switch (action.type) {
      case "delete": {
        // Restore from trash to original parent directory
        const parentDir = getParentDir(action.path);
        await restoreFromTrash(action.trashPath, parentDir);
        await get().refreshCollection(action.collectionPath);
        break;
      }
      case "rename": {
        // Rename back to old name
        await renameItemApi(action.newPath, action.oldName);
        await get().refreshCollection(action.collectionPath);
        break;
      }
      case "move": {
        await performMove(
          action.newPath,
          getParentDir(action.oldPath),
          action.targetCollectionPath,
          action.sourceCollectionPath,
          get,
          set,
        );
        break;
      }
    }
  },
}));

async function performMove(
  sourcePath: string,
  targetDir: string,
  sourceCollectionPath: string,
  targetCollectionPath: string,
  get: () => CollectionState,
  set: (fn: (state: CollectionState) => Partial<CollectionState>) => void,
): Promise<string> {
  const { useTabStore, markRecentlySaved } = await import("@/stores/tab-store");
  const tabStore = useTabStore.getState();

  markRecentlySaved(sourcePath);
  for (const tab of tabStore.tabs) {
    if (tab.filePath && isPathInside(tab.filePath, sourcePath)) {
      markRecentlySaved(tab.filePath);
    }
  }

  const newPath = await moveItemApi(sourcePath, targetDir);
  markRecentlySaved(newPath);

  let activeMovedToTarget = false;
  useTabStore.setState((state) => ({
    tabs: state.tabs.map((t) => {
      if (!t.filePath) return t;
      if (
        normalizePath(t.filePath) === normalizePath(sourcePath) ||
        isPathInside(t.filePath, sourcePath)
      ) {
        if (t.id === state.activeTabId) activeMovedToTarget = true;
        const updatedFilePath = replacePathPrefix(t.filePath, sourcePath, newPath);
        markRecentlySaved(updatedFilePath);
        return {
          ...t,
          filePath: updatedFilePath,
          collectionPath: targetCollectionPath,
          conflictState: null,
        };
      }
      return t;
    }),
  }));

  useTabStore.getState().persistTabs();

  if (activeMovedToTarget && normalizePath(sourceCollectionPath) !== normalizePath(targetCollectionPath)) {
    import("./environment-store").then(({ useEnvironmentStore }) => {
      useEnvironmentStore.getState().loadEnvironments(targetCollectionPath);
    });
  }

  set((state) => {
    const next = new Set(state.expandedPaths);
    next.add(targetCollectionPath);
    next.add(targetDir);
    return { expandedPaths: next };
  });

  await get().refreshCollection(sourceCollectionPath);
  if (normalizePath(sourceCollectionPath) !== normalizePath(targetCollectionPath)) {
    await get().refreshCollection(targetCollectionPath);
  }

  return newPath;
}
