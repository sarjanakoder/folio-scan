export const NEUTRAL = Object.freeze({filter: 'original', brightness: 0, contrast: 0, shadow: false});
export const DEFAULT_CORNERS = [[0.07, 0.07], [0.93, 0.07], [0.93, 0.93], [0.07, 0.93]];
export const copy = value => JSON.parse(JSON.stringify(value));
export const canvas = (w, h) => Object.assign(document.createElement('canvas'), {width: w, height: h});
export const encode = (surface, type = 'image/jpeg', quality = 0.94) => new Promise((resolve, reject) =>
  surface.toBlob(blob => blob ? resolve(blob) : reject(new Error('Image encoding failed. Try a smaller page.')), type, quality));

export async function decode(blob, limit) {
  const url = URL.createObjectURL(blob), image = new Image();
  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('This photo could not be opened. Try a JPEG, PNG or WebP image.'));
      image.src = url;
    });
    return resize(image, image.naturalWidth, image.naturalHeight, limit);
  } finally { URL.revokeObjectURL(url); }
}

export function resize(input, width, height, limit) {
  const scale = Math.min(1, limit / Math.max(width, height));
  const out = canvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const ctx = out.getContext('2d', {willReadFrequently: true});
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(input, 0, 0, out.width, out.height);
  return out;
}

// Defer worker startup until listeners are installed. A fatal failure rejects
// all waiting operations, so the interface never stays stuck on a spinner.
let worker, ready, sequence = 0;
const pending = new Map();
export function engine() {
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    let timer;
    function fail(message) {
      clearTimeout(timer);
      const error = new Error(message);
      reject(error);
      for (const task of pending.values()) task.reject(error);
      pending.clear();
      worker?.terminate(); worker = null;
    }
    worker = new Worker(new URL('../vision-worker.js', import.meta.url));
    timer = setTimeout(() => fail('The scan engine took too long. Reload to retry.'), 90000);
    worker.onerror = () => fail('The scan engine could not start. Reload or use a current browser.');
    worker.onmessage = ({data}) => {
      if (data.type === 'fatal') return fail('OpenCV failed to load. Check the vendor folder and reload.');
      if (data.type === 'ready') { clearTimeout(timer); resolve(); return; }
      const task = pending.get(data.id);
      if (!task) return;
      pending.delete(data.id);
      if (data.error) task.reject(new Error(data.error)); else task.resolve(data);
    };
  });
  return ready;
}
export async function vision(op, surface, options = {}) {
  await engine();
  if (!worker) throw new Error('Scan engine stopped. Reload to retry.');
  const {width, height} = surface;
  const buffer = surface.getContext('2d').getImageData(0, 0, width, height).data.buffer;
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, {resolve, reject});
    worker.postMessage({id, op, width, height, buffer, ...options}, [buffer]);
  });
}
export async function renderPage(blob, page, maxEdge, before = false) {
  // Decode a smaller copy for previews. Keep the original resolution for export
  // so a small crop can still fill its entire requested output size.
  const source = await decode(blob, maxEdge <= 1000 ? Math.min(2400, maxEdge * 2) : 3200);
  try {
    const result = await vision('render', source, {
      corners: page.corners, settings: before ? NEUTRAL : page.settings, maxEdge
    });
    const out = canvas(result.width, result.height);
    out.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(result.buffer), result.width, result.height), 0, 0);
    return out;
  } finally { source.width = source.height = 1; }
}
export function validCorners(points) {
  // Positive cross products keep the established clockwise winding and
  // prevent crossed or collapsed handles. All coordinates are normalized.
  if (points.some(p => p.some(v => !Number.isFinite(v) || v < 0 || v > 1))) return false;
  return points.every((p, i) => {
    const a = points[(i + 1) % 4], b = points[(i + 2) % 4];
    return (a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0]) > 0.0004;
  });
}
