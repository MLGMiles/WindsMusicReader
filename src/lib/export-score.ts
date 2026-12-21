import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { newJobId, runViewerJob } from "@/components/viewer-jobs";
import { base64ToBytes, buildImagePdf, type ImagePage } from "@/lib/pdf-writer";
import {
  loadAnnotations,
  readScoreBase64,
  type Score,
  layersOf,
  scoreFile,
  splitLayout,
} from "@/lib/storage";

const exportsDir = () => new Directory(Paths.cache, "exports");

/** A file name from the score's title, without characters that file names can't have. */
function exportFile(title: string) {
  const name = title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Score";
  const dir = exportsDir();
  if (!dir.exists) dir.create({ intermediates: true });
  const file = new File(dir, `${name}.pdf`);
  if (file.exists) file.delete();
  return file;
}

/**
 * Makes a PDF of a score to share. With markings, every page is drawn as you see it in the
 * app (page order, turns and markings) at print quality. Without, it's the PDF as imported.
 */
export async function exportScorePdf(
  score: Score,
  withMarkings: boolean,
  onProgress?: (done: number, total: number) => void,
): Promise<File> {
  const file = exportFile(score.title);
  if (!withMarkings) {
    await scoreFile(score.id).copy(file);
    return file;
  }
  const [data, saved] = await Promise.all([readScoreBase64(score.id), loadAnnotations(score.id)]);
  const { annotations, layout, extras } = splitLayout(saved);
  const hiddenLayers = layersOf(extras).filter((l) => l.hidden).map((l) => l.id);
  const id = newJobId("export");
  const pages: ImagePage[] = [];
  let total = 0;
  const bytes = await runViewerJob<Uint8Array>(
    id,
    async () =>
      `window.viewer.exportPdf(${JSON.stringify(id)}, ${JSON.stringify(data)}, ${JSON.stringify({ layout, annotations, hiddenLayers })})`,
    (message, resolve, reject) => {
      switch (message.type) {
        case "exportStart":
          total = Number(message.numPages) || 0;
          onProgress?.(0, total);
          break;
        case "exportPage":
          pages[Number(message.index)] = {
            jpeg: base64ToBytes(String(message.jpeg)),
            pixelWidth: Number(message.pixelWidth) || 1,
            pixelHeight: Number(message.pixelHeight) || 1,
            pointWidth: Number(message.pointWidth) || 612,
            pointHeight: Number(message.pointHeight) || 792,
          };
          onProgress?.(pages.filter(Boolean).length, total);
          break;
        case "exportDone":
          if (total === 0) reject(new Error("This score has no pages to export."));
          else if (pages.filter(Boolean).length !== total) reject(new Error("Some pages are missing."));
          else resolve(buildImagePdf(pages));
          break;
        case "exportError":
          reject(new Error(String(message.message ?? "The PDF could not be made.")));
          break;
      }
    },
  );
  file.create();
  await file.write(bytes);
  return file;
}

/** Opens the share sheet for a PDF (AirDrop, Mail, Messages, Save to Files, Print…). */
export async function sharePdf(file: File) {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device.");
  await Sharing.shareAsync(file.uri, {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle: file.name,
  });
}
