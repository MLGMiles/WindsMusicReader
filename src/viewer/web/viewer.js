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

/**
 * Encodes a canvas as JPEG base64 (no data: prefix). toBlob encodes without blocking the page
 * where the browser supports it; toDataURL is the fallback.
 */
function canvasToJpegBase64(canvas, quality) {
  return new Promise((resolve) => {
    const fallback = () =>
      resolve(canvas.toDataURL("image/jpeg", quality).replace(/^data:image\/jpeg;base64,/, ""));
    if (!canvas.toBlob) return fallback();
    canvas.toBlob(
      (blob) => {
        if (!blob) return fallback();
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
        reader.onerror = fallback;
        reader.readAsDataURL(blob);
      },
      "image/jpeg",
      quality
    );
  });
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
  // Pages as shown: [{ p: PDF page (zero-based), r: extra rotation in degrees }], or null for the PDF's own order.
  layout: null,
  page: 0, // first visible page, zero-based
  twoUp: false,
  mode: "paged", // "paged": one page (or spread) at a time; "scroll": all pages in one column
  fit: "page", // paged mode: "page" fits the whole page, "width" fills the width and scrolls
  dark: false,
  sizes: null, // unscaled page sizes, loaded for scroll mode
  zoom: 1, // 1 = fit the screen; up to MAX_ZOOM
  halfPage: false, // setting: taps turn half a page at a time
  halfSwapSwipes: true, // setting: with half-page turns, swipe right goes forward
  half: false, // showing the top half of page+1 over the bottom half of page
  anim: { enabled: true, duration: 280, fps: 0 }, // fps 0 = every frame
  // Markup tool: { mode: "draw", color, width, opacity, shape } | { mode: "sign", sign, color, size, opacity } | { mode: "erase", size }
  tool: { mode: "draw", color: "#d0021b", width: 2.5, opacity: 1, shape: "round" },
  annotating: false, // markup tools open
  pencilStartsMarkup: true, // an Apple Pencil touch opens markup
  // Gesture -> action (Settings → Shortcuts). Page and zoom actions run here; the rest go to the app.
  shortcuts: {
    tapLeft: "prevPage",
    tapMiddle: "toggleControls",
    tapRight: "nextPage",
    doubleTap: "none",
    tripleTap: "none",
    twoFingerTap: "none",
    swipeLeft: "nextPage",
    swipeRight: "prevPage",
    swipeUp: "none",
    swipeDown: "back",
  },
  // { [pageIndex]: [stroke { c, w, p: [x0, y0, ...], o?, s? } | sign { t: "sign", k, x, y, h, c, o? }] }
  annotations: {},
  history: [], // undo stack: { page, items }
  redo: [], // redo stack: { page, items }
  // Marking layers: new markings go on `layer`; markings on hidden layers aren't drawn. A marking
  // without `l` is on the "main" layer.
  layer: "main",
  hiddenLayers: new Set(),
  locked: false, // performance lock: only page turns (and jump links) work
  crop: false, // page by page: trim the white margins so the music is bigger
  keys: "pages", // keyboard / page-turn pedal: "pages", "swapped" or "off"
};

const layerOf = (item) => item.l ?? "main";
/** Drawn: not on a hidden layer. */
const shownItem = (item) => !state.hiddenLayers.has(layerOf(item));
/** Can be erased, moved or changed: on the current layer (and showing). */
const editable = (item) => layerOf(item) === state.layer && shownItem(item);
/** Puts a new marking on the current layer. */
function tagLayer(item) {
  if (state.layer !== "main") item.l = state.layer;
  return item;
}

const twoUpActive = () => state.twoUp && state.mode === "paged";
const step = () => (twoUpActive() ? 2 : 1);

function visiblePages() {
  const pages = [state.page];
  if (twoUpActive() && state.page + 1 < state.numPages) pages.push(state.page + 1);
  return pages;
}

function applyOptions(options) {
  if ("mode" in options) state.mode = options.mode === "scroll" ? "scroll" : "paged";
  if ("fit" in options) state.fit = options.fit === "width" ? "width" : "page";
  if ("twoUp" in options) state.twoUp = !!options.twoUp;
  if ("dark" in options) state.dark = !!options.dark;
  if ("halfPage" in options) state.halfPage = !!options.halfPage;
  if ("halfSwapSwipes" in options) state.halfSwapSwipes = !!options.halfSwapSwipes;
  if (options.animation) {
    state.anim = {
      enabled: !!options.animation.enabled,
      duration: Number(options.animation.duration) || 280,
      fps: Number(options.animation.fps) || 0,
    };
  }
  if (!halfActive()) state.half = false;
  updateClasses();
}

/** Half-page turns apply to one page at a time, fitted to the screen, not zoomed. */
const halfActive = () =>
  state.halfPage && state.mode === "paged" && state.fit === "page" && !twoUpActive() && state.zoom === 1;

function updateClasses() {
  stage.classList.toggle("scroll", state.mode === "scroll");
  stage.classList.toggle("fit-width", state.mode === "paged" && state.fit === "width");
  stage.classList.toggle("reading", !state.annotating);
  stage.classList.toggle("zoomed", state.zoom > 1);
  document.body.classList.toggle("dark-pages", state.dark);
}

// ---------------------------------------------------------------------------
// Page rendering with a small cache so page turns are instant.

const MAX_CACHED = 8;
const cache = new Map(); // key -> entry

const cropping = () => state.crop && state.mode === "paged";

function cacheKey(index, slotW, slotH) {
  return `${index}@${Math.round(slotW)}x${Math.round(slotH)}${cropping() ? "c" : ""}`;
}

/** A page that's on screen right now (never free its pixels). */
const onScreen = (entry) => !!entry.el?.isConnected;

/** Frees a page's pixels once it has been dropped from the cache and isn't on screen. */
function releaseEntry(entry) {
  // Still rendering: let it finish first, then free it.
  if (!entry.canvas) {
    entry.ready?.then(() => releaseEntry(entry)).catch(() => {});
    return;
  }
  if (cache.get(entry.key) === entry || onScreen(entry)) return;
  // iOS keeps canvas memory around unless the canvas is shrunk explicitly.
  entry.canvas.width = entry.canvas.height = 0;
  entry.ink.width = entry.ink.height = 0;
}

function trimCache(keep) {
  for (const [key, entry] of cache) {
    if (cache.size <= MAX_CACHED) break;
    // Pages still being drawn may be about to go on screen (a quick second page turn).
    if (keep.has(key) || !entry.canvas || onScreen(entry)) continue;
    cache.delete(key);
    releaseEntry(entry);
    const pdfIndex = state.layout?.[entry.index]?.p ?? entry.index;
    state.doc
      ?.getPage(pdfIndex + 1)
      .then((page) => freePage(page, pdfIndex))
      .catch(() => {});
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

/** The PDF page shown at a position, and how far it is turned. */
async function layoutPage(doc, index) {
  const entry = state.layout?.[index] ?? { p: index, r: 0 };
  const page = await doc.getPage(entry.p + 1);
  const rotation = (((page.rotate + (entry.r || 0)) % 360) + 360) % 360;
  return { page, rotation };
}

const FULL_PAGE = { l: 0, t: 0, r: 1, b: 1 };
const cropCache = new Map();

/**
 * The part of a page with music on it (fractions of the page), found from a small picture of
 * it: rows and columns with dark pixels, plus a little margin. The whole page if it's blank.
 */
async function cropBox(page, rotation, key) {
  if (cropCache.has(key)) return cropCache.get(key);
  const base = page.getViewport({ scale: 1, rotation });
  const viewport = page.getViewport({ scale: 260 / Math.max(base.width, base.height), rotation });
  const w = Math.max(1, Math.ceil(viewport.width));
  const h = Math.max(1, Math.ceil(viewport.height));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  let box = FULL_PAGE;
  try {
    await page.render({ canvas, viewport }).promise;
    const { data } = ctx.getImageData(0, 0, w, h);
    const rows = new Uint16Array(h);
    const cols = new Uint16Array(w);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114 < 170) {
          rows[y]++;
          cols[x]++;
        }
      }
    }
    // Ignore specks: a row or column needs a couple of dark pixels.
    const first = (counts) => counts.findIndex((n) => n >= 2);
    const last = (counts) => counts.length - 1 - [...counts].reverse().findIndex((n) => n >= 2);
    const top = first(rows);
    const left = first(cols);
    if (top >= 0 && left >= 0) {
      const margin = 0.025;
      box = {
        l: Math.max(0, left / w - margin),
        t: Math.max(0, top / h - margin),
        r: Math.min(1, (last(cols) + 1) / w + margin),
        b: Math.min(1, (last(rows) + 1) / h + margin),
      };
      // Not worth it for a few pixels, and never crop to a sliver.
      if ((box.r - box.l) * (box.b - box.t) > 0.94 || box.r - box.l < 0.2 || box.b - box.t < 0.2) box = FULL_PAGE;
    }
  } catch {
    box = FULL_PAGE;
  }
  canvas.width = canvas.height = 0;
  cropCache.set(key, box);
  return box;
}

async function renderPage(index, slotW, slotH) {
  const { page, rotation } = await layoutPage(state.doc, index);
  const base = page.getViewport({ scale: 1, rotation });
  const pdfIndex = state.layout?.[index]?.p ?? index;
  const box = cropping() ? await cropBox(page, rotation, `${pdfIndex}:${rotation}`) : FULL_PAGE;
  const cropW = box.r - box.l;
  const cropH = box.b - box.t;
  // cssW × cssH is the whole page; only the cropped part (viewW × viewH) shows.
  const scale = Math.min(slotW / (base.width * cropW), slotH / (base.height * cropH));
  const cssW = Math.floor(base.width * scale);
  const cssH = Math.floor(base.height * scale);
  const viewW = Math.floor(cssW * cropW);
  const viewH = Math.floor(cssH * cropH);
  const offX = Math.round(cssW * box.l);
  const offY = Math.round(cssH * box.t);

  let dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const maxPixels = 12_000_000;
  if (cssW * cssH * dpr * dpr > maxPixels) dpr = Math.sqrt(maxPixels / (cssW * cssH));

  const viewport = page.getViewport({ scale: scale * dpr, rotation });
  const canvas = document.createElement("canvas");
  canvas.className = "pdf";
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
  if (offX || offY) {
    for (const c of [canvas, ink]) {
      c.style.left = `${-offX}px`;
      c.style.top = `${-offY}px`;
    }
  }

  const el = document.createElement("div");
  el.className = "page";
  el.style.width = `${viewW}px`;
  el.style.height = `${viewH}px`;
  el.dataset.index = String(index);
  el.append(canvas, ink);

  const parts = { el, canvas, ink, cssW, cssH, viewW, viewH, dpr };
  drawInk({ ...parts, index });
  return parts;
}

function slotSize() {
  const count = twoUpActive() ? 2 : 1;
  // Fit to width: no height limit, the stage scrolls instead.
  const z = state.zoom;
  return { w: (window.innerWidth / count) * z, h: state.fit === "width" ? Infinity : window.innerHeight * z };
}

let showToken = 0;
/** Where to put the scroll position after the next page turn in fit-to-width mode. */
let landAt = "top";

/** transition: { kind: "slide" | "fade", direction: 1 | -1 } to animate a page turn. */
function show(transition = null) {
  if (!state.doc) return;
  if (state.mode === "scroll") return buildScroll();
  return showPaged(transition);
}

/** Pages on screen: the visible page(s), or the two halves of a half-page turn. */
function shownPages() {
  if (state.half && halfActive() && state.page + 1 < state.numPages) return [state.page, state.page + 1];
  return visiblePages();
}

async function showPaged(transition = null) {
  const token = ++showToken;
  stopScrollView();
  const { w, h } = slotSize();
  const entries = shownPages().map((i) => getEntry(i, w, h));
  try {
    await Promise.all(entries.map((e) => e.ready));
  } catch (error) {
    if (token === showToken) showStatus(`Could not draw this page.\n${error?.message ?? ""}`);
    return;
  }
  if (token !== showToken) return;
  showStatus(null);
  currentAnimation?.finish(); // a quick second turn: settle the first one before the snapshot
  const snapshot = transition && state.anim.enabled && stage.childElementCount ? takeSnapshot() : null;
  for (const e of entries) e.el.style.marginTop = "";
  if (entries.length === 2 && state.half && halfActive()) {
    stage.replaceChildren(halfView(entries[0], entries[1]));
  } else {
    stage.replaceChildren(...entries.map((e) => e.el));
  }
  for (const e of entries) drawInk(e);
  if (snapshot) animateTurn(snapshot, transition);
  if (applyZoomFocus()) landAt = null;
  if (landAt) {
    stage.scrollTop = landAt === "bottom" ? stage.scrollHeight : 0;
    landAt = null;
  }
  flashIndicator();
  post("page", { page: state.page, half: state.half && halfActive() });
  prefetch(w, h, new Set(entries.map((e) => e.key)));
}

function prefetch(w, h, keep) {
  const neighbours = [];
  const s = step();
  for (let i = 0; i < s; i++) {
    neighbours.push(state.page + s + i); // next spread first
  }
  if (halfActive()) neighbours.push(state.page + 2);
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
// Animations: page turns slide (or fade, for half-page turns) between a snapshot of the old
// pages and the new ones. Speed and frame rate come from the app's settings.

let currentAnimation = null;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Runs step(progress 0..1) each frame (or each 1/fps s), then done(). A new animation finishes the old one first. */
function runAnimation(step, done = () => {}) {
  currentAnimation?.finish();
  const { duration, fps } = state.anim;
  const minGap = fps > 0 ? 1000 / fps - 2 : 0;
  const start = performance.now();
  let last = -Infinity;
  let frame = 0;
  const animation = {
    finish() {
      cancelAnimationFrame(frame);
      if (currentAnimation === animation) currentAnimation = null;
      step(1);
      done();
    },
  };
  const tick = (now) => {
    const t = Math.min(1, (now - start) / duration);
    if (t < 1 && now - last < minGap) {
      frame = requestAnimationFrame(tick);
      return;
    }
    last = now;
    if (t >= 1) return animation.finish();
    step(easeInOut(t));
    frame = requestAnimationFrame(tick);
  };
  currentAnimation = animation;
  frame = requestAnimationFrame(tick);
}

/** Copies what is on screen now (pages and markings, clipped as shown) into an overlay. */
function takeSnapshot() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  const layer = (className) => {
    const canvas = document.createElement("canvas");
    canvas.className = className;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    return { canvas, ctx };
  };
  const paper = layer("pdf");
  const ink = layer("ink");
  for (const pageEl of stage.querySelectorAll(".page")) {
    const r = pageEl.getBoundingClientRect();
    const clip = pageEl.closest(".half-clip")?.getBoundingClientRect() ?? r;
    const x = Math.max(r.left, clip.left, 0);
    const y = Math.max(r.top, clip.top, 0);
    const w = Math.min(r.right, clip.right, width) - x;
    const h = Math.min(r.bottom, clip.bottom, height) - y;
    if (w <= 0 || h <= 0) continue;
    paper.ctx.fillStyle = "#ffffff";
    paper.ctx.fillRect(x, y, w, h);
    const [pdfCanvas, inkCanvas] = pageEl.querySelectorAll("canvas");
    for (const [source, target] of [
      [pdfCanvas, paper.ctx],
      [inkCanvas, ink.ctx],
    ]) {
      if (!source?.width) continue;
      // The canvas can be bigger than the page box when the margins are cropped.
      const rc = source.getBoundingClientRect();
      const sx = source.width / rc.width;
      const sy = source.height / rc.height;
      target.drawImage(source, (x - rc.left) * sx, (y - rc.top) * sy, w * sx, h * sy, x, y, w, h);
    }
  }
  const overlay = document.createElement("div");
  overlay.className = "turn-overlay";
  overlay.append(paper.canvas, ink.canvas);
  return overlay;
}

function animateTurn(overlay, { kind, direction }) {
  document.body.append(overlay);
  const width = window.innerWidth;
  const finish = () => {
    overlay.remove();
    stage.style.transform = "";
  };
  if (kind === "fade") {
    runAnimation((t) => {
      overlay.style.opacity = String(1 - t);
    }, finish);
    return;
  }
  // Slide: the old pages move out one side while the new ones come in from the other.
  runAnimation((t) => {
    overlay.style.transform = `translateX(${-direction * width * t}px)`;
    stage.style.transform = t < 1 ? `translateX(${direction * width * (1 - t)}px)` : "";
  }, finish);
}

/** The top half of the next page above the bottom half of the current one. */
function halfView(current, nextPage) {
  const view = document.createElement("div");
  view.className = "half-view";
  const top = document.createElement("div");
  top.className = "half-clip half-top";
  top.style.width = `${nextPage.viewW}px`;
  top.style.height = `${Math.floor(nextPage.viewH / 2)}px`;
  top.append(nextPage.el);
  const bottom = document.createElement("div");
  bottom.className = "half-clip half-bottom";
  bottom.style.width = `${current.viewW}px`;
  bottom.style.height = `${Math.ceil(current.viewH / 2)}px`;
  current.el.style.marginTop = `${-Math.floor(current.viewH / 2)}px`;
  bottom.append(current.el);
  view.append(top, bottom);
  return view;
}

function applyLayers(layers) {
  if (typeof layers.current === "string") state.layer = layers.current;
  if (Array.isArray(layers.hidden)) state.hiddenLayers = new Set(layers.hidden);
}

// ---------------------------------------------------------------------------
// Navigation

function alignToSpread(page) {
  const p = Math.max(0, Math.min(page, state.numPages - 1));
  return twoUpActive() ? p - (p % 2) : p;
}

/** Whether the stage can scroll further in a direction (1 = down, -1 = up). */
function canScroll(direction) {
  const max = stage.scrollHeight - stage.clientHeight;
  return direction > 0 ? stage.scrollTop < max - 4 : stage.scrollTop > 4;
}

function scrollByScreen(direction) {
  const from = stage.scrollTop;
  const to = Math.max(0, Math.min(stage.scrollHeight - stage.clientHeight, from + direction * stage.clientHeight * 0.85));
  if (!state.anim.enabled) {
    stage.scrollTop = to;
    return;
  }
  runAnimation((t) => {
    stage.scrollTop = from + (to - from) * t;
  });
}

/** Next page: in the scrolling layouts, first scroll down to the rest of the page. */
function next() {
  if (state.mode === "scroll") return canScroll(1) ? scrollByScreen(1) : post("end");
  if ((state.fit === "width" || state.zoom > 1) && canScroll(1)) return scrollByScreen(1);
  if (halfActive()) return halfStep(1);
  turnPage(1);
}

function prev() {
  if (state.mode === "scroll") return canScroll(-1) ? scrollByScreen(-1) : post("start");
  if ((state.fit === "width" || state.zoom > 1) && canScroll(-1)) return scrollByScreen(-1);
  if (halfActive()) return halfStep(-1);
  turnPage(-1, "bottom");
}

/**
 * Half-page turns. Forward from a full page shows the top half of the next page above the
 * bottom half of this one (so the top of the next page can be read while the end of this one
 * is still played); forward again shows the next page whole. Back reverses the steps.
 */
function halfStep(direction) {
  const transition = { kind: "fade", direction };
  if (direction > 0) {
    if (!state.half) {
      if (state.page + 1 >= state.numPages) return post("end");
      state.half = true;
    } else {
      state.half = false;
      state.page += 1;
    }
  } else if (state.half) {
    state.half = false;
  } else {
    if (state.page === 0) return post("start");
    state.page -= 1;
    state.half = true;
  }
  show(transition);
}

/** Turns straight to the next or previous page (or spread), e.g. on a swipe. */
function turnPage(direction, land = "top") {
  if (state.mode === "scroll") return direction > 0 ? next() : prev();
  if (state.half) {
    // Between two pages: a full turn lands on the next page, or back on this one.
    state.half = false;
    if (direction > 0) state.page = Math.min(state.numPages - 1, state.page + 1);
    landAt = land;
    return show({ kind: "slide", direction });
  }
  if (direction > 0) {
    const target = state.page + step();
    if (target >= state.numPages) return post("end");
    state.page = target;
  } else {
    if (state.page === 0) return post("start");
    state.page = alignToSpread(state.page - step());
  }
  landAt = land;
  show({ kind: "slide", direction });
}

function goTo(page) {
  state.page = alignToSpread(page);
  landAt = "top";
  if (state.mode === "scroll") scrollToPage(state.page);
  else show();
}

// ---------------------------------------------------------------------------
// Continuous scroll: placeholders for every page, rendered as they come into view.

const scrollView = { slots: [], visible: new Set(), observer: null, width: 0 };

async function pageSizes() {
  if (state.sizes) return state.sizes;
  const doc = state.doc;
  const sizes = [];
  for (let i = 0; i < state.numPages; i++) {
    const { page, rotation } = await layoutPage(doc, i);
    const viewport = page.getViewport({ scale: 1, rotation });
    sizes.push({ w: viewport.width, h: viewport.height });
  }
  if (doc === state.doc) state.sizes = sizes;
  return sizes;
}

function stopScrollView() {
  scrollView.observer?.disconnect();
  scrollView.observer = null;
  scrollView.slots = [];
  scrollView.visible.clear();
}

async function buildScroll() {
  const token = ++showToken;
  const target = state.page;
  const sizes = await pageSizes();
  if (token !== showToken || state.mode !== "scroll") return;
  showStatus(null);
  stopScrollView();

  const w = Math.floor(window.innerWidth * state.zoom);
  scrollView.width = w;
  scrollView.slots = sizes.map((size, index) => {
    const slot = document.createElement("div");
    slot.className = "slot";
    slot.dataset.index = String(index);
    slot.style.width = `${Math.floor(w)}px`;
    slot.style.height = `${Math.floor(size.h * (w / size.w))}px`;
    return slot;
  });
  stage.replaceChildren(...scrollView.slots);

  scrollView.observer = new IntersectionObserver(onSlotsVisible, { root: stage, rootMargin: "60% 0px" });
  for (const slot of scrollView.slots) scrollView.observer.observe(slot);
  scrollToPage(target);
  applyZoomFocus();
  updateScrollPage(true);
}

function onSlotsVisible(changes) {
  for (const change of changes) {
    const index = Number(change.target.dataset.index);
    if (change.isIntersecting) scrollView.visible.add(index);
    else scrollView.visible.delete(index);
  }
  const keep = new Set();
  for (const index of scrollView.visible) {
    const entry = getEntry(index, scrollView.width, Infinity);
    keep.add(entry.key);
    const slot = scrollView.slots[index];
    entry.ready.then(
      () => {
        if (scrollView.slots[index] !== slot || cache.get(entry.key) !== entry) return;
        if (entry.el.parentNode !== slot) slot.replaceChildren(entry.el);
        drawInk(entry);
      },
      () => {}
    );
  }
  trimCache(keep);
}

function scrollToPage(index) {
  const slot = scrollView.slots[index];
  if (slot) stage.scrollTop = slot.offsetTop;
}

/** The current page in scroll mode is the one covering the upper part of the screen. */
function updateScrollPage(force = false) {
  const y = stage.scrollTop + stage.clientHeight * 0.3;
  let page = 0;
  for (const slot of scrollView.slots) {
    if (slot.offsetTop > y) break;
    page = Number(slot.dataset.index);
  }
  if (page === state.page && !force) return;
  state.page = page;
  flashIndicator();
  post("page", { page });
}

let lastScrollAt = 0;
let scrollFrame = 0;
stage.addEventListener(
  "scroll",
  () => {
    lastScrollAt = Date.now();
    if (state.mode !== "scroll" || scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (state.mode === "scroll") updateScrollPage();
    });
  },
  { passive: true }
);

// ---------------------------------------------------------------------------
// Zoom: pinch, or the zoom buttons. Pages are drawn again at the new size so the music stays
// sharp; while a pinch is in progress the stage is scaled with CSS as a quick preview.

const MAX_ZOOM = 4;
const ZOOM_STEPS = [1, 1.5, 2, 3, 4];
/** Content point to keep under the same screen point after zooming: { fx, fy, cx, cy }. */
let zoomFocus = null;
let pinching = false;

function setZoom(zoom, cx = window.innerWidth / 2, cy = window.innerHeight / 2) {
  const next = Math.round(Math.min(MAX_ZOOM, Math.max(1, zoom)) * 100) / 100;
  if (next === state.zoom) {
    stage.style.transform = "";
    return;
  }
  // Where the focus point is, as a share of the content, so it can be kept in place.
  const rect = stage.getBoundingClientRect();
  zoomFocus = {
    fx: (stage.scrollLeft + (cx - rect.left) / (rect.width / stage.clientWidth || 1)) / Math.max(1, stage.scrollWidth),
    fy: (stage.scrollTop + (cy - rect.top) / (rect.height / stage.clientHeight || 1)) / Math.max(1, stage.scrollHeight),
    cx,
    cy,
  };
  state.zoom = next;
  updateClasses();
  post("zoom", { zoom: next, canZoomIn: next < MAX_ZOOM, canZoomOut: next > 1 });
  if (state.doc) show();
  else stage.style.transform = "";
}

/** After a zoomed render: drop the pinch preview and scroll so the focus point stays put. */
function applyZoomFocus() {
  stage.style.transform = "";
  stage.style.transformOrigin = "";
  if (!zoomFocus) return false;
  const { fx, fy, cx, cy } = zoomFocus;
  zoomFocus = null;
  stage.scrollLeft = fx * stage.scrollWidth - cx;
  stage.scrollTop = fy * stage.scrollHeight - cy;
  return true;
}

// Pinch, through WebKit's gesture events (iPhone and iPad).
let pinchStart = { zoom: 1, x: 0, y: 0 };
document.addEventListener("gesturestart", (event) => {
  event.preventDefault();
  if (!state.doc || state.locked) return;
  pinching = true;
  abandonForPinch();
  pinchStart = { zoom: state.zoom, x: event.clientX, y: event.clientY, t: Date.now(), still: true };
  stage.style.transformOrigin = `${event.clientX}px ${event.clientY}px`;
});
document.addEventListener("gesturechange", (event) => {
  event.preventDefault();
  if (!pinching) return;
  if (Math.abs(event.scale - 1) > 0.08 || Math.hypot(event.clientX - pinchStart.x, event.clientY - pinchStart.y) > 15)
    pinchStart.still = false;
  const target = Math.min(MAX_ZOOM, Math.max(1, pinchStart.zoom * event.scale));
  stage.style.transform = `scale(${target / state.zoom})`;
});
document.addEventListener("gestureend", (event) => {
  event.preventDefault();
  if (!pinching) return;
  pinching = false;
  if (isTwoFingerTap(pinchStart, event.scale)) {
    stage.style.transform = "";
    stage.style.transformOrigin = "";
    return twoFingerTap();
  }
  setZoom(pinchStart.zoom * event.scale, pinchStart.x, pinchStart.y);
});

/** Two fingers that touched and lifted quickly without pinching or moving. */
const isTwoFingerTap = (start, scale) =>
  start.still && Math.abs(scale - 1) < 0.08 && Date.now() - start.t < 350;

function twoFingerTap() {
  if (!state.annotating) runShortcut("twoFingerTap");
}

// Pinch elsewhere (web browsers without gesture events): two pointers moving apart or together.
const pinchPointers = new Map();
let pointerPinch = null;
function trackPinch(event, phase) {
  if (event.pointerType !== "touch" || "ongesturestart" in window || state.locked) return;
  if (phase === "end") {
    pinchPointers.delete(event.pointerId);
    if (pointerPinch && pinchPointers.size < 2) {
      const scale = pointerPinch.scale;
      const { x, y, zoom } = pointerPinch;
      const tap = isTwoFingerTap(pointerPinch, scale);
      pointerPinch = null;
      pinching = false;
      if (tap) {
        stage.style.transform = "";
        return twoFingerTap();
      }
      setZoom(zoom * scale, x, y);
    }
    return;
  }
  pinchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pinchPointers.size !== 2) return;
  const [a, b] = [...pinchPointers.values()];
  const distance = Math.hypot(a.x - b.x, a.y - b.y);
  if (phase === "down" || !pointerPinch) {
    pointerPinch = {
      start: distance,
      scale: 1,
      zoom: state.zoom,
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      t: Date.now(),
      still: true,
    };
    pinching = true;
    abandonForPinch();
    stage.style.transformOrigin = `${pointerPinch.x}px ${pointerPinch.y}px`;
    return;
  }
  pointerPinch.scale = distance / pointerPinch.start;
  if (Math.abs(pointerPinch.scale - 1) > 0.08) pointerPinch.still = false;
  const target = Math.min(MAX_ZOOM, Math.max(1, pointerPinch.zoom * pointerPinch.scale));
  stage.style.transform = `scale(${target / state.zoom})`;
}

// ---------------------------------------------------------------------------
// Ink: strokes and signs (flat, natural, sharp), stored per page in coordinates normalized to the page.

const SIGN_GLYPHS = { flat: "\u266D", natural: "\u266E", sharp: "\u266F" };
const SIGN_FONT = '"Apple Symbols", "Noto Music", "Segoe UI Symbol", serif';

function drawInk(entry) {
  const { ink, cssW, dpr, index } = entry;
  if (!ink) return;
  const ctx = ink.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ink.width, ink.height);
  for (const item of state.annotations[index] ?? []) if (shownItem(item)) drawMarking(ctx, item, ink, cssW * dpr);
}

function drawMarking(ctx, item, ink, pageWidthPx) {
  if (item.t === "sign") drawSign(ctx, item, ink, pageWidthPx);
  else if (item.t === "text") drawText(ctx, item, ink, pageWidthPx);
  else if (item.t === "link") drawLink(ctx, item, ink, pageWidthPx);
  else drawStroke(ctx, item, ink, pageWidthPx);
}

const TEXT_FONT = '-apple-system, "Helvetica Neue", Arial, sans-serif';
const DYNAMIC_FONT = '"Times New Roman", Times, Georgia, serif';
const DYNAMICS = new Set(["ppp", "pp", "p", "mp", "mf", "f", "ff", "fff", "sfz", "fp"]);
/** Crescendo and diminuendo hairpins: their length (w) can be dragged out. */
const HAIRPINS = new Set(["cresc", "dim"]);
const isHairpin = (item) => item.t === "sign" && HAIRPINS.has(item.k);
/** Shortest hairpin, in thousandths of the page width. */
const MIN_HAIRPIN = 15;

/** Half a hairpin's length, in page widths. */
function hairpinHalf(item) {
  return (item.w ?? item.h * 3) / 2000;
}

/** The opening at a hairpin's wide end (g), in page widths: set by the user, or 0.6 × its size. */
function hairpinOpening(item) {
  return (item.g ?? item.h * 0.6) / 1000;
}
const MIN_OPENING = 4;
const MAX_OPENING = 120;

/**
 * Before changing a marking that's already on the page: remembers the page for undo and
 * swaps in a copy, so the remembered version keeps the old values.
 */
function editableItem(page, item) {
  const items = state.annotations[page] ?? [];
  const at = items.indexOf(item);
  if (at < 0) return item;
  pushHistory(page);
  const copy = { ...item };
  items[at] = copy;
  if (state.lastHairpin?.item === item) state.lastHairpin.item = copy;
  return copy;
}

/** Sets a hairpin to run between two x positions (page fractions), keeping its height on the page. */
function spanHairpin(item, xa, xb) {
  const left = Math.max(0, Math.min(xa, xb));
  const right = Math.min(1, Math.max(xa, xb));
  item.w = Math.max(MIN_HAIRPIN, Math.round((right - left) * 1000));
  item.x = round4((left + right) / 2);
}

/** Dynamics, fingerings, bowings and articulations, drawn centered on (x, y). */
function drawStamp(ctx, stamp, ink, pageWidthPx) {
  const size = Math.max(4, (stamp.h / 1000) * pageWidthPx);
  const x = stamp.x * ink.width;
  const y = stamp.y * ink.height;
  const u = size / 2;
  const k = stamp.k;
  ctx.save();
  ctx.globalAlpha = stamp.o ?? 1;
  ctx.fillStyle = stamp.c;
  ctx.strokeStyle = stamp.c;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.075 * (1 + (stamp.b ?? 0) * 0.15);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.beginPath();
  if (DYNAMICS.has(k)) {
    ctx.font = `italic bold ${Math.round(size)}px ${DYNAMIC_FONT}`;
    ctx.fillText(k, x, y);
  } else if (/^f\d$/.test(k)) {
    ctx.font = `bold ${Math.round(size * 0.8)}px ${TEXT_FONT}`;
    ctx.fillText(k.slice(1), x, y);
  } else {
    // Half the hairpin's length: set by dragging, or 1.5 × its size.
    const half = hairpinHalf(stamp) * pageWidthPx;
    // Half the opening at the wide end.
    const open = (hairpinOpening(stamp) / 2) * pageWidthPx;
    switch (k) {
      case "cresc":
        ctx.moveTo(x + half, y - open);
        ctx.lineTo(x - half, y);
        ctx.lineTo(x + half, y + open);
        ctx.stroke();
        break;
      case "dim":
        ctx.moveTo(x - half, y - open);
        ctx.lineTo(x + half, y);
        ctx.lineTo(x - half, y + open);
        ctx.stroke();
        break;
      case "downBow":
        ctx.moveTo(x - 0.8 * u, y + 0.7 * u);
        ctx.lineTo(x - 0.8 * u, y - 0.5 * u);
        ctx.moveTo(x + 0.8 * u, y - 0.5 * u);
        ctx.lineTo(x + 0.8 * u, y + 0.7 * u);
        ctx.stroke();
        ctx.fillRect(x - 0.8 * u - ctx.lineWidth / 2, y - 0.75 * u, 1.6 * u + ctx.lineWidth, 0.32 * u);
        break;
      case "upBow":
        ctx.moveTo(x - 0.6 * u, y - 0.8 * u);
        ctx.lineTo(x, y + 0.8 * u);
        ctx.lineTo(x + 0.6 * u, y - 0.8 * u);
        ctx.stroke();
        break;
      case "accent":
        ctx.moveTo(x - 0.8 * u, y - 0.45 * u);
        ctx.lineTo(x + 0.8 * u, y);
        ctx.lineTo(x - 0.8 * u, y + 0.45 * u);
        ctx.stroke();
        break;
      case "staccato":
        ctx.arc(x, y, 0.2 * u, 0, Math.PI * 2);
        ctx.fill();
        break;
      case "tenuto":
        ctx.lineWidth *= 1.4;
        ctx.moveTo(x - 0.8 * u, y);
        ctx.lineTo(x + 0.8 * u, y);
        ctx.stroke();
        break;
      case "marcato":
        ctx.lineWidth *= 1.4;
        ctx.moveTo(x - 0.55 * u, y + 0.6 * u);
        ctx.lineTo(x, y - 0.7 * u);
        ctx.lineTo(x + 0.55 * u, y + 0.6 * u);
        ctx.stroke();
        break;
      case "fermata":
        ctx.arc(x, y + 0.5 * u, 0.95 * u, Math.PI, 0);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y + 0.3 * u, 0.17 * u, 0, Math.PI * 2);
        ctx.fill();
        break;
      case "breath":
        ctx.font = `bold ${Math.round(size * 1.3)}px ${DYNAMIC_FONT}`;
        ctx.fillText("\u2019", x, y + 0.3 * u);
        break;
      case "caesura":
        ctx.lineWidth *= 1.2;
        ctx.moveTo(x - 0.55 * u, y + 0.7 * u);
        ctx.lineTo(x - 0.05 * u, y - 0.7 * u);
        ctx.moveTo(x + 0.15 * u, y + 0.7 * u);
        ctx.lineTo(x + 0.65 * u, y - 0.7 * u);
        ctx.stroke();
        break;
    }
  }
  ctx.restore();
}

/** Typed text, starting at (x, y): its first line is centered on y. */
function drawText(ctx, item, ink, pageWidthPx) {
  const size = Math.max(4, (item.h / 1000) * pageWidthPx);
  ctx.save();
  ctx.fillStyle = item.c;
  ctx.font = `${Math.round(size)}px ${TEXT_FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let y = item.y * ink.height;
  for (const line of String(item.s).split("\n")) {
    ctx.fillText(line, item.x * ink.width, y);
    y += size * 1.2;
  }
  ctx.restore();
}

const linkLabel = (item) => `\u2192 p. ${item.to + 1}`;

/** A jump link: a blue tag with the page it goes to. */
function drawLink(ctx, item, ink, pageWidthPx) {
  const size = Math.max(10, (item.h / 1000) * pageWidthPx);
  const x = item.x * ink.width;
  const y = item.y * ink.height;
  ctx.save();
  ctx.font = `bold ${Math.round(size * 0.58)}px ${TEXT_FONT}`;
  const label = linkLabel(item);
  const w = ctx.measureText(label).width + size * 0.8;
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = "#0a84ff";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w / 2, y - size / 2, w, size, size / 2);
  else ctx.rect(x - w / 2, y - size / 2, w, size);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, y);
  ctx.restore();
}

const measureCtx = document.createElement("canvas").getContext("2d");

/** Width and height of a text marking, in page widths. */
function textSize(item) {
  const size = item.h / 1000;
  measureCtx.font = `100px ${TEXT_FONT}`;
  const lines = String(item.s).split("\n");
  const widest = Math.max(...lines.map((line) => measureCtx.measureText(line).width));
  return { w: (widest / 100) * size, h: size * 1.2 * lines.length, size };
}

function drawStroke(ctx, stroke, ink, pageWidthPx, fromPoint = 0) {
  const p = stroke.p;
  if (p.length < 2) return;
  const shape = stroke.s ?? "round";
  ctx.save();
  ctx.globalAlpha = stroke.o ?? 1;
  ctx.strokeStyle = stroke.c;
  ctx.lineWidth = Math.max(1, (stroke.w / 1000) * pageWidthPx);
  ctx.lineCap = shape === "flat" ? "square" : "round";
  ctx.lineJoin = shape === "flat" ? "bevel" : "round";
  ctx.beginPath();
  if (shape === "line") {
    // A straight line from the first point to the last.
    ctx.moveTo(p[0] * ink.width, p[1] * ink.height);
    const last = p.length - 2;
    ctx.lineTo(p[last] * ink.width + (last === 0 ? 0.01 : 0), p[last + 1] * ink.height);
  } else {
    const start = Math.max(0, fromPoint - 2);
    ctx.moveTo(p[start] * ink.width, p[start + 1] * ink.height);
    if (p.length === 2) ctx.lineTo(p[0] * ink.width + 0.01, p[1] * ink.height);
    for (let i = start + 2; i < p.length; i += 2) ctx.lineTo(p[i] * ink.width, p[i + 1] * ink.height);
  }
  ctx.stroke();
  ctx.restore();
}

function drawSign(ctx, sign, ink, pageWidthPx) {
  const size = Math.max(4, (sign.h / 1000) * pageWidthPx);
  ctx.save();
  ctx.globalAlpha = sign.o ?? 1;
  ctx.fillStyle = sign.c;
  ctx.font = `${Math.round(size)}px ${SIGN_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const glyph = SIGN_GLYPHS[sign.k];
  if (!glyph) {
    ctx.restore();
    return drawStamp(ctx, sign, ink, pageWidthPx);
  }
  const x = sign.x * ink.width;
  const y = sign.y * ink.height;
  ctx.fillText(glyph, x, y);
  if (sign.b) {
    // Thickness: trace the outline of the sign too, which makes its lines bolder.
    ctx.strokeStyle = sign.c;
    ctx.lineJoin = "round";
    ctx.lineWidth = size * 0.012 * sign.b;
    ctx.strokeText(glyph, x, y);
  }
  ctx.restore();
}

/** Strokes drawn see-through are redrawn whole on each move, so overlapping segments don't darken. */
const isTranslucent = (stroke) => (stroke.o ?? 1) < 1 || /rgba|hsla|#[0-9a-f]{8}\b/i.test(stroke.c);

function entryForElement(el) {
  const pageEl = el?.closest?.(".page");
  if (!pageEl) return null;
  for (const entry of cache.values()) if (entry.el === pageEl) return entry;
  return null;
}

function normalizedPoint(entry, event) {
  const rect = entry.ink.getBoundingClientRect();
  return [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
}

const round4 = (n) => Math.round(n * 10000) / 10000;

/** Remembers a page's markings before a change, for undo. Any new change clears redo. */
function pushHistory(index) {
  state.history.push({ page: index, items: [...(state.annotations[index] ?? [])] });
  if (state.history.length > 100) state.history.shift();
  state.redo = [];
}

function restorePage(index, items) {
  state.annotations[index] = items;
  for (const entry of cache.values()) if (entry.index === index) drawInk(entry);
}

function annotationsChanged() {
  post("annotations", {
    annotations: state.annotations,
    canUndo: state.history.length > 0,
    canRedo: state.redo.length > 0,
  });
}

/** Distance (in page widths) from a point to a marking's edge; negative when inside it. */
function distanceTo(item, x, y, aspect) {
  if (item.t === "text") {
    const { w, h, size } = textSize(item);
    const top = item.y * aspect - size * 0.6;
    const dx = Math.max(item.x - x, 0, x - (item.x + w));
    const dy = Math.max(top - y * aspect, 0, y * aspect - (top + h));
    return Math.sqrt(dx * dx + dy * dy) - (dx === 0 && dy === 0 ? 0.001 : 0);
  }
  if (isHairpin(item)) {
    const half = hairpinHalf(item);
    const dx = Math.max(item.x - half - x, 0, x - (item.x + half));
    const dy = Math.max(0, Math.abs(item.y - y) * aspect - hairpinOpening(item) / 2);
    return Math.sqrt(dx * dx + dy * dy);
  }
  if (item.t === "sign" || item.t === "link") {
    const dx = item.x - x;
    const dy = (item.y - y) * aspect;
    const reach = item.t === "link" ? 1.3 : 0.35;
    return Math.sqrt(dx * dx + dy * dy) - (item.h / 1000) * reach;
  }
  const p = item.p;
  const points = item.s === "line" && p.length > 4 ? [p[0], p[1], p[p.length - 2], p[p.length - 1]] : p;
  let best = Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const ax = points[i];
    const ay = points[i + 1] * aspect;
    const bx = i + 2 < points.length ? points[i + 2] : ax;
    const by = i + 2 < points.length ? points[i + 3] * aspect : ay;
    // Distance to the segment a-b, so long straight lines are caught anywhere along them.
    const vx = bx - ax;
    const vy = by - ay;
    const lengthSq = vx * vx + vy * vy;
    const t = lengthSq ? Math.max(0, Math.min(1, ((x - ax) * vx + (y * aspect - ay) * vy) / lengthSq)) : 0;
    const dx = ax + t * vx - x;
    const dy = ay + t * vy - y * aspect;
    best = Math.min(best, Math.sqrt(dx * dx + dy * dy));
  }
  return best - item.w / 2000;
}

function eraseAt(entry, x, y) {
  const items = state.annotations[entry.index];
  if (!items?.length) return false;
  const aspect = entry.cssH / entry.cssW;
  const reach = (state.tool.size ?? 12) / 1000;
  const kept = items.filter((item) => !editable(item) || distanceTo(item, x, y, aspect) > reach);
  if (kept.length === items.length) return false;
  if (!entry.erased) {
    pushHistory(entry.index);
    entry.erased = true;
  }
  state.annotations[entry.index] = kept;
  drawInk(entry);
  return true;
}

/** A circle that shows the eraser's size while erasing. */
const eraserRing = document.createElement("div");
eraserRing.id = "eraser-ring";
document.body.append(eraserRing);

function showEraserRing(entry, event) {
  const diameter = 2 * ((state.tool.size ?? 12) / 1000) * entry.ink.getBoundingClientRect().width;
  eraserRing.style.width = eraserRing.style.height = `${diameter}px`;
  eraserRing.style.transform = `translate(${event.clientX - diameter / 2}px, ${event.clientY - diameter / 2}px)`;
  eraserRing.style.display = "block";
}

// ---------------------------------------------------------------------------
// Pointer input: taps and swipes turn pages, or draw/erase/place signs while marking up.
//
// Palm rejection: once an Apple Pencil has been seen, fingers never draw (one finger scrolls),
// touches that land while the Pencil is down are ignored, and a Pencil touching the page
// cancels whatever a palm or finger had started.

let gesture = null;
let penSeen = false;
let penDown = false;
/** Fingers currently on the screen while marking up: pointerId -> last { x, y }. */
const touches = new Map();
/**
 * Contact size (CSS px) above which a touch is treated as a resting palm, where the browser
 * reports it. Well above a fingertip (about 40-60 px on iPad), and only used by Pencil users.
 */
const PALM_SIZE = 90;
const isPalm = (event) =>
  penSeen && event.pointerType === "touch" && (event.width > PALM_SIZE || event.height > PALM_SIZE);

/** Removes a stroke or sign that turned out to be the start of a scroll, or was made by a palm. */
function cancelMarking(g) {
  const items = state.annotations[g.entry.index];
  const item = g.stroke ?? g.sign;
  const i = items ? items.lastIndexOf(item) : -1;
  if (i >= 0) items.splice(i, 1);
  state.history.pop();
  drawInk(g.entry);
}

/** Ends a markup gesture that a pan, palm or Pencil takes over from. */
function abandonGesture() {
  if (gesture?.kind === "draw" || gesture?.kind === "sign") cancelMarking(gesture);
  else if (gesture?.kind === "erase" && gesture.changed) annotationsChanged();
  eraserRing.style.display = "none";
}

/** A pinch started: forget any tap, swipe or stroke the first finger began. */
function abandonForPinch() {
  if (gesture && gesture.kind !== "nav" && gesture.kind !== "pan") abandonGesture();
  gesture = null;
}

/** Fingers down while reading, to tell a one-finger tap or swipe from a pinch. */
const readingTouches = new Set();

stage.addEventListener("pointerdown", (event) => {
  trackPinch(event, "down");
  if (pinching) return;
  const pen = event.pointerType === "pen";
  if (pen) {
    penDown = true;
    if (!penSeen) {
      penSeen = true;
      post("pencilDetected");
    }
  } else if (penDown || isPalm(event)) {
    return; // a hand resting on the screen while writing
  }

  if (!state.annotating) {
    if (pen && state.pencilStartsMarkup && !state.locked) {
      // Wait to see whether the Pencil taps (turn the page, like a finger) or writes (start markup).
      const entry = entryForElement(event.target);
      gesture = {
        kind: "penPending",
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        t: Date.now(),
        stoppedScroll: Date.now() - lastScrollAt < 120,
        entry,
        start: entry ? normalizedPoint(entry, event) : null,
      };
      try {
        stage.setPointerCapture(event.pointerId);
      } catch {
        // Not essential.
      }
      return;
    }
    if (event.pointerType === "touch") readingTouches.add(event.pointerId);
    if (readingTouches.size > 1) {
      gesture = null; // a second finger: a pinch or scroll, not a tap
      return;
    }
    gesture = {
      kind: "nav",
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      t: Date.now(),
      // A tap that stops a scroll in motion shouldn't also turn the page.
      stoppedScroll: Date.now() - lastScrollAt < 120,
    };
    return;
  }

  // While marking up, touch scrolling is off so strokes don't move the page. Instead, two
  // fingers scroll; once an Apple Pencil has been used, one finger does.
  if (event.pointerType === "touch") {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (penSeen || touches.size >= 2) {
      if (gesture?.kind === "pan") {
        gesture.multi = true;
        return;
      }
      abandonGesture();
      // Remembered so a quick one-finger tap can close markup (when the Pencil opens it).
      gesture = { kind: "pan", x: event.clientX, y: event.clientY, t: Date.now(), multi: touches.size >= 2, moved: false };
      return;
    }
  } else if (pen && gesture && gesture.kind !== "pan") {
    abandonGesture(); // a finger started something just before the Pencil landed
  }

  const entry = entryForElement(event.target);
  if (!entry) return;
  try {
    stage.setPointerCapture(event.pointerId);
  } catch {
    // Capture is a nicety (keeps strokes going past the page edge); drawing works without it.
  }
  const [x, y] = normalizedPoint(entry, event);
  startMarking(event, entry, x, y);
});

/** Starts a stroke, sign or erase with the current tool at a point on a page. */
function startMarking(event, entry, x, y) {
  const tool = state.tool;
  state.openingEdit = null; // the next Opening slide is its own undo step

  if (tool.mode === "erase") {
    entry.erased = false;
    showEraserRing(entry, event);
    gesture = { kind: "erase", id: event.pointerId, entry, changed: eraseAt(entry, x, y) };
    return;
  }

  if (tool.mode === "text" || tool.mode === "link") {
    // Placed on lift (a tap), so the app can ask for the words or the page.
    gesture = { kind: "place", id: event.pointerId, entry, x, y, sx: event.clientX, sy: event.clientY };
    return;
  }

  if (tool.mode === "sign" && !SIGN_GLYPHS[tool.sign]) {
    // Stamps: an end of a hairpin resizes it, its middle moves it.
    const grab = grabHairpin(entry, x, y);
    if (grab) {
      gesture = { kind: "hairpin", id: event.pointerId, entry, ...grab, startX: x, startY: y, changed: false };
      state.lastHairpin = { page: entry.index, item: grab.item };
      state.openingEdit = null;
      post("hairpinSelected", { opening: Math.round(hairpinOpening(grab.item) * 1000) });
      return;
    }
  }

  if (tool.mode === "sign" && HAIRPINS.has(tool.sign)) {
    // A new hairpin stretches from where the finger lands to where it lifts.
    const sign = tagLayer({ t: "sign", k: tool.sign, x: round4(x), y: round4(y), h: tool.size, c: tool.color });
    if (tool.opening) sign.g = tool.opening;
    pushHistory(entry.index);
    (state.annotations[entry.index] ??= []).push(sign);
    state.lastHairpin = { page: entry.index, item: sign };
    state.openingEdit = null;
    gesture = { kind: "hairpin", id: event.pointerId, entry, item: sign, part: "draw", anchor: x, changed: true };
    drawInk(entry);
    return;
  }

  if (tool.mode === "sign") {
    const sign = tagLayer({ t: "sign", k: tool.sign, x: round4(x), y: round4(y), h: tool.size, c: tool.color });
    if (tool.thickness) sign.b = tool.thickness;
    pushHistory(entry.index);
    (state.annotations[entry.index] ??= []).push(sign);
    gesture = { kind: "sign", id: event.pointerId, entry, sign };
    drawInk(entry);
    return;
  }

  const stroke = tagLayer({ c: tool.color, w: tool.width, p: [round4(x), round4(y)] });
  if ((tool.opacity ?? 1) < 1) stroke.o = tool.opacity;
  if (tool.shape && tool.shape !== "round") stroke.s = tool.shape;
  pushHistory(entry.index);
  (state.annotations[entry.index] ??= []).push(stroke);
  gesture = { kind: "draw", id: event.pointerId, entry, stroke, translucent: isTranslucent(stroke) };
  drawStroke(entry.ink.getContext("2d"), stroke, entry.ink, entry.cssW * entry.dpr);
}

/** Pencil moved more than this (CSS px) while reading: it's writing, not tapping. */
const PEN_WRITE_DISTANCE = 6;

stage.addEventListener("pointermove", (event) => {
  trackPinch(event, "move");
  if (pinching) return;
  if (gesture?.kind === "penPending" && gesture.id === event.pointerId) {
    const g = gesture;
    if (Math.hypot(event.clientX - g.x, event.clientY - g.y) < PEN_WRITE_DISTANCE) return;
    // The Pencil is writing: start marking up, beginning where it first touched.
    state.annotating = true;
    touches.clear();
    updateClasses();
    post("pencilMarkup");
    gesture = null;
    if (!g.entry || !g.start) return;
    startMarking(event, g.entry, g.start[0], g.start[1]);
    // fall through: this move continues the new stroke
  }
  if (gesture?.kind === "pan") {
    const last = touches.get(event.pointerId);
    if (last === undefined) return;
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 10) gesture.moved = true;
    // Each finger moves the page by its share, so two fingers together scroll at finger speed.
    stage.scrollTop -= (event.clientY - last.y) / touches.size;
    stage.scrollLeft -= (event.clientX - last.x) / touches.size;
    return;
  }
  if (touches.has(event.pointerId)) touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (!gesture || gesture.id !== event.pointerId) return;
  if (gesture.kind === "draw") {
    const { entry, stroke } = gesture;
    if (stroke.s === "line") {
      const [x, y] = normalizedPoint(entry, event);
      stroke.p = [stroke.p[0], stroke.p[1], round4(x), round4(y)];
      drawInk(entry);
      return;
    }
    const events = event.getCoalescedEvents?.() ?? [event];
    const from = stroke.p.length;
    for (const e of events) {
      const [x, y] = normalizedPoint(entry, e);
      stroke.p.push(round4(x), round4(y));
    }
    if (gesture.translucent) drawInk(entry);
    else drawStroke(entry.ink.getContext("2d"), stroke, entry.ink, entry.cssW * entry.dpr, from);
  } else if (gesture.kind === "sign") {
    // Drag to fine-tune where the sign goes.
    const [x, y] = normalizedPoint(gesture.entry, event);
    gesture.sign.x = round4(Math.min(1, Math.max(0, x)));
    gesture.sign.y = round4(Math.min(1, Math.max(0, y)));
    drawInk(gesture.entry);
  } else if (gesture.kind === "hairpin") {
    const g = gesture;
    const [x, y] = normalizedPoint(g.entry, event);
    const item = g.item;
    if (g.part === "draw") {
      // Short drags still give a hairpin of the usual length.
      if (Math.abs(x - g.anchor) * 1000 >= MIN_HAIRPIN) spanHairpin(item, g.anchor, x);
      else {
        delete item.w;
        item.x = round4(g.anchor);
      }
    } else {
      if (!g.changed) {
        if (Math.hypot(x - g.startX, y - g.startY) < 0.004) return;
        g.item = editableItem(g.entry.index, item);
        g.changed = true;
      }
      const target = g.item;
      if (g.part === "body") {
        target.x = round4(Math.min(1, Math.max(0, g.origin.x + x - g.startX)));
        target.y = round4(Math.min(1, Math.max(0, g.origin.y + y - g.startY)));
      } else {
        spanHairpin(target, g.fixed, Math.min(1, Math.max(0, x)));
        if (g.open) {
          // The wide end: moving away from or toward the middle line opens or closes it.
          const aspect = g.entry.cssH / g.entry.cssW;
          const grew = (Math.abs(y - target.y) - Math.abs(g.startY - target.y)) * aspect * 2;
          target.g = Math.round(Math.min(MAX_OPENING, Math.max(MIN_OPENING, g.startOpening + grew * 1000)));
        }
      }
    }
    drawInk(g.entry);
  } else if (gesture.kind === "erase") {
    const [x, y] = normalizedPoint(gesture.entry, event);
    showEraserRing(gesture.entry, event);
    if (eraseAt(gesture.entry, x, y)) gesture.changed = true;
  }
});

function endGesture(event, cancelled) {
  trackPinch(event, "end");
  readingTouches.delete(event.pointerId);
  if (event.pointerType === "pen") penDown = false;
  touches.delete(event.pointerId);
  if (gesture?.kind === "pan") {
    if (touches.size > 0) return;
    const g = gesture;
    gesture = null;
    // With "Apple Pencil Starts Markup" on, a finger tap closes markup; the next tap turns the page.
    if (
      !cancelled &&
      event.pointerType === "touch" &&
      state.pencilStartsMarkup &&
      penSeen &&
      !g.multi &&
      !g.moved &&
      Date.now() - g.t < 300
    ) {
      state.annotating = false;
      touches.clear();
      updateClasses();
      post("exitMarkup");
    }
    return;
  }
  if (!gesture || gesture.id !== event.pointerId) return;
  const g = gesture;
  gesture = null;

  if (g.kind === "place") {
    if (cancelled || Math.hypot(event.clientX - g.sx, event.clientY - g.sy) > 14) return;
    const type = state.tool.mode === "text" ? "text" : "link";
    const index = hitItem(g.entry, g.x, g.y, type);
    const page = g.entry.index;
    if (index >= 0) post(type === "text" ? "editText" : "editLink", { page, index, item: state.annotations[page][index] });
    else post(type === "text" ? "placeText" : "placeLink", { page, x: round4(g.x), y: round4(g.y) });
    return;
  }
  if (g.kind === "hairpin") {
    if (g.changed) {
      annotationsChanged();
      if (g.part !== "draw") post("hairpinSelected", { opening: Math.round(hairpinOpening(g.item) * 1000) });
    }
    return;
  }
  if (g.kind === "draw" || g.kind === "erase" || g.kind === "sign") {
    eraserRing.style.display = "none";
    if (g.kind !== "erase" || g.changed) annotationsChanged();
    return;
  }
  if (cancelled) return;
  if (g.kind === "penPending") g.kind = "nav"; // the Pencil tapped: turn the page like a finger

  const dx = event.clientX - g.x;
  const dy = event.clientY - g.y;
  const elapsed = Date.now() - g.t;
  // Vertical swipes only count at the top (down) or bottom (up) of the page, so in the
  // scrolling layouts they don't fight with scrolling.
  const vertical = Math.abs(dy) > Math.abs(dx) * 2 && elapsed < 800;
  if (vertical && dy > SWIPE_VERTICAL_DISTANCE && !canScroll(-1)) return runShortcut("swipeDown", true);
  if (vertical && dy < -SWIPE_VERTICAL_DISTANCE && !canScroll(1)) return runShortcut("swipeUp", true);
  const pannable = stage.scrollWidth > stage.clientWidth + 4;
  if (!pannable && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5 && elapsed < 800) {
    // With half-page turns on, the left and right swipes swap (right = forward by default),
    // unless that's turned off in Settings.
    const left = halfActive() && state.halfSwapSwipes ? dx > 0 : dx < 0;
    return runShortcut(left ? "swipeLeft" : "swipeRight", true);
  }
  if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && !g.stoppedScroll) {
    if (followLinkAt(event.clientX, event.clientY)) return;
    registerTap(event.clientX, event.clientY);
  }
}

/**
 * A hairpin under a point: near one of its ends (to resize it; the other end stays put) or on
 * its body (to move it). Null if there's none.
 */
function grabHairpin(entry, x, y) {
  const items = state.annotations[entry.index] ?? [];
  const aspect = entry.cssH / entry.cssW;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (!isHairpin(item) || !editable(item)) continue;
    const half = hairpinHalf(item);
    const reach = Math.max(0.022, (item.h / 1000) * 0.7);
    const dy = (item.y - y) * aspect;
    const left = item.x - half;
    const right = item.x + half;
    const startOpening = hairpinOpening(item) * 1000;
    // The wide end's corners are part of the end too, so it can be grabbed anywhere on it.
    const nearEnd = (endX) =>
      Math.abs(x - endX) < reach && Math.abs(dy) < reach + hairpinOpening(item) / 2;
    // Crescendos open on the right, diminuendos on the left.
    if (nearEnd(left)) return { item, part: "end", fixed: right, open: item.k === "dim", startOpening };
    if (nearEnd(right)) return { item, part: "end", fixed: left, open: item.k === "cresc", startOpening };
    if (distanceTo(item, x, y, aspect) < 0.012) return { item, part: "body", origin: { x: item.x, y: item.y } };
  }
  return null;
}

/** The topmost marking of a type near a point on a page, or -1. */
function hitItem(entry, x, y, type, usable = editable) {
  const items = state.annotations[entry.index] ?? [];
  const aspect = entry.cssH / entry.cssW;
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].t === type && usable(items[i]) && distanceTo(items[i], x, y, aspect) < 0.015) return i;
  }
  return -1;
}

/** "Back to page N" after following a jump link. */
const linkBack = document.createElement("button");
linkBack.id = "link-back";
document.body.append(linkBack);
let linkBackTimer = null;

function hideLinkBack() {
  clearTimeout(linkBackTimer);
  linkBack.style.display = "none";
}

function followLinkAt(clientX, clientY) {
  const entry = entryForElement(document.elementFromPoint(clientX, clientY));
  if (!entry) return false;
  const rect = entry.ink.getBoundingClientRect();
  const index = hitItem(entry, (clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height, "link", shownItem);
  if (index < 0) return false;
  const to = state.annotations[entry.index][index].to;
  if (to < 0 || to >= state.numPages) return false;
  const from = state.page;
  state.half = false;
  goTo(to);
  linkBack.textContent = `\u21A9 Back to page ${from + 1}`;
  linkBack.onclick = (event) => {
    event.stopPropagation();
    hideLinkBack();
    state.half = false;
    goTo(from);
  };
  linkBack.style.display = "block";
  clearTimeout(linkBackTimer);
  linkBackTimer = setTimeout(hideLinkBack, 20000);
  return true;
}

/** Redraws the markings of a page wherever it is showing. */
function redrawPage(index) {
  for (const entry of cache.values()) if (entry.index === index) drawInk(entry);
}

/** How far (CSS px) a straight up or down swipe must travel. */
const SWIPE_VERTICAL_DISTANCE = 90;

// ---------------------------------------------------------------------------
// Shortcuts: what each gesture does (Settings → Shortcuts).

const LOCAL_ACTIONS = {
  nextPage: () => next(),
  prevPage: () => prev(),
  firstPage: () => goTo(0),
  lastPage: () => goTo(state.numPages - 1),
  zoomIn: () => window.viewer.zoomIn(),
  zoomOut: () => window.viewer.zoomOut(),
  resetZoom: () => setZoom(1),
};

/** Runs the action set for a gesture. Swipes turn whole pages (never half pages). */
/** What still works with the performance lock on. */
const LOCKED_ACTIONS = new Set(["nextPage", "prevPage", "firstPage", "lastPage"]);

function runShortcut(gestureName, fromSwipe = false) {
  const action = state.shortcuts[gestureName] ?? "none";
  if (action === "none" || !state.doc) return;
  if (state.locked && !LOCKED_ACTIONS.has(action)) return;
  if (fromSwipe && (action === "nextPage" || action === "prevPage")) return turnPage(action === "nextPage" ? 1 : -1);
  const local = LOCAL_ACTIONS[action];
  if (local) return local();
  post("shortcut", { action });
}

/** Taps close together in time and place count as a double or triple tap. */
const TAP_GAP = 280;
let taps = null;

function maxTaps() {
  if (state.shortcuts.tripleTap !== "none") return 3;
  if (state.shortcuts.doubleTap !== "none") return 2;
  return 1; // no multi-tap shortcuts: taps act at once
}

function registerTap(x, y) {
  if (taps && Math.hypot(x - taps.x, y - taps.y) < 60) {
    clearTimeout(taps.timer);
    taps.count += 1;
  } else {
    if (taps) {
      clearTimeout(taps.timer);
      fireTaps(taps);
    }
    taps = { count: 1, x, y, timer: null };
  }
  if (taps.count >= maxTaps()) {
    const done = taps;
    taps = null;
    return fireTaps(done);
  }
  taps.timer = setTimeout(() => {
    const done = taps;
    taps = null;
    if (done) fireTaps(done);
  }, TAP_GAP);
}

function fireTaps({ count, x }) {
  if (count >= 3 && state.shortcuts.tripleTap !== "none") return runShortcut("tripleTap");
  if (count === 2 && state.shortcuts.doubleTap !== "none") return runShortcut("doubleTap");
  // No shortcut for this many taps: each tap counts on its own (e.g. quick page flipping).
  const fraction = x / window.innerWidth;
  const zone = fraction < 0.35 ? "tapLeft" : fraction > 0.65 ? "tapRight" : "tapMiddle";
  for (let i = 0; i < count; i++) runShortcut(zone);
}

stage.addEventListener("pointerup", (event) => endGesture(event, false));
// Lifts outside the stage (or missed ones) must not leave the Pencil or a finger "down",
// which would make every later tap be ignored.
for (const type of ["pointerup", "pointercancel"]) {
  window.addEventListener(
    type,
    (event) => {
      if (event.pointerType === "pen") penDown = false;
      readingTouches.delete(event.pointerId);
    },
    true
  );
}
document.addEventListener("visibilitychange", () => {
  penDown = false;
  readingTouches.clear();
});
stage.addEventListener("pointercancel", (event) => endGesture(event, true));

// Bluetooth page-turn pedals behave like a keyboard sending arrow / page keys.
// Settings → Page-Turn Pedal: forward keys turn forward ("pages"), the other way ("swapped"), or
// nothing ("off").
document.addEventListener("keydown", (event) => {
  if (event.repeat || !state.doc || state.keys === "off") return;
  const forward = ["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(event.key);
  const back = ["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key);
  if (!forward && !back) return;
  event.preventDefault();
  if (forward !== (state.keys === "swapped")) next();
  else prev();
});

let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(show, 120);
});

// ---------------------------------------------------------------------------
// Name suggestion for a newly imported score.

/** Document titles that are just placeholders from the program that made the PDF. */
const JUNK_TITLE = /^(untitled|document\d*|microsoft word|scan|img|page|layout)\b|\.(pdf|docx?|mus|musx|sib|xml|mscz)$/i;

/**
 * The PDF's own title if it has a real one; otherwise the biggest text in the top part of
 * page 1, which on sheet music is almost always the piece's title. "" when nothing is found
 * (e.g. a scan without text).
 */
async function suggestTitle(doc) {
  try {
    const info = (await doc.getMetadata())?.info;
    const title = String(info?.Title ?? "").trim();
    if (title.length >= 2 && title.length <= 100 && !JUNK_TITLE.test(title)) return title;
  } catch {
    // No metadata: look at the page instead.
  }
  const page = await doc.getPage(1);
  const { height } = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items = content.items
    .filter((item) => typeof item.str === "string" && item.str.trim())
    .map((item) => ({
      text: item.str.trim(),
      size: Math.hypot(item.transform[2], item.transform[3]),
      x: item.transform[4],
      y: item.transform[5],
    }))
    // The top 40% of the page, and real words rather than single letters or numbers.
    .filter((item) => item.y > height * 0.6 && /[A-Za-z\u00C0-\u024F]{2}/.test(item.text));
  if (!items.length) return "";
  const biggest = Math.max(...items.map((item) => item.size));
  const title = items
    .filter((item) => item.size >= biggest * 0.85)
    .sort((a, b) => b.y - a.y || a.x - b.x)
    .map((item) => item.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return title.length > 100 ? `${title.slice(0, 97).trim()}…` : title;
}

// ---------------------------------------------------------------------------
// API used by React Native (through injectJavaScript)

/** Lets pdf.js drop a page's decoded pictures, unless the page is on screen or cached. */
function freePage(page, pdfIndex) {
  for (const entry of cache.values()) {
    if ((state.layout?.[entry.index]?.p ?? entry.index) === pdfIndex) return;
  }
  try {
    page.cleanup();
  } catch {
    // Still rendering somewhere: pdf.js frees it later.
  }
}

// Page-bar pictures, drawn one at a time so they don't slow page turns.
const thumbQueue = [];
let thumbsBusy = false;
async function drainThumbQueue(width) {
  if (thumbsBusy) return;
  thumbsBusy = true;
  try {
    while (thumbQueue.length && state.doc) {
      const item = thumbQueue.shift();
      const source = typeof item === "string"; // "s<n>": a page of the PDF itself, unturned
      const index = source ? Number(item.slice(1)) : item;
      const doc = state.doc;
      if (index < 0 || index >= (source ? doc.numPages : state.numPages)) continue;
      const { page, rotation } = source
        ? { page: await doc.getPage(index + 1), rotation: undefined }
        : await layoutPage(doc, index);
      const base = page.getViewport({ scale: 1, rotation });
      const viewport = page.getViewport({ scale: (width * 2) / base.width, rotation });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
      if (doc !== state.doc) break; // another score was opened meanwhile
      post(source ? "sourceThumb" : "pageThumb", {
        index,
        data: canvas.toDataURL("image/jpeg", 0.7),
        aspect: base.width / base.height,
      });
      canvas.width = canvas.height = 0;
      // Scrolling the page bar through a whole score would otherwise keep every page's
      // decoded pictures in memory (big for scans) until iOS closes the viewer.
      freePage(page, source ? index : (state.layout?.[index]?.p ?? index));
    }
  } catch (error) {
    post("error", { message: `Page picture failed: ${error?.message ?? error}` });
  } finally {
    thumbsBusy = false;
  }
}

// ---------------------------------------------------------------------------
// Scanning helpers.

function loadImage(base64) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The photo could not be read."));
    img.src = `data:image/jpeg;base64,${base64}`;
  });
}

function grayPixels(img, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return gray;
}

/** Projective map from the unit square to a four-corner shape (top left, top right, bottom right, bottom left). */
function squareToQuad(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) return [x1 - x0, x3 - x0, x0, y1 - y0, y3 - y0, y0, 0, 0];
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const h = (dx1 * dy3 - dx3 * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}

/**
 * Even white paper and dark ink: divides each pixel by the paper brightness around it (which
 * removes shadows and uneven light), then stretches the contrast. Writes gray RGB into out.
 */
function cleanUpScan(gray, w, h, out) {
  const block = Math.max(16, Math.round(Math.max(w, h) / 28));
  const bw = Math.ceil(w / block), bh = Math.ceil(h / block);
  const paper = new Float32Array(bw * bh);
  const hist = new Uint32Array(64);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      hist.fill(0);
      let n = 0;
      for (let y = by * block; y < Math.min(h, (by + 1) * block); y += 2) {
        for (let x = bx * block; x < Math.min(w, (bx + 1) * block); x += 2) {
          hist[Math.min(63, gray[y * w + x] >> 2)]++;
          n++;
        }
      }
      // The brightness that 90% of the block is darker than: the paper, even under dense music.
      let seen = 0, level = 63;
      for (let i = 0; i < 64; i++) {
        seen += hist[i];
        if (seen >= n * 0.9) {
          level = i;
          break;
        }
      }
      paper[by * bw + bx] = Math.max(40, level * 4 + 2);
    }
  }
  // Smooth the paper brightness so blocks don't show.
  const smooth = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      let total = 0, n = 0;
      for (let y = Math.max(0, by - 1); y <= Math.min(bh - 1, by + 1); y++)
        for (let x = Math.max(0, bx - 1); x <= Math.min(bw - 1, bx + 1); x++) {
          total += paper[y * bw + x];
          n++;
        }
      smooth[by * bw + bx] = total / n;
    }
  }
  const lo = 0.38, hi = 0.86;
  for (let y = 0; y < h; y++) {
    const gy = Math.min(bh - 1.001, Math.max(0, (y + 0.5) / block - 0.5));
    const y0 = gy | 0, fy = gy - y0, y1 = Math.min(bh - 1, y0 + 1);
    for (let x = 0; x < w; x++) {
      const gx = Math.min(bw - 1.001, Math.max(0, (x + 0.5) / block - 0.5));
      const x0 = gx | 0, fx = gx - x0, x1 = Math.min(bw - 1, x0 + 1);
      const top = smooth[y0 * bw + x0] + (smooth[y0 * bw + x1] - smooth[y0 * bw + x0]) * fx;
      const bottom = smooth[y1 * bw + x0] + (smooth[y1 * bw + x1] - smooth[y1 * bw + x0]) * fx;
      const ratio = gray[y * w + x] / (top + (bottom - top) * fy);
      const t = Math.min(1, Math.max(0, (ratio - lo) / (hi - lo)));
      const v = 255 * t ** 1.3;
      const o = (y * w + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = 255;
    }
  }
}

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
    const layout = Array.isArray(options.layout)
      ? options.layout.filter((e) => e && e.p >= 0 && e.p < state.doc.numPages)
      : [];
    state.layout = layout.length ? layout : null;
    cropCache.clear();
    if ("crop" in options) state.crop = !!options.crop;
    if (options.layers) applyLayers(options.layers);
    // Opening again (e.g. after the pages were edited): drop pictures of the old pages.
    for (const entry of cache.values()) entry.ready.then(() => releaseEntry(entry)).catch(() => {});
    cache.clear();
    state.numPages = state.layout ? state.layout.length : state.doc.numPages;
    state.sizes = null;
    thumbQueue.length = 0;
    applyOptions(options);
    state.annotations = options.annotations ?? {};
    state.history = [];
    state.redo = [];
    state.lastHairpin = null;
    state.openingEdit = null;
    state.zoom = 1;
    state.half = false;
    stage.style.transform = "";
    updateClasses();
    post("zoom", { zoom: 1, canZoomIn: true, canZoomOut: false });
    state.page = alignToSpread(options.page ?? 0);
    landAt = "top";
    post("loaded", { numPages: state.numPages });
    document.body.focus();
    show();
  },
  /** Marking layers: { current: id, hidden: [ids] }. */
  setLayers(layers) {
    applyLayers(layers);
    for (const entry of cache.values()) drawInk(entry);
  },
  /** Removes every marking on a layer (when the layer is deleted). Can be undone page by page. */
  removeLayer(id) {
    for (const [page, items] of Object.entries(state.annotations)) {
      if (!items.some((item) => layerOf(item) === id)) continue;
      pushHistory(Number(page));
      state.annotations[page] = items.filter((item) => layerOf(item) !== id);
      redrawPage(Number(page));
    }
    annotationsChanged();
  },
  /** Performance lock: only page turns and jump links work. */
  setLocked(locked) {
    state.locked = !!locked;
    if (state.locked) setZoom(1);
  },
  /** Page by page: crop the white margins. */
  setCrop(crop) {
    if (state.crop === !!crop) return;
    state.crop = !!crop;
    // Draw the new pages before freeing the old ones, so the page on screen never goes blank.
    const old = [...cache.values()];
    cache.clear();
    Promise.resolve(show())
      .catch(() => {})
      .finally(() => {
        for (const entry of old) releaseEntry(entry);
      });
  },
  /** Keyboard / page-turn pedal: "pages", "swapped" or "off". */
  setKeys(mode) {
    state.keys = mode === "swapped" || mode === "off" ? mode : "pages";
  },
  /** Display settings: { mode: "paged" | "scroll", fit: "page" | "width", twoUp, dark }. */
  setOptions(options) {
    const layout = () => `${state.mode}|${state.fit}|${twoUpActive()}|${state.half}`;
    const before = layout();
    applyOptions(options);
    if (!state.doc || before === layout()) return;
    state.page = alignToSpread(state.page);
    landAt = "top";
    show();
  },
  /** Gesture -> action map from Settings → Shortcuts. */
  setShortcuts(shortcuts) {
    state.shortcuts = { ...state.shortcuts, ...shortcuts };
  },
  /** { annotating, tool, pencilStartsMarkup, pencilDetected }: any subset. */
  setMarkup(options) {
    if (options.tool) state.tool = options.tool;
    if ("annotating" in options && !!options.annotating !== state.annotating) {
      state.annotating = !!options.annotating;
      gesture = null;
      touches.clear();
      eraserRing.style.display = "none";
    }
    if ("pencilStartsMarkup" in options) state.pencilStartsMarkup = !!options.pencilStartsMarkup;
    // Turned off from Settings ("Let Fingers Draw Again") as well as on.
    if ("pencilDetected" in options) penSeen = !!options.pencilDetected;
    updateClasses();
  },
  zoomIn() {
    setZoom(ZOOM_STEPS.find((z) => z > state.zoom + 0.01) ?? MAX_ZOOM);
  },
  zoomOut() {
    setZoom([...ZOOM_STEPS].reverse().find((z) => z < state.zoom - 0.01) ?? 1);
  },
  undo() {
    state.openingEdit = null;
    const last = state.history.pop();
    if (!last) return;
    state.redo.push({ page: last.page, items: [...(state.annotations[last.page] ?? [])] });
    restorePage(last.page, last.items);
    annotationsChanged();
  },
  redo() {
    state.openingEdit = null;
    const next = state.redo.pop();
    if (!next) return;
    state.history.push({ page: next.page, items: [...(state.annotations[next.page] ?? [])] });
    restorePage(next.page, next.items);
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
  /**
   * Small pictures of pages of the open score, for the page bar. Requests queue up and are
   * drawn one at a time; each posts { type: "pageThumb", index, data }.
   */
  pageThumbs(indexes, width = 120) {
    // Newest first: the pages in view on the strip before ones scrolled past.
    for (const i of [...indexes].reverse()) {
      const at = thumbQueue.indexOf(i);
      if (at >= 0) thumbQueue.splice(at, 1);
      thumbQueue.unshift(i);
    }
    drainThumbQueue(width);
  },
  /** Pictures of the PDF's own pages (zero-based), unturned, for the page editor ("sourceThumb"). */
  sourceThumbs(indexes, width = 120) {
    for (const i of indexes) if (!thumbQueue.includes(`s${i}`)) thumbQueue.push(`s${i}`);
    drainThumbQueue(width);
  },
  /** Jumps to a page (zero-based), e.g. from the page bar. */
  goTo(page) {
    if (!state.doc) return;
    state.half = false;
    goTo(Math.min(Math.max(0, page), state.numPages - 1));
  },
  /** Renders one page (zero-based, default the first) of a PDF to a JPEG for library thumbnails, without touching the reader state. */
  async thumbnail(id, base64, width, pageIndex = 0) {
    let doc = null;
    try {
      doc = await loadDocument(base64ToBytes(base64));
      const page = await doc.getPage(Math.min(Math.max(1, pageIndex + 1), doc.numPages));
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const data = canvas.toDataURL("image/jpeg", 0.8);
      canvas.width = canvas.height = 0;
      const title = await suggestTitle(doc).catch(() => "");
      post("thumbnail", { id, page: pageIndex, title, data, numPages: doc.numPages, aspect: base.width / base.height });
    } catch (error) {
      post("thumbnailError", { id, message: String(error?.message ?? error) });
    } finally {
      await closeDocument(doc).catch(() => {});
    }
  },
  /**
   * Renders every page of a PDF once and encodes it as a JPEG at each of the given levels
   * (highest resolution first), for smaller copies to sync. One drawing serves every level:
   * lower levels are scaled down from it, which is far cheaper than drawing the page again.
   * Sends "compressStart", one "compressPage" per page (in order) with one image per level,
   * then "compressDone". Leaves the reader state alone.
   */
  async compress(id, base64, { levels, maxPixels = 2400 } = {}) {
    let doc = null;
    try {
      doc = await loadDocument(base64ToBytes(base64));
      base64 = null; // let the big string go
      post("compressStart", { id, numPages: doc.numPages });
      const scaleFor = (base, dpi) => {
        const scale = dpi / 72;
        const longest = Math.max(base.width, base.height) * scale;
        return longest > maxPixels ? scale * (maxPixels / longest) : scale;
      };
      // Parsing happens in the pdf.js worker, so ask for the next page while this one is drawn.
      let nextPage = doc.getPage(1);
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await nextPage;
        if (i < doc.numPages) nextPage = doc.getPage(i + 1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: scaleFor(base, levels[0].dpi) });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext("2d", { alpha: false });
        ctx.fillStyle = "#ffffff"; // JPEG has no transparency: keep the paper white
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, viewport }).promise;
        page.cleanup();

        const images = [];
        let source = canvas;
        for (const level of levels) {
          const ratio = Math.min(1, scaleFor(base, level.dpi) / viewport.scale);
          let target = canvas;
          if (ratio < 1) {
            // Scale down from the previous (next larger) image: sharper and cheaper than from the largest.
            target = document.createElement("canvas");
            target.width = Math.max(1, Math.round(canvas.width * ratio));
            target.height = Math.max(1, Math.round(canvas.height * ratio));
            const tctx = target.getContext("2d", { alpha: false });
            tctx.imageSmoothingEnabled = true;
            tctx.imageSmoothingQuality = "high";
            tctx.drawImage(source, 0, 0, target.width, target.height);
          }
          images.push({
            jpeg: await canvasToJpegBase64(target, level.quality),
            pixelWidth: target.width,
            pixelHeight: target.height,
          });
          if (source !== canvas) source.width = source.height = 0;
          source = target;
        }
        if (source !== canvas) source.width = source.height = 0;
        canvas.width = canvas.height = 0;
        post("compressPage", { id, index: i - 1, images, pointWidth: base.width, pointHeight: base.height });
      }
      post("compressDone", { id });
    } catch (error) {
      post("compressError", { id, message: String(error?.message ?? error) });
    } finally {
      await closeDocument(doc).catch(() => {});
    }
  },
  /** Adds typed text at a point (from "placeText"), in the text tool's color and size. */
  addText(page, x, y, text) {
    const words = String(text ?? "").replace(/\s+$/, "");
    if (!words.trim()) return;
    pushHistory(page);
    (state.annotations[page] ??= []).push(
      tagLayer({
        t: "text",
        s: words,
        x: round4(x),
        y: round4(y),
        h: state.tool.size ?? 22,
        c: state.tool.color ?? "#111111",
      })
    );
    redrawPage(page);
    annotationsChanged();
  },
  /**
   * Opening slider: changes the hairpin last drawn or touched (one undo step per slide), and
   * new hairpins use it too (through the tool).
   */
  setHairpinOpening(value) {
    const last = state.lastHairpin;
    if (!last) return;
    const items = state.annotations[last.page] ?? [];
    if (!items.includes(last.item)) return;
    const opening = Math.round(Math.min(MAX_OPENING, Math.max(MIN_OPENING, value)));
    let item = last.item;
    if (state.openingEdit !== item) {
      item = editableItem(last.page, item);
      state.openingEdit = item;
    }
    item.g = opening;
    redrawPage(last.page);
    annotationsChanged();
  },
  /** Adds a jump link at a point (from "placeLink") that goes to a page (zero-based). */
  addLink(page, x, y, to) {
    if (!(to >= 0 && to < state.numPages)) return;
    pushHistory(page);
    (state.annotations[page] ??= []).push(tagLayer({ t: "link", to, x: round4(x), y: round4(y), h: 34 }));
    redrawPage(page);
    annotationsChanged();
  },
  /** Changes a marking (e.g. new words or link page), or removes it when patch is null. */
  updateItem(page, index, patch) {
    const items = state.annotations[page];
    if (!items?.[index]) return;
    pushHistory(page);
    if (patch === null) items.splice(index, 1);
    else items[index] = { ...items[index], ...patch };
    redrawPage(page);
    annotationsChanged();
  },
  /**
   * Draws every page as shown (page order and turns from the page editor) with its markings,
   * as JPEGs for a shareable PDF. Jump links are left out (they only work in the app).
   * Sends "exportStart", one "exportPage" per page, then "exportDone". Leaves the reader alone.
   */
  async exportPdf(id, base64, { layout = null, annotations = {}, hiddenLayers = [], dpi = 200, quality = 0.85, maxPixels = 3000 } = {}) {
    const hidden = new Set(hiddenLayers);
    let doc = null;
    try {
      doc = await loadDocument(base64ToBytes(base64));
      base64 = null;
      const order = Array.isArray(layout) && layout.length
        ? layout.filter((e) => e && e.p >= 0 && e.p < doc.numPages)
        : null;
      const count = order ? order.length : doc.numPages;
      post("exportStart", { id, numPages: count });
      for (let i = 0; i < count; i++) {
        const e = order ? order[i] : { p: i, r: 0 };
        const page = await doc.getPage(e.p + 1);
        const rotation = (((page.rotate + (e.r || 0)) % 360) + 360) % 360;
        const base = page.getViewport({ scale: 1, rotation });
        let scale = dpi / 72;
        const longest = Math.max(base.width, base.height) * scale;
        if (longest > maxPixels) scale *= maxPixels / longest;
        const viewport = page.getViewport({ scale, rotation });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext("2d", { alpha: false });
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, viewport }).promise;
        page.cleanup();
        for (const item of annotations[i] ?? annotations[String(i)] ?? []) {
          if (item.t !== "link" && !hidden.has(item.l ?? "main")) drawMarking(ctx, item, canvas, canvas.width);
        }
        post("exportPage", {
          id,
          index: i,
          jpeg: await canvasToJpegBase64(canvas, quality),
          pixelWidth: canvas.width,
          pixelHeight: canvas.height,
          pointWidth: base.width,
          pointHeight: base.height,
        });
        canvas.width = canvas.height = 0;
      }
      post("exportDone", { id });
    } catch (error) {
      post("exportError", { id, message: String(error?.message ?? error) });
    } finally {
      await closeDocument(doc).catch(() => {});
    }
  },
  /**
   * Finds the sheet of paper in a photo: the largest bright area, and its four corners
   * (top left, top right, bottom right, bottom left, as fractions of the photo).
   * Sends "pageCorners"; corners is null when no page stands out from the background.
   */
  async detectPage(id, base64) {
    try {
      const img = await loadImage(base64);
      const scale = 200 / Math.max(img.naturalWidth, img.naturalHeight);
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const gray = grayPixels(img, w, h);
      // Otsu's threshold splits paper from background.
      const hist = new Array(256).fill(0);
      for (const v of gray) hist[v | 0]++;
      let sum = 0;
      for (let i = 0; i < 256; i++) sum += i * hist[i];
      let sumB = 0, weightB = 0, best = 0, threshold = 128;
      for (let t = 0; t < 256; t++) {
        weightB += hist[t];
        if (!weightB) continue;
        const weightF = gray.length - weightB;
        if (!weightF) break;
        sumB += t * hist[t];
        const between = weightB * weightF * (sumB / weightB - (sum - sumB) / weightF) ** 2;
        if (between > best) {
          best = between;
          threshold = t;
        }
      }
      // Largest connected bright area.
      const label = new Int32Array(w * h).fill(-1);
      let bestArea = 0, bestLabel = -1;
      const stack = [];
      for (let start = 0; start < w * h; start++) {
        if (label[start] !== -1 || gray[start] <= threshold) continue;
        let area = 0;
        label[start] = start;
        stack.push(start);
        while (stack.length) {
          const i = stack.pop();
          area++;
          const x = i % w, y = (i / w) | 0;
          for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
            if (n >= 0 && label[n] === -1 && gray[n] > threshold) {
              label[n] = start;
              stack.push(n);
            }
          }
        }
        if (area > bestArea) {
          bestArea = area;
          bestLabel = start;
        }
      }
      if (bestArea < w * h * 0.12 || bestArea > w * h * 0.97) return post("pageCorners", { id, corners: null });
      let tl = [0, 0, Infinity], br = [0, 0, -Infinity], tr = [0, 0, -Infinity], bl = [0, 0, Infinity];
      for (let i = 0; i < w * h; i++) {
        if (label[i] !== bestLabel) continue;
        const x = i % w, y = (i / w) | 0;
        if (x + y < tl[2]) tl = [x, y, x + y];
        if (x + y > br[2]) br = [x, y, x + y];
        if (x - y > tr[2]) tr = [x, y, x - y];
        if (x - y < bl[2]) bl = [x, y, x - y];
      }
      const norm = ([x, y]) => [round4((x + 0.5) / w), round4((y + 0.5) / h)];
      post("pageCorners", { id, corners: [norm(tl), norm(tr), norm(br), norm(bl)] });
    } catch (error) {
      post("scanError", { id, message: String(error?.message ?? error) });
    }
  },
  /**
   * Turns a photo of a page into a flat, clean scan: straightens the four corners into a
   * rectangle, optionally cleans it up (even white paper, dark ink, no shadows) and turns it.
   * Sends "scanResult" with the JPEG.
   */
  async processScan(id, base64, { corners = null, enhance = true, rotate = 0, maxPixels = 2400, quality = 0.82 } = {}) {
    try {
      const img = await loadImage(base64);
      base64 = null;
      const fit = Math.min(1, 3000 / Math.max(img.naturalWidth, img.naturalHeight));
      const sw = Math.max(1, Math.round(img.naturalWidth * fit));
      const sh = Math.max(1, Math.round(img.naturalHeight * fit));
      const src = document.createElement("canvas");
      src.width = sw;
      src.height = sh;
      const sctx = src.getContext("2d", { willReadFrequently: true });
      sctx.drawImage(img, 0, 0, sw, sh);
      const sd = sctx.getImageData(0, 0, sw, sh).data;
      src.width = src.height = 0;

      const q = (corners ?? [[0, 0], [1, 0], [1, 1], [0, 1]]).map(([x, y]) => [x * sw, y * sh]);
      const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      let ow = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
      let oh = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
      const k = Math.min(1, maxPixels / Math.max(ow, oh));
      ow = Math.max(1, Math.round(ow * k));
      oh = Math.max(1, Math.round(oh * k));
      const [a, b, c, d, e, f, g, h] = squareToQuad(q);

      const out = new ImageData(ow, oh);
      const od = out.data;
      const gray = enhance ? new Float32Array(ow * oh) : null;
      for (let j = 0; j < oh; j++) {
        const v = (j + 0.5) / oh;
        for (let i = 0; i < ow; i++) {
          const u = (i + 0.5) / ow;
          const den = g * u + h * v + 1;
          const sx = Math.min(sw - 1.001, Math.max(0, (a * u + b * v + c) / den - 0.5));
          const sy = Math.min(sh - 1.001, Math.max(0, (d * u + e * v + f) / den - 0.5));
          const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
          const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
          const o = (j * ow + i) * 4;
          for (let ch = 0; ch < 3; ch++) {
            const top = sd[i00 + ch] + (sd[i10 + ch] - sd[i00 + ch]) * fx;
            const bottom = sd[i01 + ch] + (sd[i11 + ch] - sd[i01 + ch]) * fx;
            od[o + ch] = top + (bottom - top) * fy;
          }
          od[o + 3] = 255;
          if (gray) gray[j * ow + i] = 0.299 * od[o] + 0.587 * od[o + 1] + 0.114 * od[o + 2];
        }
      }
      if (gray) cleanUpScan(gray, ow, oh, od);

      let canvas = document.createElement("canvas");
      canvas.width = ow;
      canvas.height = oh;
      canvas.getContext("2d").putImageData(out, 0, 0);
      const turns = ((((rotate / 90) | 0) % 4) + 4) % 4;
      if (turns) {
        const turned = document.createElement("canvas");
        turned.width = turns % 2 ? oh : ow;
        turned.height = turns % 2 ? ow : oh;
        const tctx = turned.getContext("2d");
        tctx.translate(turned.width / 2, turned.height / 2);
        tctx.rotate((turns * Math.PI) / 2);
        tctx.drawImage(canvas, -ow / 2, -oh / 2);
        canvas.width = canvas.height = 0;
        canvas = turned;
      }
      const jpeg = await canvasToJpegBase64(canvas, quality);
      post("scanResult", { id, jpeg, width: canvas.width, height: canvas.height });
      canvas.width = canvas.height = 0;
    } catch (error) {
      post("scanError", { id, message: String(error?.message ?? error) });
    }
  },
  next,
  prev,
  focus() {
    document.body.focus();
  },
};

post("ready");
