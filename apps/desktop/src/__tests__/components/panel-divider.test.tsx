import { createRef } from "react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PanelDivider, SidebarDivider } from "@/components/ui/panel-divider";

afterEach(() => {
  cleanup();
});

describe("PanelDivider", () => {
  it("renders a horizontal-split separator without negative-offset overlays over adjacent scrollbars", () => {
    const containerRef = createRef<HTMLDivElement>();
    const panelRef = createRef<HTMLDivElement>();

    const { container } = render(
      <div ref={containerRef}>
        <div ref={panelRef} />
        <PanelDivider
          direction="horizontal"
          containerRef={containerRef}
          panelRef={panelRef}
          onResizeEnd={vi.fn()}
          onDoubleClick={vi.fn()}
        />
      </div>,
    );

    const separator = screen.getByRole("separator", { name: "Resize panels horizontally" });
    expect(separator).toHaveAttribute("aria-orientation", "vertical");
    expect(separator.className).toContain("w-1.5");
    expect(separator.className).not.toMatch(/-(?:left|top|mx)-/);

    // Only the visible divider line child should exist and must not block pointer events
    expect(separator.children).toHaveLength(1);
    const line = separator.firstElementChild as HTMLElement;
    expect(line.className).toContain("pointer-events-none");
    expect(container.querySelector("[class*='-left-'], [class*='-top-'], [class*='-mx-']")).toBeNull();
  });

  it("renders a vertical-split separator with horizontal aria-orientation and no negative offsets", () => {
    const containerRef = createRef<HTMLDivElement>();
    const panelRef = createRef<HTMLDivElement>();

    render(
      <div ref={containerRef}>
        <div ref={panelRef} />
        <PanelDivider
          direction="vertical"
          containerRef={containerRef}
          panelRef={panelRef}
          onResizeEnd={vi.fn()}
          onDoubleClick={vi.fn()}
        />
      </div>,
    );

    const separator = screen.getByRole("separator", { name: "Resize panels vertically" });
    expect(separator).toHaveAttribute("aria-orientation", "horizontal");
    expect(separator.className).toContain("h-1.5");
    expect(separator.className).not.toMatch(/-(?:left|top|mx)-/);
    expect(separator.children).toHaveLength(1);
  });

  it("supports drag resize and double-click reset", () => {
    const containerRef = createRef<HTMLDivElement>();
    const panelRef = createRef<HTMLDivElement>();
    const onResizeEnd = vi.fn();
    const onDoubleClick = vi.fn();

    render(
      <div ref={containerRef}>
        <div ref={panelRef} />
        <PanelDivider
          direction="horizontal"
          containerRef={containerRef}
          panelRef={panelRef}
          onResizeEnd={onResizeEnd}
          onDoubleClick={onDoubleClick}
        />
      </div>,
    );

    vi.spyOn(containerRef.current!, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 600,
      right: 1000,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const separator = screen.getByRole("separator");
    fireEvent.mouseDown(separator, { clientX: 500 });
    fireEvent.mouseMove(document, { clientX: 350 });
    expect(panelRef.current?.style.width).toBe("35%");

    fireEvent.mouseUp(document);
    expect(onResizeEnd).toHaveBeenCalledWith(0.35);

    fireEvent.doubleClick(separator);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
  });
});

describe("SidebarDivider", () => {
  it("renders without negative-offset overlays so the sidebar scrollbar stays clickable", () => {
    const panelRef = createRef<HTMLDivElement>();

    const { container } = render(
      <div>
        <div ref={panelRef} />
        <SidebarDivider
          panelRef={panelRef}
          currentWidth={320}
          onResizeEnd={vi.fn()}
          onDoubleClick={vi.fn()}
        />
      </div>,
    );

    const separator = screen.getByRole("separator", { name: "Resize sidebar" });
    expect(separator).toHaveAttribute("aria-orientation", "vertical");
    expect(separator).toHaveAttribute("aria-valuenow", "320");
    expect(separator.className).not.toMatch(/-(?:left|top|mx)-/);
    expect(separator.children).toHaveLength(1);

    const line = separator.firstElementChild as HTMLElement;
    expect(line.className).toContain("pointer-events-none");
    expect(container.querySelector("[class*='-left-'], [class*='-top-'], [class*='-mx-']")).toBeNull();
  });

  it("supports drag resize, double-click reset, and keyboard arrow resizing", () => {
    const panelRef = createRef<HTMLDivElement>();
    const onResizeEnd = vi.fn();
    const onDoubleClick = vi.fn();

    render(
      <div>
        <div ref={panelRef} style={{ width: "300px" }} />
        <SidebarDivider
          panelRef={panelRef}
          currentWidth={300}
          onResizeEnd={onResizeEnd}
          onDoubleClick={onDoubleClick}
        />
      </div>,
    );

    vi.spyOn(panelRef.current!, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 300,
      height: 800,
      right: 300,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const separator = screen.getByRole("separator", { name: "Resize sidebar" });

    // Drag resize
    fireEvent.mouseDown(separator, { clientX: 300 });
    fireEvent.mouseMove(document, { clientX: 360 });
    expect(panelRef.current?.style.width).toBe("360px");
    fireEvent.mouseUp(document);
    expect(onResizeEnd).toHaveBeenCalledWith(360);

    // Keyboard resize (ArrowRight + Shift+ArrowLeft)
    fireEvent.keyDown(separator, { key: "ArrowRight" });
    expect(panelRef.current?.style.width).toBe("316px");
    expect(onResizeEnd).toHaveBeenCalledWith(316);

    fireEvent.keyDown(separator, { key: "ArrowLeft", shiftKey: true });
    expect(panelRef.current?.style.width).toBe("252px");
    expect(onResizeEnd).toHaveBeenCalledWith(252);

    // Double-click reset
    fireEvent.doubleClick(separator);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
  });
});
