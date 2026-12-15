import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, AlertTriangle, Loader2, X, FolderOpen } from "lucide-react";
import type { ExportFormat } from "@apiark/types";
import { useCollectionStore } from "@/stores/collection-store";
import { exportCollectionToFile } from "@/lib/export-collection";

interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialCollectionPath?: string | null;
}

const FORMAT_OPTIONS: { value: ExportFormat; label: string; description: string }[] = [
  {
    value: "postman",
    label: "Postman v2.1",
    description: "Standard .postman_collection.json with folders, headers, auth, body, and scripts.",
  },
  {
    value: "apiark",
    label: "ApiArk Archive (.apiark.zip)",
    description: "Full YAML collection, folders, and environments archive for backup or sharing.",
  },
  {
    value: "openapi",
    label: "OpenAPI 3.0",
    description: "OpenAPI 3.0 JSON specification generated from HTTP requests.",
  },
  {
    value: "insomnia",
    label: "Insomnia v4",
    description: "Insomnia v4 JSON export compatible with Insomnia workspace import.",
  },
  {
    value: "bruno",
    label: "Bruno Folder",
    description: "Exports collection into a folder of .bru request files.",
  },
];

export function ExportDialog({
  open,
  onOpenChange,
  initialCollectionPath,
}: ExportDialogProps) {
  const { t } = useTranslation();
  const collections = useCollectionStore((s) => s.collections);
  const openCollections = collections.filter((c) => c.type === "collection");

  const [selectedPath, setSelectedPath] = useState<string>("");
  const [format, setFormat] = useState<ExportFormat>("postman");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setExporting(false);
      setFormat("postman");
      const preferred =
        initialCollectionPath && openCollections.some((c) => c.path === initialCollectionPath)
          ? initialCollectionPath
          : openCollections[0]?.path ?? "";
      setSelectedPath(preferred);
    }
  }, [open, initialCollectionPath]);

  const selectedCollection = openCollections.find((c) => c.path === selectedPath);

  const handleExport = async () => {
    if (!selectedCollection || exporting) return;
    setExporting(true);
    setError(null);
    try {
      const savedPath = await exportCollectionToFile(
        selectedCollection.path,
        selectedCollection.name,
        format,
      );
      if (savedPath) {
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore
            .getState()
            .showSuccess(`${t("export.success", "Collection exported")}: ${savedPath}`),
        );
        onOpenChange(false);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[480px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl focus:outline-none">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-4">
            <Dialog.Title className="flex items-center gap-2 text-sm font-medium text-[var(--color-text-primary)]">
              <Download className="h-4 w-4" aria-hidden="true" />
              {t("export.title")}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t("common.close")}
              className="cursor-pointer rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="space-y-4 px-5 py-4">
            {openCollections.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <FolderOpen className="h-8 w-8 text-[var(--color-text-dimmed)]" aria-hidden="true" />
                <p className="text-sm text-[var(--color-text-secondary)]">
                  {t("sidebar.noCollections")}
                </p>
                <p className="text-xs text-[var(--color-text-dimmed)]">
                  Open or create a collection before exporting.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label
                    htmlFor="export-collection-select"
                    className="block text-xs font-medium text-[var(--color-text-secondary)]"
                  >
                    {t("export.selectCollection", "Collection")}
                  </label>
                  <select
                    id="export-collection-select"
                    value={selectedPath}
                    onChange={(e) => setSelectedPath(e.target.value)}
                    className="w-full cursor-pointer rounded border border-[var(--color-border)] bg-[var(--color-elevated)] px-3 py-2 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)] focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                  >
                    {openCollections.map((col) => (
                      <option key={col.path} value={col.path}>
                        {col.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-medium text-[var(--color-text-secondary)]">
                    {t("export.format")}
                  </span>
                  <div className="space-y-1.5">
                    {FORMAT_OPTIONS.map((opt) => {
                      const active = format === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setFormat(opt.value)}
                          className={`flex w-full cursor-pointer flex-col items-start rounded border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)] ${
                            active
                              ? "border-[var(--color-accent)] bg-[var(--color-accent)]/10"
                              : "border-[var(--color-border)] bg-[var(--color-elevated)]/40 hover:border-[var(--color-text-muted)]"
                          }`}
                        >
                          <span
                            className={`text-sm font-medium ${
                              active ? "text-[var(--color-accent)]" : "text-[var(--color-text-primary)]"
                            }`}
                          >
                            {opt.label}
                          </span>
                          <span className="text-xs text-[var(--color-text-muted)]">
                            {opt.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {error && (
              <p className="flex items-center gap-1.5 rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--color-border)] px-5 py-3">
            <Dialog.Close className="cursor-pointer rounded px-4 py-1.5 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-elevated)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]">
              {t("common.cancel")}
            </Dialog.Close>
            <button
              type="button"
              onClick={handleExport}
              disabled={!selectedCollection || exporting}
              className="flex cursor-pointer items-center gap-1.5 rounded bg-[var(--color-accent)] px-4 py-1.5 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            >
              {exporting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              {exporting ? t("export.exporting", "Exporting...") : t("sidebar.export", "Export")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
