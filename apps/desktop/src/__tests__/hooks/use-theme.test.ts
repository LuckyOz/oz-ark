import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";

vi.mock("@/lib/tauri-api", () => ({
  getSettings: vi.fn().mockResolvedValue({}),
  updateSettings: vi.fn().mockResolvedValue({}),
}));

import { useTheme, useResolvedTheme } from "@/hooks/use-theme";
import { useSettingsStore } from "@/stores/settings-store";
import { themeValues } from "@/styles/tokens";

describe("Dracula theme", () => {
  beforeEach(() => {
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-accent");
  });

  it("defines dracula tokens and applies data-theme='dracula'", () => {
    expect(themeValues.dracula.surface).toBe("#282a36");
    expect(themeValues.dracula.textPrimary).toBe("#f8f8f2");

    act(() => {
      useSettingsStore.setState((state) => ({
        settings: { ...state.settings, theme: "dracula" },
      }));
    });

    renderHook(() => useTheme());
    const { result } = renderHook(() => useResolvedTheme());

    expect(document.documentElement.getAttribute("data-theme")).toBe("dracula");
    expect(result.current).toBe("dracula");
  });
});
