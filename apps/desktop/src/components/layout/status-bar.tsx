import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { getAppVersion, isWeb, logoutWeb, getAuthStatus } from "@/lib/platform";
import { LogOut } from "lucide-react";
import * as Popover from "@radix-ui/react-popover";
import { useEnvironmentStore } from "@/stores/environment-store";
import { useCollectionStore } from "@/stores/collection-store";
import { useTabStore } from "@/stores/tab-store";
import { saveEnvironment } from "@/lib/tauri-api";
import { Globe, FolderOpen, Check, ChevronUp, Star, Trash2, Plus, Settings2, Pencil } from "lucide-react";
import { LayoutToggle } from "@/components/layout/layout-toggle";

export function StatusBar() {
  const [appVersion, setAppVersion] = useState("");
  const [authRequired, setAuthRequired] = useState(false);
  useEffect(() => {
    void getAppVersion().then(setAppVersion).catch(() => {});
    if (isWeb()) {
      void getAuthStatus().then((s) => setAuthRequired(s.authRequired)).catch(() => {});
    }
  }, []);
  const collections = useCollectionStore((s) => s.collections);

  const handleSignOut = async () => {
    await logoutWeb();
    window.dispatchEvent(new CustomEvent("apiark:auth-required"));
  };

  return (
    <div className="flex h-9 shrink-0 items-center border-t border-[var(--color-border)] bg-[var(--color-activity-bar)] px-3 text-[13px]">
      {/* Left side */}
      <div className="flex items-center gap-3">
        <StatusBarEnvMenu />
        {collections.length > 0 && (
          <span className="flex items-center gap-1 text-[var(--color-text-muted)]">
            <FolderOpen className="h-4 w-4" />
            {collections.length} collection{collections.length !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      <div className="flex-1" />

      {/* Right side */}
      <div className="flex items-center gap-2">
        {/* Layout toggle */}
        <LayoutToggle variant="status" />

        {authRequired && (
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)]"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        )}

        <span className="text-[var(--color-text-dimmed)]">ApiArk v{appVersion}</span>
      </div>
    </div>
  );
}

/** Interactive status bar environment switcher and quick manager. */
function StatusBarEnvMenu() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const {
    environments,
    activeEnvironmentName,
    activeCollectionPath,
    defaultEnvByCollection,
    setActiveEnvironment,
    setDefaultEnvironment,
    deleteEnvironment,
    loadEnvironments,
  } = useEnvironmentStore();
  const collections = useCollectionStore((s) => s.collections);
  const activeTabCollectionPath = useTabStore((s) => {
    const tab = s.tabs.find((tabItem) => tabItem.id === s.activeTabId);
    return tab?.collectionPath ?? null;
  });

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

  useEffect(() => {
    if (collectionPath && collectionPath !== activeCollectionPath) {
      void loadEnvironments(collectionPath);
    }
  }, [collectionPath, activeCollectionPath, loadEnvironments]);

  if (!collectionPath) return null;

  const defaultEnvName = defaultEnvByCollection[collectionPath] ?? null;
  const activeColName = openCollections.find((c) => c.path === collectionPath)?.name ?? "Collection";

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setConfirmDeleteKey(null);
      setCreating(false);
      setNewName("");
    }
  };

  const handleCreateEnv = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    try {
      await saveEnvironment(collectionPath, { name: trimmed, variables: {}, secrets: [] });
      await loadEnvironments(collectionPath);
      setActiveEnvironment(trimmed);
      setCreating(false);
      setNewName("");
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to create environment: ${err}`),
      );
    }
  };

  const openEnvironmentsMenu = (envName?: string | null, scope?: "shared" | "personal" | null) => {
    handleOpenChange(false);
    window.dispatchEvent(
      new CustomEvent("apiark:open-environments", {
        detail: { collectionPath, envName: envName ?? null, scope: scope ?? null },
      }),
    );
  };

  return (
    <div className="flex items-center gap-0.5">
      <Popover.Root open={open} onOpenChange={handleOpenChange}>
        <Popover.Trigger asChild>
          <button
            type="button"
            className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            title="Switch environment"
            aria-label="Switch environment"
          >
            <Globe className="h-4 w-4 text-[var(--color-accent)]" aria-hidden="true" />
            <span>{activeEnvironmentName ?? t("environment.noEnvironment")}</span>
            <ChevronUp className="h-3 w-3 opacity-60" aria-hidden="true" />
          </button>
        </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          className="z-50 w-72 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2 shadow-2xl focus:outline-none"
        >
          {/* Header / collection switcher */}
          <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-[var(--color-border)] px-1 pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              {t("sidebar.environments")}
            </span>
            {openCollections.length > 1 ? (
              <select
                aria-label="Collection for environment"
                value={collectionPath}
                onChange={(e) => {
                  setConfirmDeleteKey(null);
                  void loadEnvironments(e.target.value);
                }}
                className="max-w-[145px] truncate rounded bg-[var(--color-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--color-text-primary)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
              >
                {openCollections.map((col) => (
                  <option key={col.path} value={col.path}>
                    {col.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="max-w-[145px] truncate text-[11px] text-[var(--color-text-dimmed)]">
                {activeColName}
              </span>
            )}
          </div>

          {/* Environment choices */}
          <div className="max-h-56 space-y-0.5 overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                setActiveEnvironment(null);
                handleOpenChange(false);
              }}
              className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                activeEnvironmentName === null
                  ? "bg-[var(--color-accent)]/15 font-medium text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              <span>{t("environment.noEnvironment")}</span>
              {activeEnvironmentName === null && <Check className="h-3.5 w-3.5" />}
            </button>

            {environments.map((env) => {
              const rowKey = `${env.scope ?? "shared"}:${env.name}`;
              const isActive = activeEnvironmentName === env.name;
              const isDefault = defaultEnvName === env.name;
              const isConfirming = confirmDeleteKey === rowKey;

              return (
                <div
                  key={rowKey}
                  className={`group flex items-center gap-1 rounded-md px-1.5 py-1 text-xs transition-colors ${
                    isActive
                      ? "bg-[var(--color-accent)]/10 text-[var(--color-accent)]"
                      : "text-[var(--color-text-primary)] hover:bg-[var(--color-elevated)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveEnvironment(env.name);
                      handleOpenChange(false);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
                  >
                    <Check className={`h-3.5 w-3.5 shrink-0 ${isActive ? "opacity-100" : "opacity-0"}`} />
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
                  </button>

                  {isConfirming ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteKey(null);
                          void deleteEnvironment(collectionPath, env.name, env.scope).catch((err) => {
                            import("@/stores/toast-store").then(({ useToastStore }) =>
                              useToastStore.getState().showError(`Failed to remove environment: ${err}`),
                            );
                          });
                        }}
                        className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-red-700"
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(null)}
                        className="rounded px-1 py-0.5 text-[10px] text-[var(--color-text-muted)] hover:bg-[var(--color-card)]"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => openEnvironmentsMenu(env.name, env.scope ?? null)}
                        title={`Edit ${env.name}`}
                        aria-label={`Edit ${env.name}`}
                        className="cursor-pointer rounded p-1 text-[var(--color-text-dimmed)] opacity-60 transition-colors hover:bg-[var(--color-card)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)] group-hover:opacity-100"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = isDefault ? null : env.name;
                          void setDefaultEnvironment(collectionPath, next);
                        }}
                        aria-pressed={isDefault}
                        title={isDefault ? "Clear default environment" : "Set as default environment"}
                        className={`cursor-pointer rounded p-1 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)] ${
                          isDefault
                            ? "text-amber-400 hover:bg-[var(--color-card)]"
                            : "text-[var(--color-text-dimmed)] opacity-60 hover:bg-[var(--color-card)] hover:text-amber-400 group-hover:opacity-100"
                        }`}
                      >
                        <Star className={`h-3 w-3 ${isDefault ? "fill-current" : ""}`} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(rowKey)}
                        title={`Remove ${env.name}`}
                        aria-label={`Remove ${env.name}`}
                        className="cursor-pointer rounded p-1 text-[var(--color-text-dimmed)] opacity-60 transition-colors hover:bg-[var(--color-card)] hover:text-red-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)] group-hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Inline quick create */}
          {creating && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateEnv();
              }}
              className="mt-2 flex items-center gap-1 border-t border-[var(--color-border)] pt-2"
            >
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Environment name"
                autoFocus
                className="min-w-0 flex-1 rounded bg-[var(--color-elevated)] px-2 py-1 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
              />
              <button
                type="submit"
                disabled={!newName.trim()}
                className="rounded bg-[var(--color-accent)] px-2 py-1 text-xs font-medium text-white disabled:opacity-50"
              >
                Add
              </button>
            </form>
          )}

          {/* Footer actions */}
          <div className="mt-2 flex items-center justify-between gap-1 border-t border-[var(--color-border)] pt-2">
            <button
              type="button"
              onClick={() => setCreating((prev) => !prev)}
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Env
            </button>
            <button
              type="button"
              onClick={() => openEnvironmentsMenu(null)}
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs text-[var(--color-accent)] hover:bg-[var(--color-elevated)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              Manage Envs
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
    <button
      type="button"
      onClick={() => openEnvironmentsMenu(activeEnvironmentName)}
      className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-xs text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-elevated)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
      title={t("environment.edit", "Edit Environment")}
      aria-label={t("environment.edit", "Edit Environment")}
    >
      <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{t("environment.editEnv", "Edit Env")}</span>
    </button>
  </div>
  );
}
