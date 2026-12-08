import {copy, validCorners} from './imaging.js';

export function mountCrop(host, surface, page, change) {
  const box = document.createElement('div');
  box.className = 'image-box';
  box.style.aspectRatio = surface.width + ' / ' + surface.height;
  box.append(surface);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 1 1'); svg.setAttribute('preserveAspectRatio', 'none');
  svg.classList.add('crop-overlay'); svg.setAttribute('aria-hidden', 'true');
  const mask = document.createElementNS(ns, 'path'), outline = document.createElementNS(ns, 'polygon');
  mask.setAttribute('fill-rule', 'evenodd'); mask.setAttribute('fill', '#13171385');
  outline.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(mask, outline); box.append(svg);
  const loupe = document.createElement('canvas');
  loupe.width = loupe.height = 156; loupe.className = 'loupe'; loupe.hidden = true;
  const buttons = [], names = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
  function paint() {
    const pairs = page.corners.map(p => p.join(','));
    outline.setAttribute('points', pairs.join(' '));
    mask.setAttribute('d', 'M0,0H1V1H0Z M' + pairs.join(' L') + 'Z');
    buttons.forEach((button, i) => {
      button.style.left = page.corners[i][0] * 100 + '%';
      button.style.top = page.corners[i][1] * 100 + '%';
    });
  }
  function place(index, x, y) {
    const pts = copy(page.corners);
    pts[index] = [x, y].map(value => Math.max(0, Math.min(1, value)));
    if (validCorners(pts)) { page.corners = pts; paint(); }
  }
  function magnify(index) {
    const [x, y] = page.corners[index];
    const size = Math.max(8, 55 * surface.width / box.clientWidth);
    const ctx = loupe.getContext('2d');
    ctx.fillStyle = '#272e2b'; ctx.fillRect(0, 0, 156, 156);
    ctx.drawImage(surface, x * surface.width - size / 2, y * surface.height - size / 2, size, size, 0, 0, 156, 156);
    ctx.strokeStyle = '#ff7841'; ctx.lineWidth = 2; ctx.beginPath();
    ctx.moveTo(60, 78); ctx.lineTo(96, 78); ctx.moveTo(78, 60); ctx.lineTo(78, 96); ctx.stroke();
    loupe.style.left = x > 0.5 ? '6px' : 'auto';
    loupe.style.right = x > 0.5 ? 'auto' : '6px'; loupe.hidden = false;
  }
  names.forEach((name, i) => {
    const button = document.createElement('button'); button.className = 'corner';
    button.setAttribute('aria-label', name + ' corner. Use arrow keys to move.');
    button.onpointerdown = event => {
      if (!event.isPrimary) return;
      button.setPointerCapture(event.pointerId); magnify(i);
    };
    button.onpointermove = event => {
      if (!button.hasPointerCapture(event.pointerId)) return;
      const r = box.getBoundingClientRect();
      place(i, (event.clientX - r.left) / r.width, (event.clientY - r.top) / r.height); magnify(i);
    };
    button.onpointerup = button.onpointercancel = event => {
      if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
    };
    button.onlostpointercapture = () => { loupe.hidden = true; change(); };
    button.onkeydown = event => {
      const d = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
      if (!d) return;
      event.preventDefault(); const step = event.shiftKey ? 0.015 : 0.002;
      place(i, page.corners[i][0] + step * d[0], page.corners[i][1] + step * d[1]); change();
    };
    buttons.push(button); box.append(button);
  });
  box.append(loupe); host.replaceChildren(box);
  function fit() {
    const r = host.getBoundingClientRect();
    box.style.width = Math.max(10, Math.min(r.width - 46, (r.height - 46) * surface.width / surface.height)) + 'px';
  }
  const observer = new ResizeObserver(fit); observer.observe(host);
  fit(); paint();
  return {paint, dispose: () => observer.disconnect()};
}
