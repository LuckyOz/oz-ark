import { useState, useEffect } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Upload, Terminal } from "lucide-react";
import { parseCurlCommand } from "@/lib/tauri-api";
import { useTabStore, useActiveTab } from "@/stores/tab-store";
import type { ParsedCurlRequest } from "@apiark/types";

interface CurlImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialCurl?: string;
}

export function CurlImportDialog({ open, onOpenChange, initialCurl }: CurlImportDialogProps) {
  const activeTab = useActiveTab();
  const canReplaceCurrent = activeTab?.protocol === "http";
  const [curlInput, setCurlInput] = useState("");
  const [target, setTarget] = useState<"new" | "current">("new");
  const [preview, setPreview] = useState<ParsedCurlRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (open) {
      setError(null);
      if (initialCurl) setCurlInput(initialCurl);
    }
  }, [open, initialCurl]);

  useEffect(() => {
    if (!canReplaceCurrent && target === "current") {
      setTarget("new");
    }
  }, [canReplaceCurrent, target]);

  useEffect(() => {
    const trimmed = curlInput.trim();
    if (!open || !trimmed) {
      setPreview(null);
      if (!trimmed) setError(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      parseCurlCommand(trimmed)
        .then((parsed) => {
          if (!cancelled) {
            setPreview(parsed);
            setError(null);
          }
        })
        .catch(() => {
          if (!cancelled) setPreview(null);
        });
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [curlInput, open]);

  const handleImport = async () => {
    if (!curlInput.trim()) return;

    setError(null);
    setImporting(true);

    try {
      const parsed = await parseCurlCommand(curlInput.trim());
      useTabStore.getState().importFromCurl(parsed, canReplaceCurrent ? target : "new");
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showSuccess("Imported cURL command"),
      );
      setCurlInput("");
      setPreview(null);
      onOpenChange(false);
    } catch (err) {
      setError(typeof err === "string" ? err : "Failed to parse cURL command");
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[580px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl focus:outline-none">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-6 py-4">
            <Dialog.Title className="flex items-center gap-2 text-lg font-semibold text-[var(--color-text-primary)]">
              <Terminal className="h-5 w-5 text-[var(--color-accent)]" />
              Import cURL
            </Dialog.Title>
            <Dialog.Close className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)]">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="space-y-3 p-6">
            <p className="text-xs text-[var(--color-text-muted)]">
              Supports bash (<code className="font-mono">\</code>, <code className="font-mono">$'...'</code>), Windows cmd (<code className="font-mono">^</code>), PowerShell (<code className="font-mono">`</code>), or copy directly from browser DevTools. Tip: pasting <code className="font-mono">curl ...</code> into the URL bar also imports automatically.
            </p>

            <textarea
              value={curlInput}
              onChange={(e) => setCurlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void handleImport();
                }
              }}
              placeholder={'Paste your cURL command here...\n\ncurl -X POST https://api.example.com/users \\\n  -H \'Content-Type: application/json\' \\\n  -d \'{"name": "John"}\''}
              className="h-48 w-full resize-y rounded bg-[var(--color-elevated)] p-3 font-mono text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
              spellCheck={false}
              autoFocus
            />

            {preview && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-elevated)]/70 px-3 py-2 text-xs">
                <span className="rounded bg-[var(--color-accent)]/15 px-1.5 py-0.5 font-mono font-semibold text-[var(--color-accent)]">
                  {preview.method}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[var(--color-text-primary)]">
                  {preview.url}
                </span>
                <span className="shrink-0 text-[var(--color-text-muted)]">
                  {Object.keys(preview.headers).length} headers
                  {preview.formData && preview.formData.length > 0
                    ? ` · ${preview.formData.length} form fields`
                    : preview.body
                      ? ` · ${preview.bodyType ?? "raw"} body`
                      : ""}
                </span>
              </div>
            )}

            {error && (
              <p className="text-sm text-red-400">{error}</p>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              {canReplaceCurrent ? (
                <div role="group" aria-label="Import target" className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-elevated)] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setTarget("new")}
                    aria-pressed={target === "new"}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      target === "new"
                        ? "bg-[var(--color-card)] font-medium text-[var(--color-text-primary)] shadow-sm"
                        : "text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
                    }`}
                  >
                    New Tab
                  </button>
                  <button
                    type="button"
                    onClick={() => setTarget("current")}
                    aria-pressed={target === "current"}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      target === "current"
                        ? "bg-[var(--color-card)] font-medium text-[var(--color-text-primary)] shadow-sm"
                        : "text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
                    }`}
                  >
                    Current Tab
                  </button>
                </div>
              ) : (
                <span />
              )}

              <div className="flex justify-end gap-2">
                <Dialog.Close className="rounded px-4 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-elevated)]">
                  Cancel
                </Dialog.Close>
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={!curlInput.trim() || importing}
                  className="flex items-center gap-1.5 rounded bg-[var(--color-accent)] px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {importing ? "Importing..." : "Import"}
                </button>
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
