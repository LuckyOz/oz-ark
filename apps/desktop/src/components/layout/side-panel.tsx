import { useState, useEffect, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  useCollectionStore,
  normalizePath,
  isPathInside,
} from "@/stores/collection-store";
import {
  CollectionTree,
  type DragNodeData,
} from "@/components/collection/collection-tree";
import {
  InputDialog,
  ContextMenu,
  createRequestWithProtocol,
  type Protocol,
} from "@/components/collection/collection-dialogs";
import { ExportDialog } from "@/components/collection/export-dialog";
import { EnvironmentSelector } from "@/components/environment/environment-selector";
import { HistoryPanel } from "@/components/history/history-panel";
import {
  FolderOpen,
  FolderPlus,
  FilePlus,
  Download,
  Plus,
  Search,
  Trash2,
  X,
  Upload,
  FolderX,
  ChevronDown,
  ChevronRight,
  Folder,
  Globe,
  Pencil,
  Settings,
  Copy,
  ClipboardPaste,
  Check,
  Star,
  Terminal,
  GripVertical,
} from "lucide-react";
import {
  getDefaultCollectionsDir,
  isWeb,
  pickDirectory,
  pickFilesForBackend,
} from "@/lib/platform";
import { createCollection, saveEnvironment } from "@/lib/tauri-api";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  pointerWithin,
  closestCenter,
  type CollisionDetection,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { useEnvironmentStore } from "@/stores/environment-store";
import { useTabStore } from "@/stores/tab-store";
import { useSettingsStore } from "@/stores/settings-store";
import type { EnvironmentData, CollectionNode } from "@apiark/types";
import * as Dialog from "@radix-ui/react-dialog";
import type { ActivityView } from "./activity-bar";

export interface PendingEditEnv {
  collectionPath?: string | null;
  envName?: string | null;
  scope?: "shared" | "personal" | null;
  requestId: number;
}

interface SidePanelProps {
  activeView: ActivityView;
  panelRef?: React.RefObject<HTMLDivElement | null>;
  envSelectorRef?: React.RefObject<HTMLSelectElement | null>;
  pendingEditEnv?: PendingEditEnv | null;
  onConsumePendingEditEnv?: () => void;
  onOpenImport?: () => void;
}

export function SidePanel({
  activeView,
  panelRef,
  envSelectorRef,
  pendingEditEnv,
  onConsumePendingEditEnv,
  onOpenImport,
}: SidePanelProps) {
  const { t } = useTranslation();
  const titles: Record<ActivityView, string> = {
    collections: t("sidebar.collections"),
    environments: t("sidebar.environments"),
    history: t("history.title"),
  };

  const sidebarWidth = useSettingsStore((s) => s.settings.sidebarWidth);

  return (
    <div
      ref={panelRef}
      className="flex min-h-0 shrink-0 flex-col bg-[var(--color-surface)]"
      style={{ width: `${sidebarWidth}px` }}
    >
      {/* Panel header */}
      <div className="flex h-11 shrink-0 items-center px-4">
        <span className="text-sm font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
          {titles[activeView]}
        </span>
      </div>

      {/* Panel content */}
      <div className={`min-h-0 flex-1 ${activeView === "history" ? "overflow-hidden" : "overflow-y-auto"}`}>
        {activeView === "collections" && <CollectionsPanel onOpenImport={onOpenImport} />}
        {activeView === "environments" && (
          <EnvironmentsPanel
            envSelectorRef={envSelectorRef}
            pendingEditEnv={pendingEditEnv}
            onConsumePendingEditEnv={onConsumePendingEditEnv}
          />
        )}
        {activeView === "history" && <HistoryPanel />}
      </div>
    </div>
  );
}

interface DropCollectionData {
  kind: "collection";
  targetDir: string;
  collectionPath: string;
  collectionName: string;
}

const dndCollisionDetection: CollisionDetection = (args) => {
  const pointerHits = pointerWithin(args);
  if (pointerHits.length > 0) return pointerHits;

  const activeKind = (args.active.data.current as { kind?: string } | undefined)?.kind;
  if (activeKind === "collection") {
    const collectionContainers = args.droppableContainers.filter((c) =>
      String(c.id).startsWith("collection:"),
    );
    return closestCenter({ ...args, droppableContainers: collectionContainers });
  }
  return closestCenter(args);
};

function CollectionsPanel({ onOpenImport }: { onOpenImport?: () => void }) {
  const { t } = useTranslation();
  const {
    collections,
    openCollection,
    closeCollection,
    createFolder,
    moveItem,
    reorderItems,
    reorderCollections,
    expandPath,
    clipboardItem,
    pasteItem,
  } = useCollectionStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [newCollectionOpen, setNewCollectionOpen] = useState(false);
  const [collectionMenu, setCollectionMenu] = useState<{ x: number; y: number; path: string; name: string } | null>(null);
  const [deleteCollectionTarget, setDeleteCollectionTarget] = useState<{ path: string; name: string } | null>(null);
  const [defaultsPath, setDefaultsPath] = useState<string | null>(null);
  const [newRequestTarget, setNewRequestTarget] = useState<{ dir: string; collectionPath: string } | null>(null);
  const [newFolderTarget, setNewFolderTarget] = useState<{ dir: string } | null>(null);
  const [exportDialogState, setExportDialogState] = useState<{ open: boolean; collectionPath: string | null }>({
    open: false,
    collectionPath: null,
  });

  const [draggingData, setDraggingData] = useState<DragNodeData | DropCollectionData | null>(null);
  const [activeDropId, setActiveDropId] = useState<string | null>(null);
  const [collectionDropTarget, setCollectionDropTarget] = useState<{
    path: string;
    position: "before" | "after";
  } | null>(null);
  const expandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastHoveredExpandIdRef = useRef<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const clearExpandTimer = useCallback(() => {
    if (expandTimerRef.current) {
      clearTimeout(expandTimerRef.current);
      expandTimerRef.current = null;
    }
    lastHoveredExpandIdRef.current = null;
  }, []);

  useEffect(() => () => clearExpandTimer(), [clearExpandTimer]);

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as DragNodeData | DropCollectionData | undefined;
    setDraggingData(data ?? null);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) {
      setActiveDropId(null);
      setCollectionDropTarget(null);
      clearExpandTimer();
      return;
    }

    const activeData = active.data.current as DragNodeData | DropCollectionData | undefined;
    const overData = over.data.current as DragNodeData | DropCollectionData | undefined;
    if (!activeData || !overData) {
      setActiveDropId(null);
      setCollectionDropTarget(null);
      return;
    }

    if (activeData.kind === "collection") {
      setActiveDropId(null);
      clearExpandTimer();
      const targetColPath = overData.collectionPath;
      const fromIdx = collections.findIndex(
        (c) => normalizePath(c.path) === normalizePath(activeData.collectionPath),
      );
      const toIdx = collections.findIndex(
        (c) => normalizePath(c.path) === normalizePath(targetColPath),
      );
      if (fromIdx !== -1 && toIdx !== -1 && fromIdx !== toIdx) {
        setCollectionDropTarget({
          path: collections[toIdx].path,
          position: fromIdx < toIdx ? "after" : "before",
        });
      } else {
        setCollectionDropTarget(null);
      }
      return;
    }

    setCollectionDropTarget(null);

    let dropHighlightId: string | null = null;
    let autoExpandPath: string | null = null;

    if (overData.kind === "collection") {
      if (normalizePath(activeData.parentDir) !== normalizePath(overData.targetDir)) {
        dropHighlightId = overData.collectionPath;
        autoExpandPath = overData.collectionPath;
      }
    } else if (overData.kind === "node") {
      if (overData.node.type === "folder") {
        const isSelfOrChild = isPathInside(overData.node.path, activeData.node.path);
        const sameParent = normalizePath(activeData.parentDir) === normalizePath(overData.node.path);
        if (!isSelfOrChild && !sameParent) {
          dropHighlightId = overData.node.path;
          autoExpandPath = overData.node.path;
        }
      } else if (overData.node.type === "request") {
        if (normalizePath(activeData.parentDir) !== normalizePath(overData.parentDir)) {
          dropHighlightId = overData.parentDir;
        }
      }
    }

    setActiveDropId(dropHighlightId);

    if (autoExpandPath && lastHoveredExpandIdRef.current !== autoExpandPath) {
      clearExpandTimer();
      lastHoveredExpandIdRef.current = autoExpandPath;
      const targetToExpand = autoExpandPath;
      expandTimerRef.current = setTimeout(() => {
        expandPath(targetToExpand);
      }, 500);
    } else if (!autoExpandPath) {
      clearExpandTimer();
    }
  };

  const handleDragCancel = () => {
    setDraggingData(null);
    setActiveDropId(null);
    setCollectionDropTarget(null);
    clearExpandTimer();
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setDraggingData(null);
    setActiveDropId(null);
    setCollectionDropTarget(null);
    clearExpandTimer();

    if (!over || active.id === over.id) return;

    const activeData = active.data.current as DragNodeData | DropCollectionData | undefined;
    const overData = over.data.current as DragNodeData | DropCollectionData | undefined;
    if (!activeData || !overData) return;

    // 0. Reordering top-level collections
    if (activeData.kind === "collection") {
      reorderCollections(activeData.collectionPath, overData.collectionPath);
      return;
    }

    // 1. Dropped onto a Collection header
    if (overData.kind === "collection") {
      if (normalizePath(activeData.parentDir) === normalizePath(overData.targetDir)) return;
      try {
        await moveItem(
          activeData.node.path,
          overData.targetDir,
          activeData.collectionPath,
          overData.collectionPath,
        );
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore
            .getState()
            .showSuccess(`Moved "${activeData.node.name}" to ${overData.collectionName}`),
        );
      } catch (err) {
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore.getState().showError(`Failed to move item: ${err}`),
        );
      }
      return;
    }

    // 2. Dropped onto a Folder node -> move inside that folder
    if (overData.node.type === "folder") {
      if (isPathInside(overData.node.path, activeData.node.path)) return;
      if (normalizePath(activeData.parentDir) === normalizePath(overData.node.path)) return;
      try {
        await moveItem(
          activeData.node.path,
          overData.node.path,
          activeData.collectionPath,
          overData.collectionPath,
        );
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore
            .getState()
            .showSuccess(`Moved "${activeData.node.name}" to ${overData.node.name}`),
        );
      } catch (err) {
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore.getState().showError(`Failed to move item: ${err}`),
        );
      }
      return;
    }

    // 3. Dropped onto a Request node: reorder if same parentDir & request type, else move to its parentDir
    if (normalizePath(activeData.parentDir) === normalizePath(overData.parentDir)) {
      if (activeData.node.type !== overData.node.type) return;
      try {
        await reorderItems(
          activeData.parentDir,
          activeData.node.path,
          overData.node.path,
          activeData.collectionPath,
        );
      } catch (err) {
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore.getState().showError(`Failed to reorder items: ${err}`),
        );
      }
    } else {
      if (isPathInside(overData.parentDir, activeData.node.path)) return;
      try {
        await moveItem(
          activeData.node.path,
          overData.parentDir,
          activeData.collectionPath,
          overData.collectionPath,
        );
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore
            .getState()
            .showSuccess(`Moved "${activeData.node.name}" to ${overData.collectionName}`),
        );
      } catch (err) {
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore.getState().showError(`Failed to move item: ${err}`),
        );
      }
    }
  };

  const handleOpenFolder = async () => {
    try {
      const selected = await pickDirectory({ title: "Open Collection Folder" });
      if (selected) {
        await openCollection(selected);
      }
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to open folder: ${err}`),
      );
    }
  };

  return (
    <div className="flex flex-col gap-2 px-2 pb-2">
      {/* Top actions & search pinned above collection tree */}
      {collections.length > 0 && (
        <div className="sticky top-0 z-10 flex flex-col gap-2 bg-[var(--color-surface)] pb-1">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--color-border)] pb-2">
            <button
              type="button"
              onClick={() => setNewCollectionOpen(true)}
              className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
              title={t("sidebar.newCollection")}
            >
              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
              {t("sidebar.new")}
            </button>
            <button
              type="button"
              onClick={handleOpenFolder}
              className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
              title={t("sidebar.openFolder")}
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              {t("sidebar.open")}
            </button>
            {onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                title={t("sidebar.importCollection")}
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {t("sidebar.import")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setExportDialogState({ open: true, collectionPath: collections[0]?.path ?? null })}
              className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
              title={t("sidebar.exportCollection", "Export Collection")}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t("sidebar.export", "Export")}
            </button>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("apiark:open-curl-import"))}
              className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
              title={t("tabs.importCurl")}
            >
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              cURL
            </button>
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-muted)]" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("sidebar.search")}
              aria-label={t("sidebar.search")}
              className="w-full rounded-lg bg-[var(--color-elevated)] py-1.5 pl-8 pr-7 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-muted)] outline-none transition-colors focus:bg-[var(--color-card)] focus:ring-1 focus:ring-[var(--color-accent)]/50"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {collections.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-2 py-8 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--color-accent-glow)]">
            <FolderOpen className="h-6 w-6 text-[var(--color-accent)]" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-medium text-[var(--color-text-secondary)]">{t("sidebar.noCollections")}</p>
            <p className="mt-0.5 text-xs text-[var(--color-text-dimmed)]">
              {t("sidebar.noCollectionsDesc")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNewCollectionOpen(true)}
            className="flex cursor-pointer items-center gap-2 rounded-lg bg-[var(--color-accent)] px-4 py-2 text-xs font-medium text-white transition-all hover:brightness-110 active:scale-[0.98]"
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            {t("sidebar.newCollection")}
          </button>
          <button
            type="button"
            onClick={handleOpenFolder}
            className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border)] px-4 py-2 text-xs font-medium text-[var(--color-text-secondary)] transition-all hover:bg-[var(--color-elevated)]"
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            {t("sidebar.openFolder")}
          </button>
          {onOpenImport && (
            <button
              type="button"
              onClick={onOpenImport}
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border)] px-4 py-2 text-xs font-medium text-[var(--color-text-secondary)] transition-all hover:bg-[var(--color-elevated)]"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {t("sidebar.importCollection")}
            </button>
          )}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={dndCollisionDetection}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <SortableContext
            items={collections.map((c) => `collection:${c.path}`)}
            strategy={verticalListSortingStrategy}
          >
            {collections.map((collection) => (
              <CollectionHeader
                key={collection.path}
                collection={collection}
                canReorder={collections.length > 1 && !searchQuery.trim()}
                searchQuery={searchQuery}
                activeDropId={activeDropId}
                reorderIndicator={
                  collectionDropTarget && normalizePath(collectionDropTarget.path) === normalizePath(collection.path)
                    ? collectionDropTarget.position
                    : null
                }
                onNewRequest={(dir, colPath) => setNewRequestTarget({ dir, collectionPath: colPath })}
                onNewFolder={(dir) => setNewFolderTarget({ dir })}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setCollectionMenu({ x: e.clientX, y: e.clientY, path: collection.path, name: collection.name });
                }}
                onDelete={() => setDeleteCollectionTarget({ path: collection.path, name: collection.name })}
                onClose={() => closeCollection(collection.path)}
              />
            ))}
          </SortableContext>
          <DragOverlay>
            {draggingData && (
              <div className="flex items-center gap-1.5 rounded border border-[var(--color-accent)] bg-[var(--color-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--color-text-primary)] shadow-lg">
                {draggingData.kind === "collection" ? (
                  <>
                    <Folder className="h-3.5 w-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                    <span className="max-w-[180px] truncate">{draggingData.collectionName}</span>
                  </>
                ) : (
                  <>
                    {draggingData.node.type === "request" ? (
                      <span className="font-bold text-[var(--color-accent)]">
                        {draggingData.node.protocol === "graphql" || draggingData.node.isGraphql
                          ? "GQL"
                          : draggingData.node.protocol === "websocket"
                            ? "WS"
                            : draggingData.node.protocol === "sse"
                              ? "SSE"
                              : draggingData.node.protocol === "grpc"
                                ? "gRPC"
                                : draggingData.node.method}
                      </span>
                    ) : (
                      <Folder className="h-3.5 w-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                    )}
                    <span className="max-w-[180px] truncate">{draggingData.node.name}</span>
                  </>
                )}
              </div>
            )}
          </DragOverlay>
          {collectionMenu && (
            <ContextMenu
              x={collectionMenu.x}
              y={collectionMenu.y}
              onClose={() => setCollectionMenu(null)}
              items={[
                {
                  label: t("sidebar.newRequest"),
                  icon: FilePlus,
                  onClick: () => {
                    setNewRequestTarget({ dir: collectionMenu.path, collectionPath: collectionMenu.path });
                    setCollectionMenu(null);
                  },
                },
                {
                  label: t("sidebar.newFolder"),
                  icon: FolderPlus,
                  onClick: () => {
                    setNewFolderTarget({ dir: collectionMenu.path });
                    setCollectionMenu(null);
                  },
                },
                {
                  label: t("sidebar.paste", "Paste"),
                  icon: ClipboardPaste,
                  separatorBefore: true,
                  disabled: !clipboardItem,
                  onClick: () => {
                    const targetPath = collectionMenu.path;
                    setCollectionMenu(null);
                    pasteItem(targetPath, targetPath).catch((err: unknown) =>
                      import("@/stores/toast-store").then(({ useToastStore }) =>
                        useToastStore.getState().showError(`Failed to paste: ${err}`),
                      ),
                    );
                  },
                },
                {
                  label: `${t("sidebar.exportCollection", "Export Collection")}...`,
                  icon: Download,
                  separatorBefore: true,
                  onClick: () => {
                    setExportDialogState({ open: true, collectionPath: collectionMenu.path });
                    setCollectionMenu(null);
                  },
                },
                {
                  label: "Collection Defaults",
                  icon: Settings,
                  onClick: () => {
                    setDefaultsPath(collectionMenu.path);
                    setCollectionMenu(null);
                  },
                },
                {
                  label: t("sidebar.closeCollection"),
                  icon: FolderX,
                  separatorBefore: true,
                  onClick: () => {
                    closeCollection(collectionMenu.path);
                    setCollectionMenu(null);
                  },
                },
                {
                  label: t("sidebar.deleteCollection"),
                  icon: Trash2,
                  danger: true,
                  onClick: () => {
                    setDeleteCollectionTarget({ path: collectionMenu.path, name: collectionMenu.name });
                    setCollectionMenu(null);
                  },
                },
              ]}
            />
          )}
        </DndContext>
      )}

      <NewCollectionDialog
        open={newCollectionOpen}
        onOpenChange={setNewCollectionOpen}
        onCreated={openCollection}
      />

      <InputDialog
        open={!!newRequestTarget}
        onOpenChange={(v) => { if (!v) setNewRequestTarget(null); }}
        title={t("sidebar.newRequest")}
        placeholder={t("sidebar.requestNamePlaceholder", "Request name")}
        showProtocol
        onSubmit={(name, protocol?: Protocol) => {
          if (!newRequestTarget) return;
          void createRequestWithProtocol(
            newRequestTarget.dir,
            name,
            newRequestTarget.collectionPath,
            protocol,
          );
        }}
      />

      <InputDialog
        open={!!newFolderTarget}
        onOpenChange={(v) => { if (!v) setNewFolderTarget(null); }}
        title={t("sidebar.newFolder")}
        placeholder={t("sidebar.folderNamePlaceholder", "Folder name")}
        onSubmit={(name) => {
          if (!newFolderTarget) return;
          void createFolder(newFolderTarget.dir, name).catch((err) => {
            import("@/stores/toast-store").then(({ useToastStore }) =>
              useToastStore.getState().showError(`Failed to create folder: ${err}`),
            );
          });
        }}
      />

      <ExportDialog
        open={exportDialogState.open}
        onOpenChange={(v) => setExportDialogState((prev) => ({ ...prev, open: v }))}
        initialCollectionPath={exportDialogState.collectionPath}
      />

      {/* Delete collection confirmation */}
      <Dialog.Root open={!!deleteCollectionTarget} onOpenChange={(v) => { if (!v) setDeleteCollectionTarget(null); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-80 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--color-border)] bg-[var(--color-elevated)] p-5 shadow-2xl">
            <Dialog.Title className="mb-2 text-sm font-semibold text-[var(--color-text-primary)]">
              {t("confirmDelete.title")}
            </Dialog.Title>
            <p className="mb-5 text-sm text-[var(--color-text-secondary)]">
              Delete collection &ldquo;{deleteCollectionTarget?.name}&rdquo;? This will move the entire collection to trash.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteCollectionTarget(null)}
                className="rounded-lg px-4 py-1.5 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface)]"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (!deleteCollectionTarget) return;
                  const { path, name } = deleteCollectionTarget;
                  setDeleteCollectionTarget(null);
                  try {
                    await useCollectionStore.getState().deleteCollection(path, name);
                  } catch (err) {
                    import("@/stores/toast-store").then(({ useToastStore }) =>
                      useToastStore.getState().showError(`Failed to delete collection: ${err}`),
                    );
                  }
                }}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Collection Defaults Dialog */}
      {defaultsPath && (
        <CollectionDefaultsDialog
          collectionPath={defaultsPath}
          onClose={() => setDefaultsPath(null)}
        />
      )}
    </div>
  );
}

const DEFAULT_ENV_AUTO = "__auto__";
const toDefaultEnvSelect = (val: string | null | undefined): string =>
  val === null || val === undefined ? DEFAULT_ENV_AUTO : val;
const fromDefaultEnvSelect = (val: string): string | null =>
  val === DEFAULT_ENV_AUTO ? null : val;

function CollectionDefaultsDialog({
  collectionPath,
  onClose,
}: {
  collectionPath: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [authType, setAuthType] = useState<string>("none");
  const [token, setToken] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [apiKeyKey, setApiKeyKey] = useState("");
  const [apiKeyValue, setApiKeyValue] = useState("");
  const [defaultEnv, setDefaultEnv] = useState<string>(DEFAULT_ENV_AUTO);
  const [envOptions, setEnvOptions] = useState<EnvironmentData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    import("@/lib/tauri-api").then(({ getCollectionDefaults, loadEnvironments }) => {
      Promise.all([
        getCollectionDefaults(collectionPath),
        loadEnvironments(collectionPath).catch(() => [] as EnvironmentData[]),
      ])
        .then(([defaults, envs]) => {
          setEnvOptions(envs);
          setDefaultEnv(toDefaultEnvSelect(defaults.defaultEnvironment));
          if (defaults.auth) {
            const auth = defaults.auth as Record<string, unknown>;
            const type = (auth.type as string) ?? "none";
            setAuthType(type);
            if (type === "bearer") setToken((auth.token as string) ?? "");
            if (type === "basic") {
              setUsername((auth.username as string) ?? "");
              setPassword((auth.password as string) ?? "");
            }
            if (type === "api-key") {
              setApiKeyKey((auth.key as string) ?? "");
              setApiKeyValue((auth.value as string) ?? "");
            }
          }
          setLoading(false);
        })
        .catch(() => setLoading(false));
    });
  }, [collectionPath]);

  const handleSave = async () => {
    let auth: Record<string, unknown> = { type: "none" };
    if (authType === "bearer") auth = { type: "bearer", token };
    else if (authType === "basic") auth = { type: "basic", username, password };
    else if (authType === "api-key") auth = { type: "api-key", key: apiKeyKey, value: apiKeyValue, addTo: "header" };

    const nextDefaultEnv = fromDefaultEnvSelect(defaultEnv);
    const { getCollectionDefaults, updateCollectionDefaults } = await import("@/lib/tauri-api");
    const current = await getCollectionDefaults(collectionPath);
    await updateCollectionDefaults(collectionPath, {
      ...current,
      auth: auth as import("@apiark/types").AuthConfig,
      defaultEnvironment: nextDefaultEnv,
    });
    await useEnvironmentStore.getState().setDefaultEnvironment(collectionPath, nextDefaultEnv);
    onClose();
  };

  return (
    <Dialog.Root open onOpenChange={(v) => { if (!v) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[400px] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-6 shadow-2xl focus:outline-none">
          <Dialog.Title className="text-base font-semibold text-[var(--color-text-primary)]">
            Collection Defaults
          </Dialog.Title>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            Configure the default environment and inherited auth for requests in this collection.
          </p>

          {loading ? (
            <div className="py-8 text-center text-sm text-[var(--color-text-dimmed)]">Loading...</div>
          ) : (
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
                  Default Environment
                </label>
                <select
                  value={defaultEnv}
                  onChange={(e) => setDefaultEnv(e.target.value)}
                  className="w-full rounded bg-[var(--color-elevated)] px-3 py-1.5 text-sm text-[var(--color-text-primary)] outline-none"
                >
                  <option value={DEFAULT_ENV_AUTO}>Auto (first available)</option>
                  <option value="">{t("environment.noEnvironment")}</option>
                  {envOptions.map((env) => (
                    <option key={env.name} value={env.name}>
                      {env.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--color-text-muted)]">
                  {t("auth.type")}
                </label>
                <select
                  value={authType}
                  onChange={(e) => setAuthType(e.target.value)}
                  className="w-full rounded bg-[var(--color-elevated)] px-3 py-1.5 text-sm text-[var(--color-text-primary)] outline-none"
                >
                  <option value="none">{t("auth.none")}</option>
                  <option value="bearer">{t("auth.bearer")}</option>
                  <option value="basic">{t("auth.basic")}</option>
                  <option value="api-key">{t("auth.apiKey")}</option>
                </select>
              </div>

              {authType === "bearer" && (
                <input type="text" value={token} onChange={(e) => setToken(e.target.value)} placeholder={t("auth.token")}
                  className="w-full rounded bg-[var(--color-elevated)] px-3 py-1.5 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none" />
              )}
              {authType === "basic" && (
                <div className="space-y-2">
                  <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} placeholder={t("auth.username")}
                    className="w-full rounded bg-[var(--color-elevated)] px-3 py-1.5 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none" />
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t("auth.password")}
                    className="w-full rounded bg-[var(--color-elevated)] px-3 py-1.5 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none" />
                </div>
              )}
              {authType === "api-key" && (
                <div className="space-y-2">
                  <input type="text" value={apiKeyKey} onChange={(e) => setApiKeyKey(e.target.value)} placeholder="Header name"
                    className="w-full rounded bg-[var(--color-elevated)] px-3 py-1.5 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none" />
                  <input type="text" value={apiKeyValue} onChange={(e) => setApiKeyValue(e.target.value)} placeholder="Value"
                    className="w-full rounded bg-[var(--color-elevated)] px-3 py-1.5 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none" />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button onClick={onClose} className="rounded-lg px-4 py-1.5 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)]">
                  Cancel
                </button>
                <button onClick={handleSave} className="rounded-lg bg-[var(--color-accent)] px-4 py-1.5 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)]">
                  Save
                </button>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function CollectionHeader({
  collection,
  canReorder,
  searchQuery,
  activeDropId,
  reorderIndicator,
  onNewRequest,
  onNewFolder,
  onContextMenu,
  onDelete,
  onClose,
}: {
  collection: CollectionNode;
  canReorder: boolean;
  searchQuery: string;
  activeDropId: string | null;
  reorderIndicator: "before" | "after" | null;
  onNewRequest: (dir: string, collectionPath: string) => void;
  onNewFolder: (dir: string) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { expandedPaths, toggleExpand, renameItem } = useCollectionStore();
  const isExpanded = expandedPaths.has(collection.path);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  const dropData: DropCollectionData = {
    kind: "collection",
    targetDir: collection.path,
    collectionPath: collection.path,
    collectionName: collection.name,
  };
  const {
    attributes,
    listeners,
    setNodeRef: setDropRef,
    isDragging,
  } = useSortable({
    id: `collection:${collection.path}`,
    data: dropData,
    disabled: { draggable: !canReorder },
  });
  const isOverTarget = activeDropId === collection.path;

  const handleRename = () => {
    setRenameValue(collection.name);
    setRenaming(true);
  };

  const submitRename = async () => {
    setRenaming(false);
    if (!renameValue.trim() || renameValue === collection.name) return;
    try {
      await renameItem(collection.path, renameValue.trim(), collection.path);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to rename: ${err}`),
      );
    }
  };

  return (
    <div className={isDragging ? "opacity-50" : undefined}>
      <div
        ref={setDropRef}
        onContextMenu={onContextMenu}
        className={`group flex w-full items-center gap-1 rounded px-2 py-1 text-sm transition-colors ${
          isOverTarget
            ? "bg-[var(--color-accent)]/15 ring-1 ring-[var(--color-accent)]"
            : "hover:bg-[var(--color-elevated)]"
        } ${
          reorderIndicator === "before"
            ? "border-t-2 border-t-[var(--color-accent)]"
            : reorderIndicator === "after"
              ? "border-b-2 border-b-[var(--color-accent)]"
              : ""
        }`}
      >
        {canReorder && !renaming && (
          <button
            type="button"
            className="shrink-0 cursor-grab rounded p-0.5 opacity-0 group-hover:opacity-50 group-focus-within:opacity-50 hover:!opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            onClick={(e) => e.stopPropagation()}
            aria-label={t("sidebar.reorderCollection", "Reorder collection")}
            {...attributes}
            {...listeners}
          >
            <GripVertical className="h-3 w-3 text-[var(--color-text-muted)]" aria-hidden="true" />
          </button>
        )}
        {renaming ? (
          <>
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
            )}
            {isExpanded ? (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
            ) : (
              <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
            )}
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onBlur={submitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitRename();
                if (e.key === "Escape") setRenaming(false);
              }}
              className="min-w-0 flex-1 rounded bg-[var(--color-elevated)] px-1 text-sm text-[var(--color-text-primary)] outline-none ring-1 ring-blue-500"
              onClick={(e) => e.stopPropagation()}
            />
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => toggleExpand(collection.path)}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
              )}
              {isExpanded ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
              )}
              <span className="flex-1 truncate font-semibold text-[var(--color-text-primary)]">{collection.name}</span>
            </button>
            {isOverTarget && (
              <span className="shrink-0 rounded bg-[var(--color-accent)]/20 px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-accent)]">
                Drop here
              </span>
            )}
            <span className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNewRequest(collection.path, collection.path);
                }}
                className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                title={t("sidebar.newRequest")}
                aria-label={t("sidebar.newRequest")}
              >
                <FilePlus className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNewFolder(collection.path);
                }}
                className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                title={t("sidebar.newFolder")}
                aria-label={t("sidebar.newFolder")}
              >
                <FolderPlus className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRename();
                }}
                className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                title={t("common.rename")}
                aria-label={t("common.rename")}
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
                className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-red-500/20 hover:text-red-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                title={t("common.delete")}
                aria-label={t("common.delete")}
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                title={t("sidebar.closeCollection")}
                aria-label={t("sidebar.closeCollection")}
              >
                <FolderX className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          </>
        )}
      </div>
      {isExpanded && (
        <CollectionTree
          nodes={
            collection.type === "collection"
              ? collection.children
              : [collection]
          }
          collectionPath={collection.path}
          collectionName={collection.name}
          searchQuery={searchQuery}
          externalDnd
          activeDropId={activeDropId}
          baseDepth={1}
        />
      )}
    </div>
  );
}

function NewCollectionDialog({
  open: isOpen,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (path: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [parentDir, setParentDir] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isOpen && isWeb() && !parentDir) {
      void getDefaultCollectionsDir().then(setParentDir).catch(() => {});
    }
  }, [isOpen, parentDir]);

  const handleOpenChange = (v: boolean) => {
    if (v) {
      setName("");
      setParentDir("");
      setError("");
    }
    onOpenChange(v);
  };

  const handlePickFolder = async () => {
    try {
      const selected = await pickDirectory({ title: "Select Parent Folder" });
      if (selected) setParentDir(selected);
    } catch { /* cancelled */ }
  };

  const handleCreate = async () => {
    if (!name.trim() || !parentDir) return;
    setCreating(true);
    setError("");
    try {
      const path = await createCollection(parentDir, name.trim());
      await onCreated(path);
      onOpenChange(false);
    } catch (err) {
      setError(String(err));
    } finally {
      setCreating(false);
    }
  };

  const canCreate = name.trim() && parentDir && !creating;

  return (
    <Dialog.Root open={isOpen} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
            <Dialog.Title className="text-sm font-medium text-[var(--color-text-primary)]">
              {t("sidebar.newCollection")}
            </Dialog.Title>
            <Dialog.Close className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)]">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="space-y-4 p-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)]">
                {t("sidebar.collectionName")}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("sidebar.collectionNamePlaceholder")}
                autoFocus
                className="w-full rounded bg-[var(--color-elevated)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canCreate) handleCreate();
                }}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)]">
                {t("sidebar.location")}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={parentDir}
                  readOnly
                  placeholder={t("common.browse")}
                  className="flex-1 truncate rounded bg-[var(--color-elevated)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none"
                />
                <button
                  onClick={handlePickFolder}
                  className="shrink-0 rounded bg-[var(--color-elevated)] px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-border)]"
                >
                  {t("common.browse")}
                </button>
              </div>
              {name.trim() && parentDir && (
                <p className="truncate text-[11px] text-[var(--color-text-dimmed)]">
                  Will create: {parentDir}/{name.trim().toLowerCase().replace(/\s+/g, "-")}
                </p>
              )}
            </div>

            {error && (
              <p className="text-xs text-red-400">{error}</p>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--color-border)] px-4 py-3">
            <Dialog.Close className="rounded px-3 py-1.5 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-elevated)]">
              {t("common.cancel")}
            </Dialog.Close>
            <button
              onClick={handleCreate}
              disabled={!canCreate}
              className="rounded bg-[var(--color-accent)] px-4 py-1.5 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
            >
              {creating ? t("sidebar.creating") : t("common.create")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function EnvironmentsPanel({
  envSelectorRef,
  pendingEditEnv,
  onConsumePendingEditEnv,
}: {
  envSelectorRef?: React.RefObject<HTMLSelectElement | null>;
  pendingEditEnv?: PendingEditEnv | null;
  onConsumePendingEditEnv?: () => void;
}) {
  const { t } = useTranslation();
  const {
    environments,
    activeEnvironmentName,
    activeCollectionPath,
    defaultEnvByCollection,
    runtimeOverrides,
    setActiveEnvironment,
    setDefaultEnvironment,
    deleteEnvironment,
    loadEnvironments,
    removeRuntimeOverride,
    clearRuntimeOverrides,
  } = useEnvironmentStore();
  const { collections } = useCollectionStore();
  const activeTabCollectionPath = useTabStore((s) => {
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    return tab?.collectionPath ?? null;
  });
  const [editingEnv, setEditingEnv] = useState<EnvironmentData | null>(null);
  const [newEnvOpen, setNewEnvOpen] = useState(false);
  const [deleteEnvTarget, setDeleteEnvTarget] = useState<EnvironmentData | null>(null);
  const [copiedRuntimeKey, setCopiedRuntimeKey] = useState<string | null>(null);

  const openCollections = collections.filter((c) => c.type === "collection");
  const collectionPath =
    (activeCollectionPath && openCollections.some((c) => c.path === activeCollectionPath)
      ? activeCollectionPath
      : null) ??
    (activeTabCollectionPath && openCollections.some((c) => c.path === activeTabCollectionPath)
      ? activeTabCollectionPath
      : null) ??
    openCollections[0]?.path ??
    null;

  // Load environments when panel mounts or active collection changes
  useEffect(() => {
    if (collectionPath && collectionPath !== activeCollectionPath) {
      loadEnvironments(collectionPath);
    }
  }, [collectionPath, activeCollectionPath, loadEnvironments]);

  // Open EnvironmentEditor directly when triggered from StatusBar Edit Env
  useEffect(() => {
    if (!pendingEditEnv) return;
    const targetCol = pendingEditEnv.collectionPath ?? collectionPath;
    if (!targetCol) {
      onConsumePendingEditEnv?.();
      return;
    }
    if (activeCollectionPath !== targetCol) {
      void loadEnvironments(targetCol);
      return;
    }
    if (pendingEditEnv.envName) {
      const matched =
        environments.find(
          (e) =>
            e.name === pendingEditEnv.envName &&
            (!pendingEditEnv.scope || e.scope === pendingEditEnv.scope),
        ) ?? environments.find((e) => e.name === pendingEditEnv.envName);
      setEditingEnv(matched ?? null);
    } else {
      setEditingEnv(null);
    }
    onConsumePendingEditEnv?.();
  }, [pendingEditEnv, collectionPath, activeCollectionPath, environments, loadEnvironments, onConsumePendingEditEnv]);

  const handleSave = async (env: EnvironmentData) => {
    if (!collectionPath) return;
    try {
      await saveEnvironment(collectionPath, env);
      await loadEnvironments(collectionPath);
      setEditingEnv(null);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to save environment: ${err}`),
      );
    }
  };

  const handleImportEnv = async () => {
    if (!collectionPath) return;
    try {
      const selected = await pickFilesForBackend({
        filters: [{ name: "Postman Environment", extensions: ["json"] }],
        accept: ".json",
        multiple: true,
      });
      if (!selected) return;
      const files = Array.isArray(selected) ? selected : [selected];
      const { importEnvironment } = await import("@/lib/tauri-api");
      let imported = 0;
      for (const file of files) {
        try {
          await importEnvironment(file, collectionPath);
          imported++;
        } catch (err) {
          import("@/stores/toast-store").then(({ useToastStore }) =>
            useToastStore.getState().showWarning(`Skipped ${file.split("/").pop()}: ${err}`),
          );
        }
      }
      if (imported > 0) {
        await loadEnvironments(collectionPath);
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore.getState().showSuccess(`Imported ${imported} environment${imported > 1 ? "s" : ""}`),
        );
      }
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to import: ${err}`),
      );
    }
  };

  const handleCreateNew = async (name: string) => {
    if (!collectionPath) return;
    const env: EnvironmentData = { name, variables: {}, secrets: [] };
    try {
      await saveEnvironment(collectionPath, env);
      await loadEnvironments(collectionPath);
      setActiveEnvironment(name);
      setNewEnvOpen(false);
      // Open editor for the new environment
      setEditingEnv(env);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to create environment: ${err}`),
      );
    }
  };

  if (!collectionPath) {
    const handleOpenFolder = async () => {
      try {
        const selected = await pickDirectory({ title: "Open Collection Folder" });
        if (selected) {
          await useCollectionStore.getState().openCollection(selected);
        }
      } catch (err) {
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore.getState().showError(`Failed to open folder: ${err}`),
        );
      }
    };

    return (
      <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-400/10">
          <Globe className="h-6 w-6 text-emerald-400" />
        </div>
        <div>
          <p className="text-sm font-medium text-[var(--color-text-secondary)]">{t("sidebar.noCollections")}</p>
          <p className="mt-0.5 text-xs text-[var(--color-text-dimmed)]">
            {t("sidebar.openCollectionFirst")}
          </p>
        </div>
        <button
          onClick={handleOpenFolder}
          className="flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-4 py-2 text-xs font-medium text-white transition-all hover:brightness-110 active:scale-[0.98]"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          {t("sidebar.openCollection")}
        </button>
      </div>
    );
  }

  const defaultEnvName = collectionPath
    ? defaultEnvByCollection[collectionPath] ?? null
    : null;

  const handleConfirmDeleteEnv = async () => {
    if (!collectionPath || !deleteEnvTarget) return;
    const target = deleteEnvTarget;
    setDeleteEnvTarget(null);
    try {
      await deleteEnvironment(collectionPath, target.name, target.scope);
      if (editingEnv?.name === target.name && editingEnv?.scope === target.scope) {
        setEditingEnv(null);
      }
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showSuccess(`Removed environment "${target.name}"`),
      );
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to remove environment: ${err}`),
      );
    }
  };

  const handleToggleDefaultEnv = async (name: string) => {
    if (!collectionPath) return;
    const nextDefault = defaultEnvName === name ? null : name;
    try {
      await setDefaultEnvironment(collectionPath, nextDefault);
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showSuccess(
          nextDefault
            ? `Default environment set to "${nextDefault}"`
            : "Cleared default environment",
        ),
      );
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to set default environment: ${err}`),
      );
    }
  };

  const deleteEnvConfirmDialog = (
    <Dialog.Root open={!!deleteEnvTarget} onOpenChange={(v) => { if (!v) setDeleteEnvTarget(null); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-80 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--color-border)] bg-[var(--color-elevated)] p-5 shadow-2xl">
          <Dialog.Title className="mb-2 text-sm font-semibold text-[var(--color-text-primary)]">
            Remove Environment
          </Dialog.Title>
          <p className="mb-5 text-sm text-[var(--color-text-secondary)]">
            Remove environment &ldquo;{deleteEnvTarget?.name}&rdquo;? Its YAML file will be deleted from disk.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteEnvTarget(null)}
              className="rounded-lg px-4 py-1.5 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmDeleteEnv}
              className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-700"
            >
              Remove
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );

  // Editing an environment — show variable editor
  if (editingEnv) {
    return (
      <>
        <EnvironmentEditor
          env={editingEnv}
          isDefault={defaultEnvName === editingEnv.name}
          onToggleDefault={() => handleToggleDefaultEnv(editingEnv.name)}
          onSave={handleSave}
          onDelete={() => setDeleteEnvTarget(editingEnv)}
          onBack={() => setEditingEnv(null)}
        />
        {deleteEnvConfirmDialog}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-2 px-3 py-2">
      {/* Collection switcher when multiple collections are open */}
      {openCollections.length > 1 && (
        <select
          value={collectionPath}
          onChange={(e) => {
            setEditingEnv(null);
            loadEnvironments(e.target.value);
          }}
          className="w-full rounded bg-[var(--color-elevated)] px-2 py-1.5 text-xs text-[var(--color-text-secondary)] outline-none focus:ring-1 focus:ring-blue-500"
        >
          {openCollections.map((col) => (
            <option key={col.path} value={col.path}>
              {col.name}
            </option>
          ))}
        </select>
      )}

      {/* Environment selector */}
      <EnvironmentSelector ref={envSelectorRef} />

      {/* Default environment per collection */}
      <div className="flex items-center justify-between gap-2 rounded bg-[var(--color-elevated)]/60 px-2 py-1">
        <span className="shrink-0 text-[11px] text-[var(--color-text-muted)]">
          Default Env
        </span>
        <select
          aria-label="Default environment for collection"
          value={toDefaultEnvSelect(defaultEnvName)}
          onChange={(e) => {
            const nextVal = fromDefaultEnvSelect(e.target.value);
            void setDefaultEnvironment(collectionPath, nextVal).catch((err) => {
              import("@/stores/toast-store").then(({ useToastStore }) =>
                useToastStore.getState().showError(`Failed to set default environment: ${err}`),
              );
            });
          }}
          className="min-w-0 flex-1 rounded bg-[var(--color-elevated)] px-1.5 py-1 text-xs text-[var(--color-text-primary)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
        >
          <option value={DEFAULT_ENV_AUTO}>Auto (first available)</option>
          <option value="">{t("environment.noEnvironment")}</option>
          {environments.map((env) => (
            <option key={env.name} value={env.name}>
              {env.name}
            </option>
          ))}
        </select>
      </div>

      {/* Environment list with edit, default, and remove buttons */}
      <div className="mt-2 space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--color-text-dimmed)]">
            {t("sidebar.environments")}
          </span>
          <div className="flex items-center gap-0.5">
            <button
              onClick={handleImportEnv}
              className="rounded p-1 text-[var(--color-text-dimmed)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-secondary)]"
              title={t("sidebar.importEnvironment")}
            >
              <Upload className="h-4 w-4" />
            </button>
            <button
              onClick={() => setNewEnvOpen(true)}
              className="rounded p-1 text-[var(--color-text-dimmed)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-secondary)]"
              title={t("sidebar.newEnvironment")}
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {environments.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-4">
            <p className="text-xs text-[var(--color-text-dimmed)]">
              {t("sidebar.noEnvironmentsYet")}
            </p>
            <button
              onClick={() => setNewEnvOpen(true)}
              className="flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-xs font-medium text-white transition-all hover:brightness-110 active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("sidebar.newEnvironment")}
            </button>
          </div>
        ) : (
          environments.map((env) => {
            const isDefault = defaultEnvName === env.name;
            return (
              <div
                key={`${env.scope ?? "shared"}:${env.name}`}
                className={`group flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors ${
                  activeEnvironmentName === env.name
                    ? "bg-[var(--color-accent)]/10 text-[var(--color-accent)]"
                    : "text-[var(--color-text-primary)] hover:bg-[var(--color-elevated)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setEditingEnv(env)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-1.5 py-0.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                >
                  <div className="flex min-w-0 items-center gap-1.5 truncate">
                    <span className="truncate">{env.name}</span>
                    {isDefault && (
                      <span className="shrink-0 rounded bg-emerald-500/15 px-1 py-0.5 text-[8px] font-bold text-emerald-400">
                        DEFAULT
                      </span>
                    )}
                    {env.scope === "personal" && (
                      <span className="shrink-0 rounded bg-amber-500/15 px-1 py-0.5 text-[8px] font-bold text-amber-400">
                        LOCAL
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 text-[10px] text-[var(--color-text-dimmed)]">
                    {Object.keys(env.variables).length} vars
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleDefaultEnv(env.name)}
                  aria-pressed={isDefault}
                  aria-label={isDefault ? `Clear default ${env.name}` : `Set ${env.name} as default`}
                  title={isDefault ? "Clear default environment" : "Set as default environment"}
                  className={`shrink-0 rounded p-1 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)] ${
                    isDefault
                      ? "text-amber-400 hover:bg-[var(--color-surface)]"
                      : "text-[var(--color-text-dimmed)] opacity-60 hover:bg-[var(--color-surface)] hover:text-amber-400 group-hover:opacity-100"
                  }`}
                >
                  <Star className={`h-3.5 w-3.5 ${isDefault ? "fill-current" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteEnvTarget(env)}
                  aria-label={`Remove ${env.name}`}
                  title={`Remove ${env.name}`}
                  className="shrink-0 rounded p-1 text-[var(--color-text-dimmed)] opacity-60 transition-colors hover:bg-[var(--color-surface)] hover:text-red-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)] group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Runtime variables stored in memory via ark.env.set() */}
      <div className="mt-2 space-y-1.5 border-t border-[var(--color-border)] pt-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--color-text-muted)]">
            Runtime Variables ({Object.keys(runtimeOverrides).length})
          </span>
          {Object.keys(runtimeOverrides).length > 0 && (
            <button
              type="button"
              onClick={clearRuntimeOverrides}
              className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
              aria-label="Clear all runtime variables"
            >
              Clear
            </button>
          )}
        </div>

        {Object.keys(runtimeOverrides).length === 0 ? (
          <p className="text-[11px] text-[var(--color-text-muted)]">
            No runtime variables in memory. Set values via <code className="font-mono">ark.env.set()</code>.
          </p>
        ) : (
          <div className="space-y-1">
            {Object.entries(runtimeOverrides).map(([key, value]) => (
              <div
                key={key}
                className="flex items-center justify-between gap-1.5 rounded-md bg-[var(--color-elevated)] px-2 py-1"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-[11px] font-medium text-[var(--color-text-primary)]">
                    {key}
                  </div>
                  <div
                    className="truncate font-mono text-[11px] text-[var(--color-text-secondary)]"
                    title={value}
                  >
                    {value}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(value);
                      setCopiedRuntimeKey(key);
                      setTimeout(() => setCopiedRuntimeKey((prev) => (prev === key ? null : prev)), 1500);
                    }}
                    className="cursor-pointer rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                    aria-label={`Copy ${key}`}
                    title={`Copy ${key}`}
                  >
                    {copiedRuntimeKey === key ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeRuntimeOverride(key)}
                    className="cursor-pointer rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                    aria-label={`Remove ${key}`}
                    title={`Remove ${key}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* New environment dialog */}
      <NewEnvironmentDialog
        open={newEnvOpen}
        onOpenChange={setNewEnvOpen}
        onCreate={handleCreateNew}
      />
      {deleteEnvConfirmDialog}
    </div>
  );
}

function EnvironmentEditor({
  env,
  isDefault,
  onToggleDefault,
  onSave,
  onDelete,
  onBack,
}: {
  env: EnvironmentData;
  isDefault: boolean;
  onToggleDefault: () => void;
  onSave: (env: EnvironmentData) => void;
  onDelete: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(env.name);
  const [variables, setVariables] = useState<{ key: string; value: string }[]>(
    () => {
      const entries = Object.entries(env.variables).map(([key, value]) => ({ key, value }));
      if (entries.length === 0) entries.push({ key: "", value: "" });
      return entries;
    },
  );

  const [scope, setScope] = useState<"shared" | "personal">(env.scope ?? "shared");

  const handleSave = () => {
    const vars: Record<string, string> = {};
    for (const v of variables) {
      if (v.key.trim()) vars[v.key.trim()] = v.value;
    }
    onSave({ ...env, name: name.trim() || env.name, variables: vars, scope });
  };

  const updateVar = (index: number, field: "key" | "value", val: string) => {
    setVariables((prev) => prev.map((v, i) => (i === index ? { ...v, [field]: val } : v)));
  };

  const addVar = () => {
    setVariables((prev) => [...prev, { key: "", value: "" }]);
  };

  const removeVar = (index: number) => {
    setVariables((prev) => {
      if (prev.length <= 1) return [{ key: "", value: "" }];
      return prev.filter((_, i) => i !== index);
    });
  };

  return (
    <div className="flex flex-col gap-2 px-3 py-2">
      {/* Header */}
      <div className="flex items-center gap-2">
        <button
          onClick={onBack}
          className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 flex-1 truncate rounded bg-transparent px-1 text-sm font-medium text-[var(--color-text-primary)] outline-none focus:bg-[var(--color-elevated)] focus:ring-1 focus:ring-[var(--color-accent)]"
        />
        <button
          type="button"
          onClick={onToggleDefault}
          aria-pressed={isDefault}
          aria-label={isDefault ? `Clear default ${env.name}` : `Set ${env.name} as default`}
          title={isDefault ? "Clear default environment" : "Set as default environment"}
          className={`shrink-0 rounded p-1 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)] ${
            isDefault
              ? "text-amber-400 hover:bg-[var(--color-elevated)]"
              : "text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-amber-400"
          }`}
        >
          <Star className={`h-3.5 w-3.5 ${isDefault ? "fill-current" : ""}`} />
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Remove ${env.name}`}
          title={`Remove ${env.name}`}
          className="shrink-0 rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-red-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={handleSave}
          className="shrink-0 rounded bg-[var(--color-accent)] px-2.5 py-1 text-xs font-medium text-white hover:bg-[var(--color-accent-hover)]"
        >
          {t("common.save")}
        </button>
      </div>

      {/* Scope toggle */}
      <div className="flex items-center gap-2 rounded bg-[var(--color-elevated)] px-2 py-1.5">
        <span className="text-[10px] text-[var(--color-text-dimmed)]">Scope:</span>
        <button
          onClick={() => setScope("shared")}
          className={`rounded px-2 py-0.5 text-[10px] font-medium ${
            scope === "shared"
              ? "bg-blue-500/20 text-blue-400"
              : "text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]"
          }`}
        >
          Shared
        </button>
        <button
          onClick={() => setScope("personal")}
          className={`rounded px-2 py-0.5 text-[10px] font-medium ${
            scope === "personal"
              ? "bg-amber-500/20 text-amber-400"
              : "text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]"
          }`}
        >
          Personal
        </button>
      </div>

      {/* Variables */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--color-text-dimmed)]">
            {t("environment.variables")}
          </span>
        </div>

        {variables.map((v, i) => (
          <div key={i} className="flex gap-1">
            <input
              type="text"
              value={v.key}
              onChange={(e) => updateVar(i, "key", e.target.value)}
              placeholder={t("request.key")}
              className="min-w-0 flex-1 basis-0 rounded bg-[var(--color-elevated)] px-2 py-1 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
            />
            <input
              type="text"
              value={v.value}
              onChange={(e) => updateVar(i, "value", e.target.value)}
              placeholder={t("request.value")}
              className="min-w-0 flex-1 basis-0 rounded bg-[var(--color-elevated)] px-2 py-1 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
            />
            <button
              onClick={() => removeVar(i)}
              className="shrink-0 rounded p-1 text-[var(--color-text-dimmed)] hover:bg-[var(--color-elevated)] hover:text-red-400"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}

        <button
          onClick={addVar}
          className="flex items-center gap-1 text-xs text-[var(--color-text-dimmed)] hover:text-[var(--color-text-secondary)]"
        >
          <Plus className="h-3 w-3" /> {t("sidebar.addVariable")}
        </button>
      </div>
    </div>
  );
}

function NewEnvironmentDialog({
  open: isOpen,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");

  const handleOpenChange = (v: boolean) => {
    if (v) setName("");
    onOpenChange(v);
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[360px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
            <Dialog.Title className="text-sm font-medium text-[var(--color-text-primary)]">
              {t("sidebar.newEnvironment")}
            </Dialog.Title>
            <Dialog.Close className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)]">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>
          <div className="p-4">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Development, Staging, Production"
              autoFocus
              className="w-full rounded bg-[var(--color-elevated)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
              onKeyDown={(e) => {
                if (e.key === "Enter" && name.trim()) onCreate(name.trim());
              }}
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-[var(--color-border)] px-4 py-3">
            <Dialog.Close className="rounded px-3 py-1.5 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-elevated)]">
              {t("common.cancel")}
            </Dialog.Close>
            <button
              onClick={() => name.trim() && onCreate(name.trim())}
              disabled={!name.trim()}
              className="rounded bg-[var(--color-accent)] px-4 py-1.5 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
            >
              {t("common.create")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
