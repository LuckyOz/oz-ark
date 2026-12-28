import { useCallback, useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUp, ChevronRight, Folder, FolderPlus, Loader2, RefreshCw, X } from "lucide-react";
import { useFolderPickerStore } from "@/lib/platform";

interface FsEntry {
  name: string;
  path: string;
  isDir: boolean;
  isCollection: boolean;
}

interface FsListResponse {
  currentPath: string;
  parentPath: string | null;
  rootPath: string;
  entries: FsEntry[];
}

export function FolderPickerDialog() {
  const { open, title, initialPath, close } = useFolderPickerStore();
  const [currentPath, setCurrentPath] = useState("");
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [rootPath, setRootPath] = useState("");
  const [entries, setEntries] = useState<FsEntry[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingBusy, setCreatingBusy] = useState(false);

  const loadDirectory = useCallback(async (targetPath?: string | null) => {
    setLoading(true);
    setError(null);
    setSelectedPath(null);
    try {
      const query = targetPath ? `?path=${encodeURIComponent(targetPath)}` : "";
      const resp = await fetch(`/api/fs/list${query}`, { credentials: "same-origin" });
      if (resp.status === 401) {
        window.dispatchEvent(new CustomEvent("apiark:auth-required"));
        throw new Error("Authentication required");
      }
      if (!resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Failed to list directory (${resp.status})`);
      }
      const data = (await resp.json()) as FsListResponse;
      setCurrentPath(data.currentPath);
      setParentPath(data.parentPath);
      setRootPath(data.rootPath);
      setEntries(data.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setCreatingFolder(false);
    setNewFolderName("");
    void loadDirectory(initialPath);
  }, [open, initialPath, loadDirectory]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || !currentPath) return;
    setCreatingBusy(true);
    setError(null);
    try {
      const resp = await fetch("/api/fs/mkdir", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parent: currentPath, name: trimmed }),
      });
      if (!resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Failed to create folder (${resp.status})`);
      }
      setNewFolderName("");
      setCreatingFolder(false);
      await loadDirectory(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingBusy(false);
    }
  };

  const confirmTarget = selectedPath ?? currentPath;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) close(null);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[70] flex max-h-[80vh] w-[min(520px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xl focus:outline-none"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
            <Dialog.Title className="text-sm font-semibold">{title}</Dialog.Title>
            <button
              type="button"
              onClick={() => close(null)}
              aria-label="Close folder picker"
              className="cursor-pointer rounded-md p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Toolbar */}
          <div className="flex items-center gap-2 border-b border-[var(--color-border)] px-4 py-2">
            <button
              type="button"
              disabled={!parentPath || loading}
              onClick={() => parentPath && void loadDirectory(parentPath)}
              aria-label="Go to parent folder"
              className="cursor-pointer rounded-md border border-[var(--color-border)] bg-[var(--color-elevated)] p-1.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <div
              className="min-w-0 flex-1 truncate rounded-md bg-[var(--color-card)] px-2.5 py-1.5 font-mono text-xs text-[var(--color-text-secondary)]"
              title={currentPath || rootPath}
            >
              {currentPath || "/"}
            </div>
            <button
              type="button"
              disabled={loading || !currentPath}
              onClick={() => setCreatingFolder((prev) => !prev)}
              aria-label="Create new folder"
              className="cursor-pointer rounded-md border border-[var(--color-border)] bg-[var(--color-elevated)] p-1.5 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Inline new folder form */}
          {creatingFolder && (
            <form
              onSubmit={(e) => void handleCreateFolder(e)}
              className="flex flex-wrap items-end gap-2 border-b border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3"
            >
              <div className="min-w-[180px] flex-1">
                <label
                  htmlFor="apiark-new-folder-name"
                  className="mb-1 block text-xs font-medium text-[var(--color-text-secondary)]"
                >
                  New folder name
                </label>
                <input
                  id="apiark-new-folder-name"
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="my-collection"
                  autoFocus
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-elevated)] px-2.5 py-1.5 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)]"
                />
              </div>
              <button
                type="submit"
                disabled={!newFolderName.trim() || creatingBusy}
                className="cursor-pointer rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {creatingBusy ? "Creating..." : "Create"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingFolder(false);
                  setNewFolderName("");
                }}
                className="cursor-pointer rounded-md px-2.5 py-1.5 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-elevated)]"
              >
                Cancel
              </button>
            </form>
          )}

          {/* Directory list */}
          <div className="min-h-[220px] flex-1 overflow-y-auto p-2">
            {loading ? (
              <div className="flex h-44 items-center justify-center gap-2 text-sm text-[var(--color-text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Loading folders...</span>
              </div>
            ) : error ? (
              <div
                role="alert"
                className="flex h-44 flex-col items-center justify-center gap-3 px-4 text-center"
              >
                <p className="text-sm text-[var(--color-error)]">Error: {error}</p>
                <button
                  type="button"
                  onClick={() => void loadDirectory(currentPath || initialPath)}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-card-hover)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry
                </button>
              </div>
            ) : entries.length === 0 ? (
              <div className="flex h-44 flex-col items-center justify-center gap-1 px-4 text-center">
                <p className="text-sm text-[var(--color-text-secondary)]">
                  No subfolders in this directory.
                </p>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Select this folder, or create a new folder above.
                </p>
              </div>
            ) : (
              <ul className="space-y-0.5" role="listbox" aria-label="Server folders">
                {entries.map((entry) => {
                  const isSelected = selectedPath === entry.path;
                  return (
                    <li key={entry.path} className="flex items-center gap-1">
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => setSelectedPath(entry.path)}
                        onDoubleClick={() => void loadDirectory(entry.path)}
                        className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors ${
                          isSelected
                            ? "bg-[var(--color-accent)]/20 text-[var(--color-text-primary)] ring-1 ring-[var(--color-accent)]"
                            : "text-[var(--color-text-secondary)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)]"
                        }`}
                      >
                        <Folder
                          className={`h-4 w-4 shrink-0 ${
                            entry.isCollection
                              ? "text-[var(--color-success)]"
                              : "text-[var(--color-text-muted)]"
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{entry.name}</span>
                        {entry.isCollection && (
                          <span className="ml-auto shrink-0 rounded bg-[var(--color-elevated)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--color-success)]">
                            Collection
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void loadDirectory(entry.path)}
                        aria-label={`Open folder ${entry.name}`}
                        className="cursor-pointer rounded-md p-2 text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)]"
                      >
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-[var(--color-border)] px-4 py-3">
            <button
              type="button"
              onClick={() => close(null)}
              className="cursor-pointer rounded-md px-3 py-1.5 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-elevated)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!confirmTarget || loading}
              onClick={() => close(confirmTarget)}
              className="cursor-pointer rounded-md bg-[var(--color-accent)] px-4 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {selectedPath ? "Select Folder" : "Use Current Folder"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
