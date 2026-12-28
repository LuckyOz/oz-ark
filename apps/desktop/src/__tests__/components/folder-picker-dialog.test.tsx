import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FolderPickerDialog } from "@/components/web/folder-picker-dialog";
import { useFolderPickerStore } from "@/lib/platform";

afterEach(() => {
  vi.restoreAllMocks();
  useFolderPickerStore.getState().close(null);
});

describe("FolderPickerDialog", () => {
  it("lists server directories, marks collections, and resolves selected path", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          currentPath: "/data/collections",
          parentPath: null,
          rootPath: "/data/collections",
          entries: [
            {
              name: "my-api",
              path: "/data/collections/my-api",
              isDir: true,
              isCollection: true,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<FolderPickerDialog />);
    const pending = useFolderPickerStore.getState().request({ title: "Open Collection" });

    expect(await screen.findByText("my-api")).toBeInTheDocument();
    expect(screen.getByText("Collection")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("option", { name: /my-api/i }));
    fireEvent.click(screen.getByRole("button", { name: "Select Folder" }));

    await expect(pending).resolves.toBe("/data/collections/my-api");
  });

  it("shows error state and retries", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Permission denied" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            currentPath: "/data/collections",
            parentPath: null,
            rootPath: "/data/collections",
            entries: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(<FolderPickerDialog />);
    const pending = useFolderPickerStore.getState().request();

    expect(await screen.findByRole("alert")).toHaveTextContent("Permission denied");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("No subfolders in this directory.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(pending).resolves.toBeNull());
  });
});
