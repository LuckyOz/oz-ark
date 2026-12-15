import { create } from "zustand";
import type { CollectionDefaults, EnvironmentData } from "@apiark/types";
import {
  loadEnvironments as loadEnvironmentsApi,
  getResolvedVariables as getResolvedVariablesApi,
  loadRootDotenv,
  deleteEnvironment as deleteEnvironmentApi,
  getCollectionDefaults as getCollectionDefaultsApi,
  updateCollectionDefaults as updateCollectionDefaultsApi,
} from "@/lib/tauri-api";

interface EnvironmentState {
  environments: EnvironmentData[];
  activeEnvironmentName: string | null;
  activeCollectionPath: string | null;
  /** Runtime variable overrides for the active collection (not persisted to disk) */
  runtimeOverrides: Record<string, string>;
  /** Selected environment name remembered per collection path */
  activeEnvByCollection: Record<string, string | null>;
  /** Configured default environment persisted in .apiark/apiark.yaml per collection path */
  defaultEnvByCollection: Record<string, string | null>;
  /** Runtime variable overrides scoped per collection path */
  runtimeOverridesByCollection: Record<string, Record<string, string>>;

  loadEnvironments: (collectionPath: string) => Promise<void>;
  setActiveEnvironment: (name: string | null) => void;
  setDefaultEnvironment: (collectionPath: string, name: string | null) => Promise<void>;
  deleteEnvironment: (
    collectionPath: string,
    name: string,
    scope?: "shared" | "personal",
  ) => Promise<void>;
  setActiveCollectionPath: (path: string | null) => void;
  clearCollectionState: (collectionPath: string) => void;
  getResolvedVariables: () => Promise<Record<string, string>>;
  applyMutations: (mutations: Record<string, string | null>) => void;
  removeRuntimeOverride: (key: string) => void;
  clearRuntimeOverrides: () => void;
}

let latestLoadSeq = 0;

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function resolveInitialEnvironment(
  envs: EnvironmentData[],
  configuredDefault: string | null | undefined,
): string | null {
  if (configuredDefault === "") return null;
  if (configuredDefault && envs.some((e) => e.name === configuredDefault)) {
    return configuredDefault;
  }
  return envs.length > 0 ? envs[0].name : null;
}

async function safeGetCollectionDefaults(
  collectionPath: string,
): Promise<CollectionDefaults | null> {
  if (typeof getCollectionDefaultsApi !== "function") return null;
  try {
    return await getCollectionDefaultsApi(collectionPath);
  } catch {
    return null;
  }
}

export const useEnvironmentStore = create<EnvironmentState>((set, get) => ({
  environments: [],
  activeEnvironmentName: null,
  activeCollectionPath: null,
  runtimeOverrides: {},
  activeEnvByCollection: {},
  defaultEnvByCollection: {},
  runtimeOverridesByCollection: {},

  loadEnvironments: async (collectionPath) => {
    const seq = ++latestLoadSeq;
    const prev = get();
    const isSwitchingCollection = prev.activeCollectionPath !== collectionPath;
    if (isSwitchingCollection) {
      const cachedEnv = hasOwn(prev.activeEnvByCollection, collectionPath)
        ? prev.activeEnvByCollection[collectionPath]
        : null;
      const cachedOverrides = prev.runtimeOverridesByCollection[collectionPath] ?? {};
      set({
        environments: [],
        activeCollectionPath: collectionPath,
        activeEnvironmentName: cachedEnv,
        runtimeOverrides: cachedOverrides,
      });
    }

    try {
      const [envs, defaults] = await Promise.all([
        loadEnvironmentsApi(collectionPath),
        safeGetCollectionDefaults(collectionPath),
      ]);
      if (seq !== latestLoadSeq) return;

      const configuredDefault = defaults?.defaultEnvironment ?? null;

      set((state) => {
        const hasSaved = hasOwn(state.activeEnvByCollection, collectionPath);
        const saved = hasSaved ? state.activeEnvByCollection[collectionPath] : undefined;

        let nextEnvName: string | null;
        if (hasSaved) {
          if (saved === null) {
            nextEnvName = null;
          } else if (saved && envs.some((e) => e.name === saved)) {
            nextEnvName = saved;
          } else {
            nextEnvName = resolveInitialEnvironment(envs, configuredDefault);
          }
        } else {
          nextEnvName = resolveInitialEnvironment(envs, configuredDefault);
        }

        const nextOverrides = state.runtimeOverridesByCollection[collectionPath] ?? {};
        return {
          environments: envs,
          activeCollectionPath: collectionPath,
          activeEnvironmentName: nextEnvName,
          runtimeOverrides: nextOverrides,
          activeEnvByCollection: {
            ...state.activeEnvByCollection,
            [collectionPath]: nextEnvName,
          },
          defaultEnvByCollection: {
            ...state.defaultEnvByCollection,
            [collectionPath]: configuredDefault,
          },
        };
      });
    } catch (err) {
      if (seq !== latestLoadSeq) return;
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to load environments: ${err}`),
      );
    }
  },

  setActiveEnvironment: (name) => {
    set((state) => ({
      activeEnvironmentName: name,
      activeEnvByCollection: state.activeCollectionPath
        ? { ...state.activeEnvByCollection, [state.activeCollectionPath]: name }
        : state.activeEnvByCollection,
    }));
  },

  setDefaultEnvironment: async (collectionPath, name) => {
    const current = (await safeGetCollectionDefaults(collectionPath)) ?? {
      sendCookies: true,
      storeCookies: true,
      persistCookies: false,
    };
    await updateCollectionDefaultsApi(collectionPath, {
      ...current,
      defaultEnvironment: name,
    });

    set((state) => {
      const shouldActivate =
        name === "" ||
        (typeof name === "string" &&
          state.activeCollectionPath === collectionPath &&
          state.environments.some((e) => e.name === name));
      const activatedName = name === "" ? null : name;
      return {
        defaultEnvByCollection: {
          ...state.defaultEnvByCollection,
          [collectionPath]: name,
        },
        ...(shouldActivate && state.activeCollectionPath === collectionPath
          ? {
              activeEnvironmentName: activatedName,
              activeEnvByCollection: {
                ...state.activeEnvByCollection,
                [collectionPath]: activatedName,
              },
            }
          : {}),
      };
    });
  },

  deleteEnvironment: async (collectionPath, name, scope) => {
    await deleteEnvironmentApi(collectionPath, name, scope);

    // Clear persisted default if the removed environment was configured as default
    const defaults = await safeGetCollectionDefaults(collectionPath);
    if (defaults && defaults.defaultEnvironment === name) {
      await updateCollectionDefaultsApi(collectionPath, {
        ...defaults,
        defaultEnvironment: null,
      });
    }

    set((state) => {
      const { [collectionPath]: activeForCol, ...restActive } = state.activeEnvByCollection;
      const shouldClearActiveSelection = activeForCol === name;
      const isActiveCol = state.activeCollectionPath === collectionPath;
      const nextDefaultMap =
        state.defaultEnvByCollection[collectionPath] === name
          ? { ...state.defaultEnvByCollection, [collectionPath]: null }
          : state.defaultEnvByCollection;

      return {
        defaultEnvByCollection: nextDefaultMap,
        activeEnvByCollection: shouldClearActiveSelection
          ? restActive
          : state.activeEnvByCollection,
        ...(isActiveCol && state.activeEnvironmentName === name
          ? { activeEnvironmentName: null }
          : {}),
      };
    });

    if (get().activeCollectionPath === collectionPath) {
      await get().loadEnvironments(collectionPath);
    }
  },

  setActiveCollectionPath: (path) => {
    if (path === null) {
      latestLoadSeq++;
      set({
        environments: [],
        activeCollectionPath: null,
        activeEnvironmentName: null,
        runtimeOverrides: {},
      });
      return;
    }
    if (path !== get().activeCollectionPath) {
      void get().loadEnvironments(path);
    }
  },

  clearCollectionState: (collectionPath) => {
    set((state) => {
      const { [collectionPath]: _removedEnv, ...restEnv } = state.activeEnvByCollection;
      const { [collectionPath]: _removedDefault, ...restDefault } = state.defaultEnvByCollection;
      const { [collectionPath]: _removedOv, ...restOv } = state.runtimeOverridesByCollection;
      if (state.activeCollectionPath === collectionPath) {
        latestLoadSeq++;
        return {
          environments: [],
          activeCollectionPath: null,
          activeEnvironmentName: null,
          runtimeOverrides: {},
          activeEnvByCollection: restEnv,
          defaultEnvByCollection: restDefault,
          runtimeOverridesByCollection: restOv,
        };
      }
      return {
        activeEnvByCollection: restEnv,
        defaultEnvByCollection: restDefault,
        runtimeOverridesByCollection: restOv,
      };
    });
  },

  getResolvedVariables: async () => {
    const { activeCollectionPath, activeEnvironmentName, runtimeOverrides } = get();
    if (!activeCollectionPath) {
      return { ...runtimeOverrides };
    }
    if (!activeEnvironmentName) {
      // No environment selected — still load root .env variables
      try {
        const rootVars = await loadRootDotenv(activeCollectionPath);
        return { ...rootVars, ...runtimeOverrides };
      } catch (err) {
        import("@/stores/toast-store").then(({ useToastStore }) =>
          useToastStore.getState().showWarning("Could not load .env file"),
        );
        return { ...runtimeOverrides };
      }
    }
    try {
      const resolved = await getResolvedVariablesApi(
        activeCollectionPath,
        activeEnvironmentName,
      );
      return { ...resolved, ...runtimeOverrides };
    } catch (err) {
      import("@/stores/toast-store").then(({ useToastStore }) =>
        useToastStore.getState().showError(`Failed to resolve variables: ${err}`),
      );
      return { ...runtimeOverrides };
    }
  },

  applyMutations: (mutations) => {
    set((state) => {
      const overrides = { ...state.runtimeOverrides };
      for (const [key, value] of Object.entries(mutations)) {
        if (value === null) {
          delete overrides[key];
        } else {
          overrides[key] = value;
        }
      }
      return {
        runtimeOverrides: overrides,
        runtimeOverridesByCollection: state.activeCollectionPath
          ? { ...state.runtimeOverridesByCollection, [state.activeCollectionPath]: overrides }
          : state.runtimeOverridesByCollection,
      };
    });
  },

  removeRuntimeOverride: (key) => {
    set((state) => {
      if (!(key in state.runtimeOverrides)) return state;
      const { [key]: _removed, ...rest } = state.runtimeOverrides;
      return {
        runtimeOverrides: rest,
        runtimeOverridesByCollection: state.activeCollectionPath
          ? { ...state.runtimeOverridesByCollection, [state.activeCollectionPath]: rest }
          : state.runtimeOverridesByCollection,
      };
    });
  },

  clearRuntimeOverrides: () => {
    set((state) => ({
      runtimeOverrides: {},
      runtimeOverridesByCollection: state.activeCollectionPath
        ? { ...state.runtimeOverridesByCollection, [state.activeCollectionPath]: {} }
        : state.runtimeOverridesByCollection,
    }));
  },
}));
