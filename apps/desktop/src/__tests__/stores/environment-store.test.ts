import { describe, it, expect, beforeEach, vi } from "vitest";
import { useEnvironmentStore } from "@/stores/environment-store";
import {
  loadEnvironments as loadEnvironmentsApi,
  getResolvedVariables as getResolvedVariablesApi,
  deleteEnvironment as deleteEnvironmentApi,
  getCollectionDefaults as getCollectionDefaultsApi,
  updateCollectionDefaults as updateCollectionDefaultsApi,
} from "@/lib/tauri-api";

// Mock the Tauri API
vi.mock("@/lib/tauri-api", () => ({
  loadEnvironments: vi.fn().mockResolvedValue([
    { name: "development", variables: { baseUrl: "http://localhost:3000", apiKey: "dev-key" }, secrets: [] },
    { name: "production", variables: { baseUrl: "https://api.prod.com" }, secrets: ["apiKey"] },
  ]),
  getResolvedVariables: vi.fn().mockResolvedValue({
    baseUrl: "http://localhost:3000",
    apiKey: "dev-key",
  }),
  loadRootDotenv: vi.fn().mockResolvedValue({}),
  deleteEnvironment: vi.fn().mockResolvedValue(undefined),
  getCollectionDefaults: vi.fn().mockResolvedValue({
    sendCookies: true,
    storeCookies: true,
    persistCookies: false,
    defaultEnvironment: null,
  }),
  updateCollectionDefaults: vi.fn().mockResolvedValue(undefined),
}));

describe("Environment Store", () => {
  beforeEach(() => {
    vi.mocked(loadEnvironmentsApi).mockResolvedValue([
      { name: "development", variables: { baseUrl: "http://localhost:3000", apiKey: "dev-key" }, secrets: [] },
      { name: "production", variables: { baseUrl: "https://api.prod.com" }, secrets: ["apiKey"] },
    ]);
    vi.mocked(getResolvedVariablesApi).mockResolvedValue({
      baseUrl: "http://localhost:3000",
      apiKey: "dev-key",
    });
    vi.mocked(deleteEnvironmentApi).mockClear().mockResolvedValue(undefined);
    vi.mocked(getCollectionDefaultsApi).mockResolvedValue({
      sendCookies: true,
      storeCookies: true,
      persistCookies: false,
      defaultEnvironment: null,
    });
    vi.mocked(updateCollectionDefaultsApi).mockClear().mockResolvedValue(undefined);
    useEnvironmentStore.setState({
      environments: [],
      activeEnvironmentName: null,
      activeCollectionPath: null,
      runtimeOverrides: {},
      activeEnvByCollection: {},
      defaultEnvByCollection: {},
      runtimeOverridesByCollection: {},
    });
  });

  it("loads environments from collection", async () => {
    await useEnvironmentStore.getState().loadEnvironments("/test/collection");
    const state = useEnvironmentStore.getState();
    expect(state.environments).toHaveLength(2);
    expect(state.environments[0].name).toBe("development");
    expect(state.environments[1].name).toBe("production");
    expect(state.activeCollectionPath).toBe("/test/collection");
  });

  it("auto-selects first environment", async () => {
    await useEnvironmentStore.getState().loadEnvironments("/test/collection");
    expect(useEnvironmentStore.getState().activeEnvironmentName).toBe("development");
  });

  it("sets active environment", async () => {
    await useEnvironmentStore.getState().loadEnvironments("/test/collection");
    useEnvironmentStore.getState().setActiveEnvironment("production");
    expect(useEnvironmentStore.getState().activeEnvironmentName).toBe("production");
  });

  it("applies runtime mutations", () => {
    useEnvironmentStore.getState().applyMutations({
      newVar: "newValue",
      deleteVar: null,
    });
    const overrides = useEnvironmentStore.getState().runtimeOverrides;
    expect(overrides.newVar).toBe("newValue");
  });

  it("isolates environments, selection, and overrides per collection when names collide", async () => {
    vi.mocked(loadEnvironmentsApi).mockImplementation(async (colPath: string) => {
      if (colPath === "/col-a") {
        return [
          { name: "dev", variables: { baseUrl: "http://col-a.local" }, secrets: [] },
          { name: "staging", variables: { baseUrl: "http://col-a-stg.local" }, secrets: [] },
        ];
      }
      return [
        { name: "dev", variables: { baseUrl: "http://col-b.local" }, secrets: [] },
      ];
    });
    vi.mocked(getResolvedVariablesApi).mockImplementation(async (colPath: string, envName: string) => ({
      baseUrl: `${colPath}:${envName}`,
    }));

    await useEnvironmentStore.getState().loadEnvironments("/col-a");
    useEnvironmentStore.getState().setActiveEnvironment("staging");
    useEnvironmentStore.getState().applyMutations({ token: "token-a" });
    expect(await useEnvironmentStore.getState().getResolvedVariables()).toEqual({
      baseUrl: "/col-a:staging",
      token: "token-a",
    });

    await useEnvironmentStore.getState().loadEnvironments("/col-b");
    expect(useEnvironmentStore.getState().activeCollectionPath).toBe("/col-b");
    expect(useEnvironmentStore.getState().activeEnvironmentName).toBe("dev");
    expect(useEnvironmentStore.getState().environments[0].variables.baseUrl).toBe("http://col-b.local");
    expect(await useEnvironmentStore.getState().getResolvedVariables()).toEqual({
      baseUrl: "/col-b:dev",
    });

    await useEnvironmentStore.getState().loadEnvironments("/col-a");
    expect(useEnvironmentStore.getState().activeCollectionPath).toBe("/col-a");
    expect(useEnvironmentStore.getState().activeEnvironmentName).toBe("staging");
    expect(await useEnvironmentStore.getState().getResolvedVariables()).toEqual({
      baseUrl: "/col-a:staging",
      token: "token-a",
    });

    useEnvironmentStore.getState().removeRuntimeOverride("token");
    expect(useEnvironmentStore.getState().runtimeOverrides).toEqual({});

    useEnvironmentStore.getState().applyMutations({ a: "1", b: "2" });
    useEnvironmentStore.getState().clearRuntimeOverrides();
    expect(useEnvironmentStore.getState().runtimeOverrides).toEqual({});
  });

  it("uses configured collection defaultEnvironment on initial load and updates it", async () => {
    vi.mocked(getCollectionDefaultsApi).mockResolvedValue({
      sendCookies: true,
      storeCookies: true,
      persistCookies: false,
      defaultEnvironment: "production",
    });

    await useEnvironmentStore.getState().loadEnvironments("/test/collection");
    expect(useEnvironmentStore.getState().activeEnvironmentName).toBe("production");
    expect(useEnvironmentStore.getState().defaultEnvByCollection["/test/collection"]).toBe("production");

    await useEnvironmentStore.getState().setDefaultEnvironment("/test/collection", "development");
    expect(updateCollectionDefaultsApi).toHaveBeenCalledWith(
      "/test/collection",
      expect.objectContaining({ defaultEnvironment: "development" }),
    );
    expect(useEnvironmentStore.getState().activeEnvironmentName).toBe("development");
    expect(useEnvironmentStore.getState().defaultEnvByCollection["/test/collection"]).toBe("development");
  });

  it("deletes environment, clears matching default, and falls back to remaining env", async () => {
    vi.mocked(getCollectionDefaultsApi).mockResolvedValue({
      sendCookies: true,
      storeCookies: true,
      persistCookies: false,
      defaultEnvironment: "development",
    });
    await useEnvironmentStore.getState().loadEnvironments("/test/collection");
    expect(useEnvironmentStore.getState().activeEnvironmentName).toBe("development");

    vi.mocked(loadEnvironmentsApi).mockResolvedValueOnce([
      { name: "production", variables: { baseUrl: "https://api.prod.com" }, secrets: ["apiKey"] },
    ]);
    await useEnvironmentStore.getState().deleteEnvironment("/test/collection", "development", "shared");

    expect(deleteEnvironmentApi).toHaveBeenCalledWith("/test/collection", "development", "shared");
    expect(updateCollectionDefaultsApi).toHaveBeenCalledWith(
      "/test/collection",
      expect.objectContaining({ defaultEnvironment: null }),
    );
    expect(useEnvironmentStore.getState().activeEnvironmentName).toBe("production");
  });
});
