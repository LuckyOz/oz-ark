import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/tauri-api", () => ({
  saveEnvironment: vi.fn(),
}));

import { interpolateVariables, splitVariableSegments } from "@/components/ui/variable-input";

describe("variable-input helpers", () => {
  it("splits text and trimmed {{var}} segments including hyphens and dots", () => {
    const segments = splitVariableSegments("Bearer {{ auth.token }} / {{api-key}}");
    expect(segments).toEqual([
      { type: "text", value: "Bearer ", raw: "Bearer " },
      { type: "var", value: "auth.token", raw: "{{ auth.token }}" },
      { type: "text", value: " / ", raw: " / " },
      { type: "var", value: "api-key", raw: "{{api-key}}" },
    ]);
  });

  it("interpolates variables identically to Rust backend and preserves unresolved placeholders", () => {
    const vars = {
      "api-key": "secret-123",
      "auth.token": "jwt-xyz",
      empty: "",
    };
    expect(
      interpolateVariables("Key={{ api-key }}, Auth=Bearer {{auth.token}}, Empty={{empty}}, Missing={{missing}}", vars),
    ).toBe("Key=secret-123, Auth=Bearer jwt-xyz, Empty=, Missing={{missing}}");
  });
});
