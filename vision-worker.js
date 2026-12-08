/* OpenCV owns WASM memory. Release native objects after every job, including failures. */
'use strict';
try {
  importScripts('./vendor/opencv.js');
  if (self.cv.Mat) self.postMessage({type: 'ready'});
  else self.cv.then(() => self.postMessage({type: 'ready'})); // Emscripten thenable
} catch (error) {
  self.postMessage({type: 'fatal', message: String(error)});
}

function scoped(work) {
  const allocated = [];
  const own = value => { allocated.push(value); return value; };
  try { return work(own); }
  finally { for (const object of allocated.reverse()) object.delete(); }
}

function ordered(points) {
  const center = points.reduce((c, p) => [c[0] + p[0] / 4, c[1] + p[1] / 4], [0, 0]);
  const angle = p => Math.atan2(p[1] - center[1], p[0] - center[0]);
  points.sort((a, b) => angle(a) - angle(b));
  const start = points.reduce((best, p, i) =>
    p[0] + p[1] < points[best][0] + points[best][1] ? i : best, 0);
  return points.slice(start).concat(points.slice(0, start));
}

function detect(source, own) {
  const gray = own(new cv.Mat()), edges = own(new cv.Mat());
  cv.cvtColor(source, gray, cv.COLOR_RGBA2GRAY);
  cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
  cv.Canny(gray, edges, 45, 135);
  const kernel = own(cv.Mat.ones(3, 3, cv.CV_8U));
  cv.morphologyEx(edges, edges, cv.MORPH_CLOSE, kernel);
  const contours = own(new cv.MatVector()), hierarchy = own(new cv.Mat());
  cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
  let best = null, bestArea = source.rows * source.cols * 0.07;
  for (let i = 0; i < contours.size(); i++) {
    scoped(keep => {
      const contour = keep(contours.get(i));
      if (cv.contourArea(contour) <= bestArea) return;
      const polygon = keep(new cv.Mat());
      cv.approxPolyDP(contour, polygon, 0.022 * cv.arcLength(contour, true), true);
      if (polygon.rows !== 4 || !cv.isContourConvex(polygon)) return;
      const area = cv.contourArea(polygon);
      if (area <= bestArea) return;
      const coords = polygon.data32S;
      const pixels = Array.from({length: 4}, (_, j) => [coords[j * 2], coords[j * 2 + 1]]);
      best = ordered(pixels).map(([x, y]) => [x / (source.cols - 1), y / (source.rows - 1)]);
      bestArea = area;
    });
  }
  return {corners: best};
}

function warp(source, corners, maxEdge, own) {
  const points = corners.map(([x, y]) => [x * (source.cols - 1), y * (source.rows - 1)]);
  const length = (a, b) => Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]);
  const w = Math.max(length(0, 1), length(3, 2)) + 1;
  const h = Math.max(length(0, 3), length(1, 2)) + 1;
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const width = Math.max(2, Math.round(w * scale)), height = Math.max(2, Math.round(h * scale));
  const src = own(cv.matFromArray(4, 1, cv.CV_32FC2, points.flat()));
  const dst = own(cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, width - 1, 0, width - 1, height - 1, 0, height - 1]));
  const transform = own(cv.getPerspectiveTransform(src, dst)), result = own(new cv.Mat());
  cv.warpPerspective(source, result, transform, new cv.Size(width, height), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
  return result;
}

function enhance(rgba, settings, own) {
  const {filter, brightness, contrast, shadow} = settings;
  if (shadow) {
    // Estimate illumination on a small image. Apply the luminance gain to all
    // three channels to preserve color while lifting unevenly lit paper.
    const gray = own(new cv.Mat()), bg = own(new cv.Mat());
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
    const scale = Math.min(1, 110 / Math.max(gray.cols, gray.rows));
    cv.resize(gray, bg, new cv.Size(Math.max(1, Math.round(gray.cols * scale)), Math.max(1, Math.round(gray.rows * scale))), 0, 0, cv.INTER_AREA);
    const kernel = own(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(9, 9)));
    cv.morphologyEx(bg, bg, cv.MORPH_CLOSE, kernel);
    cv.GaussianBlur(bg, bg, new cv.Size(13, 13), 0);
    cv.resize(bg, gray, new cv.Size(rgba.cols, rgba.rows));
    const pixels = rgba.data, background = gray.data;
    for (let p = 0, i = 0; p < background.length; p++, i += 4) {
      const gain = Math.min(2.5, 248 / Math.max(1, background[p]));
      for (let k = 0; k < 3; k++) pixels[i + k] = Math.min(255, Math.round(pixels[i + k] * gain));
    }
  }
  if (filter === 'gray' || filter === 'bw') {
    const gray = own(new cv.Mat());
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
    if (filter === 'bw') {
      const block = Math.max(3, 2 * Math.floor(Math.min(gray.cols, gray.rows) / 48) + 1);
      cv.adaptiveThreshold(gray, gray, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, block, 10);
    }
    cv.cvtColor(gray, rgba, cv.COLOR_GRAY2RGBA);
  }
  // Apply a midpoint contrast curve and brightness offset to RGB only.
  const factor = (1 + contrast / 100) * (filter === 'magic' ? 1.28 : 1);
  const offset = brightness + (filter === 'magic' ? 8 : 0);
  if (factor !== 1 || offset) {
    const lut = Uint8ClampedArray.from({length: 256}, (_, i) => (i - 128) * factor + 128 + offset);
    const data = rgba.data;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = lut[data[i]]; data[i + 1] = lut[data[i + 1]]; data[i + 2] = lut[data[i + 2]];
    }
  }
  return rgba;
}

self.onmessage = ({data: job}) => {
  try {
    const result = scoped(own => {
      const source = own(new cv.Mat(job.height, job.width, cv.CV_8UC4));
      source.data.set(new Uint8ClampedArray(job.buffer));
      if (job.op === 'detect') return detect(source, own);
      const corrected = warp(source, job.corners, job.maxEdge, own);
      enhance(corrected, job.settings, own);
      return {width: corrected.cols, height: corrected.rows, buffer: corrected.data.slice().buffer};
    });
    self.postMessage({id: job.id, ...result}, result.buffer ? [result.buffer] : []);
  } catch (error) {
    let detail = String(error);
    if (typeof error === 'number' && cv.exceptionFromPtr) detail = cv.exceptionFromPtr(error).msg;
    self.postMessage({id: job.id, error: detail});
  }
};
