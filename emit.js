/* The page title is drawn as light emitters. The pointer is the laser.
   Lit emitters fade at their own pace and send photons to the spectrum. */
(() => {
  const h1 = document.querySelector('h1'), head = document.querySelector('header');
  if (!h1 || !head || !document.createElement('canvas').getContext) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // fade time in seconds (slowed down, not to scale), lines as [nm, weight, width]
  const KIND = {
    er:   { tau: 2.4, l: [[1512,.35,2],[1522,.3,2],[1532,1,2],[1538,.5,2],[1549,.35,2],[1561,.22,2]] },
    tm:   { tau: 1.2, l: [[795,.95,2],[808,.7,2],[1205,.8,2],[1210,.5,2],[1406,.2,3],[1464,.3,3],[1492,.22,3],[1542,.35,3]] },
    inas: { tau: .45, l: [[1296,.4,2],[1304,1,2],[1311,.55,2],[1322,.3,2]] },
    gaas: { tau: .35, l: [[787,.55,1],[790,1,1],[794,.4,1]] }
  };
  const names = Object.keys(KIND), LO = 740, HI = 1600, BIN = 4, NB = (HI - LO) / BIN;
  const spec = document.querySelector('.spectrum');
  const cv = document.createElement('canvas'); cv.className = 'sky'; cv.setAttribute('aria-hidden', 'true');
  head.prepend(cv);
  const g = cv.getContext('2d');
  // False color: infrared wavelengths shifted into the visible, in order
  const RAMP = [[740,[160,105,255]],[800,[143,134,255]],[1000,[63,180,255]],[1200,[63,224,138]],[1300,[240,226,60]],[1400,[255,176,48]],[1460,[255,138,58]],[1535,[255,75,62]],[1600,[232,48,74]]];
  const rgb = nm => { let i = 1; while (i < RAMP.length - 1 && nm > RAMP[i][0]) i++; const [a, p] = RAMP[i - 1], [b, q] = RAMP[i], f = Math.max(0, Math.min(1, (nm - a) / (b - a))); return p.map((v, n) => Math.round(v + (q[n] - v) * f)); };
  const col = (nm, a = 1) => `rgba(${rgb(nm)},${a})`;
  const cache = {};
  const sprite = nm => {
    const key = Math.round(nm / 10) * 10; if (cache[key]) return cache[key];
    const s = document.createElement('canvas'); s.width = s.height = 64;
    const x = s.getContext('2d'), r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, '#fff'); r.addColorStop(.12, col(key)); r.addColorStop(.32, col(key, .36)); r.addColorStop(1, col(key, 0));
    x.fillStyle = r; x.fillRect(0, 0, 64, 64); return cache[key] = s;
  };
  let rows = 1, W, H, dots = [], step, box, sp, photons = [], hist = Object.fromEntries(names.map(k => [k, new Float32Array(NB)]));
  let laser = null, sweep = null, only = null, run = 0, last = 0, budget = 0;

  function build() {
    const R = head.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    W = R.width; H = R.height; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const st = getComputedStyle(h1), fs = parseFloat(st.fontSize);
    const t = document.createElement('canvas'); t.width = W; t.height = H;
    const x = t.getContext('2d', { willReadFrequently: true });
    x.font = `700 ${fs}px "Familjen Grotesk", system-ui, sans-serif`; x.textBaseline = 'alphabetic';
    box = null; const bases = [];
    const m = x.measureText('x'), mid = ((m.fontBoundingBoxAscent || fs * .8) - (m.fontBoundingBoxDescent || fs * .2)) / 2;
    for (const e of h1.children) {
      const r = e.getBoundingClientRect(), l = r.left - R.left, y = r.top - R.top;
      const base = y + r.height / 2 + mid; bases.push(base); 
      // Place each letter where the browser laid it out. Canvas letter spacing is missing in some versions of Safari.
      const T = e.firstChild, q = document.createRange();
      for (let i = 0; i < T.length; i++) { q.setStart(T, i); q.setEnd(T, i + 1); x.fillText(T.data[i], q.getBoundingClientRect().left - R.left, base); }
      box = box ? { l: Math.min(box.l, l), t: Math.min(box.t, y), r: Math.max(box.r, l + r.width), b: y + r.height } : { l, t: y, r: l + r.width, b: y + r.height };
    }
    const px = x.getImageData(0, 0, W, H).data, w = t.width;
    step = Math.max(2.7, fs / 31); dots = [];
    const line = (k, u) => { const L = KIND[k].l; u *= L.reduce((t, a) => t + a[1], 0); for (const a of L) if ((u -= a[1]) < 0) return a[0]; return L[0][0]; };
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const kind = () => { const k = names[(rnd() * 4) | 0]; return { k, nm: line(k, rnd()) }; };
    // Fit the dots to each stroke, row by row up from the baseline, so every letter has full, even edges
    const inset = step * .42, on = (X, Y) => px[(Y * w + X) * 4 + 3] > 120;
    const lines = [...new Set(bases.map(Math.round))]; rows = lines.length;
    for (const base of lines) for (let n = -Math.ceil(fs * .3 / step); n < fs * .85 / step; n++) {
      const y = base - inset - n * step, Y = Math.round(y);
      if (Y < 0 || Y >= t.height) continue;
      for (let a = 0; a < w; a++) if (on(a, Y)) {
        let b = a; while (b < w && on(b, Y)) b++;
        const len = b - a - 2 * inset, c = Math.max(0, Math.round(len / step));
        if (b - a > step * .5) for (let i = 0; i <= c; i++) {
          const X = c ? a + inset + len * i / c : (a + b) / 2;
          if (dots.some(d => (d.x - X) ** 2 + (d.y - y) ** 2 < (step * .74) ** 2)) continue; // no overlapping dots
          dots.push({ x: X + (rnd() - .5) * step * .22, y: y + (rnd() - .5) * step * .22, ...kind(), i: 0, r: step * (.33 + rnd() * .11), n: 1 });
        }
        a = b;
      }
    }
    const end = spec ? spec.getBoundingClientRect().top - R.top : H;
    for (let i = 0; i < W * end / 6500; i++) dots.push({ x: rnd() * W, y: rnd() * end, ...kind(), i: 0, r: .9, n: 0 });
    if (spec) { const r = spec.getBoundingClientRect(); sp = { t: r.top - R.top, h: r.height }; }
  }
  const pick = k => { // draw one wavelength from the emitter's lines
    const L = KIND[k].l; let u = Math.random() * L.reduce((s, a) => s + a[1], 0), a = L[0];
    for (a of L) if ((u -= a[1]) < 0) break;
    return a[0] + a[2] * Math.max(-6, Math.min(6, Math.tan(Math.PI * (Math.random() - .5))));
  };
  const X = nm => (nm - LO) / (HI - LO) * W;
  const count = (k, nm) => { const b = Math.floor((nm - LO) / BIN); if (b >= 0 && b < NB) hist[k][b]++; };

  function draw() {
    g.clearRect(0, 0, W, H);
    for (const d of dots) { g.globalAlpha = d.n ? .88 : .3; g.fillStyle = d.c || (d.c = col(d.nm)); g.beginPath(); g.arc(d.x, d.y, d.r, 0, 6.3); g.fill(); }
    g.globalCompositeOperation = 'lighter';
    if (laser) {
      const r = R0() * 1.5, q = g.createRadialGradient(laser.x, laser.y, 0, laser.x, laser.y, r);
      q.addColorStop(0, 'rgba(120,255,170,.34)'); q.addColorStop(.25, 'rgba(120,255,170,.11)'); q.addColorStop(1, 'rgba(120,255,170,0)');
      g.globalAlpha = 1; g.fillStyle = q; g.fillRect(laser.x - r, laser.y - r, 2 * r, 2 * r);
    }
    for (const d of dots) if (d.i > .02) { const s = (d.n ? step * 3.1 : 15) * (.55 + .45 * d.i); g.globalAlpha = Math.min(1, d.i * 1.1); g.drawImage(sprite(d.nm), d.x - s / 2, d.y - s / 2, s, s); }
    for (const p of photons) { const e = p.t * p.t, x = p.x + (p.X - p.x) * p.t, y = p.y + (sp.t + sp.h - p.y) * e; g.globalAlpha = .9; g.drawImage(sprite(p.nm), x - 5, y - 5, 10, 10); }
    g.globalCompositeOperation = 'source-over';
    if (sp) {
      const tot = new Float32Array(NB); let m = 14;
      for (const k of names) for (let b = 0; b < NB; b++) tot[b] += hist[k][b];
      for (const v of tot) m = Math.max(m, v);
      const bw = W / NB, base = new Float32Array(NB);
      for (const k of names) { g.globalAlpha = only && only !== k ? .25 : 1;
        for (let b = 0; b < NB; b++) if (hist[k][b]) { g.fillStyle = col(LO + (b + .5) * BIN); const h = hist[k][b] / m * sp.h * .94; g.fillRect(b * bw, sp.t + sp.h - base[b] - h, Math.max(1.5, bw - 1), h); base[b] += h; } }
    }
    g.globalAlpha = 1;
  }
  const R0 = () => Math.max(46, Math.min(105, W * .075));

  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
    if (sweep) { // one automatic raster scan on arrival
      sweep.t += dt / sweep.d;
      if (sweep.t >= 1) { sweep = null; laser = null; }
      else { const n = sweep.n, u = sweep.t * n, row = Math.floor(u), f = u - row, q = row % 2 ? 1 - f : f;
        const o = R0(); // start and end past the letters, so the last one is lit as fully as the rest
        laser = { x: box.l - o + (box.r - box.l + 2 * o) * q, y: box.t + (box.b - box.t) * (row + .5) / n }; }
    }
    const s2 = 2 * (R0() * .55) ** 2; let live = !!(laser || sweep || only || photons.length); const lit = [];
    for (const d of dots) {
      d.i *= Math.exp(-dt / KIND[d.k].tau);
      if (laser) { const q = ((d.x - laser.x) ** 2 + (d.y - laser.y) ** 2) / s2; if (q < 6) d.i = Math.max(d.i, Math.exp(-q)); }
      if (only === d.k) d.i = Math.max(d.i, .95);
      if (d.i > .02) { live = true; if (d.i > .15) lit.push(d); }
    }
    if (sp && lit.length) {
      budget += dt * Math.min(170, 25 + lit.length * .5);
      while (budget > 1) { budget--; const d = lit[(Math.random() * lit.length) | 0]; if (Math.random() < d.i && photons.length < 220) { const nm = pick(d.k); photons.push({ x: d.x, y: d.y, X: X(nm), nm, k: d.k, t: 0 }); } }
    }
    for (const p of photons) if ((p.t += dt / .8) >= 1) count(p.k, p.nm);
    photons = photons.filter(p => p.t < 1);
    draw();
    run = live ? requestAnimationFrame(frame) : 0;
  }
  const wake = () => { if (!run && !still) { last = performance.now(); run = requestAnimationFrame(frame); } };
  const scan = () => { sweep = { t: 0, n: rows, d: rows > 1 ? 3 : 2.4 }; wake(); };

  function start() {
    build(); document.documentElement.classList.add('lit');
    if (still) { for (const d of dots) d.i = .8; if (sp) for (const k of names) for (let i = 0; i < 900; i++) count(k, pick(k)); draw(); return; }
    scan();
    const aim = e => { const r = head.getBoundingClientRect(); sweep = null; laser = { x: e.clientX - r.left, y: e.clientY - r.top }; wake(); };
    head.addEventListener('pointermove', aim); head.addEventListener('pointerdown', aim);
    for (const n of ['pointerleave', 'pointercancel']) head.addEventListener(n, () => { laser = null; });
    document.querySelectorAll('[data-kind]').forEach(a => {
      const on = () => { only = a.dataset.kind; wake(); }, off = () => { only = null; };
      a.addEventListener('pointerenter', on); a.addEventListener('focus', on); a.addEventListener('pointerleave', off); a.addEventListener('blur', off);
    });
  }
  let ready = false;
  const go = () => { if (!ready) { ready = true; start(); } };
  document.fonts.load('700 80px "Familjen Grotesk"').then(go, go); setTimeout(go, 2500);
  let tm; addEventListener('resize', () => { clearTimeout(tm); tm = setTimeout(() => { if (!ready || (head.clientWidth === Math.round(W) && Math.abs(head.clientHeight - H) < 2)) return; photons = []; build(); if (still) for (const d of dots) d.i = .8; draw(); }, 150); });
})();
