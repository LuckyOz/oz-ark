import { useState } from "react";
import type { SavedResponse } from "@apiark/types";
import { useActiveTab, useTabStore } from "@/stores/tab-store";
import { useDiffStore } from "@/stores/diff-store";
import { ArrowLeftRight, BookmarkCheck, Check, Eye, Pencil, Trash2, X } from "lucide-react";

function statusColor(status: number): string {
  if (status < 200) return "text-blue-400";
  if (status < 300) return "text-green-500";
  if (status < 400) return "text-yellow-500";
  if (status < 500) return "text-red-400";
  return "text-red-500";
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function toResponseData(item: SavedResponse) {
  return {
    status: item.status,
    statusText: item.statusText,
    headers: item.headers,
    cookies: item.cookies,
    body: item.body,
    timeMs: item.timeMs,
    sizeBytes: item.sizeBytes,
  };
}

/** Lists and manages saved response snapshots attached to the active request. */
export function SavedResponsesPanel() {
  const tab = useActiveTab();
  const { loadSavedResponse, renameSavedResponse, deleteSavedResponse, saveCurrentResponse } =
    useTabStore();
  const { setLeft, setRight, open: openDiff } = useDiffStore();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (!tab) return null;

  const savedResponses = tab.savedResponses ?? [];

  const handleSaveLive = async () => {
    const saved = await saveCurrentResponse();
    if (!saved) return;
    import("@/stores/toast-store").then(({ useToastStore }) => {
      if (tab.filePath) {
        useToastStore.getState().showSuccess(`Saved response "${saved.name}"`);
      } else {
        useToastStore
          .getState()
          .showInfo("Saved in tab. Save this request (Ctrl+S) to keep it on disk.");
      }
    });
  };

  const submitRename = async (id: string) => {
    const trimmed = draftName.trim();
    setEditingId(null);
    if (!trimmed) return;
    await renameSavedResponse(id, trimmed);
  };

  if (savedResponses.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <BookmarkCheck className="h-9 w-9 text-[var(--color-text-dimmed)]" aria-hidden="true" />
        <div>
          <p className="text-sm font-medium text-[var(--color-text-primary)]">
            No saved responses yet
          </p>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            Save a response snapshot to inspect or compare it anytime for this request.
          </p>
        </div>
        {tab.response && (
          <button
            type="button"
            onClick={() => void handleSaveLive()}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
          >
            <BookmarkCheck className="h-3.5 w-3.5" />
            Save Current Response
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-2 overflow-auto p-3">
      {savedResponses.map((item) => {
        const isActive = tab.activeSavedResponseId === item.id;
        const isEditing = editingId === item.id;
        const isConfirmingDelete = confirmDeleteId === item.id;

        return (
          <div
            key={item.id}
            className={`rounded-lg border p-2.5 transition-colors ${
              isActive
                ? "border-[var(--color-accent)]/60 bg-[var(--color-accent)]/10"
                : "border-[var(--color-border)] bg-[var(--color-elevated)]/60 hover:border-[var(--color-text-dimmed)]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              {isEditing ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitRename(item.id);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-1"
                >
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    autoFocus
                    className="min-w-0 flex-1 rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-0.5 text-xs text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
                  />
                  <button
                    type="submit"
                    aria-label="Save name"
                    className="rounded p-1 text-emerald-400 hover:bg-[var(--color-card)]"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel rename"
                    onClick={() => setEditingId(null)}
                    className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-card)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => loadSavedResponse(item.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                >
                  <span className={`shrink-0 font-mono text-xs font-semibold ${statusColor(item.status)}`}>
                    {item.status}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--color-text-primary)]">
                    {item.name}
                  </span>
                  {isActive && (
                    <span className="shrink-0 rounded bg-[var(--color-accent)]/20 px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-accent)]">
                      Viewing
                    </span>
                  )}
                </button>
              )}

              {!isEditing && (
                <div className="flex shrink-0 items-center gap-0.5">
                  {isConfirmingDelete ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void deleteSavedResponse(item.id);
                        }}
                        className="rounded bg-red-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-red-700"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded px-1.5 py-0.5 text-[11px] text-[var(--color-text-muted)] hover:bg-[var(--color-card)]"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => loadSavedResponse(item.id)}
                        title="View response"
                        aria-label={`View ${item.name}`}
                        className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-card)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const savedData = toResponseData(item);
                          setLeft(savedData);
                          setRight(tab.response ?? savedData);
                          openDiff();
                        }}
                        title="Compare with current response"
                        aria-label={`Compare ${item.name}`}
                        className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-card)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftName(item.name);
                          setEditingId(item.id);
                          setConfirmDeleteId(null);
                        }}
                        title="Rename"
                        aria-label={`Rename ${item.name}`}
                        className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-card)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        title="Delete saved response"
                        aria-label={`Delete ${item.name}`}
                        className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-card)] hover:text-red-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--color-text-muted)]">
              <span>{new Date(item.savedAt).toLocaleString()}</span>
              <span>·</span>
              <span>{item.timeMs}ms</span>
              <span>·</span>
              <span>{formatSize(item.sizeBytes)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
