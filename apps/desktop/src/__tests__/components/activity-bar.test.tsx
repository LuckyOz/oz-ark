import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ActivityBar } from "@/components/layout/activity-bar";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      (
        ({
          "sidebar.collections": "Collections",
          "sidebar.environments": "Environments",
          "history.title": "History",
          "runner.title": "Collection Runner",
          "settings.title": "Settings",
        }) as Record<string, string>
      )[key] ?? key,
  }),
}));

afterEach(() => {
  cleanup();
});

describe("ActivityBar", () => {
  it("renders Collection Runner right after History and invokes onOpenRunner on click", () => {
    const onOpenRunner = vi.fn();

    render(
      <ActivityBar
        activeView="collections"
        runnerOpen={false}
        onViewChange={vi.fn()}
        onOpenRunner={onOpenRunner}
        onOpenSettings={vi.fn()}
      />,
    );

    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Collections",
      "Environments",
      "History",
      "Collection Runner",
      "Settings (Ctrl+,)",
    ]);

    const runnerBtn = screen.getByRole("button", { name: "Collection Runner" });
    fireEvent.click(runnerBtn);
    expect(onOpenRunner).toHaveBeenCalledTimes(1);
  });

  it("shows active indicator when runnerOpen is true", () => {
    render(
      <ActivityBar
        activeView="collections"
        runnerOpen
        onViewChange={vi.fn()}
        onOpenRunner={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );

    const runnerBtn = screen.getByRole("button", { name: "Collection Runner" });
    expect(runnerBtn.className).toContain("text-violet-400");
    expect(runnerBtn.querySelector("span")).not.toBeNull();
  });
});
