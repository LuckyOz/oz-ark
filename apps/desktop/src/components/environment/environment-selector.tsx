import { useEffect, forwardRef } from "react";
import { useTranslation } from "react-i18next";
import { useEnvironmentStore } from "@/stores/environment-store";
import { useCollectionStore } from "@/stores/collection-store";
import { useTabStore } from "@/stores/tab-store";

export const EnvironmentSelector = forwardRef<HTMLSelectElement>(
  function EnvironmentSelector(_props, ref) {
    const { t } = useTranslation();
    const {
      environments,
      activeEnvironmentName,
      activeCollectionPath,
      defaultEnvByCollection,
      setActiveEnvironment,
      setActiveCollectionPath,
      loadEnvironments,
    } = useEnvironmentStore();
    const defaultEnvironmentName = activeCollectionPath
      ? defaultEnvByCollection[activeCollectionPath] ?? null
      : null;
    const { collections } = useCollectionStore();
    const activeTabCollectionPath = useTabStore((s) => {
      const tab = s.tabs.find((t) => t.id === s.activeTabId);
      return tab?.collectionPath ?? null;
    });

    const openCollectionPaths = collections
      .filter((c) => c.type === "collection")
      .map((c) => c.path);

    const targetCollectionPath =
      (activeCollectionPath && openCollectionPaths.includes(activeCollectionPath)
        ? activeCollectionPath
        : null) ??
      (activeTabCollectionPath && openCollectionPaths.includes(activeTabCollectionPath)
        ? activeTabCollectionPath
        : null) ??
      openCollectionPaths[0] ??
      null;

    // Keep active environments synced with the active tab/collection
    useEffect(() => {
      if (!targetCollectionPath) {
        if (activeCollectionPath !== null) {
          setActiveCollectionPath(null);
        }
        return;
      }
      if (targetCollectionPath !== activeCollectionPath) {
        loadEnvironments(targetCollectionPath);
      }
    }, [targetCollectionPath, activeCollectionPath, loadEnvironments, setActiveCollectionPath]);

    if (environments.length === 0) {
      return (
        <p className="text-xs text-[var(--color-text-dimmed)]">
          {t("environment.noEnvironments")}
        </p>
      );
    }

    return (
      <select
        ref={ref}
        data-tour="environment"
        value={activeEnvironmentName ?? ""}
        onChange={(e) =>
          setActiveEnvironment(e.target.value || null)
        }
        className="w-full rounded bg-[var(--color-elevated)] px-2 py-1.5 text-xs text-[var(--color-text-primary)] outline-none focus:ring-1 focus:ring-blue-500"
      >
        <option value="">{t("environment.noEnvironment")}</option>
        {environments.map((env) => (
          <option key={env.name} value={env.name}>
            {env.name}
            {defaultEnvironmentName === env.name ? " (Default)" : ""}
          </option>
        ))}
      </select>
    );
  },
);
