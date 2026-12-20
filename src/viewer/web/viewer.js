// Sheet music viewer that runs inside the reader's WebView.
// The React Native side drives it through `window.viewer` and listens to the
// messages sent with `post()`.

const pdfjsLib = globalThis.pdfjsLib;

const stage = document.getElementById("stage");
const indicator = document.getElementById("indicator");
const statusEl = document.getElementById("status");

function post(type, payload = {}) {
  window.ReactNativeWebView?.postMessage(JSON.stringify({ type, ...payload }));
}

window.addEventListener("error", (event) => post("error", { message: String(event.message) }));
window.addEventListener("unhandledrejection", (event) =>
  post("error", { message: String(event.reason?.message ?? event.reason) })
);

function showStatus(text) {
  statusEl.textContent = text ?? "";
  statusEl.hidden = !text;
}

// ---------------------------------------------------------------------------
// pdf.js setup: everything is embedded in this page, so nothing is downloaded.

const WORKER_SOURCE = document.getElementById("pdf-worker-src").textContent;
const WASM_FILES = JSON.parse(document.getElementById("wasm-data").textContent);

function base64ToBytes(b64) {
  if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(b64);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Serves pdf.js's WebAssembly image decoders from the embedded copies. */
class EmbeddedBinaryDataFactory {
  constructor() {}
  async fetch({ kind, filename }) {
    if (kind === "wasmUrl" && WASM_FILES[filename]) return base64ToBytes(WASM_FILES[filename]);
    throw new Error(`${kind} "${filename}" is not bundled`);
  }
}

function workerBlobUrl() {
  return URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
}

/** Fallback when Web Workers are unavailable: run the pdf.js worker on the main thread. */
function loadMainThreadWorker() {
  if (globalThis.pdfjsWorker) return Promise.resolve();
  return new Promise((resolve) => {
    window.__pdfWorkerLoaded = resolve;
    const script = document.createElement("script");
    script.type = "module";
    script.textContent = `${WORKER_SOURCE}\n;window.__pdfWorkerLoaded();`;
    document.head.appendChild(script);
  });
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
  ]);
}

async function loadDocument(bytes) {
  const params = {
    disableWorkerRendering: true,
    useWorkerFetch: false,
    BinaryDataFactory: EmbeddedBinaryDataFactory,
    enableXfa: false,
  };
  try {
    const port = new Worker(workerBlobUrl(), { type: "module" });
    const worker = pdfjsLib.PDFWorker.create({ port });
    const task = pdfjsLib.getDocument({ ...params, data: bytes.slice(), worker });
    try {
      const doc = await withTimeout(task.promise, 15000);
      doc.ownWorker = worker; // destroyed together with the document, see closeDocument()
      return doc;
    } catch (error) {
      task.destroy();
      worker.destroy();
      if (error?.name === "InvalidPDFException" || error?.name === "PasswordException") throw error;
      console.warn("Worker failed, falling back to main thread", error);
    }
  } catch (error) {
    if (error?.name === "InvalidPDFException" || error?.name === "PasswordException") throw error;
  }
  await loadMainThreadWorker();
  return pdfjsLib.getDocument({ ...params, data: bytes }).promise;
}

async function closeDocument(doc) {
  if (!doc) return;
  await doc.destroy();
  doc.ownWorker?.destroy();
}

// ---------------------------------------------------------------------------
// State

const state = {
  doc: null,
  numPages: 0,
  page: 0, // first visible page, zero-based
  twoUp: false,
  tool: { mode: "read", color: "#d0021b", width: 3 },
  annotations: {}, // { [pageIndex]: [{ c, w, p: [x0, y0, x1, y1, ...] }] }
  history: [], // undo stack: { page, strokes }
};

const step = () => (state.twoUp ? 2 : 1);

function visiblePages() {
  const pages = [state.page];
  if (state.twoUp && state.page + 1 < state.numPages) pages.push(state.page + 1);
  return pages;
}

// ---------------------------------------------------------------------------
// Page rendering with a small cache so page turns are instant.

const MAX_CACHED = 6;
const cache = new Map(); // key -> entry

function cacheKey(index, slotW, slotH) {
  return `${index}@${Math.round(slotW)}x${Math.round(slotH)}`;
}

function releaseEntry(entry) {
  // iOS keeps canvas memory around unless the canvas is shrunk explicitly.
  entry.canvas.width = entry.canvas.height = 0;
  entry.ink.width = entry.ink.height = 0;
}

function trimCache(keep) {
  for (const [key, entry] of cache) {
    if (cache.size <= MAX_CACHED) break;
    if (keep.has(key)) continue;
    cache.delete(key);
    releaseEntry(entry);
  }
}

function getEntry(index, slotW, slotH) {
  const key = cacheKey(index, slotW, slotH);
  let entry = cache.get(key);
  if (entry) {
    // Refresh LRU position.
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  }
  entry = { key, index, ready: renderPage(index, slotW, slotH) };
  cache.set(key, entry);
  entry.ready = entry.ready.then(
    (parts) => Object.assign(entry, parts),
    (error) => {
      cache.delete(key);
      throw error;
    }
  );
  return entry;
}

async function renderPage(index, slotW, slotH) {
  const page = await state.doc.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(slotW / base.width, slotH / base.height);
  const cssW = Math.floor(base.width * scale);
  const cssH = Math.floor(base.height * scale);

  let dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const maxPixels = 12_000_000;
  if (cssW * cssH * dpr * dpr > maxPixels) dpr = Math.sqrt(maxPixels / (cssW * cssH));

  const viewport = page.getViewport({ scale: scale * dpr });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  await page.render({ canvas, viewport }).promise;

  const ink = document.createElement("canvas");
  ink.width = Math.floor(cssW * dpr);
  ink.height = Math.floor(cssH * dpr);
  ink.style.width = `${cssW}px`;
  ink.style.height = `${cssH}px`;

  const el = document.createElement("div");
  el.className = "page";
  el.style.width = `${cssW}px`;
  el.style.height = `${cssH}px`;
  el.dataset.index = String(index);
  el.append(canvas, ink);

  const parts = { el, canvas, ink, cssW, cssH, dpr };
  drawInk({ ...parts, index });
  return parts;
}

function slotSize() {
  const count = state.twoUp ? 2 : 1;
  return { w: window.innerWidth / count, h: window.innerHeight };
}

let showToken = 0;

async function show() {
  if (!state.doc) return;
  const token = ++showToken;
  const { w, h } = slotSize();
  const entries = visiblePages().map((i) => getEntry(i, w, h));
  try {
    await Promise.all(entries.map((e) => e.ready));
  } catch (error) {
    if (token === showToken) showStatus(`Could not draw this page.\n${error?.message ?? ""}`);
    return;
  }
  if (token !== showToken) return;
  showStatus(null);
  stage.replaceChildren(...entries.map((e) => e.el));
  for (const e of entries) drawInk(e);
  flashIndicator();
  post("page", { page: state.page });
  prefetch(w, h, new Set(entries.map((e) => e.key)));
}

function prefetch(w, h, keep) {
  const neighbours = [];
  const s = step();
  for (let i = 0; i < s; i++) {
    neighbours.push(state.page + s + i); // next spread first
  }
  for (let i = 0; i < s; i++) {
    neighbours.push(state.page - s + i);
  }
  for (const index of neighbours) {
    if (index < 0 || index >= state.numPages) continue;
    const entry = getEntry(index, w, h);
    keep.add(entry.key);
  }
  trimCache(keep);
}

let indicatorTimer = null;
function flashIndicator() {
  const pages = visiblePages().map((i) => i + 1);
  indicator.textContent = `${pages.join("–")} / ${state.numPages}`;
  indicator.classList.add("visible");
  clearTimeout(indicatorTimer);
  indicatorTimer = setTimeout(() => indicator.classList.remove("visible"), 900);
}

// ---------------------------------------------------------------------------
// Navigation

function alignToSpread(page) {
  const p = Math.max(0, Math.min(page, state.numPages - 1));
  return state.twoUp ? p - (p % 2) : p;
}

function next() {
  const target = state.page + step();
  if (target >= state.numPages) return post("end");
  state.page = target;
  show();
}

function prev() {
  if (state.page === 0) return post("start");
  state.page = alignToSpread(state.page - step());
  show();
}

function goTo(page) {
  state.page = alignToSpread(page);
  show();
}

// ---------------------------------------------------------------------------
// Ink

function drawInk(entry) {
  const { ink, cssW, dpr, index } = entry;
  if (!ink) return;
  const ctx = ink.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ink.width, ink.height);
  for (const stroke of state.annotations[index] ?? []) drawStroke(ctx, stroke, ink, cssW * dpr);
}

function drawStroke(ctx, stroke, ink, pageWidthPx, fromPoint = 0) {
  const p = stroke.p;
  if (p.length < 2) return;
  ctx.strokeStyle = stroke.c;
  ctx.lineWidth = Math.max(1, (stroke.w / 1000) * pageWidthPx);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  const start = Math.max(0, fromPoint - 2);
  ctx.moveTo(p[start] * ink.width, p[start + 1] * ink.height);
  if (p.length === 2) ctx.lineTo(p[0] * ink.width + 0.01, p[1] * ink.height);
  for (let i = start + 2; i < p.length; i += 2) ctx.lineTo(p[i] * ink.width, p[i + 1] * ink.height);
  ctx.stroke();
}

function entryForElement(el) {
  const pageEl = el?.closest?.(".page");
  if (!pageEl) return null;
  for (const entry of cache.values()) if (entry.el === pageEl) return entry;
  return null;
}

function normalizedPoint(entry, event) {
  const rect = entry.el.getBoundingClientRect();
  return [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
}

function pushHistory(index) {
  state.history.push({ page: index, strokes: [...(state.annotations[index] ?? [])] });
  if (state.history.length > 100) state.history.shift();
}

function annotationsChanged() {
  post("annotations", { annotations: state.annotations, canUndo: state.history.length > 0 });
}

function eraseAt(entry, x, y) {
  const strokes = state.annotations[entry.index];
  if (!strokes?.length) return false;
  const aspect = entry.cssH / entry.cssW;
  const kept = strokes.filter((stroke) => {
    const reach = 0.012 + stroke.w / 2000;
    for (let i = 0; i < stroke.p.length; i += 2) {
      const dx = stroke.p[i] - x;
      const dy = (stroke.p[i + 1] - y) * aspect;
      if (dx * dx + dy * dy < reach * reach) return false;
    }
    return true;
  });
  if (kept.length === strokes.length) return false;
  if (!entry.erased) {
    pushHistory(entry.index);
    entry.erased = true;
  }
  state.annotations[entry.index] = kept;
  drawInk(entry);
  return true;
}

// ---------------------------------------------------------------------------
// Pointer input: taps and swipes turn pages, or draw/erase in annotation mode.

let gesture = null;
let penSeen = false;

stage.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "pen") penSeen = true;
  const { mode } = state.tool;

  if (mode === "read") {
    gesture = { kind: "nav", id: event.pointerId, x: event.clientX, y: event.clientY, t: Date.now() };
    return;
  }

  // Palm rejection: once an Apple Pencil has been used, fingers don't draw.
  if (penSeen && event.pointerType === "touch") return;

  const entry = entryForElement(event.target);
  if (!entry) return;
  try {
    stage.setPointerCapture(event.pointerId);
  } catch {
    // Capture is a nicety (keeps strokes going past the page edge); drawing works without it.
  }
  const [x, y] = normalizedPoint(entry, event);

  if (mode === "erase") {
    entry.erased = false;
    gesture = { kind: "erase", id: event.pointerId, entry, changed: eraseAt(entry, x, y) };
    return;
  }

  const stroke = { c: state.tool.color, w: state.tool.width, p: [x, y] };
  pushHistory(entry.index);
  (state.annotations[entry.index] ??= []).push(stroke);
  const translucent = /rgba|hsla|#[0-9a-f]{8}\b/i.test(stroke.c);
  gesture = { kind: "draw", id: event.pointerId, entry, stroke, translucent };
  drawStroke(entry.ink.getContext("2d"), stroke, entry.ink, entry.cssW * entry.dpr);
});

stage.addEventListener("pointermove", (event) => {
  if (!gesture || gesture.id !== event.pointerId) return;
  if (gesture.kind === "draw") {
    const { entry, stroke } = gesture;
    const events = event.getCoalescedEvents?.() ?? [event];
    const from = stroke.p.length;
    for (const e of events) {
      const [x, y] = normalizedPoint(entry, e);
      stroke.p.push(Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000);
    }
    if (gesture.translucent) drawInk(entry); // avoid darker overlaps in highlighter strokes
    else drawStroke(entry.ink.getContext("2d"), stroke, entry.ink, entry.cssW * entry.dpr, from);
  } else if (gesture.kind === "erase") {
    const [x, y] = normalizedPoint(gesture.entry, event);
    if (eraseAt(gesture.entry, x, y)) gesture.changed = true;
  }
});

function endGesture(event, cancelled) {
  if (!gesture || gesture.id !== event.pointerId) return;
  const g = gesture;
  gesture = null;

  if (g.kind === "draw" || g.kind === "erase") {
    if (g.kind === "draw" || g.changed) annotationsChanged();
    return;
  }
  if (cancelled) return;

  const dx = event.clientX - g.x;
  const dy = event.clientY - g.y;
  const elapsed = Date.now() - g.t;
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && elapsed < 800) {
    return dx < 0 ? next() : prev();
  }
  if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
    const fraction = event.clientX / window.innerWidth;
    if (fraction < 0.35) prev();
    else if (fraction > 0.65) next();
    else post("toggleChrome");
  }
}

stage.addEventListener("pointerup", (event) => endGesture(event, false));
stage.addEventListener("pointercancel", (event) => endGesture(event, true));

// Bluetooth page-turn pedals behave like a keyboard sending arrow / page keys.
document.addEventListener("keydown", (event) => {
  if (event.repeat || !state.doc) return;
  if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(event.key)) {
    event.preventDefault();
    next();
  } else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) {
    event.preventDefault();
    prev();
  }
});

let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(show, 120);
});

// ---------------------------------------------------------------------------
// API used by React Native (through injectJavaScript)

window.viewer = {
  async open(base64, options = {}) {
    showStatus("Loading…");
    try {
      state.doc = await loadDocument(base64ToBytes(base64));
    } catch (error) {
      const message =
        error?.name === "PasswordException"
          ? "This PDF is password protected."
          : `This file could not be opened.\n${error?.message ?? ""}`;
      showStatus(message);
      post("error", { message });
      return;
    }
    state.numPages = state.doc.numPages;
    state.twoUp = !!options.twoUp;
    state.annotations = options.annotations ?? {};
    state.page = alignToSpread(options.page ?? 0);
    post("loaded", { numPages: state.numPages });
    document.body.focus();
    show();
  },
  setTwoUp(twoUp) {
    if (state.twoUp === !!twoUp) return;
    state.twoUp = !!twoUp;
    state.page = alignToSpread(state.page);
    show();
  },
  setTool(tool) {
    state.tool = { ...state.tool, ...tool };
    gesture = null;
  },
  undo() {
    const last = state.history.pop();
    if (!last) return;
    state.annotations[last.page] = last.strokes;
    for (const entry of cache.values()) if (entry.index === last.page) drawInk(entry);
    annotationsChanged();
  },
  clearPage() {
    const pages = visiblePages().filter((i) => state.annotations[i]?.length);
    if (!pages.length) return;
    for (const i of pages) {
      pushHistory(i);
      state.annotations[i] = [];
    }
    for (const entry of cache.values()) if (pages.includes(entry.index)) drawInk(entry);
    annotationsChanged();
  },
  /** Renders page 1 of a PDF to a JPEG (for library thumbnails), without touching the reader state. */
  async thumbnail(id, base64, width) {
    let doc = null;
    try {
      doc = await loadDocument(base64ToBytes(base64));
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const data = canvas.toDataURL("image/jpeg", 0.8);
      canvas.width = canvas.height = 0;
      post("thumbnail", { id, data, numPages: doc.numPages, aspect: base.width / base.height });
    } catch (error) {
      post("thumbnailError", { id, message: String(error?.message ?? error) });
    } finally {
      await closeDocument(doc).catch(() => {});
    }
  },
  next,
  prev,
  goTo,
  focus() {
    document.body.focus();
  },
};

post("ready");
