import { forwardRef, useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import * as Popover from "@radix-ui/react-popover";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import type { EnvironmentData } from "@apiark/types";
import { saveEnvironment } from "@/lib/tauri-api";
import { useEnvironmentStore } from "@/stores/environment-store";

export type VariableSegment = { type: "text" | "var"; value: string; raw: string };

const VARIABLE_REGEX = /\{\{([^}]+)\}\}/g;

/** Split a string into plain text and trimmed {{variable}} segments (matching Rust interpolation). */
export function splitVariableSegments(text: string): VariableSegment[] {
  const segments: VariableSegment[] = [];
  const regex = new RegExp(VARIABLE_REGEX.source, "g");
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: "text",
        value: text.slice(lastIndex, match.index),
        raw: text.slice(lastIndex, match.index),
      });
    }
    segments.push({
      type: "var",
      value: match[1].trim(),
      raw: match[0],
    });
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    const rest = text.slice(lastIndex);
    segments.push({ type: "text", value: rest, raw: rest });
  }
  return segments;
}

/** Resolve all {{varName}} placeholders against a resolved variables map. */
export function interpolateVariables(text: string, vars: Record<string, string>): string {
  return text.replace(VARIABLE_REGEX, (match, rawName: string) => {
    const name = rawName.trim();
    return Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : match;
  });
}

/** Subscribe to and resolve variables for the active collection and environment. */
export function useResolvedEnvironmentVariables() {
  const [resolvedVars, setResolvedVars] = useState<Record<string, string>>({});
  const activeEnvName = useEnvironmentStore((s) => s.activeEnvironmentName);
  const activeCollectionPath = useEnvironmentStore((s) => s.activeCollectionPath);
  const runtimeOverrides = useEnvironmentStore((s) => s.runtimeOverrides);
  const environments = useEnvironmentStore((s) => s.environments);

  useEffect(() => {
    let cancelled = false;
    useEnvironmentStore
      .getState()
      .getResolvedVariables()
      .then((vars) => {
        if (!cancelled) setResolvedVars(vars);
      })
      .catch(() => {
        if (!cancelled) setResolvedVars({});
      });
    return () => {
      cancelled = true;
    };
  }, [activeEnvName, activeCollectionPath, runtimeOverrides, environments]);

  const saveVariable = useCallback(async (varName: string, value: string) => {
    const { activeCollectionPath: colPath, activeEnvironmentName: envName, environments: envs } =
      useEnvironmentStore.getState();
    if (!colPath || !envName) return;

    const env = envs.find((e) => e.name === envName);
    if (!env) return;

    const updatedEnv: EnvironmentData = {
      ...env,
      variables: { ...env.variables, [varName]: value },
    };
    await saveEnvironment(colPath, updatedEnv);
    await useEnvironmentStore.getState().loadEnvironments(colPath);
    const resolved = await useEnvironmentStore.getState().getResolvedVariables();
    setResolvedVars(resolved);
  }, []);

  return { resolvedVars, activeEnvName, saveVariable };
}

/** Inline popover badge for inspecting or updating a {{variable}} value. */
export function VariableEditor({
  varName,
  rawToken,
  resolved,
  onSave,
  activeEnvName,
}: {
  varName: string;
  rawToken?: string;
  resolved: string | undefined;
  onSave: (name: string, value: string) => Promise<void>;
  activeEnvName: string | null;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(resolved ?? "");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) setDraft(resolved ?? "");
  }, [resolved, open]);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [open]);

  const handleSave = async () => {
    if (draft === (resolved ?? "") && resolved !== undefined) {
      setOpen(false);
      return;
    }
    setSaving(true);
    try {
      await onSave(varName, draft);
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const isDynamic = varName.startsWith("$");
  const isUnresolved = resolved === undefined && !isDynamic;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={`inline rounded px-0.5 font-mono transition-colors ${
            isDynamic
              ? "bg-purple-500/10 text-purple-400 hover:bg-purple-500/20"
              : isUnresolved
                ? "bg-[var(--color-warning)]/10 text-[var(--color-warning)] hover:bg-[var(--color-warning)]/20"
                : "bg-[var(--color-accent)]/10 text-[var(--color-accent)] hover:bg-[var(--color-accent)]/20"
          }`}
          title={
            isDynamic
              ? `Dynamic variable ${varName}`
              : isUnresolved
                ? `Unresolved — click to set ${varName}`
                : `${varName} = ${resolved} — click to edit`
          }
        >
          {rawToken ?? `{{${varName}}}`}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="z-50 w-72 rounded-xl border border-[var(--color-border)] bg-[var(--color-elevated)] p-3 shadow-xl"
          sideOffset={8}
          align="start"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <p className="mb-1.5 text-xs font-medium text-[var(--color-text-secondary)]">
            <span className="font-mono text-[var(--color-accent)]">{`{{${varName}}}`}</span>
          </p>
          {isDynamic ? (
            <p className="text-xs text-[var(--color-text-muted)]">
              Built-in dynamic variable generated at request time.
            </p>
          ) : !activeEnvName ? (
            <div className="space-y-1.5">
              {resolved !== undefined && (
                <p className="truncate rounded bg-[var(--color-bg)] px-2 py-1 font-mono text-xs text-[var(--color-text-primary)]">
                  {resolved}
                </p>
              )}
              <div className="flex items-start gap-2 rounded-lg bg-[var(--color-warning)]/10 px-2.5 py-2 text-xs text-[var(--color-text-secondary)]">
                <AlertCircle className="mt-0.5 h-3 w-3 shrink-0 text-[var(--color-warning)]" />
                <span>Select an environment first to edit saved variables.</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <input
                ref={inputRef}
                type="text"
                value={draft}
                placeholder={`Value for ${varName}`}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleSave();
                  }
                  if (e.key === "Escape") {
                    setOpen(false);
                  }
                }}
                disabled={saving}
                className="flex-1 rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1.5 text-xs text-[var(--color-text-primary)] placeholder-[var(--color-text-dimmed)] outline-none transition-colors focus:border-[var(--color-accent)]/50 disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="shrink-0 rounded-md bg-[var(--color-accent)] p-1.5 text-white transition-colors hover:bg-[var(--color-accent-hover)] disabled:opacity-50"
                title={t("common.save")}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          )}
          {activeEnvName && !isDynamic && (
            <p className="mt-2 text-[10px] text-[var(--color-text-dimmed)]">
              Saves to <span className="font-mono">{activeEnvName}</span> environment. Press Enter to save.
            </p>
          )}
          <Popover.Arrow className="fill-[var(--color-border)]" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

interface VariableInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  value: string;
  onValueChange: (value: string) => void;
  resolvedVars: Record<string, string>;
  activeEnvName: string | null;
  onSaveVariable: (name: string, value: string) => Promise<void>;
  /** Horizontal padding class matching the input for aligned text overlay */
  overlayPaddingClass?: string;
  /** Extra classes on wrapper div */
  wrapperClassName?: string;
}

/** Text input that highlights {{variable}} references with inspect/edit popovers and {{ autocomplete. */
export const VariableInput = forwardRef<HTMLInputElement, VariableInputProps>(
  function VariableInput(
    {
      value,
      onValueChange,
      resolvedVars,
      activeEnvName,
      onSaveVariable,
      overlayPaddingClass = "px-2",
      wrapperClassName = "relative min-w-0 flex-1",
      className = "",
      onFocus,
      onBlur,
      onKeyDown,
      ...rest
    },
    ref,
  ) {
    const [focused, setFocused] = useState(false);
    const [autocompleteDismissed, setAutocompleteDismissed] = useState(false);
    const [selectedIdx, setSelectedIdx] = useState(0);
    const localInputRef = useRef<HTMLInputElement | null>(null);

    const setRefs = useCallback(
      (el: HTMLInputElement | null) => {
        localInputRef.current = el;
        if (typeof ref === "function") ref(el);
        else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = el;
      },
      [ref],
    );

    const segments = useMemo(() => splitVariableSegments(value), [value]);
    const hasVariables = segments.some((s) => s.type === "var");

    // Detect open `{{query` prefix before caret when focused for quick autocomplete
    const autocompleteMatch = useMemo(() => {
      if (!focused || autocompleteDismissed) return null;
      const caret = localInputRef.current?.selectionStart ?? value.length;
      const beforeCaret = value.slice(0, caret);
      const match = beforeCaret.match(/\{\{([^{}]*)$/);
      if (!match) return null;
      const query = match[1].trim().toLowerCase();
      const entries = Object.entries(resolvedVars).filter(([key]) =>
        key.toLowerCase().includes(query),
      );
      if (entries.length === 0) return null;
      return {
        start: caret - match[0].length,
        end: caret,
        entries: entries.slice(0, 8),
      };
    }, [focused, autocompleteDismissed, value, resolvedVars]);

    useEffect(() => {
      setSelectedIdx(0);
    }, [autocompleteMatch?.entries.length, value]);

    const applyAutocomplete = (varName: string) => {
      if (!autocompleteMatch) return;
      const before = value.slice(0, autocompleteMatch.start);
      let after = value.slice(autocompleteMatch.end);
      if (after.startsWith("}}")) after = after.slice(2);
      const next = `${before}{{${varName}}}${after}`;
      onValueChange(next);
      setAutocompleteDismissed(true);
      const nextCaret = before.length + varName.length + 4;
      requestAnimationFrame(() => {
        localInputRef.current?.focus();
        localInputRef.current?.setSelectionRange(nextCaret, nextCaret);
      });
    };

    const showOverlay = hasVariables && !focused;

    return (
      <div className={wrapperClassName}>
        <input
          {...rest}
          ref={setRefs}
          type="text"
          value={value}
          onChange={(e) => {
            setAutocompleteDismissed(false);
            onValueChange(e.target.value);
          }}
          onFocus={(e) => {
            setFocused(true);
            setAutocompleteDismissed(false);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          onKeyDown={(e) => {
            if (autocompleteMatch) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => (i + 1) % autocompleteMatch.entries.length);
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx(
                  (i) => (i - 1 + autocompleteMatch.entries.length) % autocompleteMatch.entries.length,
                );
                return;
              }
              if ((e.key === "Tab" || e.key === "Enter") && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                applyAutocomplete(autocompleteMatch.entries[selectedIdx][0]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setAutocompleteDismissed(true);
                return;
              }
            }
            onKeyDown?.(e);
          }}
          className={`${className} ${
            showOverlay
              ? "text-transparent caret-[var(--color-text-primary)]"
              : "text-[var(--color-text-primary)]"
          }`}
        />

        {showOverlay && (
          <div
            className={`pointer-events-none absolute inset-0 flex items-center overflow-hidden text-sm ${overlayPaddingClass}`}
            aria-hidden="true"
          >
            <div className="flex items-center overflow-hidden whitespace-nowrap">
              {segments.map((seg, i) =>
                seg.type === "text" ? (
                  <span key={i} className="text-[var(--color-text-primary)]">
                    {seg.value}
                  </span>
                ) : (
                  <span key={i} className="pointer-events-auto">
                    <VariableEditor
                      varName={seg.value}
                      rawToken={seg.raw}
                      resolved={resolvedVars[seg.value]}
                      onSave={onSaveVariable}
                      activeEnvName={activeEnvName}
                    />
                  </span>
                ),
              )}
            </div>
          </div>
        )}

        {autocompleteMatch && (
          <div
            onMouseDown={(e) => e.preventDefault()}
            className="absolute left-0 top-full z-50 mt-1 max-h-48 w-64 overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-elevated)] py-1 shadow-xl"
          >
            {autocompleteMatch.entries.map(([key, val], idx) => (
              <button
                key={key}
                type="button"
                onClick={() => applyAutocomplete(key)}
                className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs ${
                  idx === selectedIdx
                    ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                    : "text-[var(--color-text-primary)] hover:bg-[var(--color-card)]"
                }`}
              >
                <span className="shrink-0 font-mono font-medium">{`{{${key}}}`}</span>
                <span className="min-w-0 truncate font-mono text-[11px] text-[var(--color-text-muted)]">
                  {val}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  },
);
