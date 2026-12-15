import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CollectionNode, CollectionDefaults, HttpMethod } from "@apiark/types";
import { useCollectionStore, getOrderKey, normalizePath, isPathInside } from "@/stores/collection-store";
import { useTabStore } from "@/stores/tab-store";
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  FilePlus,
  FolderPlus,
  Trash2,
  Pencil,
  Download,
  GripVertical,
  Cookie,
  X,
  FolderX,
  Copy,
  CopyPlus,
  ClipboardPaste,
} from "lucide-react";
import { getCollectionDefaults, updateCollectionDefaults } from "@/lib/tauri-api";
import * as Dialog from "@radix-ui/react-dialog";
import { CookieJarDialog } from "@/components/collection/cookie-jar-dialog";
import { exportCollectionToFile } from "@/lib/export-collection";
import {
  InputDialog,
  ConfirmDialog,
  ContextMenu,
  createRequestWithProtocol,
  type Protocol,
} from "@/components/collection/collection-dialogs";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useVirtualizer } from "@tanstack/react-virtual";

// Global event to ensure only one context menu is open at a time
const CLOSE_ALL_MENUS = "collection-tree:close-all-menus";

const METHOD_COLORS: Record<HttpMethod, string> = {
  GET: "text-green-500",
  POST: "text-yellow-500",
  PUT: "text-blue-500",
  PATCH: "text-purple-500",
  DELETE: "text-red-500",
  HEAD: "text-cyan-500",
  OPTIONS: "text-gray-500",
};

// ── Flat node type for virtualization ──

export interface FlatNode {
  node: CollectionNode;
  depth: number;
  collectionPath: string;
  collectionName: string;
  /** Parent directory path for DnD sibling grouping */
  parentDir: string;
}

export interface DragNodeData {
  kind: "node";
  node: CollectionNode;
  collectionPath: string;
  collectionName: string;
  parentDir: string;
}

// ── Utility functions ──

export { getOrderKey };

/** Fuzzy subsequence match with scoring.
 * Returns a score > 0 if query is a fuzzy match for text, 0 otherwise.
 * Bonuses for consecutive matches and word-boundary matches. */
function fuzzyScore(text: string, query: string): number {
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  let score = 0;
  let ti = 0;
  let prevMatched = false;
  for (let qi = 0; qi < q.length; qi++) {
    let found = false;
    while (ti < t.length) {
      if (t[ti] === q[qi]) {
        score += 1;
        // Consecutive match bonus
        if (prevMatched) score += 2;
        // Word boundary bonus (start of string, after space/hyphen/underscore)
        if (ti === 0 || /[\s\-_/.]/.test(t[ti - 1])) score += 3;
        prevMatched = true;
        ti++;
        found = true;
        break;
      }
      prevMatched = false;
      ti++;
    }
    if (!found) return 0;
  }
  return score;
}

/** Check if a node or its children match a search query (fuzzy) */
function nodeMatchesSearch(node: CollectionNode, query: string): boolean {
  if (!query) return true;
  if (fuzzyScore(node.name, query) > 0) return true;
  if (node.type !== "request" && node.children.length > 0) {
    return node.children.some((child) => nodeMatchesSearch(child, query));
  }
  return false;
}

/** Flatten the tree into a virtual list, respecting expanded state and search */
function flattenTree(
  nodes: CollectionNode[],
  expandedPaths: Set<string>,
  collectionPath: string,
  collectionName: string,
  searchQuery: string,
  depth: number,
  parentDir: string,
  result: FlatNode[],
): void {
  const filtered = searchQuery
    ? nodes.filter((n) => nodeMatchesSearch(n, searchQuery))
    : nodes;

  for (const node of filtered) {
    result.push({ node, depth, collectionPath, collectionName, parentDir });

    if (node.type !== "request") {
      const isExpanded = expandedPaths.has(node.path) || !!searchQuery;
      if (isExpanded && node.children.length > 0) {
        flattenTree(
          node.children,
          expandedPaths,
          collectionPath,
          node.type === "collection" ? node.name : collectionName,
          searchQuery,
          depth + 1,
          node.path,
          result,
        );
      }
    }
  }
}

// ── Main component ──

interface CollectionTreeProps {
  nodes: CollectionNode[];
  collectionPath: string;
  collectionName: string;
  searchQuery?: string;
  parentRef?: React.RefObject<HTMLDivElement | null>;
  externalDnd?: boolean;
  activeDropId?: string | null;
  baseDepth?: number;
}

const ROW_HEIGHT = 28;

export function CollectionTree({
  nodes,
  collectionPath,
  collectionName,
  searchQuery = "",
  parentRef: externalParentRef,
  externalDnd = false,
  activeDropId = null,
  baseDepth = 0,
}: CollectionTreeProps) {
  const { expandedPaths, reorderItems } = useCollectionStore();
  const internalParentRef = useRef<HTMLDivElement>(null);
  const scrollRef = externalParentRef ?? internalParentRef;

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    }),
  );

  const flatNodes = useMemo(() => {
    const result: FlatNode[] = [];
    flattenTree(
      nodes,
      expandedPaths,
      collectionPath,
      collectionName,
      searchQuery,
      baseDepth,
      collectionPath,
      result,
    );
    return result;
  }, [nodes, expandedPaths, collectionPath, collectionName, searchQuery, baseDepth]);

  const virtualizer = useVirtualizer({
    count: flatNodes.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 15,
  });

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id || searchQuery.trim()) return;

      const activeFlat = flatNodes.find((f) => f.node.path === active.id);
      const overFlat = flatNodes.find((f) => f.node.path === over.id);
      if (!activeFlat || !overFlat) return;

      // Only allow reordering siblings of the same type within the same parent
      if (
        normalizePath(activeFlat.parentDir) !== normalizePath(overFlat.parentDir) ||
        activeFlat.node.type !== overFlat.node.type
      ) {
        return;
      }

      try {
        await reorderItems(
          activeFlat.parentDir,
          activeFlat.node.path,
          overFlat.node.path,
          collectionPath,
        );
      } catch (err) {
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore.getState().showError(`Failed to reorder items: ${err}`),
        );
      }
    },
    [flatNodes, reorderItems, collectionPath, searchQuery],
  );

  if (flatNodes.length === 0) return null;

  const needsOwnScroll = !externalParentRef;

  const isFiltered = searchQuery.trim().length > 0;

  const renderVirtualRows = () =>
    virtualizer.getVirtualItems().map((virtualRow) => {
      const flat = flatNodes[virtualRow.index];
      return (
        <VirtualRow
          key={flat.node.path}
          flat={flat}
          activeDropId={activeDropId}
          start={virtualRow.start}
          size={virtualRow.size}
          disableDrag={isFiltered}
        />
      );
    });

  const treeContent = (
    <SortableContext
      items={flatNodes.map((f) => f.node.path)}
      strategy={verticalListSortingStrategy}
    >
      {needsOwnScroll ? (
        <div ref={internalParentRef} style={{ overflow: "auto", maxHeight: "100%" }}>
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: "100%",
              position: "relative",
            }}
          >
            {renderVirtualRows()}
          </div>
        </div>
      ) : (
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: "100%",
            position: "relative",
          }}
        >
          {renderVirtualRows()}
        </div>
      )}
    </SortableContext>
  );

  if (externalDnd) {
    return treeContent;
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
      {treeContent}
    </DndContext>
  );
}

// ── Virtual row wrapper with DnD ──

function VirtualRow({
  flat,
  activeDropId,
  start,
  size,
  disableDrag,
}: {
  flat: FlatNode;
  activeDropId: string | null;
  start: number;
  size: number;
  disableDrag: boolean;
}) {
  const dragData: DragNodeData = {
    kind: "node",
    node: flat.node,
    collectionPath: flat.collectionPath,
    collectionName: flat.collectionName,
    parentDir: flat.parentDir,
  };

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    active,
    over,
  } = useSortable({
    id: flat.node.path,
    data: dragData,
    disabled: { draggable: disableDrag },
  });

  // Only displace sibling nodes of the same type within the same folder so
  // virtualizer rows outside the active sibling group never shift unexpectedly.
  const activeRaw = active?.data.current as { kind?: unknown } | undefined;
  const overRaw = over?.data.current as { kind?: unknown } | undefined;
  const isSiblingReorder =
    activeRaw?.kind === "node" &&
    overRaw?.kind === "node" &&
    (() => {
      const a = activeRaw as DragNodeData;
      const o = overRaw as DragNodeData;
      return (
        a.node.type === o.node.type &&
        a.node.type === flat.node.type &&
        normalizePath(a.parentDir) === normalizePath(o.parentDir) &&
        normalizePath(a.parentDir) === normalizePath(flat.parentDir)
      );
    })();

  const dndStyle: React.CSSProperties = {
    height: "100%",
    transform: isSiblingReorder ? CSS.Transform.toString(transform) : undefined,
    transition: isSiblingReorder ? transition : undefined,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: `${size}px`,
        transform: `translateY(${start}px)`,
      }}
    >
      <div ref={setNodeRef} style={dndStyle}>
        <TreeNodeRow
          flat={flat}
          isDropTarget={activeDropId === flat.node.path}
          disableDrag={disableDrag}
          dragHandleProps={disableDrag ? {} : { ...attributes, ...listeners }}
        />
      </div>
    </div>
  );
}

// ── Individual tree node row ──

function IndentGuides({ depth }: { depth: number }) {
  if (depth <= 0) return null;
  return (
    <>
      {Array.from({ length: depth }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0 w-px bg-[var(--color-border)]"
          style={{ left: `${i * 16 + 14}px` }}
        />
      ))}
    </>
  );
}

function TreeNodeRow({
  flat,
  isDropTarget,
  disableDrag = false,
  dragHandleProps,
}: {
  flat: FlatNode;
  isDropTarget: boolean;
  disableDrag?: boolean;
  dragHandleProps: Record<string, unknown>;
}) {
  const { t } = useTranslation();
  const { node, depth, collectionPath, collectionName } = flat;
  const {
    expandedPaths,
    toggleExpand,
    createFolder,
    deleteItem,
    renameItem,
    duplicateRequest,
    clipboardItem,
    copyItemToClipboard,
    pasteItem,
  } = useCollectionStore();
  const { openTab } = useTabStore();
  const isSelected = useTabStore(
    (s) =>
      node.type === "request" &&
      s.tabs.some((tabItem) => tabItem.id === s.activeTabId && tabItem.filePath === node.path),
  );
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [cookieSettingsPath, setCookieSettingsPath] = useState<string | null>(null);
  const [cookieJarPath, setCookieJarPath] = useState<string | null>(null);
  const [newRequestDialog, setNewRequestDialog] = useState(false);
  const [newFolderDialog, setNewFolderDialog] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteCollectionConfirm, setDeleteCollectionConfirm] = useState(false);

  const isExpanded = expandedPaths.has(node.path);

  // Close this menu when another node opens its menu
  useEffect(() => {
    const handler = () => setContextMenu(null);
    window.addEventListener(CLOSE_ALL_MENUS, handler);
    return () => window.removeEventListener(CLOSE_ALL_MENUS, handler);
  }, []);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    // Close all other open context menus first
    window.dispatchEvent(new Event(CLOSE_ALL_MENUS));
    // Open this one on next tick so our own listener doesn't close it
    requestAnimationFrame(() => setContextMenu({ x: e.clientX, y: e.clientY }));
  };

  const closeContextMenu = () => setContextMenu(null);

  const handleNewRequest = () => {
    closeContextMenu();
    setNewRequestDialog(true);
  };

  const handleCreateRequest = async (name: string, protocol?: Protocol) => {
    const dir = node.type === "request" ? collectionPath : node.path;
    await createRequestWithProtocol(dir, name, collectionPath, protocol);
  };

  const handleDuplicate = async () => {
    closeContextMenu();
    try {
      const newPath = await duplicateRequest(node.path, collectionPath);
      await openTab(newPath, collectionPath, { preview: false });
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to duplicate request: ${err}`),
      );
    }
  };

  const handleCopy = () => {
    closeContextMenu();
    if (node.type === "collection") return;
    copyItemToClipboard({
      path: node.path,
      type: node.type === "request" ? "request" : "folder",
      name: node.name,
      collectionPath,
    });
  };

  const handlePaste = async (targetDir: string) => {
    closeContextMenu();
    try {
      await pasteItem(targetDir, collectionPath);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to paste: ${err}`),
      );
    }
  };

  const canPasteIntoFolder =
    !!clipboardItem &&
    !(
      node.type === "folder" &&
      clipboardItem.type === "folder" &&
      isPathInside(node.path, clipboardItem.path)
    );

  const handleNewFolder = () => {
    closeContextMenu();
    setNewFolderDialog(true);
  };

  const handleCreateFolder = async (name: string) => {
    const dir = node.type === "request" ? collectionPath : node.path;
    try {
      await createFolder(dir, name);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to create folder: ${err}`),
      );
    }
  };

  const handleDelete = () => {
    closeContextMenu();
    setDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    try {
      await deleteItem(node.path, collectionName, collectionPath);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to delete: ${err}`),
      );
    }
  };

  const confirmDeleteCollection = async () => {
    try {
      await useCollectionStore.getState().deleteCollection(node.path, collectionName);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to delete collection: ${err}`),
      );
    }
  };

  const handleRename = () => {
    closeContextMenu();
    setRenameValue(node.name);
    setRenaming(true);
  };

  const submitRename = async () => {
    setRenaming(false);
    if (!renameValue.trim() || renameValue === node.name) return;
    try {
      await renameItem(node.path, renameValue.trim(), collectionPath);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to rename: ${err}`),
      );
    }
  };

  if (node.type === "request") {
    return (
      <>
        <div
          data-depth={depth}
          onClick={() => {
            if (!renaming) void openTab(node.path, collectionPath, { preview: true });
          }}
          onDoubleClick={() => {
            if (!renaming) void openTab(node.path, collectionPath, { preview: false });
          }}
          className={`group relative flex w-full cursor-pointer items-center gap-1.5 rounded px-2 py-1 text-sm transition-colors ${
            isSelected
              ? "bg-[var(--color-accent)]/15 text-[var(--color-text-primary)]"
              : "hover:bg-[var(--color-elevated)]"
          }`}
          style={{ paddingLeft: `${depth * 16 + 8}px` }}
          onContextMenu={handleContextMenu}
        >
          <IndentGuides depth={depth} />
          {!disableDrag && (
            <button
              type="button"
              className="shrink-0 cursor-grab rounded p-0.5 opacity-0 group-hover:opacity-50 group-focus-within:opacity-50 hover:!opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
              onClick={(e) => e.stopPropagation()}
              aria-label={t("sidebar.reorder", "Reorder request")}
              {...dragHandleProps}
            >
              <GripVertical className="h-3 w-3 text-[var(--color-text-muted)]" aria-hidden="true" />
            </button>
          )}
          <span
            className={`w-9 shrink-0 text-[10px] font-bold ${
              node.protocol === "graphql" || node.isGraphql ? "text-violet-400"
              : node.protocol === "websocket" ? "text-cyan-400"
              : node.protocol === "sse" ? "text-orange-400"
              : node.protocol === "grpc" ? "text-green-400"
              : METHOD_COLORS[node.method]
            }`}
          >
            {node.protocol === "graphql" || node.isGraphql ? "GQL"
              : node.protocol === "websocket" ? "WS"
              : node.protocol === "sse" ? "SSE"
              : node.protocol === "grpc" ? "gRPC"
              : node.method}
          </span>
          {renaming ? (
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
            />
          ) : (
            <>
              <span
                className={`flex-1 truncate ${
                  isSelected
                    ? "font-medium text-[var(--color-text-primary)]"
                    : "text-[var(--color-text-secondary)]"
                }`}
              >
                {node.name}
              </span>
              {/* Action buttons — visible on hover */}
              <span className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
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
                handleDelete();
              }}
              className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-red-500/20 hover:text-red-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
              title={t("common.delete")}
              aria-label={t("common.delete")}
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
            </>
          )}
        </div>
        {contextMenu && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            onClose={closeContextMenu}
            items={[
              { label: t("sidebar.copy", "Copy"), icon: Copy, onClick: handleCopy },
              {
                label: t("sidebar.paste", "Paste"),
                icon: ClipboardPaste,
                disabled: !clipboardItem,
                onClick: () => handlePaste(flat.parentDir),
              },
              {
                label: t("sidebar.duplicate"),
                icon: CopyPlus,
                separatorBefore: true,
                onClick: handleDuplicate,
              },
              { label: t("common.rename"), icon: Pencil, onClick: handleRename },
              { label: t("common.delete"), icon: Trash2, onClick: handleDelete, danger: true },
            ]}
          />
        )}
        <ConfirmDialog
          open={deleteConfirm}
          onOpenChange={setDeleteConfirm}
          title={t("confirmDelete.title")}
          message={`${t("confirmDelete.message", `Delete "${node.name}"?`)}`}
          onConfirm={confirmDelete}
        />
      </>
    );
  }

  // Folder or Collection
  return (
    <>
      <div
        data-depth={depth}
        onContextMenu={handleContextMenu}
        className={`group relative flex w-full items-center gap-1 rounded px-2 py-1 text-left text-sm transition-colors ${
          isDropTarget
            ? "bg-[var(--color-accent)]/15 ring-1 ring-[var(--color-accent)]"
            : "hover:bg-[var(--color-elevated)]"
        }`}
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
      >
        <IndentGuides depth={depth} />
        {node.type !== "collection" && !disableDrag && (
          <button
            type="button"
            className="shrink-0 cursor-grab rounded p-0.5 opacity-0 group-hover:opacity-50 group-focus-within:opacity-50 hover:!opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            {...dragHandleProps}
            onClick={(e) => e.stopPropagation()}
            aria-label={t("sidebar.reorderFolder", "Move folder")}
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
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
            ) : (
              <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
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
              onClick={() => toggleExpand(node.path)}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
              )}
              {isExpanded ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
              )}
              <span className="flex-1 truncate text-[var(--color-text-secondary)]">{node.name}</span>
            </button>
            {isDropTarget && (
              <span className="shrink-0 rounded bg-[var(--color-accent)]/20 px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-accent)]">
                Drop here
              </span>
            )}
            {/* Action buttons — visible on hover or focus */}
            <span className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
              {node.type === "folder" && (
                <>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleNewRequest(); }}
                    className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                    title={t("sidebar.newRequest")}
                    aria-label={t("sidebar.newRequest")}
                  >
                    <FilePlus className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleNewFolder(); }}
                    className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                    title={t("sidebar.newFolder")}
                    aria-label={t("sidebar.newFolder")}
                  >
                    <FolderPlus className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleRename(); }}
                    className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                    title={t("common.rename")}
                    aria-label={t("common.rename")}
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleDelete(); }}
                    className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-red-500/20 hover:text-red-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                    title={t("common.delete")}
                    aria-label={t("common.delete")}
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </>
              )}
              {node.type === "collection" && (
                <>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleNewRequest(); }}
                    className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                    title={t("sidebar.newRequest")}
                    aria-label={t("sidebar.newRequest")}
                  >
                    <FilePlus className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleNewFolder(); }}
                    className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                    title={t("sidebar.newFolder")}
                    aria-label={t("sidebar.newFolder")}
                  >
                    <FolderPlus className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleRename(); }}
                    className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                    title={t("common.rename")}
                    aria-label={t("common.rename")}
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleDelete(); }}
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
                      useCollectionStore.getState().closeCollection(collectionPath);
                    }}
                    className="cursor-pointer rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-border)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                    title={t("sidebar.closeCollection")}
                    aria-label={t("sidebar.closeCollection")}
                  >
                    <FolderX className="h-3 w-3" aria-hidden="true" />
                  </button>
                </>
              )}
            </span>
          </>
        )}
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={closeContextMenu}
          items={[
            { label: t("sidebar.newRequest"), icon: FilePlus, onClick: handleNewRequest },
            { label: t("sidebar.newFolder"), icon: FolderPlus, onClick: handleNewFolder },
            ...(node.type === "collection"
              ? [
                  {
                    label: t("sidebar.exportPostman"),
                    icon: Download,
                    onClick: () => {
                      closeContextMenu();
                      exportCollectionToFile(node.path, node.name, "postman").catch((err: unknown) =>
                        import("@/stores/toast-store").then(({ useToastStore }) =>
                          useToastStore.getState().showError(`Export failed: ${err}`),
                        ),
                      );
                    },
                  },
                  {
                    label: t("sidebar.exportOpenapi"),
                    icon: Download,
                    onClick: () => {
                      closeContextMenu();
                      exportCollectionToFile(node.path, node.name, "openapi").catch((err: unknown) =>
                        import("@/stores/toast-store").then(({ useToastStore }) =>
                          useToastStore.getState().showError(`Export failed: ${err}`),
                        ),
                      );
                    },
                  },
                  {
                    label: t("sidebar.exportApiark"),
                    icon: Download,
                    onClick: () => {
                      closeContextMenu();
                      exportCollectionToFile(node.path, node.name, "apiark").catch((err: unknown) =>
                        import("@/stores/toast-store").then(({ useToastStore }) =>
                          useToastStore.getState().showError(`Export failed: ${err}`),
                        ),
                      );
                    },
                  },
                  {
                    label: t("sidebar.cookieSettings"),
                    icon: Cookie,
                    onClick: () => {
                      closeContextMenu();
                      setCookieSettingsPath(node.path);
                    },
                  },
                  {
                    label: t("cookies.title"),
                    icon: Cookie,
                    onClick: () => {
                      closeContextMenu();
                      setCookieJarPath(node.path);
                    },
                  },
                  {
                    label: t("sidebar.paste", "Paste"),
                    icon: ClipboardPaste,
                    separatorBefore: true,
                    disabled: !clipboardItem,
                    onClick: () => handlePaste(node.path),
                  },
                  {
                    label: t("sidebar.closeCollection"),
                    icon: FolderX,
                    onClick: () => {
                      closeContextMenu();
                      useCollectionStore.getState().closeCollection(collectionPath);
                    },
                  },
                  {
                    label: t("sidebar.deleteCollection"),
                    icon: Trash2,
                    onClick: () => {
                      closeContextMenu();
                      setDeleteCollectionConfirm(true);
                    },
                    danger: true,
                  },
                ]
              : [
                  {
                    label: t("sidebar.copy", "Copy"),
                    icon: Copy,
                    separatorBefore: true,
                    onClick: handleCopy,
                  },
                  {
                    label: t("sidebar.paste", "Paste"),
                    icon: ClipboardPaste,
                    disabled: !canPasteIntoFolder,
                    onClick: () => handlePaste(node.path),
                  },
                  { label: t("common.rename"), icon: Pencil, separatorBefore: true, onClick: handleRename },
                  { label: t("common.delete"), icon: Trash2, onClick: handleDelete, danger: true },
                ]),
          ]}
        />
      )}
      {cookieSettingsPath && (
        <CookieSettingsDialog
          collectionPath={cookieSettingsPath}
          onClose={() => setCookieSettingsPath(null)}
        />
      )}
      {cookieJarPath && (
        <CookieJarDialog
          open={!!cookieJarPath}
          onOpenChange={(open) => { if (!open) setCookieJarPath(null); }}
          collectionPath={cookieJarPath}
          collectionName={collectionName}
        />
      )}
      <InputDialog
        open={newRequestDialog}
        onOpenChange={setNewRequestDialog}
        title={t("sidebar.newRequest")}
        placeholder={t("sidebar.requestNamePlaceholder", "Request name")}
        showProtocol
        onSubmit={handleCreateRequest}
      />
      <InputDialog
        open={newFolderDialog}
        onOpenChange={setNewFolderDialog}
        title={t("sidebar.newFolder")}
        placeholder={t("sidebar.folderNamePlaceholder", "Folder name")}
        onSubmit={handleCreateFolder}
      />
      <ConfirmDialog
        open={deleteConfirm}
        onOpenChange={setDeleteConfirm}
        title={t("confirmDelete.title")}
        message={`${t("confirmDelete.message", `Delete "${node.name}"?`)}`}
        onConfirm={confirmDelete}
      />
      <ConfirmDialog
        open={deleteCollectionConfirm}
        onOpenChange={setDeleteCollectionConfirm}
        title={t("confirmDelete.title")}
        message={`Delete collection "${node.name}"? This will move the entire collection to trash.`}
        onConfirm={confirmDeleteCollection}
      />
    </>
  );
}

// ── Cookie Settings Dialog ──

function CookieSettingsDialog({
  collectionPath,
  onClose,
}: {
  collectionPath: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [defaults, setDefaults] = useState<CollectionDefaults | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getCollectionDefaults(collectionPath)
      .then((d) => { setDefaults(d); setLoading(false); })
      .catch((e) => {
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore.getState().showError(`Failed to load collection defaults: ${e}`),
        );
        setLoading(false);
      });
  }, [collectionPath]);

  const toggle = async (field: keyof CollectionDefaults, value: boolean) => {
    if (!defaults) return;
    const updated = { ...defaults, [field]: value };
    setDefaults(updated);
    try {
      await updateCollectionDefaults(collectionPath, updated);
    } catch (e) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to update collection defaults: ${e}`),
      );
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl focus:outline-none">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3">
            <Dialog.Title className="text-sm font-semibold text-[var(--color-text-primary)]">
              {t("sidebar.cookieSettings")}
            </Dialog.Title>
            <Dialog.Close className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)]">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>
          <div className="space-y-3 p-5">
            {loading ? (
              <p className="text-sm text-[var(--color-text-muted)]">{t("common.loading")}</p>
            ) : defaults ? (
              <>
                <ToggleRow
                  label={t("cookies.sendCookies")}
                  description={t("cookies.sendCookiesDesc")}
                  checked={defaults.sendCookies}
                  onChange={(v) => toggle("sendCookies", v)}
                />
                <ToggleRow
                  label={t("cookies.storeCookies")}
                  description={t("cookies.storeCookiesDesc")}
                  checked={defaults.storeCookies}
                  onChange={(v) => toggle("storeCookies", v)}
                />
                <ToggleRow
                  label={t("cookies.persistCookies")}
                  description={t("cookies.persistCookiesDesc")}
                  checked={defaults.persistCookies}
                  onChange={(v) => toggle("persistCookies", v)}
                />
              </>
            ) : (
              <p className="text-sm text-[var(--color-text-muted)]">Failed to load settings.</p>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <div className="text-sm text-[var(--color-text-primary)]">{label}</div>
        <div className="text-xs text-[var(--color-text-muted)]">{description}</div>
      </div>
      <button
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
          checked ? "bg-[var(--color-accent)]" : "bg-[var(--color-border)]"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
            checked ? "translate-x-4.5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}
