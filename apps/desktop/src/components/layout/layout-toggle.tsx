import { Columns2, LayoutList, Rows2, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AppSettings } from "@apiark/types";
import { useSettingsStore } from "@/stores/settings-store";

export interface LayoutModeOption {
  value: AppSettings["layout"];
  labelKey: string;
  switchTitle: string;
  Icon: LucideIcon;
}

/** Ordered panel layout modes shared by toolbar, status bar, and settings UI. */
export const LAYOUT_MODES: LayoutModeOption[] = [
  {
    value: "vertical",
    labelKey: "settings.stacked",
    switchTitle: "Switch to side-by-side layout",
    Icon: Rows2,
  },
  {
    value: "horizontal",
    labelKey: "settings.sideBySide",
    switchTitle: "Switch to tabbed layout",
    Icon: Columns2,
  },
  {
    value: "tabbed",
    labelKey: "settings.tabbed",
    switchTitle: "Switch to stacked layout",
    Icon: LayoutList,
  },
];

interface LayoutToggleProps {
  variant?: "toolbar" | "status";
}

/** Switches between stacked (top/bottom), side-by-side, and tabbed request/response layouts. */
export function LayoutToggle({ variant = "toolbar" }: LayoutToggleProps) {
  const { t } = useTranslation();
  const layout = useSettingsStore((s) => s.settings.layout);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const currentIndex = Math.max(
    0,
    LAYOUT_MODES.findIndex((mode) => mode.value === layout),
  );
  const currentMode = LAYOUT_MODES[currentIndex];

  if (variant === "status") {
    const nextMode = LAYOUT_MODES[(currentIndex + 1) % LAYOUT_MODES.length];
    return (
      <button
        type="button"
        onClick={() => updateSettings({ layout: nextMode.value })}
        className="flex items-center gap-1 rounded text-[var(--color-text-dimmed)] transition-colors hover:text-[var(--color-text-secondary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
        aria-label={`${t("settings.panelLayout")}: ${t(currentMode.labelKey)}. ${currentMode.switchTitle}`}
        title={currentMode.switchTitle}
      >
        <currentMode.Icon className="h-4 w-4" />
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label={t("settings.panelLayout")}
      className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-elevated)] p-0.5"
    >
      {LAYOUT_MODES.map((mode) => {
        const active = mode.value === layout;
        const label = t(mode.labelKey);
        return (
          <button
            key={mode.value}
            type="button"
            onClick={() => updateSettings({ layout: mode.value })}
            aria-pressed={active}
            aria-label={label}
            title={label}
            className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${
              active
                ? "bg-[var(--color-card)] font-medium text-[var(--color-text-primary)] shadow-sm"
                : "text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
            }`}
          >
            <mode.Icon className={`h-3.5 w-3.5 ${active ? "text-[var(--color-accent)]" : ""}`} />
            {active && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
