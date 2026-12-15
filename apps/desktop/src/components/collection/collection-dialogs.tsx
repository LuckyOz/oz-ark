import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { useCollectionStore } from "@/stores/collection-store";
import { useTabStore } from "@/stores/tab-store";

export type Protocol = "http" | "graphql" | "websocket" | "sse" | "grpc";

export function sanitizeRequestFilename(name: string): string {
  const sanitized = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return sanitized || "request";
}

export async function createRequestWithProtocol(
  dir: string,
  name: string,
  collectionPath: string,
  protocol?: Protocol,
): Promise<void> {
  const { createRequest, refreshCollection } = useCollectionStore.getState();
  const { openTab } = useTabStore.getState();
  const filename = sanitizeRequestFilename(name);

  try {
    const path = await createRequest(dir, filename, name, collectionPath);
    await openTab(path, collectionPath);
    if (protocol && protocol !== "http") {
      const tabStore = useTabStore.getState();
      const tab = tabStore.tabs.find((t) => t.filePath === path);
      if (tab) {
        const patch: Record<string, unknown> = { protocol };
        if (protocol === "graphql") {
          patch.method = "POST";
          patch.graphql = { query: "", variables: "{}", operationName: "", schemaJson: null };
        } else if (protocol === "websocket") {
          patch.url = "ws://localhost:8080";
        } else if (protocol === "sse") {
          patch.url = "";
        } else if (protocol === "grpc") {
          patch.url = "http://localhost:50051";
          patch.grpc = {
            services: [],
            selectedService: null,
            selectedMethod: null,
            requestJson: "{}",
            metadata: [{ id: `kv_${Date.now()}`, key: "", value: "", enabled: true }],
            loading: false,
            response: null,
            error: null,
          };
        }
        useTabStore.setState((state) => ({
          tabs: state.tabs.map((t) => (t.id === tab.id ? { ...t, ...patch } : t)),
        }));
        await useTabStore.getState().save();
        await refreshCollection(collectionPath);
      }
    }
  } catch (err) {
    import("@/stores/toast-store").then(({ useToastStore }) =>
      useToastStore.getState().showError(`Failed to create request: ${err}`),
    );
  }
}

export function InputDialog({
  open,
  onOpenChange,
  title,
  placeholder,
  showProtocol,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  placeholder: string;
  showProtocol?: boolean;
  onSubmit: (value: string, protocol?: Protocol) => void;
}) {
  const [value, setValue] = useState("");
  const [protocol, setProtocol] = useState<Protocol>("http");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setValue("");
      setProtocol("http");
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  const handleSubmit = () => {
    if (!value.trim()) return;
    onSubmit(value.trim(), showProtocol ? protocol : undefined);
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-80 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--color-border)] bg-[var(--color-elevated)] p-5 shadow-2xl focus:outline-none">
          <Dialog.Title className="mb-4 text-sm font-semibold text-[var(--color-text-primary)]">
            {title}
          </Dialog.Title>
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSubmit();
              if (e.key === "Escape") onOpenChange(false);
            }}
            placeholder={placeholder}
            aria-label={title}
            className="mb-3 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none transition-colors focus:border-[var(--color-accent)]/50"
          />
          {showProtocol && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {(
                [
                  { value: "http", label: "HTTP", color: "bg-emerald-500/15 text-emerald-400" },
                  { value: "graphql", label: "GraphQL", color: "bg-violet-500/15 text-violet-400" },
                  { value: "websocket", label: "WebSocket", color: "bg-cyan-500/15 text-cyan-400" },
                  { value: "sse", label: "SSE", color: "bg-orange-500/15 text-orange-400" },
                  { value: "grpc", label: "gRPC", color: "bg-green-500/15 text-green-400" },
                ] as const
              ).map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setProtocol(p.value)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)] ${
                    protocol === p.value
                      ? `${p.color} ring-1 ring-current`
                      : "bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="cursor-pointer rounded-lg px-4 py-1.5 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!value.trim()}
              className="cursor-pointer rounded-lg bg-[var(--color-accent)] px-4 py-1.5 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            >
              Create
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  message,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-80 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--color-border)] bg-[var(--color-elevated)] p-5 shadow-2xl focus:outline-none">
          <Dialog.Title className="mb-2 text-sm font-semibold text-[var(--color-text-primary)]">
            {title}
          </Dialog.Title>
          <p className="mb-5 text-sm text-[var(--color-text-secondary)]">{message}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="cursor-pointer rounded-lg px-4 py-1.5 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirm();
                onOpenChange(false);
              }}
              className="cursor-pointer rounded-lg bg-red-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-red-400"
            >
              {confirmLabel ?? "Delete"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export interface ContextMenuItem {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
}

export function ContextMenu({
  x,
  y,
  onClose,
  items,
}: {
  x: number;
  y: number;
  onClose: () => void;
  items: ContextMenuItem[];
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  useEffect(() => {
    if (menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect();
      const newLeft = rect.right > window.innerWidth ? Math.max(0, x - rect.width) : x;
      const newTop = rect.bottom > window.innerHeight ? Math.max(0, window.innerHeight - rect.height) : y;
      setPosition({ left: newLeft, top: newTop });
    }
  }, [x, y]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return createPortal(
    <>
      <div className="fixed inset-0 z-40" onMouseDown={onClose} />
      <div
        ref={menuRef}
        role="menu"
        className="fixed z-50 min-w-[175px] max-h-[80vh] overflow-y-auto rounded border border-[var(--color-border)] bg-[var(--color-elevated)] py-1 shadow-lg"
        style={{ left: position.left, top: position.top }}
      >
        {items.map((item) => (
          <div key={item.label}>
            {item.separatorBefore && (
              <div className="my-1 border-t border-[var(--color-border)]" />
            )}
            <button
              type="button"
              role="menuitem"
              disabled={item.disabled}
              aria-disabled={item.disabled || undefined}
              onClick={() => {
                if (!item.disabled) item.onClick();
              }}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm focus-visible:outline-none ${
                item.disabled
                  ? "cursor-not-allowed opacity-40"
                  : "cursor-pointer hover:bg-[var(--color-border)] focus-visible:bg-[var(--color-border)]"
              } ${
                item.danger ? "text-red-400" : "text-[var(--color-text-primary)]"
              }`}
            >
              <item.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {item.label}
            </button>
          </div>
        ))}
      </div>
    </>,
    document.body,
  );
}
