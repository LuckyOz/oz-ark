import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useActiveTab, useTabStore } from "@/stores/tab-store";
import {
  AlertCircle,
  ClipboardCopy,
  Download,
  Check,
  ArrowLeftRight,
  BookmarkPlus,
  BookmarkCheck,
  FileDown,
} from "lucide-react";
import * as Popover from "@radix-ui/react-popover";
import { useDiffStore } from "@/stores/diff-store";
import { EmptyState, RocketIcon } from "@/components/ui/empty-state";
import { ResponseSkeleton } from "@/components/ui/skeleton";
import { CodeGenerationPanel } from "./code-generation-panel";
import { TestResultsPanel } from "./test-results-panel";
import { SavedResponsesPanel } from "./saved-responses-panel";
import { readFullResponse, saveResponseFile } from "@/lib/tauri-api";
import { downloadBlob, downloadFromEndpoint, isWeb } from "@/lib/platform";
import type { ConsoleEntry, KeyValuePair, ResponseData } from "@apiark/types";
import { TimingPanel } from "./timing-panel";
import { CodeEditor } from "@/components/ui/code-editor";

type ResponseTab = "body" | "headers" | "cookies" | "tests" | "timing" | "console" | "code" | "saved";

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

function ResponseStatusSummary({ response }: { response: ResponseData }) {
  return (
    <div className="flex items-center gap-3" role="status" aria-live="polite">
      <span
        className={`text-sm font-semibold animate-status-pulse ${statusColor(response.status)}`}
        aria-label={`Response: ${response.status} ${response.statusText}, ${response.status < 300 ? "success" : response.status < 400 ? "redirect" : response.status < 500 ? "client error" : "server error"}`}
      >
        {response.status} {response.statusText}
      </span>
      <span className="text-xs text-[var(--color-text-muted)]">{response.timeMs}ms</span>
      <span className="text-xs text-[var(--color-text-muted)]">
        {formatSize(response.sizeBytes)}
      </span>
    </div>
  );
}

const MIME_EXTENSION_MAP: Record<string, { ext: string; label: string }> = {
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
    ext: "xlsx",
    label: "Excel Workbook",
  },
  "application/vnd.ms-excel": { ext: "xls", label: "Excel 97-2003" },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
    ext: "docx",
    label: "Word Document",
  },
  "application/msword": { ext: "doc", label: "Word Document" },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": {
    ext: "pptx",
    label: "PowerPoint",
  },
  "application/pdf": { ext: "pdf", label: "PDF Document" },
  "application/zip": { ext: "zip", label: "ZIP Archive" },
  "application/gzip": { ext: "gz", label: "GZIP Archive" },
  "text/csv": { ext: "csv", label: "CSV" },
  "image/png": { ext: "png", label: "PNG Image" },
  "image/jpeg": { ext: "jpg", label: "JPEG Image" },
  "image/gif": { ext: "gif", label: "GIF Image" },
  "image/webp": { ext: "webp", label: "WebP Image" },
  "application/octet-stream": { ext: "bin", label: "Binary File" },
};

function resolveSaveDefaults(response: ResponseData): {
  defaultPath?: string;
  filters: { name: string; extensions: string[] }[];
} {
  const mime = response.contentType?.toLowerCase();
  const mimeInfo = mime ? MIME_EXTENSION_MAP[mime] : undefined;
  const fileName = response.fileName?.trim() || (mimeInfo ? `response.${mimeInfo.ext}` : undefined);
  const extMatch = fileName?.match(/\.([a-zA-Z0-9]{1,8})$/);
  const ext = extMatch?.[1]?.toLowerCase() ?? mimeInfo?.ext;

  if (ext) {
    const label = mimeInfo?.label ?? `${ext.toUpperCase()} File`;
    return {
      defaultPath: fileName,
      filters: [
        { name: label, extensions: [ext] },
        { name: "All Files", extensions: ["*"] },
      ],
    };
  }

  return {
    defaultPath: fileName,
    filters: [
      { name: "JSON", extensions: ["json"] },
      { name: "XML", extensions: ["xml"] },
      { name: "Text", extensions: ["txt"] },
      { name: "All Files", extensions: ["*"] },
    ],
  };
}

async function saveResponseToDisk(response: ResponseData, bodyText: string): Promise<boolean> {
  const { defaultPath, filters } = resolveSaveDefaults(response);

  if (isWeb()) {
    const fallbackName = defaultPath || "response.txt";
    let savedName = fallbackName;
    if (response.tempPath) {
      const params = new URLSearchParams({
        tempPath: response.tempPath,
        fileName: fallbackName,
      });
      savedName = await downloadFromEndpoint(
        `/api/files/download?${params.toString()}`,
        undefined,
        fallbackName,
      );
    } else if (response.isBinary) {
      throw new Error("Binary payload is unavailable on disk. Re-send the request to download.");
    } else {
      downloadBlob(
        new Blob([bodyText], { type: response.contentType || "text/plain;charset=utf-8" }),
        fallbackName,
      );
    }
    const { useToastStore } = await import("@/stores/toast-store");
    useToastStore.getState().showSuccess(`Saved "${savedName}"`);
    return true;
  }

  const { save } = await import("@tauri-apps/plugin-dialog");
  const { writeTextFile } = await import("@tauri-apps/plugin-fs");
  const filePath = await save({ defaultPath, filters });
  if (!filePath) return false;

  if (response.tempPath) {
    await saveResponseFile(response.tempPath, filePath);
  } else if (response.isBinary) {
    throw new Error("Binary payload is unavailable on disk. Re-send the request to download.");
  } else {
    await writeTextFile(filePath, bodyText);
  }

  const savedName = filePath.split(/[/\\]/).pop() || filePath;
  const { useToastStore } = await import("@/stores/toast-store");
  useToastStore.getState().showSuccess(`Saved "${savedName}"`);
  return true;
}

function BinaryResponseCard({ response }: { response: ResponseData }) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const displayName = response.fileName || "Binary response payload";
  const mimeLabel = response.contentType || "application/octet-stream";

  const handleDownload = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await saveResponseToDisk(response, response.body);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSaveError(msg);
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to save response: ${msg}`),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label={t("response.binaryFile")}
      className="flex flex-1 items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-elevated)] text-[var(--color-text-primary)]">
            <FileDown className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]" title={displayName}>
              {displayName}
            </p>
            <p className="mt-0.5 truncate text-xs text-[var(--color-text-secondary)]" title={mimeLabel}>
              {mimeLabel}
            </p>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              {formatSize(response.sizeBytes)} ({response.sizeBytes.toLocaleString()} bytes)
            </p>
          </div>
        </div>

        {!response.tempPath && (
          <p className="mt-3 rounded border border-[var(--color-border)] bg-[var(--color-elevated)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">
            {t("response.binaryUnavailable")}
          </p>
        )}

        {saveError && (
          <p role="alert" className="mt-3 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            {saveError}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={!response.tempPath || saving}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-3.5 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {saving ? t("response.savingFile") : t("response.downloadFile")}
          </button>
        </div>
      </div>
    </section>
  );
}

function AttachmentBanner({ response }: { response: ResponseData }) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);

  const handleDownload = async () => {
    setSaving(true);
    try {
      await saveResponseToDisk(response, response.body);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to save response: ${err}`),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--color-border)] bg-[var(--color-elevated)] px-3 py-1.5 text-xs text-[var(--color-text-secondary)]">
      <span className="truncate font-medium" title={response.fileName}>
        {response.fileName} ({formatSize(response.sizeBytes)})
      </span>
      <button
        type="button"
        onClick={() => void handleDownload()}
        disabled={saving}
        className="flex cursor-pointer items-center gap-1 rounded bg-[var(--color-accent)] px-2.5 py-1 font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Download className="h-3 w-3" aria-hidden="true" />
        {saving ? t("response.savingFile") : t("response.downloadFile")}
      </button>
    </div>
  );
}

function ResponseBodyContent({ response }: { response: ResponseData }) {
  const language = getLanguageFromHeaders(response.headers);
  const formattedBody = response.isBinary ? response.body : tryFormatBody(response.body, language);
  return (
    <>
      <ResponseBodyActions body={formattedBody} response={response} />
      {response.isBinary ? (
        <BinaryResponseCard response={response} />
      ) : (
        <>
          {response.fileName && response.tempPath && <AttachmentBanner response={response} />}
          {response.truncated && <TruncationBanner response={response} />}
          <div className="min-h-0 flex-1">
            <CodeEditor
              value={formattedBody}
              onChange={() => {}}
              language={language}
              height="100%"
              readOnly
              lineNumbers={false}
              minimap={false}
            />
          </div>
        </>
      )}
    </>
  );
}

/** Standalone Response Body pane rendered below the Request panel in split-body mode. */
export function ResponseBodyPanel() {
  const { t } = useTranslation();
  const tab = useActiveTab();

  if (!tab) return null;

  const { response, error, loading, savedResponses, activeSavedResponseId } = tab;
  const activeSaved = savedResponses.find((sr) => sr.id === activeSavedResponseId);

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-surface)] pr-3">
        <div className="flex items-center gap-2">
          <span className="border-b-2 border-blue-500 px-4 py-2 text-sm text-[var(--color-text-primary)]">
            {t("response.body")}
          </span>
          {activeSaved && (
            <span className="rounded bg-[var(--color-accent)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--color-accent)]">
              Saved: {activeSaved.name}
            </span>
          )}
        </div>
        {response && <ResponseStatusSummary response={response} />}
      </div>

      {loading ? (
        <ResponseSkeleton />
      ) : error ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
          <AlertCircle className="h-10 w-10 text-red-500" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-red-400">{error.message}</p>
            {error.suggestion && (
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">{error.suggestion}</p>
            )}
          </div>
        </div>
      ) : !response ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <EmptyState
            icon={<RocketIcon />}
            title={t("response.noResponse")}
            description="Use Ctrl+Enter to send quickly"
          />
          {savedResponses.length > 0 && (
            <button
              type="button"
              onClick={() => useTabStore.getState().loadSavedResponse(savedResponses[0].id)}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-primary)] transition-colors hover:border-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
            >
              <BookmarkCheck className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Load Saved ({savedResponses.length})
            </button>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 animate-fade-in flex-col p-3 pb-0">
          <ResponseBodyContent response={response} />
        </div>
      )}
    </div>
  );
}

export function ResponsePanel({ excludeBody = false }: { excludeBody?: boolean }) {
  const { t } = useTranslation();
  const tab = useActiveTab();
  const [activeTab, setActiveTab] = useState<ResponseTab>(excludeBody ? "code" : "body");
  const resolvedTab: ResponseTab = excludeBody && activeTab === "body" ? "code" : activeTab;

  const testResults = tab?.testResults ?? [];
  const assertionResults = tab?.assertionResults ?? [];

  const failedCount = useMemo(
    () => (testResults.filter((t) => !t.passed).length) +
      (assertionResults.filter((a) => !a.passed).length),
    [testResults, assertionResults],
  );

  if (!tab) return null;

  const { response, error, loading, consoleOutput, savedResponses } = tab;

  const hasTestResults = testResults.length > 0 || assertionResults.length > 0;

  // Loading state — skeleton shimmer
  if (loading) {
    return (
      <div className="flex flex-1 flex-col overflow-hidden">
        <ResponseSkeleton />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Tabs -- always on top */}
      <ResponseTabs
        activeTab={resolvedTab}
        setActiveTab={setActiveTab}
        excludeBody={excludeBody}
        response={response}
        hasTestResults={hasTestResults}
        failedCount={failedCount}
        consoleCount={consoleOutput.length}
        savedCount={savedResponses.length}
      />

      {/* Status bar -- below tabs, always visible when response exists */}
      {response && (resolvedTab === "body" || resolvedTab === "headers" || resolvedTab === "cookies" || resolvedTab === "timing") && (
        <div className="border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5">
          <ResponseStatusSummary response={response} />
        </div>
      )}

      {/* Error state: shown only in Body tab (ResponseBodyPanel handles it in split-body mode) */}
      {error && resolvedTab === "body" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
          <AlertCircle className="h-10 w-10 text-red-500" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-red-400">{error.message}</p>
            {error.suggestion && (
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">{error.suggestion}</p>
            )}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!response && !(error && resolvedTab === "body") && resolvedTab !== "code" && resolvedTab !== "tests" && resolvedTab !== "console" && resolvedTab !== "saved" && (
        <EmptyState
          icon={<RocketIcon />}
          title={t("response.noResponse")}
          description="Use Ctrl+Enter to send quickly"
        />
      )}

      {/* Content */}
      {resolvedTab === "code" && <CodeGenerationPanel />}

      {resolvedTab === "saved" && <SavedResponsesPanel />}

      {resolvedTab === "tests" && (
        <div className="flex-1 overflow-auto p-3">
          <TestResultsPanel
            testResults={testResults}
            assertionResults={assertionResults}
          />
        </div>
      )}

      {resolvedTab === "console" && (
        <div className="flex-1 overflow-auto p-3">
          <ConsolePanel entries={consoleOutput} />
        </div>
      )}

      {response && (resolvedTab === "body" || resolvedTab === "headers" || resolvedTab === "cookies" || resolvedTab === "timing") && (
        <div className={`flex-1 animate-fade-in ${resolvedTab === "body" ? "flex min-h-0 flex-col p-3 pb-0" : "overflow-auto p-3"}`}>
        {resolvedTab === "body" && <ResponseBodyContent response={response} />}

        {resolvedTab === "headers" && (
          <table className="w-full text-sm">
            <tbody>
              {response.headers.map((h, i) => (
                <tr key={i} className="border-b border-[var(--color-elevated)]">
                  <td className="py-1 pr-4 font-medium text-[var(--color-text-secondary)]">
                    {h.key}
                  </td>
                  <td className="py-1 text-[var(--color-text-primary)]">{h.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {resolvedTab === "cookies" && (
          <>
            {response.cookies.length === 0 ? (
              <p className="text-sm text-[var(--color-text-dimmed)]">No cookies</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-[var(--color-text-muted)]">
                    <th className="pb-1 pr-4">Name</th>
                    <th className="pb-1 pr-4">Value</th>
                    <th className="pb-1 pr-4">Domain</th>
                    <th className="pb-1">Path</th>
                  </tr>
                </thead>
                <tbody>
                  {response.cookies.map((c, i) => (
                    <tr key={i} className="border-b border-[var(--color-elevated)]">
                      <td className="py-1 pr-4 font-medium text-[var(--color-text-secondary)]">
                        {c.name}
                      </td>
                      <td className="py-1 pr-4 text-[var(--color-text-primary)]">{c.value}</td>
                      <td className="py-1 pr-4 text-[var(--color-text-muted)]">
                        {c.domain ?? "—"}
                      </td>
                      <td className="py-1 text-[var(--color-text-muted)]">{c.path ?? "/"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}

        {resolvedTab === "timing" && <TimingPanel response={response} />}
      </div>
      )}
    </div>
  );
}

function ResponseBodyActions({ body, response }: { body: string; response: ResponseData }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [savePopoverOpen, setSavePopoverOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const tab = useActiveTab();
  const { saveSnapshot, open: openDiff } = useDiffStore();
  const isBinary = Boolean(response.isBinary);

  const handleCopy = async () => {
    if (isBinary) return;
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError("Failed to copy to clipboard"),
      );
    }
  };

  const handleSave = async () => {
    try {
      await saveResponseToDisk(response, body);
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to save response: ${err}`),
      );
    }
  };

  const handleSaveToRequest = async () => {
    const saved = await useTabStore.getState().saveCurrentResponse(saveName);
    setSavePopoverOpen(false);
    if (!saved) return;
    import("@/stores/toast-store").then(({ useToastStore }) => {
      if (tab?.filePath) {
        useToastStore.getState().showSuccess(`Saved response "${saved.name}"`);
      } else {
        useToastStore
          .getState()
          .showInfo("Saved in tab. Press Ctrl+S to save this request to a collection.");
      }
    });
  };

  return (
    <div className="mb-2 flex flex-wrap items-center gap-1">
      <button
        type="button"
        onClick={handleCopy}
        disabled={isBinary}
        className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-secondary)] disabled:cursor-not-allowed disabled:opacity-45"
        title={isBinary ? t("response.binaryNoCopy") : t("response.copy")}
      >
        {copied ? <Check className="h-3 w-3 text-green-500" /> : <ClipboardCopy className="h-3 w-3" />}
        {copied ? t("response.copied") : t("response.copy")}
      </button>
      {tab?.response && (
        <Popover.Root
          open={savePopoverOpen}
          onOpenChange={(open) => {
            setSavePopoverOpen(open);
            if (open && tab.response) {
              setSaveName(`${tab.response.status} ${tab.response.statusText}`.trim());
            }
          }}
        >
          <Popover.Trigger asChild>
            <button
              type="button"
              className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[var(--color-accent)] hover:bg-[var(--color-elevated)]"
              title="Save this response snapshot to the request"
            >
              <BookmarkCheck className="h-3 w-3" />
              Save Response
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="bottom"
              align="start"
              sideOffset={6}
              className="z-50 w-72 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-xl focus:outline-none"
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveToRequest();
                }}
                className="space-y-2"
              >
                <label className="block text-xs font-medium text-[var(--color-text-secondary)]">
                  Response snapshot name
                </label>
                <input
                  type="text"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="e.g. 200 OK - Valid Token"
                  autoFocus
                  className="w-full rounded border border-[var(--color-border)] bg-[var(--color-elevated)] px-2.5 py-1.5 text-xs text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSavePopoverOpen(false)}
                    className="rounded px-2.5 py-1 text-xs text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded bg-[var(--color-accent)] px-3 py-1 text-xs font-medium text-white hover:opacity-90"
                  >
                    Save
                  </button>
                </div>
              </form>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
      <button
        type="button"
        onClick={handleSave}
        className="flex items-center gap-1 rounded px-2 py-1 text-xs text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-secondary)]"
        title={t("response.saveToFile")}
      >
        <Download className="h-3 w-3" />
        Export
      </button>
      {tab?.response && (
        <>
          <button
            type="button"
            onClick={() => {
              if (tab.response) {
                saveSnapshot(tab.name || "Response", tab.response);
              }
            }}
            className="flex items-center gap-1 rounded px-2 py-1 text-xs text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-secondary)]"
            title={t("response.saveForDiff")}
          >
            <BookmarkPlus className="h-3 w-3" />
            {t("response.saveForDiff")}
          </button>
          <button
            type="button"
            onClick={openDiff}
            className="flex items-center gap-1 rounded px-2 py-1 text-xs text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-secondary)]"
            title={t("response.compare")}
          >
            <ArrowLeftRight className="h-3 w-3" />
            {t("response.compare")}
          </button>
        </>
      )}
    </div>
  );
}

function ResponseTabs({
  activeTab,
  setActiveTab,
  excludeBody = false,
  response,
  hasTestResults,
  failedCount,
  consoleCount,
  savedCount,
}: {
  activeTab: ResponseTab;
  setActiveTab: (tab: ResponseTab) => void;
  excludeBody?: boolean;
  response: { headers: { key: string; value: string }[]; cookies: { name: string }[] } | null;
  hasTestResults: boolean;
  failedCount: number;
  consoleCount: number;
  savedCount: number;
}) {
  const { t } = useTranslation();

  const TAB_IDS: ResponseTab[] = excludeBody
    ? ["code", "headers", "cookies", "tests", "timing", "console", "saved"]
    : ["body", "headers", "cookies", "tests", "timing", "console", "code", "saved"];
  const TAB_LABEL_KEYS: Record<ResponseTab, string> = {
    body: "response.body",
    headers: "response.headers",
    cookies: "response.cookies",
    tests: "response.tests",
    timing: "response.timing",
    console: "response.console",
    code: "response.code",
    saved: "Saved",
  };

  return (
    <div className="flex shrink-0 gap-0 overflow-x-auto border-b border-[var(--color-border)] bg-[var(--color-surface)]">
      {TAB_IDS.map((tabId) => (
        <button
          key={tabId}
          onClick={() => setActiveTab(tabId)}
          className={`shrink-0 whitespace-nowrap px-4 py-2 text-sm transition-colors ${
            activeTab === tabId
              ? "border-b-2 border-blue-500 text-[var(--color-text-primary)]"
              : "text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]"
          }`}
        >
          {tabId === "saved" ? "Saved" : t(TAB_LABEL_KEYS[tabId])}
          {tabId === "headers" && response && (
            <span className="ml-1 text-xs text-[var(--color-text-dimmed)]">
              ({response.headers.length})
            </span>
          )}
          {tabId === "cookies" && response && response.cookies.length > 0 && (
            <span className="ml-1 text-xs text-[var(--color-text-dimmed)]">
              ({response.cookies.length})
            </span>
          )}
          {tabId === "tests" && hasTestResults && (
            <span className={`ml-1 text-xs ${failedCount > 0 ? "text-red-400" : "text-green-500"}`}>
              {failedCount > 0 ? `${failedCount} fail` : "pass"}
            </span>
          )}
          {tabId === "console" && consoleCount > 0 && (
            <span className="ml-1 text-xs text-[var(--color-text-dimmed)]">
              ({consoleCount})
            </span>
          )}
          {tabId === "saved" && savedCount > 0 && (
            <span className="ml-1 text-xs text-[var(--color-text-dimmed)]">
              ({savedCount})
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

function ConsolePanel({ entries }: { entries: ConsoleEntry[] }) {
  if (entries.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-[var(--color-text-dimmed)]">
        No console output. Use <code className="rounded bg-[var(--color-elevated)] px-1">console.log()</code> in scripts.
      </div>
    );
  }

  return (
    <div className="space-y-0.5 font-mono text-sm">
      {entries.map((entry, i) => (
        <div
          key={i}
          className={`rounded px-2 py-1 ${
            entry.level === "error"
              ? "bg-red-500/10 text-red-400"
              : entry.level === "warn"
                ? "bg-yellow-500/10 text-yellow-400"
                : "text-[var(--color-text-primary)]"
          }`}
        >
          <span className="mr-2 text-xs text-[var(--color-text-dimmed)]">
            [{entry.level}]
          </span>
          {entry.message}
        </div>
      ))}
    </div>
  );
}

function TruncationBanner({ response }: { response: { truncated?: boolean; fullSize?: number; tempPath?: string } }) {
  const [loading, setLoading] = useState(false);
  const tab = useActiveTab();

  const handleLoadFull = async () => {
    if (!response.tempPath || !tab) return;
    setLoading(true);
    try {
      const fullBody = await readFullResponse(response.tempPath);
      // Update the tab's response body in-place
      useTabStore.getState().updateResponse(tab.id, { body: fullBody, truncated: false });
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to load full response: ${err}`),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mb-2 flex items-center gap-2 rounded bg-yellow-500/10 px-3 py-2 text-xs text-yellow-400">
      <span>
        Response truncated (showing 1 MB of {formatSize(response.fullSize ?? 0)}).
      </span>
      {response.tempPath && (
        <button
          onClick={handleLoadFull}
          disabled={loading}
          className="rounded bg-yellow-500/20 px-2 py-0.5 font-medium hover:bg-yellow-500/30 disabled:opacity-50"
        >
          {loading ? "Loading..." : "Load Full Response"}
        </button>
      )}
    </div>
  );
}

function tryFormatBody(body: string, language: string): string {
  if (language === "json") {
    try {
      return JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      return body;
    }
  }
  return body;
}

function getLanguageFromHeaders(headers: KeyValuePair[]): string {
  const contentType = headers
    .find((h) => h.key.toLowerCase() === "content-type")
    ?.value?.toLowerCase()
    .split(";")[0]
    .trim();

  if (!contentType) return "plaintext";
  if (contentType.includes("json")) return "json";
  if (contentType.includes("xml")) return "xml";
  if (contentType.includes("html")) return "html";
  if (contentType.includes("javascript")) return "javascript";
  if (contentType.includes("css")) return "css";
  if (contentType.includes("yaml") || contentType.includes("x-yaml")) return "yaml";
  return "plaintext";
}
