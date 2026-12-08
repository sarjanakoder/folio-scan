import * as storage from './js/store.js';
import {DEFAULT_CORNERS, NEUTRAL, copy, decode, encode, engine, renderPage, resize, validCorners, vision} from './js/imaging.js';
import {buildPDF, canShare, deliver, download, fileName, readable} from './js/export.js';
import {cameraScreen} from './js/camera.js';
import {mountCrop} from './js/crop.js';
import {icon} from './js/icons.js';

const $ = id => document.getElementById(id);
const stage = $('stage'), controls = $('controls'), strip = $('strip');
const steps = ['Camera', 'Crop', 'Enhance', 'Pages', 'Save'];
const titles = {Camera:'Capture a page', Crop:'Adjust the crop', Enhance:'Enhance your scan', Pages:'Organize pages', Save:'Save your scan', Library:'My Scans'};
const uid = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16)).join('-');
function defaultName() {
  const date = new Date(), pad = n => String(n).padStart(2, '0');
  return 'Scan_' + date.getFullYear() + '-' + pad(date.getMonth()+1) + '-' + pad(date.getDate()) + '_' + pad(date.getHours()) + pad(date.getMinutes());
}
function blank() { return {id:uid(), name:defaultName(), quality:'medium', paper:'auto', pages:[], selected:null, step:'Camera'}; }
let state = blank(), screen = 'Camera', view = 0, dispose = () => {}, replaceId = null, engineText = 'Loading OpenCV…';
let saving = 0, lastStoreError = '', importBusy = false, exportBusy = false, trayTimer, toastTimer;
const urls = new Map(), thumbs = new Map();
let trayVersion = 0;
const current = () => state.pages.find(p => p.id === state.selected) || state.pages[0];
const alive = token => view === token;
const scopeURL = blob => { const url = URL.createObjectURL(blob); urls.set(url, true); return url; };
function releaseURLs() { for (const url of urls.keys()) URL.revokeObjectURL(url); urls.clear(); }
function report(message) { $('alert').hidden = !message; $('alert').textContent = message || ''; }
function notify(message) {
  $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3400);
}
function fail(error) { if (error.name !== 'AbortError') report(error.message || String(error)); }
function label(name, kind) { return '<span class="stage-label">' + icon(kind) + name + '</span>'; }
function busy(message) {
  stage.innerHTML = '<div class="stage-message busy-dot" role="status"></div>';
  stage.firstChild.textContent = message;
}
function bind(id, fn) {
  $(id).onclick = event => { try { Promise.resolve(fn(event)).catch(fail); } catch (error) { fail(error); } };
}
function btn(text, id, kind = 'secondary', symbol = '') {
  return '<button id="' + id + '" class="' + kind + '">' + (symbol ? icon(symbol) : '') + text + '</button>';
}
async function saveState(options) {
  const turn = ++saving; $('draft-status').textContent = 'Saving draft…';
  try {
    await storage.persist(state, options);
    if (turn === saving) { $('draft-status').textContent = 'Draft saved'; lastStoreError = ''; }
    return true;
  } catch (error) {
    if (turn === saving) $('draft-status').textContent = 'Draft unsaved';
    const message = error.name === 'QuotaExceededError' ? 'Browser storage is full.' : error.message;
    if (message !== lastStoreError) { report(message + ' Keep this tab open and export your PDF.'); lastStoreError = message; }
    return false;
  }
}
function ask(title, body, action, initial, onAccept) {
  const dialog = $('dialog');
  $('dialog-title').textContent = title; $('dialog-body').textContent = body;
  $('dialog-ok').textContent = action; $('dialog-label').hidden = initial === undefined;
  $('dialog-input').value = initial || '';
  return new Promise(resolve => {
    let answer = null;
    dialog.onclose = () => resolve(answer);
    $('dialog-cancel').onclick = () => dialog.close();
    $('dialog-form').onsubmit = event => {
      event.preventDefault();
      answer = initial === undefined ? true : fileName($('dialog-input').value);
      if (onAccept) onAccept(); // Keep the native action inside the user's submit gesture.
      dialog.close();
    };
    dialog.showModal();
    (initial === undefined ? $('dialog-cancel') : $('dialog-input')).focus();
  });
}
function pageSignature(p) { return JSON.stringify([p.asset, p.corners, p.settings]); }
async function thumbnail(page) {
  const key = pageSignature(page), found = thumbs.get(page.id);
  if (found?.key === key) return found.promise;
  const snapshot = copy(page);
  const promise = (async () => {
    const image = await renderPage(await storage.asset(snapshot.asset), snapshot, 180);
    try { return await encode(image, 'image/jpeg', .8); } finally { image.width = image.height = 1; }
  })();
  thumbs.set(page.id, {key, promise});
  try { return await promise; } catch (error) { if (thumbs.get(page.id)?.key === key) thumbs.delete(page.id); throw error; }
}
function updateNav() {
  $('steps').replaceChildren();
  for (const name of steps) {
    const b = document.createElement('button'); b.className = 'step' + (name === screen ? ' active' : '');
    if (screen === name) b.setAttribute('aria-current', 'step');
    b.innerHTML = icon(name.toLowerCase()) + name;
    b.disabled = (!state.pages.length && name !== 'Camera') || importBusy || exportBusy;
    b.onclick = () => go(name);
    // A touch drag on a crop handle can suppress the next compatibility
    // click. Accept a completed tap on the toolbar directly in that case.
    let start;
    b.ontouchstart = e => { const t = e.touches[0]; start = [t.clientX, t.clientY]; };
    b.ontouchend = e => {
      const t = e.changedTouches[0];
      if (!start || Math.hypot(t.clientX - start[0], t.clientY - start[1]) > 8) return;
      e.preventDefault(); start = null; go(name);
    };
    b.ontouchcancel = () => { start = null; };
    $('steps').append(b);
  }
  $('library-btn').disabled = importBusy || exportBusy;
}
function movePage(fromId, toId) {
  const a = state.pages.findIndex(p => p.id === fromId), b = state.pages.findIndex(p => p.id === toId);
  if (a < 0 || b < 0 || a === b) return;
  state.pages.splice(b, 0, state.pages.splice(a, 1)[0]);
  go('Pages'); notify('Page order updated');
}
function dragThumbnail(tile, page) {
  // Pointer capture works on touchscreens as well as mouse. Horizontal
  // scrolling stays available outside the tiles or via the arrow controls.
  let start, dragging = false, target;
  tile.style.touchAction = 'pan-y';
  tile.ondragstart = event => event.preventDefault();
  tile.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    delete tile.dataset.suppress;
    start = {x:e.clientX, y:e.clientY}; tile.setPointerCapture(e.pointerId);
  };
  tile.onpointermove = e => {
    if (!start) return;
    if (!dragging && Math.abs(e.clientX - start.x) < 7) return;
    if (!dragging) { tile.setPointerCapture(e.pointerId); tile.classList.add('dragging'); dragging = true; }
    if (e.clientX > strip.getBoundingClientRect().right - 28) strip.scrollLeft += 12;
    if (e.clientX < strip.getBoundingClientRect().left + 28) strip.scrollLeft -= 12;
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.thumb');
    target?.classList.remove('drop-target'); target = hit === tile ? null : hit;
    target?.classList.add('drop-target');
  };
  const finish = e => {
    const dest = target?.dataset.page;
    if (dragging && e.type === 'pointerup') tile.dataset.suppress = '1';
    start = null; dragging = false; tile.classList.remove('dragging'); target?.classList.remove('drop-target'); target = null;
    if (e.type === 'pointerup' && dest) movePage(page.id, dest);
    if (tile.hasPointerCapture(e.pointerId)) tile.releasePointerCapture(e.pointerId);
  };
  tile.onpointerup = tile.onpointercancel = finish;

}
function drawTray() {
  clearTimeout(trayTimer);
  const ticket = ++trayVersion, oldScroll = strip.scrollLeft;
  for (const img of strip.querySelectorAll('img')) { URL.revokeObjectURL(img.src); urls.delete(img.src); }
  strip.replaceChildren(); $('page-count').textContent = String(state.pages.length);
  $('manage').disabled = !state.pages.length; $('manage').hidden = screen === 'Pages' || !state.pages.length;
  const jobs = [];
  state.pages.forEach((page, index) => {
    const tile = document.createElement('button'); tile.className = 'thumb' + (page.id === state.selected ? ' selected' : '');
    tile.dataset.page = page.id; tile.setAttribute('aria-label', 'Select page ' + (index + 1));
    tile.innerHTML = '<img alt="" draggable="false"><span class="page-tag">' + (index + 1) + '</span>';
    tile.onclick = () => {
      if (tile.dataset.suppress) { delete tile.dataset.suppress; return; }
      state.selected = page.id; go('Pages');
    };
    if (screen === 'Pages') dragThumbnail(tile, page);
    strip.append(tile); jobs.push([page, tile.firstChild]);
  });
  const add = document.createElement('button'); add.className = 'add-tile';
  add.setAttribute('aria-label', 'Add page'); add.innerHTML = icon('plus'); add.onclick = () => { replaceId = null; go('Camera'); }; strip.append(add);
  if (!state.pages.length) {
    const hint = document.createElement('p'); hint.className = 'empty-tray'; hint.textContent = 'Your captured pages will appear here.'; strip.append(hint);
  }
  strip.scrollLeft = oldScroll;
  (async () => {
    for (const [page, img] of jobs) {
      if (ticket !== trayVersion) return;
      try { const blob = await thumbnail(page); if (ticket === trayVersion && img.isConnected) img.src = scopeURL(blob); }
      catch { img.alt = 'Page preview unavailable'; }
    }
  })();
}
function changed() {
  saveState(); clearTimeout(trayTimer); trayTimer = setTimeout(drawTray, 260);
}
async function go(name, persist = true) {
  if (importBusy || exportBusy) return;
  try {
    dispose(); dispose = () => {}; clearTimeout(trayTimer); trayVersion++; releaseURLs();
    if (!state.pages.length && !['Camera','Library'].includes(name)) name = 'Camera';
    if (name !== 'Camera') replaceId = null;
    const token = ++view; screen = name;
    report(lastStoreError ? lastStoreError + ' Keep this tab open and export your PDF.' : '');
    if (name !== 'Library') { state.step = name; if (persist) saveState(); }
    $('title').textContent = name === 'Camera' && replaceId ? 'Retake page' : titles[name];
    $('section-label').textContent = name === 'Library' ? 'On this device' : 'Scanner';
    $('workspace').hidden = $('strip-wrap').hidden = name === 'Library'; $('library').hidden = name !== 'Library';
    $('draft-status').hidden = name === 'Library'; updateNav();
    controls.replaceChildren(); stage.replaceChildren(); $('library').replaceChildren();
    if (name === 'Library') return await showLibrary(token);
    drawTray();
    if (name === 'Camera') {
      dispose = cameraScreen({stage, controls, pick:() => $('gallery').click(), ingest, report, retake:!!replaceId, cancel:() => go('Pages'), engineStatus:() => engineText});
    } else if (name === 'Crop') await showCrop(token);
    else if (name === 'Enhance') await showEnhance(token);
    else if (name === 'Pages') await showPages(token);
    else if (name === 'Save') await showSave(token);
  } catch (error) {
    const indicator = stage.querySelector('.busy-dot');
    if (indicator) { indicator.classList.remove('busy-dot'); indicator.textContent = 'Preview unavailable'; }
    if (screen === 'Library' && $('docs')) $('docs').textContent = 'Saved documents could not be loaded.';
    if (screen === 'Save' && $('estimate')) $('estimate').textContent = 'PDF preparation failed.';
    fail(error);
  }
}
async function ingest(image) {
  if (importBusy || exportBusy) return;
  const token = view, replacement = replaceId;
  importBusy = true; updateNav(); $('workspace').inert = $('strip-wrap').inert = true;
  try {
    if ($('camera-status')) $('camera-status').textContent = 'Preparing photo…';
    if (image instanceof Blob) image = await decode(image, 3200);
    if (Math.min(image.width, image.height) < 32) throw new Error('This image is too small. Choose a larger photo.');
    const blob = await encode(image, 'image/jpeg', .97);
    if (!alive(token)) return;
    const page = {id:replacement || uid(), asset:uid(), width:image.width, height:image.height,
      detection:'pending', auto:copy(DEFAULT_CORNERS), corners:copy(DEFAULT_CORNERS), settings:copy(NEUTRAL)};
    storage.remember(page.asset, blob);
    const index = state.pages.findIndex(p => p.id === replacement);
    if (index < 0) state.pages.push(page); else state.pages[index] = page;
    state.selected = page.id; state.step = 'Crop'; replaceId = null;
    // Commit the original before detection. Refreshing mid-detection resumes it.
    await saveState({collect: index >= 0});
    importBusy = false; await go('Crop', false);
  } catch (error) {
    if ($('camera-status')) $('camera-status').textContent = 'Photo could not be imported.';
    fail(error);
  } finally {
    importBusy = false; $('workspace').inert = $('strip-wrap').inert = false; updateNav();
    if (image instanceof HTMLCanvasElement) image.width = image.height = 1;
  }
}
async function showCrop(token) {
  const page = current();
  busy(page.detection === 'pending' ? 'Detecting document edges…' : 'Opening photo…');
  controls.innerHTML = '<h2>Document corners</h2><p class="subtle" id="crop-help">Finding the document boundary…</p><div class="control-stack">' + btn('Apply crop','apply','primary','crop') + btn('Reset','reset','secondary','reset') + '</div><p class="footnote">Drag a corner for a magnified view. Use arrow keys for fine adjustments.</p>';
  $('apply').disabled = $('reset').disabled = true;
  const source = await decode(await storage.asset(page.asset), 1500);
  if (!alive(token)) return;
  if (page.detection === 'pending') {
    const small = resize(source, source.width, source.height, 1000);
    let result;
    try { result = (await vision('detect', small)).corners; }
    finally { small.width = small.height = 1; }
    if (!alive(token)) return;
    const found = result && validCorners(result);
    page.auto = found ? result : copy(DEFAULT_CORNERS); page.corners = copy(page.auto);
    page.detection = found ? 'found' : 'manual'; changed();
  }
  $('crop-help').textContent = page.detection === 'found' ? 'Edges detected. Adjust the outline to match your page.' : 'Could not detect edges, adjust manually.';
  stage.innerHTML = '<div class="crop-host"></div>';
  const crop = mountCrop(stage.firstChild, source, page, changed);
  dispose = () => { crop.dispose(); source.width = source.height = 1; };
  $('apply').disabled = $('reset').disabled = false;
  bind('reset', () => { page.corners = copy(page.auto); crop.paint(); changed(); });
  bind('apply', () => go('Enhance'));
}
async function showEnhance(token) {
  const page = current(), settings = page.settings;
  controls.innerHTML = '<h2>Image adjustments</h2><div class="segments" id="filters"></div>' +
    ['brightness','contrast'].map(name => '<label><span class="field-row">' + name[0].toUpperCase() + name.slice(1) + '<output id="' + name + '-out"></output></span><input id="' + name + '" type="range" min="-80" max="80" value="' + settings[name] + '"></label>').join('') +
    '<label class="check"><input type="checkbox" id="shadow">Reduce shadows</label><div class="actions">' + btn('Before','before') + btn('Done','done','primary','check') + '</div>';
  const filters = {original:'Original', gray:'Grayscale', bw:'Black & White', magic:'Magic Color'};
  let before = false, serial = 0, timer, rendering = false;
  const photo = await storage.asset(page.asset); if (!alive(token)) return;
  busy('Preparing live preview…');
  function values() {
    for (const b of $('filters').children) b.setAttribute('aria-pressed', String(settings.filter === b.dataset.filter));
    for (const name of ['brightness','contrast']) $(name + '-out').textContent = (settings[name] > 0 ? '+' : '') + settings[name];
    $('before').setAttribute('aria-pressed', String(before)); $('before').textContent = before ? 'Show after' : 'Show before';
  }
  async function refresh() {
    if (!alive(token) || rendering) return;
    rendering = true; const request = serial;
    try {
      const image = await renderPage(photo, copy(page), 900, before);
      if (!alive(token) || request !== serial) { image.width = image.height = 1; return; }
      stage.innerHTML = '<div class="viewer"></div>' + label(before ? 'Before adjustments' : filters[settings.filter], 'enhance');
      image.className = 'processed'; stage.firstChild.append(image);
    } catch (error) { if (alive(token)) fail(error); }
    finally { rendering = false; if (alive(token) && request !== serial) schedule(0); }
  }
  function schedule(ms = 80) { clearTimeout(timer); timer = setTimeout(refresh, ms); }
  function edit() { serial++; before = false; values(); changed(); schedule(); }
  for (const [key, text] of Object.entries(filters)) {
    const b = document.createElement('button'); b.className = 'secondary'; b.textContent = text; b.dataset.filter = key;
    b.onclick = () => { settings.filter = key; edit(); }; $('filters').append(b);
  }
  for (const name of ['brightness','contrast']) $(name).oninput = () => { settings[name] = +$(name).value; edit(); };
  $('shadow').checked = settings.shadow; $('shadow').onchange = () => { settings.shadow = $('shadow').checked; edit(); };
  bind('before', () => { before = !before; serial++; values(); schedule(0); });
  bind('done', () => go('Pages')); values(); dispose = () => clearTimeout(timer); await refresh();
}
async function showPages(token) {
  const page = current(), index = state.pages.indexOf(page);
  controls.innerHTML = '<h2>Page ' + (index + 1) + ' of ' + state.pages.length + '</h2><p class="subtle">Drag thumbnails to reorder, or move the selected page with the controls below.</p><div class="actions">' + btn('Earlier','earlier','secondary','left') + btn('Later','later','secondary','right') + '</div><div class="row">' + btn('Crop','recrop') + btn('Enhance','recolor') + btn('Retake','retake') + btn('Delete','remove') + '</div><hr><div class="row">' + btn('JPG','jpg','secondary','save') + btn('PNG','png','secondary','save') + '</div><div class="control-stack">' + btn('Add page','add','secondary','plus') + btn('Review PDF','review','primary','sheet') + '</div>';
  $('earlier').disabled = index === 0; $('later').disabled = index === state.pages.length - 1;
  bind('earlier', () => movePage(page.id, state.pages[index-1].id)); bind('later', () => movePage(page.id, state.pages[index+1].id));
  bind('recrop', () => go('Crop')); bind('recolor', () => go('Enhance'));
  bind('retake', () => { replaceId = page.id; go('Camera'); });
  bind('add', () => go('Camera')); bind('review', () => go('Save'));
  bind('remove', async () => {
    if (!await ask('Delete page?', 'Remove page ' + (index + 1) + ' from this draft?', 'Delete page')) return;
    state.pages.splice(index, 1); thumbs.delete(page.id);
    state.selected = state.pages[Math.min(index, state.pages.length - 1)]?.id || null;
    await saveState({collect:true}); go(state.pages.length ? 'Pages' : 'Camera');
  });
  for (const ext of ['jpg','png']) bind(ext, async () => {
    const b = $(ext); b.disabled = true; b.textContent = 'Preparing…';
    try {
      const surface = await renderPage(await storage.asset(page.asset), page, 3200);
      let blob;
      try { blob = await encode(surface, ext === 'jpg' ? 'image/jpeg' : 'image/png'); }
      finally { surface.width = surface.height = 1; }
      if (!alive(token)) return;
      const file = new File([blob], fileName(state.name) + '_p' + (index+1) + '.' + ext, {type:blob.type});
      const accepted = await ask('Export page ' + (index+1), file.name + ' · ' + readable(file.size),
        'Download image', undefined, () => download(file));
      if (accepted) notify('Image download requested');
    } finally { b.disabled = false; b.innerHTML = icon('save') + ext.toUpperCase(); }
  });
  busy('Preparing page…');
  const image = await renderPage(await storage.asset(page.asset), page, 900);
  if (!alive(token)) return;
  stage.innerHTML = '<div class="viewer"></div>' + label('Page ' + (index+1), 'sheet');
  image.className = 'processed'; stage.firstChild.append(image);
}

async function showSave(token) {
  const snapshot = copy(state);
  controls.innerHTML = '<h2>PDF settings</h2><label>File name<input id="filename" type="text" maxlength="110" autocomplete="off"></label><div class="actions"><label>Compression<select id="quality"><option value="high">High quality</option><option value="medium">Medium</option><option value="small">Small</option></select></label><label>Page size<select id="paper"><option value="auto">Auto (match scan)</option><option value="a4">A4</option><option value="letter">Letter</option></select></label></div><p class="footnote" id="estimate" role="status">Preparing PDF…</p>' + btn('Save PDF','save-pdf','primary','save') + '<div class="actions">' + btn('Download','download-pdf') + btn('Share','share-pdf','secondary','share') + '</div><p id="saved-result" class="subtle" role="status"></p>';
  $('filename').value = state.name; $('quality').value = state.quality; $('paper').value = state.paper;
  $('filename').oninput = () => { state.name = $('filename').value; saveState(); };
  for (const id of ['quality','paper']) $(id).onchange = () => { state[id] = $(id).value; go('Save'); };
  const buttons = ['save-pdf','download-pdf','share-pdf'];
  for (const id of buttons) $(id).disabled = true;
  busy('Preparing your PDF…');
  const result = await buildPDF(snapshot, (i, n) => {
    if (alive(token)) { $('estimate').textContent = 'Encoding page ' + i + ' of ' + n + '…'; busy('Preparing page ' + i + ' of ' + n + '…'); }
  }, () => alive(token));
  if (!result || !alive(token)) return;
  stage.innerHTML = '<div class="viewer"></div>' + label('PDF · ' + state.pages.length + (state.pages.length === 1 ? ' page' : ' pages'), 'sheet');
  const img = new Image(); img.className = 'processed'; img.alt = 'First page of the prepared PDF';
  // Use the page preview rather than stretching the small archive thumbnail.
  img.src = scopeURL(result.cover); stage.firstChild.append(img);
  renderPage(await storage.asset(snapshot.pages[0].asset), snapshot.pages[0], 800).then(surface => {
    if (alive(token)) { surface.className = 'processed'; img.replaceWith(surface); }
  }).catch(() => {});
  if (!alive(token)) return;
  $('estimate').textContent = 'Estimated file size · ' + readable(result.blob.size);
  const makeFile = () => new File([result.blob], fileName(state.name) + '.pdf', {type:'application/pdf'});
  const supported = canShare(makeFile());
  for (const id of buttons) $(id).disabled = false;
  $('share-pdf').disabled = !supported;
  if (!supported) $('share-pdf').title = 'File sharing is unavailable in this browser. Use Download.';
  async function output(mode) {
    if (exportBusy) return;
    const file = makeFile(); exportBusy = true; updateNav();
    controls.inert = $('strip-wrap').inert = true;
    try {
      const message = await deliver(file, mode);
      state.name = fileName(state.name); $('filename').value = state.name;
      const doc = {id:state.id, name:state.name, date:Date.now(), size:file.size, count:state.pages.length,
        pdf:result.blob, cover:result.cover, state:copy(state)};
      const stored = await saveState({document:doc, collect:true});
      $('saved-result').textContent = message + ' · Actual size ' + readable(file.size) + (stored ? ' · Saved in My Scans.' : ' · Browser copy could not be saved.');
    } catch (error) {
      if (error.name === 'AbortError') $('saved-result').textContent = 'Export canceled. Your draft is still open.';
      else { fail(error); $('saved-result').textContent = 'Export did not complete. Try Download.'; }
    } finally { exportBusy = false; updateNav(); controls.inert = $('strip-wrap').inert = false; }
  }
  bind('save-pdf', () => output('save')); bind('download-pdf', () => output('download')); bind('share-pdf', () => output('share'));
}
async function showLibrary(token) {
  const host = $('library');
  host.innerHTML = '<div class="library-bar"><p class="subtle">Saved PDFs on this device</p>' + btn('New scan','new-scan','primary','plus') + '</div><div class="library-grid" id="docs" aria-live="polite">Loading documents…</div>';
  async function replaceDraft(next) {
    if (state.pages.length && !await ask('Replace current draft?', 'Opening this scan replaces the working draft. Previously exported documents remain in My Scans.', 'Continue')) return;
    const old = state;
    state = next; state.step = next.pages.length ? 'Pages' : 'Camera'; replaceId = null;
    if (!await saveState({collect:true}) && storage.available()) { state = old; return; }
    thumbs.clear(); go(state.step, false);
  }
  bind('new-scan', () => replaceDraft(blank()));
  const docs = await storage.listDocuments();
  if (!alive(token)) return;
  const grid = $('docs'); grid.replaceChildren();
  if (!docs.length) {
    grid.innerHTML = '<div class="lib-empty">' + icon('library') + '<h2>No saved scans yet</h2><p class="subtle">Export a PDF to keep a copy here.</p></div>';
    return;
  }
  for (const doc of docs) {
    const card = document.createElement('article'); card.className = 'lib-card';
    card.innerHTML = '<img alt=""><div class="lib-info"><h3></h3><p class="library-meta"></p></div><div class="lib-actions"></div>';
    card.firstChild.src = scopeURL(doc.cover); card.querySelector('h3').textContent = doc.name;
    card.querySelector('p').textContent = [new Date(doc.date).toLocaleDateString(undefined, {day:'numeric', month:'short', year:'numeric'}),
      doc.count + (doc.count === 1 ? ' page' : ' pages'), readable(doc.size)].join(' · ');
    const file = new File([doc.pdf], doc.name + '.pdf', {type:'application/pdf'});
    function action(text, fn) {
      const b = document.createElement('button'); b.className = 'secondary'; b.textContent = text;
      b.onclick = () => { try { Promise.resolve(fn()).catch(fail); } catch (error) { fail(error); } }; card.lastChild.append(b); return b;
    }
    action('Open', () => replaceDraft(copy(doc.state)));
    action('Rename', async () => {
      const name = await ask('Rename scan', 'Choose a name for this document and future exports.', 'Rename', doc.name);
      if (!name) return;
      const renamed = {...doc, name, state:{...doc.state, name}};
      const oldName = state.name; if (state.id === doc.id) state.name = name;
      if (await saveState({document:renamed})) go('Library', false);
      else state.name = oldName;
    });
    action('Re-export', async () => notify(await deliver(file, 'save')));
    action('Download', async () => notify(await deliver(file, 'download')));
    const share = action('Share', async () => notify(await deliver(file, 'share')));
    share.disabled = !canShare(file); if (share.disabled) share.title = 'Use Download in this browser.';
    action('Delete', async () => {
      if (!await ask('Delete saved scan?', 'Remove “' + doc.name + '” from My Scans? Copies exported to your device are separate.', 'Delete scan')) return;
      if (await saveState({remove:doc.id, collect:true})) go('Library', false);
    });
    grid.append(card);
  }
}

async function offlineStatus() {
  const indicator = $('offline');
  if (!('serviceWorker' in navigator) || !window.isSecureContext) { indicator.textContent = 'Offline unavailable'; return; }
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    function watch(worker) {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'redundant' && !reg.active) {
          indicator.textContent = 'Offline setup failed'; report('Offline setup was interrupted. Reload online to retry.');
        }
      });
    }
    watch(reg.installing); reg.addEventListener('updatefound', () => watch(reg.installing));
    await navigator.serviceWorker.ready;
    indicator.textContent = 'Offline ready'; indicator.classList.add('ready');
  } catch { indicator.textContent = 'Offline unavailable'; }
}
async function start() {
  for (const node of document.querySelectorAll('[data-icon]')) node.innerHTML = icon(node.dataset.icon);
  $('home').onclick = e => { e.preventDefault(); go('Camera'); };
  $('library-btn').onclick = () => go(screen === 'Library' ? state.step : 'Library');
  $('manage').onclick = () => go('Pages');
  $('gallery').onchange = async () => { const file = $('gallery').files[0]; $('gallery').value = ''; if (file) await ingest(file); };
  offlineStatus();
  engine().then(() => { engineText = 'Scan engine ready'; window.dispatchEvent(new Event('engine-status')); })
    .catch(error => { engineText = error.message; window.dispatchEvent(new Event('engine-status')); fail(error); });
  try {
    const prior = await storage.initialize();
    if (prior) { state = prior; $('draft-status').textContent = 'Draft restored'; }
  } catch { lastStoreError = 'Local storage is unavailable. Your draft is temporary.'; }
  await go(state.step || 'Camera', false);
}
start().catch(fail);
