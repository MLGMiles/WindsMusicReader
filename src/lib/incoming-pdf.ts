/**
 * PDFs sent to the app from outside ("Open in Winds Music Reader" or the share sheet). The router's
 * native-intent hook queues them here; `IncomingPdfHandler` imports them once the library is loaded.
 */

type Listener = () => void;

const queue: { uri: string; name: string }[] = [];
const listeners = new Set<Listener>();

/** True for the URLs iOS hands over for a shared file. */
export function isIncomingPdf(path: string) {
  return /^file:/i.test(path) && /\.pdf(\?.*)?$/i.test(path);
}

/** "My%20Piece.pdf" from a file URL. */
export function fileNameFromUrl(url: string) {
  const last = url.split("?")[0].split("/").pop() ?? "Score.pdf";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

export function queueIncomingPdf(uri: string) {
  queue.push({ uri, name: fileNameFromUrl(uri) });
  listeners.forEach((l) => l());
}

export function takeIncomingPdfs() {
  return queue.splice(0, queue.length);
}

export function subscribeIncomingPdfs(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
