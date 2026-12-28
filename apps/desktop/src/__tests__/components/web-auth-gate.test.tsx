import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WebAuthGate } from "@/components/web/web-auth-gate";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WebAuthGate", () => {
  it("shows error alert on invalid password", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "Invalid password" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const onAuthenticated = vi.fn();
    render(<WebAuthGate onAuthenticated={onAuthenticated} />);

    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid password");
    expect(onAuthenticated).not.toHaveBeenCalled();
  });

  it("calls onAuthenticated when login succeeds", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ authenticated: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const onAuthenticated = vi.fn();
    render(<WebAuthGate onAuthenticated={onAuthenticated} />);

    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
  });
});
