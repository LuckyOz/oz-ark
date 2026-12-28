import { useEffect, useState, useCallback, useRef, lazy, Suspense } from "react";
import { ActivityBar, type ActivityView } from "@/components/layout/activity-bar";
import { SidePanel } from "@/components/layout/side-panel";
import { TabBar } from "@/components/tabs/tab-bar";
import { UrlBar } from "@/components/request/url-bar";
import { RequestPanel } from "@/components/request/request-panel";
import { ResponsePanel, ResponseBodyPanel } from "@/components/response/response-panel";
import { CommandPalette } from "@/components/command-palette/command-palette";
import { GraphQLView } from "@/components/graphql/graphql-view";
import { GrpcView } from "@/components/grpc/grpc-view";
import { WebSocketView } from "@/components/websocket/websocket-view";
import { SSEView } from "@/components/sse/sse-view";
import { MqttView } from "@/components/mqtt/mqtt-view";
import { SocketIoView } from "@/components/socketio/socketio-view";
import type { TabProtocol } from "@apiark/types";
import { useTabStore, useActiveTab, initWindowStateTracker } from "@/stores/tab-store";
import { useHistoryStore } from "@/stores/history-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useTheme } from "@/hooks/use-theme";
import { useAutoSave } from "@/hooks/use-auto-save";
import { useFileWatcher } from "@/hooks/use-file-watcher";
import { WelcomeScreen } from "@/components/onboarding/welcome-screen";
import { GuidedTour } from "@/components/onboarding/guided-tour";
import { useCollectionStore } from "@/stores/collection-store";
import { useShortcutsStore } from "@/stores/shortcuts-store";
import { AlertCircle, X, RefreshCw, FileX, GitMerge, ArrowRightLeft, Terminal } from "lucide-react";
import { ToastContainer } from "@/components/ui/toast-container";
import * as Dialog from "@radix-ui/react-dialog";
import { useResponsive } from "@/hooks/use-responsive";
import { useTranslation } from "react-i18next";
import { Breadcrumb } from "@/components/layout/breadcrumb";
import { StatusBar } from "@/components/layout/status-bar";
import { PanelDivider, SidebarDivider } from "@/components/ui/panel-divider";
import { FolderPickerDialog } from "@/components/web/folder-picker-dialog";
import { WebAuthGate } from "@/components/web/web-auth-gate";
import { getAuthStatus, getServerInfo, isWeb, listenEvent } from "@/lib/platform";

// Lazy-load dialogs — only downloaded when first opened
const SettingsDialog = lazy(() => import("@/components/settings/settings-dialog").then(m => ({ default: m.SettingsDialog })));
const CurlImportDialog = lazy(() => import("@/components/request/curl-import-dialog").then(m => ({ default: m.CurlImportDialog })));
const CollectionRunnerDialog = lazy(() => import("@/components/runner/collection-runner-dialog").then(m => ({ default: m.CollectionRunnerDialog })));
const ImportDialog = lazy(() => import("@/components/import/import-dialog").then(m => ({ default: m.ImportDialog })));
const ResponseDiffDialog = lazy(() => import("@/components/response/response-diff-dialog").then(m => ({ default: m.ResponseDiffDialog })));
const SaveAsDialog = lazy(() => import("@/components/request/save-as-dialog").then(m => ({ default: m.SaveAsDialog })));

function App() {
  const { t } = useTranslation();
  const { newTab, closeTab, save, send, persistTabs, restoreTabs, undoTab, redoTab } = useTabStore();
  const activeTab = useActiveTab();
  const tabs = useTabStore((s) => s.tabs);
  const activeTabId = useTabStore((s) => s.activeTabId);
  const { loadSettings, updateSettings } = useSettingsStore();
  const sidebarWidth = useSettingsStore((s) => s.settings.sidebarWidth);
  const settingsLoaded = useSettingsStore((s) => s.loaded);
  const onboardingComplete = useSettingsStore((s) => s.settings.onboardingComplete);
  const [showWelcome, setShowWelcome] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [curlImportOpen, setCurlImportOpen] = useState(false);
  const [curlInitialInput, setCurlInitialInput] = useState<string | undefined>(undefined);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [runnerOpen, setRunnerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [activeView, setActiveView] = useState<ActivityView>("collections");
  const [sidePanelVisible, setSidePanelVisible] = useState(true);
  const [pendingEditEnv, setPendingEditEnv] = useState<{
    collectionPath?: string | null;
    envName?: string | null;
    scope?: "shared" | "personal" | null;
    requestId: number;
  } | null>(null);
  const [zenMode, setZenMode] = useState(false);
  const [webAuthReady, setWebAuthReady] = useState(() => !isWeb());
  const [webNeedsLogin, setWebNeedsLogin] = useState(false);
  const urlBarRef = useRef<HTMLInputElement>(null);
  const envSelectorRef = useRef<HTMLSelectElement>(null);
  const sidePanelRef = useRef<HTMLDivElement>(null);
  const { isCompact } = useResponsive();

  useTheme();
  useFileWatcher();
  const { autoSaveError } = useAutoSave();

  // Init window state tracker once on mount
  useEffect(() => {
    initWindowStateTracker();
  }, []);

  // Check single-password auth gate in web mode (and react to 401 responses)
  useEffect(() => {
    if (!isWeb()) return;

    const handleAuthRequired = () => {
      setWebNeedsLogin(true);
      setWebAuthReady(false);
    };
    window.addEventListener("apiark:auth-required", handleAuthRequired);

    void getAuthStatus()
      .then((status) => {
        if (status.authRequired && !status.authenticated) {
          setWebNeedsLogin(true);
          setWebAuthReady(false);
        } else {
          setWebNeedsLogin(false);
          setWebAuthReady(true);
        }
      })
      .catch(() => {
        setWebNeedsLogin(false);
        setWebAuthReady(true);
      });

    return () => window.removeEventListener("apiark:auth-required", handleAuthRequired);
  }, []);

  // Load settings, restore tabs, and auto-open mounted collections in web mode
  useEffect(() => {
    if (!webAuthReady) return;
    let cancelled = false;

    const init = async () => {
      await Promise.all([loadSettings(), restoreTabs()]);
      if (!isWeb() || cancelled) return;

      if (useCollectionStore.getState().collections.length === 0) {
        try {
          const info = await getServerInfo();
          if (cancelled || info.detectedCollections.length === 0) return;
          for (const col of info.detectedCollections) {
            await useCollectionStore.getState().openCollection(col.path);
          }
          if (!useSettingsStore.getState().settings.onboardingComplete) {
            await updateSettings({ onboardingComplete: true });
          }
        } catch {
          // Non-fatal: user can open or create a collection manually
        }
      }
    };

    void init();
    return () => {
      cancelled = true;
    };
  }, [webAuthReady, loadSettings, restoreTabs, updateSettings]);

  // Open OAuth authorization popup in web mode when backend emits oauth:open-url
  useEffect(() => {
    if (!isWeb() || !webAuthReady) return;
    let cancelled = false;
    let unlisten: (() => void) | null = null;

    void listenEvent<{ url: string }>("oauth:open-url", (event) => {
      if (cancelled || !event.payload?.url) return;
      window.open(event.payload.url, "apiark-oauth", "width=600,height=720");
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [webAuthReady]);

  // Show welcome screen on first run
  useEffect(() => {
    if (settingsLoaded && !onboardingComplete) {
      setShowWelcome(true);
    }
  }, [settingsLoaded, onboardingComplete]);

  // Persist tabs on change (debounced)
  useEffect(() => {
    const timer = setTimeout(() => persistTabs(), 500);
    return () => clearTimeout(timer);
  }, [tabs, activeTabId, persistTabs]);

  // Persist tabs on window close — warn about unsaved new tabs
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      persistTabs();
      if (useTabStore.getState().hasUnsavedNewTabs()) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [persistTabs]);

  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const openRunner = useCallback(() => setRunnerOpen(true), []);
  const openCurlImport = useCallback(() => {
    setCurlInitialInput(undefined);
    setCurlImportOpen(true);
  }, []);

  // Listen for settings open event from AI dialog and other components
  useEffect(() => {
    const handler = (e: Event) => {
      const section = (e as CustomEvent).detail?.section;
      setSettingsOpen(true);
      if (section) {
        // Wait for dialog to render, then scroll to section
        setTimeout(() => {
          document.getElementById(`settings-${section}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 100);
      }
    };
    window.addEventListener("apiark:open-settings", handler);
    return () => window.removeEventListener("apiark:open-settings", handler);
  }, []);

  // Listen for cURL import event from toolbar, NewTabDropdown, ImportDialog, or UrlBar
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ initialCurl?: string }>).detail;
      setCurlInitialInput(detail?.initialCurl);
      setCurlImportOpen(true);
    };
    window.addEventListener("apiark:open-curl-import", handler);
    return () => window.removeEventListener("apiark:open-curl-import", handler);
  }, []);

  // Listen for save-as event from TabBar save button
  useEffect(() => {
    const handler = () => setSaveAsOpen(true);
    window.addEventListener("apiark:open-save-as", handler);
    return () => window.removeEventListener("apiark:open-save-as", handler);
  }, []);

  // Listen for open-environments event from StatusBar quick menu / Edit Env button
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          collectionPath?: string | null;
          envName?: string | null;
          scope?: "shared" | "personal" | null;
        }>
      ).detail;
      if (detail) {
        setPendingEditEnv({ ...detail, requestId: Date.now() });
      }
      setActiveView("environments");
      setSidePanelVisible(true);
    };
    window.addEventListener("apiark:open-environments", handler);
    return () => window.removeEventListener("apiark:open-environments", handler);
  }, []);

  // Toggle side panel when clicking same activity view
  const handleViewChange = useCallback((view: ActivityView) => {
    if (view === activeView && sidePanelVisible) {
      setSidePanelVisible(false);
    } else {
      setActiveView(view);
      setSidePanelVisible(true);
    }
  }, [activeView, sidePanelVisible]);

  // Keyboard shortcuts
  const matchShortcut = useShortcutsStore((s) => s.matchShortcut);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Escape exits zen mode (not customizable)
      if (e.key === "Escape" && zenMode) {
        e.preventDefault();
        setZenMode(false);
        return;
      }

      const action = matchShortcut(e);
      if (!action) return;

      e.preventDefault();

      switch (action) {
        case "newTab":
          newTab();
          break;
        case "newWindow":
          import("@/lib/tauri-api").then((m) => m.openNewWindow().catch(() => {}));
          break;
        case "closeTab":
          if (activeTab) closeTab(activeTab.id);
          break;
        case "save":
          if (activeTab && !activeTab.filePath) {
            setSaveAsOpen(true);
          } else {
            save();
          }
          break;
        case "send":
          send();
          break;
        case "settings":
          setSettingsOpen(true);
          break;
        case "curlImport":
          setCurlImportOpen(true);
          break;
        case "commandPalette":
          setCommandPaletteOpen(true);
          break;
        case "focusUrl":
          urlBarRef.current?.focus();
          break;
        case "focusEnv":
          envSelectorRef.current?.focus();
          break;
        case "toggleSidebar":
          setSidePanelVisible((prev) => !prev);
          break;
        case "toggleZen":
          setZenMode((prev) => !prev);
          break;
        case "undo":
          undoTab();
          break;
        case "redo":
          redoTab();
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [newTab, closeTab, save, send, undoTab, redoTab, activeTab, zenMode, matchShortcut]);

  // Refresh history when a request completes
  useEffect(() => {
    if (activeTab && !activeTab.loading && (activeTab.response || activeTab.error)) {
      useHistoryStore.getState().loadHistory();
    }
  }, [activeTab?.loading, activeTab?.response, activeTab?.error]);

  if (isWeb() && webNeedsLogin) {
    return (
      <WebAuthGate
        onAuthenticated={() => {
          setWebNeedsLogin(false);
          setWebAuthReady(true);
        }}
      />
    );
  }

  if (isWeb() && !webAuthReady) {
    return (
      <main className="flex h-screen items-center justify-center bg-[var(--color-bg)] text-sm text-[var(--color-text-secondary)]">
        Checking workspace access...
      </main>
    );
  }

  if (showWelcome) {
    return (
      <>
        <WelcomeScreen
          onComplete={(startTour?: boolean) => {
            setShowWelcome(false);
            if (startTour) setShowTour(true);
          }}
          onOpenImport={() => {
            setShowWelcome(false);
            setImportOpen(true);
          }}
        />
        {isWeb() && <FolderPickerDialog />}
      </>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-[var(--color-bg)] text-[var(--color-text-primary)]">
      <a href="#main-content" className="sr-skip-link">Skip to content</a>

      {/* Auto-save error banner */}
      {autoSaveError && (
        <div className="flex items-center gap-2 bg-[var(--color-error)]/10 px-4 py-2 text-sm text-[var(--color-error)]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{t("errors.autoSaveFailed", { reason: autoSaveError })}</span>
          <button
            onClick={() => useTabStore.getState().autoSave()}
            className="rounded-md bg-[var(--color-error)]/20 px-2 py-0.5 text-xs hover:bg-[var(--color-error)]/30"
          >
            {t("common.retry")}
          </button>
          <button
            onClick={() => useTabStore.getState().clearAutoSaveError()}
            className="rounded p-0.5 hover:bg-[var(--color-error)]/20"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* File conflict banner */}
      {activeTab?.conflictState && (
        <ConflictBanner tabId={activeTab.id} conflictState={activeTab.conflictState} />
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* Activity Bar */}
        {!zenMode && (
          <ActivityBar
            activeView={activeView}
            runnerOpen={runnerOpen}
            onViewChange={handleViewChange}
            onOpenRunner={openRunner}
            onOpenSettings={openSettings}
          />
        )}

        {/* Side Panel */}
        {!zenMode && sidePanelVisible && !isCompact && (
          <>
            <SidePanel
              activeView={activeView}
              panelRef={sidePanelRef}
              envSelectorRef={envSelectorRef}
              pendingEditEnv={pendingEditEnv}
              onConsumePendingEditEnv={() => setPendingEditEnv(null)}
              onOpenImport={() => setImportOpen(true)}
            />
            <SidebarDivider
              panelRef={sidePanelRef}
              currentWidth={sidebarWidth}
              onResizeEnd={(width) => updateSettings({ sidebarWidth: width })}
              onDoubleClick={() => updateSettings({ sidebarWidth: 400 })}
            />
          </>
        )}

        {/* Main Panel */}
        <main id="main-content" className="flex flex-1 flex-col overflow-hidden bg-[var(--color-card)]" role="main">
          {/* Tab Bar */}
          {!zenMode && <TabBar />}

          {activeTab ? (
            <ProtocolView protocol={activeTab.protocol} urlBarRef={urlBarRef} />
          ) : (
            <EmptyState />
          )}
        </main>
      </div>

      {/* Status bar */}
      {!zenMode && <StatusBar />}

      {/* Zen mode indicator */}
      {zenMode && (
        <div className="absolute left-1/2 top-3 z-50 -translate-x-1/2 animate-fade-in rounded-lg bg-[var(--color-elevated)] px-3 py-1 text-xs text-[var(--color-text-dimmed)] opacity-60">
          {t("app.zenMode")}
        </div>
      )}

      <Suspense fallback={null}>
        <SaveAsDialog
          open={saveAsOpen}
          onOpenChange={setSaveAsOpen}
          defaultName={activeTab?.name === "Untitled Request" ? "" : activeTab?.name ?? ""}
          onSave={async (collectionPath, dir, filename, name) => {
            try {
              const { createRequest } = useCollectionStore.getState();
              const filePath = await createRequest(dir, filename, name, collectionPath);
              // Update the active tab with the new file path and save
              const tabStore = useTabStore.getState();
              const tabId = tabStore.activeTabId;
              if (tabId) {
                useTabStore.setState((state) => ({
                  tabs: state.tabs.map((t) =>
                    t.id === tabId
                      ? { ...t, filePath, collectionPath, name, isDirty: true }
                      : t,
                  ),
                }));
                // Now save the actual content
                await tabStore.save();
              }
            } catch (err) {
              import("@/stores/toast-store").then(({ useToastStore }) =>
                useToastStore.getState().showError(`Failed to save: ${String(err)}`),
              );
            }
          }}
        />
        <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
        <CurlImportDialog
          open={curlImportOpen}
          onOpenChange={(v) => {
            setCurlImportOpen(v);
            if (!v) setCurlInitialInput(undefined);
          }}
          initialCurl={curlInitialInput}
        />
        <CollectionRunnerDialog open={runnerOpen} onOpenChange={setRunnerOpen} />
        <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
        <ResponseDiffDialog />
      </Suspense>
      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        onOpenSettings={openSettings}
        onOpenCurlImport={openCurlImport}
        onOpenRunner={openRunner}
        onOpenImport={() => setImportOpen(true)}
        onToggleZen={() => setZenMode((p) => !p)}
      />
      {showTour && <GuidedTour onComplete={() => setShowTour(false)} />}
      <MigrationDialog />
      {isWeb() && <FolderPickerDialog />}
      <ToastContainer />
    </div>
  );
}

function ProtocolView({
  protocol,
  urlBarRef,
}: {
  protocol: TabProtocol;
  urlBarRef: React.RefObject<HTMLInputElement | null>;
}) {
  const { isCompact } = useResponsive();
  const panelRatio = useSettingsStore((s) => s.settings.panelRatio);
  const bodyPanelRatio = useSettingsStore((s) => s.settings.bodyPanelRatio ?? 0.5);
  const layout = useSettingsStore((s) => s.settings.layout);
  const { updateSettings } = useSettingsStore();
  const containerRef = useRef<HTMLDivElement>(null);
  const requestPanelRef = useRef<HTMLDivElement>(null);
  const leftSplitRef = useRef<HTMLDivElement>(null);
  const topRequestPanelRef = useRef<HTMLDivElement>(null);
  const [tabbedActivePanel, setTabbedActivePanel] = useState<"request" | "response">("request");

  const isTabbed = layout === "tabbed";
  const isSplitBody = !isTabbed && !isCompact && layout === "vertical";
  const isVertical = isCompact;

  const handleResizeEnd = useCallback(
    (ratio: number) => {
      updateSettings({ panelRatio: Math.round(ratio * 100) / 100 });
    },
    [updateSettings],
  );

  const handleDoubleClick = useCallback(() => {
    // Reset to 50/50 — update DOM immediately + persist
    const panel = requestPanelRef.current;
    if (panel) {
      if (isVertical) panel.style.height = "50%";
      else panel.style.width = "50%";
    }
    updateSettings({ panelRatio: 0.5 });
  }, [updateSettings, isVertical]);

  const handleBodyResizeEnd = useCallback(
    (ratio: number) => {
      updateSettings({ bodyPanelRatio: Math.round(ratio * 100) / 100 });
    },
    [updateSettings],
  );

  const handleBodyDoubleClick = useCallback(() => {
    const panel = topRequestPanelRef.current;
    if (panel) {
      panel.style.height = "50%";
    }
    updateSettings({ bodyPanelRatio: 0.5 });
  }, [updateSettings]);

  switch (protocol) {
    case "graphql":
      return <GraphQLView />;
    case "grpc":
      return <GrpcView />;
    case "websocket":
      return <WebSocketView />;
    case "sse":
      return <SSEView />;
    case "mqtt":
      return <MqttView />;
    case "socketio":
      return <SocketIoView />;
    default:
      return (
        <>
          <Breadcrumb />
          <UrlBar ref={urlBarRef} />
          {isTabbed ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Tabbed layout panel switcher */}
              <div className="flex shrink-0 border-b border-[var(--color-border)] bg-[var(--color-surface)]">
                <button
                  onClick={() => setTabbedActivePanel("request")}
                  className={`px-4 py-2 text-sm font-medium transition-colors ${
                    tabbedActivePanel === "request"
                      ? "border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]"
                      : "text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]"
                  }`}
                >
                  Request
                </button>
                <button
                  onClick={() => setTabbedActivePanel("response")}
                  className={`px-4 py-2 text-sm font-medium transition-colors ${
                    tabbedActivePanel === "response"
                      ? "border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]"
                      : "text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]"
                  }`}
                >
                  Response
                </button>
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {tabbedActivePanel === "request" ? (
                  <div data-tour="request-panel" className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <RequestPanel />
                  </div>
                ) : (
                  <div data-tour="response-panel" className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <ResponsePanel />
                  </div>
                )}
              </div>
            </div>
          ) : isSplitBody ? (
            <div
              ref={containerRef}
              className="flex flex-1 flex-row overflow-hidden"
            >
              <div
                ref={requestPanelRef}
                className="flex min-w-0 shrink-0 flex-col overflow-hidden"
                style={{ width: `${panelRatio * 100}%` }}
              >
                <div ref={leftSplitRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  <div
                    ref={topRequestPanelRef}
                    data-tour="request-panel"
                    className="flex min-h-0 shrink-0 flex-col overflow-hidden"
                    style={{ height: `${bodyPanelRatio * 100}%` }}
                  >
                    <RequestPanel />
                  </div>
                  <PanelDivider
                    direction="vertical"
                    containerRef={leftSplitRef}
                    panelRef={topRequestPanelRef}
                    onResizeEnd={handleBodyResizeEnd}
                    onDoubleClick={handleBodyDoubleClick}
                  />
                  <div
                    data-tour="response-body-panel"
                    className="flex min-h-0 flex-1 flex-col overflow-hidden"
                  >
                    <ResponseBodyPanel />
                  </div>
                </div>
              </div>
              <PanelDivider
                direction="horizontal"
                containerRef={containerRef}
                panelRef={requestPanelRef}
                onResizeEnd={handleResizeEnd}
                onDoubleClick={handleDoubleClick}
              />
              <div
                data-tour="response-panel"
                className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
              >
                <ResponsePanel excludeBody />
              </div>
            </div>
          ) : (
            <div
              ref={containerRef}
              className={`flex min-h-0 flex-1 overflow-hidden ${isVertical ? "flex-col" : "flex-row"}`}
            >
              <div
                ref={requestPanelRef}
                data-tour="request-panel"
                className="flex min-h-0 min-w-0 shrink-0 flex-col overflow-hidden"
                style={isVertical
                  ? { height: `${panelRatio * 100}%` }
                  : { width: `${panelRatio * 100}%` }
                }
              >
                <RequestPanel />
              </div>
              <PanelDivider
                direction={isVertical ? "vertical" : "horizontal"}
                containerRef={containerRef}
                panelRef={requestPanelRef}
                onResizeEnd={handleResizeEnd}
                onDoubleClick={handleDoubleClick}
              />
              <div
                data-tour="response-panel"
                className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
              >
                <ResponsePanel />
              </div>
            </div>
          )}
        </>
      );
  }
}

function EmptyState() {
  const { t } = useTranslation();
  const { newTab, newGraphQLTab, newWebSocketTab } = useTabStore();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6">
      {/* Logo */}
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--color-accent)] shadow-lg">
        <ArrowRightLeft className="h-8 w-8 text-white" />
      </div>

      <div className="text-center">
        <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">
          {t("app.readyToBuild")}
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          {t("app.readyToBuildDesc")}
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-3">
        <button
          onClick={newTab}
          className="flex items-center gap-2 rounded-lg bg-[var(--color-accent)] px-5 py-2.5 text-sm font-medium text-white transition-all hover:bg-[var(--color-accent-hover)] active:scale-[0.98]"
        >
          {t("tabs.httpRequest")}
        </button>
        <button
          onClick={() => window.dispatchEvent(new CustomEvent("apiark:open-curl-import"))}
          className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-elevated)] px-5 py-2.5 text-sm font-medium text-[var(--color-text-secondary)] transition-all hover:bg-[var(--color-card-hover)] active:scale-[0.98]"
        >
          <Terminal className="h-4 w-4" />
          {t("tabs.importCurl")}
        </button>
        <button
          onClick={newGraphQLTab}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-elevated)] px-5 py-2.5 text-sm font-medium text-[var(--color-text-secondary)] transition-all hover:bg-[var(--color-card-hover)] active:scale-[0.98]"
        >
          GraphQL
        </button>
        <button
          onClick={newWebSocketTab}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-elevated)] px-5 py-2.5 text-sm font-medium text-[var(--color-text-secondary)] transition-all hover:bg-[var(--color-card-hover)] active:scale-[0.98]"
        >
          WebSocket
        </button>
      </div>

      <p className="text-xs text-[var(--color-text-dimmed)]">
        <kbd className="rounded border border-[var(--color-border)] bg-[var(--color-elevated)] px-1.5 py-0.5 text-[10px]">
          Ctrl+N
        </kbd>{" "}
        new request{" "}
        <kbd className="ml-2 rounded border border-[var(--color-border)] bg-[var(--color-elevated)] px-1.5 py-0.5 text-[10px]">
          Ctrl+K
        </kbd>{" "}
        command palette
      </p>
    </div>
  );
}

function ConflictBanner({ tabId, conflictState }: { tabId: string; conflictState: "external-change" | "deleted" | "merge-conflict" }) {
  const { reloadFromDisk, dismissConflict, closeTab } = useTabStore();

  const bannerButton = "rounded-md px-3 py-1 text-xs font-medium transition-colors";

  if (conflictState === "merge-conflict") {
    return (
      <div className="flex items-center gap-3 border-b-2 border-[var(--color-warning)] bg-[var(--color-warning)]/15 px-4 py-3 text-sm font-medium text-[var(--color-warning)]">
        <GitMerge className="h-5 w-5 shrink-0" />
        <span className="flex-1">
          This file has Git merge conflicts. Please resolve them in your editor or Git tool, then reload.
        </span>
        <button onClick={() => reloadFromDisk(tabId)} className={`${bannerButton} bg-[var(--color-warning)]/20 hover:bg-[var(--color-warning)]/30`}>Reload</button>
        <button onClick={() => closeTab(tabId)} className={`${bannerButton} bg-[var(--color-warning)]/20 hover:bg-[var(--color-warning)]/30`}>Close</button>
      </div>
    );
  }

  if (conflictState === "deleted") {
    return (
      <div className="flex items-center gap-3 border-b-2 border-[var(--color-error)] bg-[var(--color-error)]/15 px-4 py-3 text-sm font-medium text-[var(--color-error)]">
        <FileX className="h-5 w-5 shrink-0" />
        <span className="flex-1">This file was deleted externally.</span>
        <button onClick={() => closeTab(tabId)} className={`${bannerButton} bg-[var(--color-error)]/20 hover:bg-[var(--color-error)]/30`}>Close</button>
        <button onClick={() => dismissConflict(tabId)} className="rounded p-1 hover:bg-[var(--color-error)]/20"><X className="h-4 w-4" /></button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 border-b-2 border-[var(--color-accent)] bg-[var(--color-accent)]/15 px-4 py-3 text-sm font-medium text-[var(--color-accent)]">
      <RefreshCw className="h-5 w-5 shrink-0" />
      <span className="flex-1">This file was changed externally.</span>
      <button onClick={() => reloadFromDisk(tabId)} className={`${bannerButton} bg-[var(--color-accent)]/20 hover:bg-[var(--color-accent)]/30`}>Reload</button>
      <button onClick={() => dismissConflict(tabId)} className={`${bannerButton} bg-[var(--color-accent)]/20 hover:bg-[var(--color-accent)]/30`}>Keep Mine</button>
      <button onClick={() => dismissConflict(tabId)} className="rounded p-1 hover:bg-[var(--color-accent)]/20"><X className="h-4 w-4" /></button>
    </div>
  );
}

function MigrationDialog() {
  const { t } = useTranslation();
  const { migrationPrompt, dismissMigration, acceptMigration, openReadOnly } =
    useCollectionStore();

  if (!migrationPrompt) return null;
  const { status } = migrationPrompt;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && dismissMigration()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl focus:outline-none">
          <div className="border-b border-[var(--color-border)] px-6 py-4">
            <Dialog.Title className="text-base font-semibold text-[var(--color-text-primary)]">
              {status.isNewer ? t("migration.newerFormat") : t("migration.title")}
            </Dialog.Title>
          </div>
          <div className="space-y-3 px-6 py-4">
            {status.isNewer ? (
              <p className="text-sm text-[var(--color-text-secondary)]">
                This collection uses format v{status.collectionVersion}, but this
                version of ApiArk only supports up to v{status.currentVersion}.
                You can open it in read-only mode.
              </p>
            ) : (
              <p className="text-sm text-[var(--color-text-secondary)]">
                This collection uses format v{status.collectionVersion}. The
                current version is v{status.currentVersion}. Would you like to
                upgrade?
              </p>
            )}
            {!status.isNewer && (
              <p className="text-xs text-[var(--color-text-muted)]">
                Tip: commit your collection to Git before upgrading so you can
                revert if needed.
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2 border-t border-[var(--color-border)] px-6 py-3">
            <button onClick={dismissMigration} className="rounded-lg px-3 py-1.5 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-elevated)]">Cancel</button>
            <button onClick={openReadOnly} className="rounded-lg bg-[var(--color-elevated)] px-3 py-1.5 text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-border)]">{t("migration.readOnly")}</button>
            {!status.isNewer && (
              <button onClick={acceptMigration} className="rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-sm text-white hover:brightness-110">{t("migration.upgrade")}</button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default App;
