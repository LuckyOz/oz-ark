---
version: alpha
name: "OZ-Ark (ApiArk)"
description: "Local-first, Git-friendly desktop API client with a high-density dark zinc IDE workbench and indigo accents."
colors:
  primary: "#4f46e5"
  primary-hover: "#818cf8"
  secondary: "#c4c4cc"
  tertiary: "#22c55e"
  neutral: "#0a0a0b"
  activity-bar: "#0f0f11"
  surface: "#141416"
  card: "#18181b"
  elevated: "#1c1c1f"
  card-hover: "#1f1f23"
  border: "#2a2a2e"
  text-primary: "#f4f4f5"
  text-secondary: "#c4c4cc"
  text-muted: "#8e8e96"
  text-dimmed: "#787882"
  success: "#22c55e"
  warning: "#eab308"
  error: "#ef4444"
  method-get: "#22c55e"
  method-post: "#eab308"
  method-put: "#3b82f6"
  method-patch: "#a855f7"
  method-delete: "#ef4444"
  method-head: "#06b6d4"
  method-options: "#9ca3af"
  white: "#ffffff"
  black: "#000000"
typography:
  h1:
    fontFamily: Inter
    fontSize: 1.5rem
    fontWeight: "700"
    lineHeight: "1.25"
    letterSpacing: "-0.02em"
  h2:
    fontFamily: Inter
    fontSize: 1.125rem
    fontWeight: "600"
    lineHeight: "1.25"
    letterSpacing: "-0.01em"
  h3:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: "600"
    lineHeight: "1.25"
    letterSpacing: "0.04em"
  body-md:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: "400"
    lineHeight: "1.5"
  body-sm:
    fontFamily: Inter
    fontSize: 0.8125rem
    fontWeight: "400"
    lineHeight: "1.4"
  label-xs:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: "500"
    lineHeight: "1.4"
  mono-code:
    fontFamily: JetBrains Mono
    fontSize: 0.8125rem
    fontWeight: "400"
    lineHeight: "1.5"
  mono-badge:
    fontFamily: JetBrains Mono
    fontSize: 0.625rem
    fontWeight: "700"
    lineHeight: "1.2"
rounded:
  sm: 4px
  md: 6px
  lg: 8px
  xl: 12px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.white}"
    typography: "{typography.body-md}"
    rounded: "{rounded.lg}"
    padding: 8px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.black}"
    rounded: "{rounded.lg}"
    padding: 8px
  button-secondary:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.text-secondary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: 8px
  button-danger:
    backgroundColor: "{colors.error}"
    textColor: "{colors.black}"
    typography: "{typography.body-md}"
    rounded: "{rounded.lg}"
    padding: 8px
  input-url:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.text-primary}"
    typography: "{typography.mono-code}"
    rounded: "{rounded.lg}"
    padding: 8px
  tab-active:
    backgroundColor: "{colors.card}"
    textColor: "{colors.text-primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.lg}"
    padding: 8px
  card-panel:
    backgroundColor: "{colors.card}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.lg}"
    padding: 12px
  modal-surface:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.xl}"
    padding: 16px
  status-bar:
    backgroundColor: "{colors.activity-bar}"
    textColor: "{colors.secondary}"
    typography: "{typography.body-sm}"
    height: 36px
    padding: 12px
  badge-get:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.method-get}"
    typography: "{typography.mono-badge}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-post:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.method-post}"
    typography: "{typography.mono-badge}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-delete:
    backgroundColor: "{colors.black}"
    textColor: "{colors.method-delete}"
    typography: "{typography.mono-badge}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-put:
    backgroundColor: "{colors.black}"
    textColor: "{colors.method-put}"
    typography: "{typography.mono-badge}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-patch:
    backgroundColor: "{colors.black}"
    textColor: "{colors.method-patch}"
    typography: "{typography.mono-badge}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-head:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.method-head}"
    typography: "{typography.mono-badge}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-options:
    backgroundColor: "{colors.black}"
    textColor: "{colors.method-options}"
    typography: "{typography.mono-badge}"
    rounded: "{rounded.sm}"
    padding: 4px
  badge-dimmed:
    backgroundColor: "{colors.black}"
    textColor: "{colors.text-muted}"
    typography: "{typography.label-xs}"
  surface-hover:
    backgroundColor: "{colors.card-hover}"
    textColor: "{colors.text-primary}"
  surface-muted:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.text-dimmed}"
  surface-border-preview:
    backgroundColor: "{colors.border}"
    textColor: "{colors.text-primary}"
  accent-link:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary-hover}"
  status-success-pill:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.success}"
  status-warning-pill:
    backgroundColor: "{colors.elevated}"
    textColor: "{colors.warning}"
  status-error-pill:
    backgroundColor: "{colors.black}"
    textColor: "{colors.error}"
---

## Overview

**OZ-Ark (ApiArk v0.4.14)** is a local-first, Git-friendly desktop API client built with Tauri, React, TypeScript, and Tailwind CSS v4. Collections and environments live as plain YAML files on disk with zero mandatory cloud sign-in or telemetry.

The interface follows a high-density dark zinc IDE workbench tailored for multi-protocol API development: HTTP/REST, GraphQL, WebSocket, SSE, gRPC, MQTT, and Socket.IO.

## Colors

The design system defaults to the **Dark** theme paired with the **Indigo** accent preset (`--color-accent: #6366f1`, hover `#818cf8`, accessible button fill `#4f46e5`).

### Core Surface & Text Themes

- **Dark (Default):** Canvas `#0a0a0b`, Activity/Status Bar `#0f0f11`, Side/Tab/Modal Surface `#141416`, Main Card `#18181b`, Elevated Inputs `#1c1c1f`, Hover `#1f1f23`, Border `#2a2a2e`, Primary Text `#f4f4f5`, Secondary `#c4c4cc`, Muted `#8e8e96`, Dimmed `#6e6e76`.
- **Light:** Canvas `#f8f9fc`, Surface `#f0f1f5`, Elevated `#e4e6ed`, Border `#d1d5e0`, Activity Bar `#e8eaf0`, Card `#ffffff`, Primary Text `#111827`.
- **Black / OLED:** Canvas `#000000`, Surface `#0a0a0a`, Elevated `#141414`, Border `#1f1f1f`, Activity Bar `#000000`, Card `#0a0a0a`.
- **Dracula:** Canvas `#21222c`, Surface `#282a36`, Elevated `#343746`, Border `#44475a`, Activity Bar `#191a21`, Card `#2d303e`, Primary Text `#f8f8f2`.

### Accent Presets

Users can select from 8 accent presets via `[data-accent]`:
- **Indigo (Default):** `#6366f1` (`#4f46e5` light hover / `#818cf8` dark hover)
- **Blue:** `#3b82f6` (`#2563eb` / `#60a5fa`)
- **Emerald:** `#10b981` (`#059669` / `#34d399`)
- **Amber:** `#f59e0b` (`#d97706` / `#fbbf24`)
- **Rose:** `#f43f5e` (`#e11d48` / `#fb7185`)
- **Violet:** `#8b5cf6` (`#7c3aed` / `#a78bfa`)
- **Cyan:** `#06b6d4` (`#0891b2` / `#22d3ee`)
- **Orange:** `#f97316` (`#ea580c` / `#fb923c`)

### Semantic, HTTP Method & Protocol Badges

- **Status Colors:** Success/2xx `#22c55e`, Warning/3xx `#eab308`, Error/4xx-5xx `#ef4444`.
- **HTTP Methods:** `GET` (`#22c55e` / emerald-400 on `/15` tint), `POST` (`#eab308` / amber-400), `PUT` (`#3b82f6` / blue-400), `PATCH` (`#a855f7` / purple-400), `DELETE` (`#ef4444` / red-400), `HEAD` (`#06b6d4` / cyan-400), `OPTIONS` (`#6b7280` / gray-400).
- **Protocol Badges:** `GQL` (violet-400), `WS` (cyan-400), `SSE` (orange-400), `gRPC` (emerald-400), `MQTT` (purple-400), `SIO` (pink-400).

## Typography

- **UI Sans (`Inter` / system-ui):** Used for navigation headers, tab labels, dialog titles, settings controls, and body copy. Section headings in side panels and settings use `12px`–`14px` uppercase (`tracking-wider`) muted labels.
- **Monospace (`JetBrains Mono`):** Used for request URLs, `{{variable}}` pills, JSON/XML/GraphQL code editors, header/param key-value tables, status metrics (`200 OK`, `84ms`, `1.2 KB`), cURL previews, and `10px` uppercase method/protocol badges.

## Layout

The desktop window (`min 800x600`, standard `1280x800` or `1440x900`) uses a 4-zone IDE shell:

1. **Activity Bar (Left, `48px` fixed, `#0f0f11`):** App icon at top, 3 primary view toggles (`Collections` blue-400 active tint, `Environments` emerald-400, `History` amber-400) followed by the `Collection Runner` action (`Play` icon, violet-400 active tint), and `Settings` gear anchored at the bottom.
2. **Side Panel (Left, `400px` default resizable, `#141416`):** Toggleable via `Ctrl+B` or clicking the active Activity Bar icon; displays `CollectionsPanel`, `EnvironmentsPanel`, or `HistoryPanel` separated by a draggable `SidebarDivider`.
3. **Main Workspace (`flex-1`, `#18181b`):**
   - **Tab Bar (`#141416`):** Draggable/pinnable protocol tabs, dirty dot indicator, `Save`, `LayoutToggle`, `cURL` import trigger, and `+ New` protocol dropdown.
   - **Breadcrumb & URL Bar:** Collection path breadcrumb (`Collection > Folder > Request`) and protocol-aware URL bar with method dropdown/badge, `{{envVar}}` highlight input, and primary `Send` / `Connect` / `Invoke` action.
   - **3 Panel Layout Modes:**
     - **Stacked / Split-Body (`vertical`, default):** Left column splits vertically between `RequestPanel` (top) and `ResponseBodyPanel` (bottom); right column displays `ResponsePanel` metadata (`Headers`, `Cookies`, `Tests`, `Timing`, `Console`, `Code`, `Saved`).
     - **Side-by-Side (`horizontal`):** 50/50 horizontal split with `RequestPanel` on the left and full `ResponsePanel` on the right.
     - **Tabbed (`tabbed`):** Single-pane switcher toggling between `Request` and `Response`.
4. **Status Bar (Bottom, `36px` fixed, `#0f0f11`):** Left side hosts `StatusBarEnvMenu` (active environment popover + `Edit Env`) and open collections count; right side hosts compact `LayoutToggle` and `ApiArk v0.4.14`.

## Elevation & Depth

Hierarchy relies on tonal zinc stepping and crisp `1px solid #2a2a2e` dividers rather than heavy drop shadows:
- Base canvas `#0a0a0b` → Chrome bars `#0f0f11` → Side/Tab/Modal surfaces `#141416` → Active editor card `#18181b` → Interactive wells/inputs `#1c1c1f`.
- Modals (`SettingsDialog`, `CollectionRunnerDialog`, `ImportDialog`, `CurlImportDialog`, `CommandPalette`, `ResponseDiffDialog`) use `bg-black/50` or `bg-black/60` backdrops with `shadow-xl` / `shadow-2xl` and `1px solid #2a2a2e` borders.
- Custom slim scrollbars (`10px` gutter, `6px` pill) keep dense trees and JSON viewers clean.

## Shapes

- `4px` (`sm`): Method/protocol badges (`GET`, `GQL`, `WS`), `DEFAULT`/`LOCAL` environment pills, keyboard shortcut `<kbd>` tags.
- `6px` (`md`): Compact toolbar buttons, inner inputs, segmented toggle items, dropdown rows.
- `8px` (`lg`): Primary `Send`/`New` buttons, URL bar, sortable top-level tabs, onboarding action cards, layout buttons.
- `12px` (`xl`): Modals, popovers (`StatusBarEnvMenu`, `Save Response`), context menus, welcome icon tile.
- `9999px` (`full`): Toggle switches, accent color swatches, unsaved dirty dots, connection status dots.

## Components

- **ActivityBar & SidePanel:** Fixed `48px` vertical rail paired with collapsible `Collections`, `Environments`, and `History` views. `CollectionsPanel` provides a sticky action toolbar (`New`, `Open`, `Import`, `Export`, `cURL`), fuzzy search input, and virtualized/sortable `CollectionTree`.
- **EnvironmentsPanel & StatusBarEnvMenu:** Collection switcher, active environment selector, `Default Env` dropdown, inline key-value variable editor with secret masking, and `DEFAULT` / `LOCAL` badges.
- **TabBar & LayoutToggle:** Sortable horizontal tabs with pin icon, protocol/method badge, preview italic state, dirty accent dot, `Save`, segmented 3-mode `LayoutToggle`, `cURL` button, and `+ New` dropdown menu.
- **UrlBar:** HTTP method `<select>` or protocol pill (`GQL`, `WS`, `SSE`, `gRPC`), `VariableInput` highlighting `{{var}}` tokens, and `Send` button with 600ms green/red flash feedback.
- **RequestPanel & ResponsePanel:** Request tabs (`Params` with Path Variables + Query Params, `Headers`, `Body`, `Auth`, `Scripts`, `Tests`) paired with Response status/latency/size strip and tabs (`Body`, `Headers`, `Cookies`, `Tests`, `Timing` waterfall, `Console`, `Code`, `Saved`), plus `Copy`, `Save Response`, `Save`, `Save for Diff`, and `Compare`.
- **Protocol Workbenches:** Dedicated layouts for `GraphQLView` (Query/Variables + Introspection Schema), `WebSocketView` / `SSEView` / `MqttView` / `SocketIoView` (connection status dot, Connect/Disconnect, message composer, bidirectional direction log), and `GrpcView` (`.proto` loader, grouped Unary/Streaming methods, Metadata + Request/Response JSON).
- **Modals & Onboarding:** `CommandPalette` (`Ctrl+K`), `CollectionRunnerDialog` with `RunResultsTable`, `SettingsDialog`, `CurlImportDialog`, `ImportDialog`, `ResponseDiffDialog`, and `WelcomeScreen`.

## Do's and Don'ts

- **Do** preserve high-density IDE ergonomics, crisp `1px` borders, monospace alignment for technical values, and visible `2px solid var(--color-accent)` keyboard focus rings.
- **Do** keep all mockups 100% local-first without cloud login walls, telemetry banners, or marketing hero clutter.
- **Do** use generic placeholder endpoints (`https://api.example.com/v1/...`, `{{baseUrl}}`, `wss://echo.example.com/ws`, `localhost:50051`) in all screens.
- **Don't** replace tonal zinc surfaces with high-saturation gradients or heavy glassmorphic shadows that obscure dense JSON/table data.
- **Don't** omit protocol badges, status metrics (`status`, `ms`, `size`), or bottom `StatusBar` context on desktop workbench screens.
