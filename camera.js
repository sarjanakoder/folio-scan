import {icon} from './icons.js';
import {resize} from './imaging.js';

export function cameraScreen({stage, controls, pick, ingest, report, retake, cancel, engineStatus}) {
  let stream, video, opened = true, generation = 0, facing = 'environment', torch = false;
  const guide = '<span class="stage-label">' + icon('scan') + 'Framing guide</span><div class="guide-frame" aria-hidden="true"><div class="guide-paper"><div class="paper-band"></div><div class="paper-title"></div><div class="paper-sub"></div><div class="paper-lines"></div><div class="paper-sign"></div></div></div><p class="stage-caption">Keep all four corners in view</p>';
  stage.innerHTML = guide;
  controls.innerHTML = '<h2>' + (retake ? 'Replace this page' : 'Page source') + '</h2><p class="subtle">Photograph a document or choose a photo from your device.</p><div class="control-stack"><button id="shutter" class="primary">' + icon('camera') + 'Open camera</button><button id="upload" class="secondary">' + icon('upload') + 'Upload photo</button></div><div class="row" id="camera-tools" hidden><button class="secondary" id="switch">' + icon('switch') + 'Switch</button><button class="secondary" id="flash" hidden>' + icon('flash') + 'Flash off</button></div><p id="camera-status" class="footnote" role="status"></p><hr><div class="note">' + icon('shield') + '<span><strong>Private by design</strong>Your scans stay in this browser until you export them.</span></div>';
  const el = id => controls.querySelector('#' + id);
  const shutter = el('shutter'), tools = el('camera-tools'), flash = el('flash'), status = el('camera-status');
  status.textContent = engineStatus();
  let cameraNotice = false;
  const onEngine = () => { if (!cameraNotice) status.textContent = engineStatus(); };
  window.addEventListener('engine-status', onEngine);
  el('upload').onclick = pick;
  if (retake) {
    const back = document.createElement('button');
    back.className = 'text-button'; back.textContent = 'Cancel retake';
    back.onclick = cancel; controls.append(back);
  }
  function stop() {
    stream?.getTracks().forEach(t => t.stop());
    if (video) video.srcObject = null;
    video = null; stream = null; torch = false;
  }
  function idle() {
    stage.innerHTML = guide; tools.hidden = true; shutter.disabled = false;
    shutter.innerHTML = icon('camera') + 'Open camera';
  }
  async function open(deviceId) {
    const turn = ++generation; stop();
    shutter.disabled = true; tools.hidden = true; cameraNotice = true;
    status.textContent = 'Waiting for camera permission…';
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires HTTPS or localhost and a supported browser. You can upload a photo.');
      const camera = deviceId ? {deviceId: {exact: deviceId}} : {facingMode: {ideal: facing}};
      const next = await navigator.mediaDevices.getUserMedia({audio: false, video: {...camera, width: {ideal: 2500}, height: {ideal: 1900}}});
      if (!opened || turn !== generation) { next.getTracks().forEach(t => t.stop()); return; }
      stream = next;
      video = Object.assign(document.createElement('video'), {muted: true, autoplay: true, playsInline: true});
      stage.replaceChildren(video); video.srcObject = stream; await video.play();
      if (turn !== generation) return;
      const track = stream.getVideoTracks()[0];
      track.onended = () => { if (turn === generation) { stop(); idle(); status.textContent = 'Camera disconnected. Reopen it or upload a photo.'; } };
      // Some browsers expose the live stream while withholding device lists.
      const devices = await navigator.mediaDevices.enumerateDevices?.().catch(() => []) || [];
      if (turn !== generation) return;
      const cameras = devices.filter(d => d.kind === 'videoinput');
      flash.hidden = !track.getCapabilities?.().torch; flash.setAttribute('aria-pressed', 'false');
      flash.innerHTML = icon('flash') + 'Flash off'; tools.hidden = false;
      el('switch').disabled = cameras.length === 1;
      el('switch').onclick = () => {
        facing = facing === 'environment' ? 'user' : 'environment';
        const index = cameras.findIndex(d => d.deviceId === track.getSettings().deviceId);
        open(cameras.length ? cameras[(index + 1) % cameras.length].deviceId : undefined);
      };
      flash.onclick = async () => {
        try {
          await track.applyConstraints({advanced: [{torch: !torch}]});
          torch = !torch; flash.innerHTML = icon('flash') + (torch ? 'Flash on' : 'Flash off');
          flash.setAttribute('aria-pressed', String(torch));
        } catch { report('This camera could not change the flash setting.'); }
      };
      shutter.innerHTML = icon('camera') + 'Capture page'; shutter.disabled = false;
      report(''); status.textContent = 'Camera live · Frame the whole document.';
    } catch (error) {
      if (!opened || turn !== generation) return;
      stop(); idle();
      const messages = {NotAllowedError: 'Camera permission denied. Allow camera access in your browser settings or upload a photo.', NotFoundError: 'No camera found. Upload a photo to continue.', NotReadableError: 'Camera is busy. Close the other camera app or upload a photo.'};
      status.textContent = messages[error.name] || error.message; report(status.textContent);
    }
  }
  shutter.onclick = async () => {
    if (!stream) return open();
    if (!video?.videoWidth) { status.textContent = 'Waiting for the first camera frame…'; return; }
    shutter.disabled = true;
    const image = resize(video, video.videoWidth, video.videoHeight, 3200);
    try { await ingest(image); } finally { if (opened) shutter.disabled = false; }
  };
  function pause() {
    if (document.hidden && opened) { generation++; stop(); idle(); }
  }
  document.addEventListener('visibilitychange', pause);
  return () => {
    opened = false; generation++; stop();
    document.removeEventListener('visibilitychange', pause);
    window.removeEventListener('engine-status', onEngine);
  };
}
