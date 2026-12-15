import { useCallback, useRef } from "react";

interface PanelDividerProps {
  direction: "horizontal" | "vertical";
  panelRef: React.RefObject<HTMLDivElement | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onResizeEnd: (ratio: number) => void;
  onDoubleClick: () => void;
}

/**
 * Draggable divider that resizes panels by directly mutating DOM styles
 * during drag for maximum smoothness (no React re-renders until mouse up).
 */
export function PanelDivider({ direction, panelRef, containerRef, onResizeEnd, onDoubleClick }: PanelDividerProps) {
  const lastRatio = useRef(0.5);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();

      const container = containerRef.current;
      const panel = panelRef.current;
      if (!container || !panel) return;

      const rect = container.getBoundingClientRect();
      const isH = direction === "horizontal";

      const onMouseMove = (ev: MouseEvent) => {
        let ratio: number;
        if (isH) {
          ratio = (ev.clientX - rect.left) / rect.width;
        } else {
          ratio = (ev.clientY - rect.top) / rect.height;
        }
        ratio = Math.min(0.8, Math.max(0.2, ratio));
        lastRatio.current = ratio;
        // Direct DOM mutation — no React re-render, instant feedback
        if (isH) {
          panel.style.width = `${ratio * 100}%`;
        } else {
          panel.style.height = `${ratio * 100}%`;
        }
      };

      const onMouseUp = () => {
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        onResizeEnd(lastRatio.current);
      };

      document.body.style.cursor = isH ? "col-resize" : "row-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [direction, panelRef, containerRef, onResizeEnd],
  );

  const isHorizontal = direction === "horizontal";

  return (
    <div
      role="separator"
      aria-orientation={isHorizontal ? "vertical" : "horizontal"}
      aria-label={isHorizontal ? "Resize panels horizontally" : "Resize panels vertically"}
      onMouseDown={handleMouseDown}
      onDoubleClick={onDoubleClick}
      className={`group relative shrink-0 select-none ${
        isHorizontal
          ? "w-1.5 cursor-col-resize"
          : "h-1.5 cursor-row-resize"
      }`}
    >
      {/* Visible line confined strictly inside divider track so adjacent scrollbars stay clickable */}
      <div
        className={`pointer-events-none absolute bg-[var(--color-border)] transition-colors group-hover:bg-[var(--color-accent)] group-active:bg-[var(--color-accent)] ${
          isHorizontal
            ? "inset-y-0 left-[2px] w-0.5 rounded-full"
            : "inset-x-0 top-[2px] h-0.5 rounded-full"
        }`}
      />
    </div>
  );
}

interface SidebarDividerProps {
  panelRef: React.RefObject<HTMLDivElement | null>;
  currentWidth: number;
  minWidth?: number;
  maxWidth?: number;
  onResizeEnd: (width: number) => void;
  onDoubleClick: () => void;
}

/**
 * Draggable and keyboard-accessible vertical divider for resizing the sidebar
 * in pixels without triggering React re-renders during drag.
 */
export function SidebarDivider({
  panelRef,
  currentWidth,
  minWidth = 180,
  maxWidth = 720,
  onResizeEnd,
  onDoubleClick,
}: SidebarDividerProps) {
  const lastWidth = useRef(currentWidth);

  const clampWidth = useCallback(
    (w: number) => {
      const viewportCap = typeof window !== "undefined" ? Math.max(minWidth, window.innerWidth - 360) : maxWidth;
      return Math.round(Math.min(Math.min(maxWidth, viewportCap), Math.max(minWidth, w)));
    },
    [minWidth, maxWidth],
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const panel = panelRef.current;
      if (!panel) return;

      const startX = e.clientX;
      const startWidth = panel.getBoundingClientRect().width;
      lastWidth.current = clampWidth(startWidth);

      const onMouseMove = (ev: MouseEvent) => {
        const nextWidth = clampWidth(startWidth + (ev.clientX - startX));
        lastWidth.current = nextWidth;
        panel.style.width = `${nextWidth}px`;
      };

      const onMouseUp = () => {
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        onResizeEnd(lastWidth.current);
      };

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [panelRef, clampWidth, onResizeEnd],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const step = e.shiftKey ? 48 : 16;
      const delta = e.key === "ArrowRight" ? step : -step;
      const nextWidth = clampWidth(currentWidth + delta);
      if (panelRef.current) {
        panelRef.current.style.width = `${nextWidth}px`;
      }
      onResizeEnd(nextWidth);
    },
    [currentWidth, clampWidth, panelRef, onResizeEnd],
  );

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={currentWidth}
      tabIndex={0}
      onMouseDown={handleMouseDown}
      onDoubleClick={onDoubleClick}
      onKeyDown={handleKeyDown}
      className="group relative w-1.5 shrink-0 select-none cursor-col-resize bg-[var(--color-surface)] focus-visible:outline-none [&:focus-visible>div:first-child]:bg-[var(--color-accent)]"
    >
      <div className="pointer-events-none absolute inset-y-0 left-[2px] w-0.5 rounded-full bg-[var(--color-border)] transition-colors group-hover:bg-[var(--color-accent)] group-active:bg-[var(--color-accent)]" />
    </div>
  );
}
