import {renderPage, encode} from './imaging.js';
import {asset} from './store.js';

export const PRESETS = {
  high: {edge: 3200, quality: 0.92},
  medium: {edge: 2000, quality: 0.78},
  small: {edge: 1250, quality: 0.52}
};
export const readable = bytes => bytes < 1048576 ?
  (bytes / 1024).toFixed(bytes < 102400 ? 1 : 0) + ' KB' : (bytes / 1048576).toFixed(2) + ' MB';
export function fileName(value) {
  return (value.trim().replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 110) || 'Scan');
}
export async function buildPDF(state, progress, active) {
  if (!window.PDFLib) throw new Error('PDF library unavailable. Check the vendor folder and reload.');
  const pdf = await PDFLib.PDFDocument.create();
  pdf.setCreator('Folio Scan');
  const {edge, quality} = PRESETS[state.quality];
  let cover;
  for (const [i, page] of state.pages.entries()) {
    if (!active()) return null;
    progress(i + 1, state.pages.length);
    const surface = await renderPage(await asset(page.asset), page, edge);
    try {
      if (!active()) return null;
      if (!i) {
        const thumb = document.createElement('canvas');
        const scale = Math.min(1, 220 / Math.max(surface.width, surface.height));
        thumb.width = Math.max(1, Math.round(surface.width * scale));
        thumb.height = Math.max(1, Math.round(surface.height * scale));
        thumb.getContext('2d').drawImage(surface, 0, 0, thumb.width, thumb.height);
        cover = await encode(thumb);
      }
      const image = await pdf.embedJpg(await (await encode(surface, 'image/jpeg', quality)).arrayBuffer());
      // The physical size in Auto stays stable as compression changes. In
      // fixed paper modes, preserve orientation and center the uncropped scan.
      const px = page.corners.map(([x, y]) => [x * (page.width - 1), y * (page.height - 1)]);
      const len = (a, b) => Math.hypot(px[a][0] - px[b][0], px[a][1] - px[b][1]) + 1;
      const w = Math.max(len(0, 1), len(3, 2)), h = Math.max(len(0, 3), len(1, 2));
      let sheet = [w * 72 / 200, h * 72 / 200];
      if (state.paper !== 'auto') {
        sheet = state.paper === 'a4' ? [...PDFLib.PageSizes.A4] : [...PDFLib.PageSizes.Letter];
        if (w > h) sheet.reverse();
      }
      const out = pdf.addPage(sheet);
      const fit = Math.min(sheet[0] / image.width, sheet[1] / image.height);
      const width = image.width * fit, height = image.height * fit;
      out.drawImage(image, {x: (sheet[0] - width) / 2, y: (sheet[1] - height) / 2, width, height});
    } finally { surface.width = surface.height = 1; }
  }
  return {blob: new Blob([await pdf.save()], {type: 'application/pdf'}), cover};
}
export function canShare(file) {
  try { return !!navigator.share && !!navigator.canShare?.({files: [file]}); }
  catch { return false; }
}
export function download(file) {
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
// Must be called in the original click event. Encoding takes place beforehand
// so Safari retains transient activation for the share sheet and file picker.
export async function deliver(file, mode = 'save') {
  if (mode === 'share' || (mode === 'save' && matchMedia('(pointer:coarse)').matches && canShare(file))) {
    if (!canShare(file)) throw new Error('File sharing is unavailable here. Use Download instead.');
    await navigator.share({files: [file], title: file.name});
    return 'Share sheet completed';
  }
  if (mode === 'save' && typeof window.showSaveFilePicker === 'function') {
    const extension = '.' + file.name.split('.').pop();
    let handle;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: file.name, types: [{description: file.type, accept: {[file.type]: [extension]}}]
      });
    } catch (error) {
      if (error.name !== 'SecurityError' && error.name !== 'NotAllowedError') throw error;
      download(file); return 'Download requested';
    }
    const stream = await handle.createWritable();
    try { await stream.write(file); await stream.close(); }
    catch (error) { try { await stream.abort(); } catch {} throw error; }
    return 'Saved to device';
  }
  download(file);
  return 'Download requested';
}
