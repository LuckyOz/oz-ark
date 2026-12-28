import type { ExportFormat } from "@apiark/types";
import { exportCollectionToPath } from "@/lib/tauri-api";
import { downloadFromEndpoint, isWeb } from "@/lib/platform";

const FORMAT_INFO: Record<ExportFormat, { ext: string; filterName: string; filterExt: string[] }> = {
  postman: { ext: "postman_collection.json", filterName: "JSON", filterExt: ["json"] },
  openapi: { ext: "openapi.json", filterName: "JSON", filterExt: ["json"] },
  apiark: { ext: "apiark.zip", filterName: "ZIP Archive", filterExt: ["zip"] },
  bruno: { ext: "bruno", filterName: "Directory", filterExt: ["*"] },
  insomnia: { ext: "insomnia.json", filterName: "JSON", filterExt: ["json"] },
};

/**
 * Export a collection to the specified format and prompt the user for destination
 * (or trigger a browser download in web mode).
 * Returns the saved path/filename, or null if the user cancelled.
 */
export async function exportCollectionToFile(
  collectionPath: string,
  collectionName: string,
  format: ExportFormat,
): Promise<string | null> {
  const info = FORMAT_INFO[format];
  const slug = collectionName.toLowerCase().replace(/\s+/g, "-");
  const defaultName = format === "bruno" ? `${slug}.bruno.zip` : `${slug}.${info.ext}`;

  if (isWeb()) {
    return await downloadFromEndpoint(
      "/api/export/collection",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collectionPath, format, collectionName }),
      },
      defaultName,
    );
  }

  const { save, open } = await import("@tauri-apps/plugin-dialog");

  let outputPath: string | null = null;
  if (format === "bruno") {
    const selected = await open({ directory: true, multiple: false });
    outputPath = typeof selected === "string" ? selected : null;
  } else {
    const selected = await save({
      defaultPath: defaultName,
      filters: [{ name: info.filterName, extensions: info.filterExt }],
    });
    outputPath = selected ?? null;
  }

  if (!outputPath) return null;
  return await exportCollectionToPath(collectionPath, format, outputPath);
}
