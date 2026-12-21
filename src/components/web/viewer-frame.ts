import { buildImagePdf, base64ToBytes, type ImagePage } from "@/lib/pdf-writer";
import { type Annotations, layersOf, type PageOrder, type ScoreExtras } from "@/lib/storage";
import { VIEWER_HTML } from "@/viewer/viewer-html.generated";

/**
 * The app's score viewer (src/viewer/web) running in a browser iframe instead of a WebView.
 * The viewer talks through `window.ReactNativeWebView.postMessage`; here that is a small shim
 * that forwards each message to this page. The frame has the same origin (srcdoc), so the
 * page calls `frame.contentWindow.viewer` directly. Web only.
 */

const SHIM =
  "<script>window.ReactNativeWebView={postMessage:function(s){parent.postMessage({windsViewer:s},'*')}};</script>";

/** The viewer page, ready to use as an iframe's srcdoc. */
export const FRAME_HTML = VIEWER_HTML.replace("<head>", `<head>${SHIM}`);

export type ViewerMessage = { type: string; [key: string]: unknown };

export type ViewerApi = {
  open: (base64: string, options: object) => Promise<void>;
  setOptions: (options: object) => void;
  next: () => void;
  prev: () => void;
  goTo: (page: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  focus: () => void;
  exportPdf: (id: string, base64: string, options: object) => Promise<void>;
};

export function viewerOf(frame: HTMLIFrameElement | null): ViewerApi | null {
  const win = frame?.contentWindow as (Window & { viewer?: ViewerApi }) | null | undefined;
  return win?.viewer ?? null;
}

/** Calls `handle` for each message the viewer in `frame` sends. Returns a function to stop. */
export function listenToFrame(
  frame: () => HTMLIFrameElement | null,
  handle: (message: ViewerMessage) => void,
) {
  const listener = (event: MessageEvent) => {
    const raw = (event.data as { windsViewer?: unknown } | null)?.windsViewer;
    if (typeof raw !== "string") return;
    if (event.source !== frame()?.contentWindow) return;
    try {
      handle(JSON.parse(raw) as ViewerMessage);
    } catch {
      // not a viewer message
    }
  };
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}

/** Ids of the layers that are hidden (their markings aren't shown or exported). */
export function hiddenLayersOf(extras?: ScoreExtras) {
  return extras ? layersOf(extras).filter((l) => l.hidden).map((l) => l.id) : [];
}

/** Base64 of a blob, without the data: prefix. */
export function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the PDF."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Makes the "with markings" PDF in a hidden viewer: every page as you see it in the app
 * (page order, turns and markings). Same as exporting from the app.
 */
export function exportWithMarkings(
  base64: string,
  saved: { annotations: Annotations; layout: PageOrder | null; extras?: ScoreExtras },
  onProgress?: (done: number, total: number) => void,
) {
  return new Promise<Blob>((resolve, reject) => {
    const frame = document.createElement("iframe");
    // Off screen, not display:none, so the page still lays out and draws normally.
    frame.style.cssText =
      "position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;";
    const pages: ImagePage[] = [];
    let total = 0;
    const id = `web-export-${Date.now()}`;
    let stop = () => {};
    const finish = (result: Blob | Error) => {
      stop();
      frame.remove();
      if (result instanceof Error) reject(result);
      else resolve(result);
    };
    stop = listenToFrame(
      () => frame,
      (message) => {
        switch (message.type) {
          case "ready":
            viewerOf(frame)
              ?.exportPdf(id, base64, {
                annotations: saved.annotations,
                layout: saved.layout,
                hiddenLayers: hiddenLayersOf(saved.extras),
              })
              .catch((error: unknown) => finish(new Error(String(error))));
            break;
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
            if (pages.filter(Boolean).length !== total) {
              finish(new Error("Some pages are missing."));
            } else {
              const bytes = buildImagePdf(pages);
              finish(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
            }
            break;
          case "exportError":
            finish(new Error(String(message.message ?? "The PDF could not be made.")));
            break;
        }
      },
    );
    frame.srcdoc = FRAME_HTML;
    document.body.appendChild(frame);
  });
}
