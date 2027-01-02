/* Campus Hunt weapon view v1.1 (Account A). Framework-free; D wraps it in a component.
   const wv = createWeaponView(rootEl, { base:'/weapon/', onScope:t=>{}, onReloaded:()=>{}, debug:false });
   wv.fire() per shot | wv.setScoped(bool) | wv.reload(ms) | wv.layout() on resize | wv.destroy()
   Geometry: art canvas 2688x1512. Barrel tip (866,832); barrel axis points up-left at 206 deg, aimed at the screen centre. */
function createWeaponView(root, cfg) {
  cfg = cfg || {};
  var base = cfg.base || '', SRC = cfg.src || {};
  var MUZ = [866, 832], AXD = 206, AX = AXD * Math.PI / 180, UX = Math.cos(AX), UY = Math.sin(AX);
  var HIP = { bb: [376, 654, 2195, 1512], k: 0.9 }, ADS = { bb: [399, 620, 1712, 1512], a: [1320.3, 737.3], k: 1.5 };
  var F = 20, C = 5, FW = 640, FH = 360, AIM = 0.22;
  var calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (!document.getElementById('wv-style')) {
    var st = document.createElement('style'); st.id = 'wv-style';
    st.textContent = '@keyframes wvsway{from{transform:translate(0,0) rotate(0)}to{transform:translate(-.25vh,.35vh) rotate(.25deg)}}@media (prefers-reduced-motion:reduce){.wv-sway{animation:none!important}}';
    document.head.appendChild(st);
  }
  function el(t, css, p) { var e = document.createElement(t); if (css) e.style.cssText = css; (p || root).appendChild(e); return e; }
  var wrap = el('div', 'position:absolute;inset:0;pointer-events:none;overflow:hidden');
  var sway = el('div', 'position:absolute;inset:0;animation:wvsway 3.8s ease-in-out infinite alternate;will-change:transform', wrap); sway.className = 'wv-sway';
  var rec = el('div', 'position:absolute;inset:0;transform-origin:85% 100%;will-change:transform', sway);
  var hip = el('img', 'position:absolute;will-change:transform,opacity;transform-origin:30% 100%', rec); hip.alt = ''; hip.src = SRC.hip || base + 'rifle-hip.webp';
  var ads = el('img', 'position:absolute;opacity:0;will-change:transform,opacity', rec); ads.alt = ''; ads.src = SRC.ads || base + 'rifle-ads.webp';
  var rel = el('canvas', 'position:absolute;opacity:0', rec); rel.width = FW; rel.height = FH;
  var ctx = rel.getContext('2d'), sheet = new Image(); sheet.src = SRC.sheet || base + 'rifle-reload-sheet.webp';
  var fx = el('div', 'position:absolute;inset:0;pointer-events:none;overflow:hidden', wrap);
  var glow = el('div', 'position:absolute;left:0;top:0;opacity:0;border-radius:50%;background:radial-gradient(circle,rgba(255,170,60,.38),rgba(255,90,20,.14) 45%,rgba(255,60,0,0) 70%);will-change:transform,opacity', fx);
  function rng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function sprite(seed) {
    var c = el('canvas', 'position:absolute;left:0;top:0;width:256px;height:256px;opacity:0;transform-origin:60px 128px;mix-blend-mode:screen;will-change:transform,opacity', fx);
    c.width = c.height = 256; var g = c.getContext('2d'), r = rng(seed); g.globalCompositeOperation = 'lighter';
    var gr = g.createRadialGradient(90, 128, 6, 90, 128, 120); gr.addColorStop(0, 'rgba(255,190,70,.85)'); gr.addColorStop(.4, 'rgba(255,100,20,.5)'); gr.addColorStop(1, 'rgba(180,20,0,0)');
    g.save(); g.translate(90, 128); g.scale(1.15, .62); g.translate(-90, -128); g.fillStyle = gr; g.beginPath(); g.arc(90, 128, 120, 0, 6.2832); g.fill(); g.restore();
    function ray(a, len, w) {
      var bx = 60, by = 128, tx = bx + Math.cos(a) * len, ty = by + Math.sin(a) * len, nx = -Math.sin(a), ny = Math.cos(a);
      var lg = g.createLinearGradient(bx, by, tx, ty); lg.addColorStop(0, 'rgba(255,245,200,.95)'); lg.addColorStop(.35, 'rgba(255,170,40,.85)'); lg.addColorStop(.8, 'rgba(255,70,10,.5)'); lg.addColorStop(1, 'rgba(200,20,0,0)');
      g.fillStyle = lg; g.beginPath(); g.moveTo(bx + nx * w, by + ny * w); g.lineTo(tx, ty); g.lineTo(bx - nx * w, by - ny * w); g.closePath(); g.fill();
    }
    var n = 7 + (r() * 4 | 0); for (var i = 0; i < n; i++) { var a = (r() - .5) * 1.7; ray(a, (Math.cos(a) * .6 + .4) * (90 + r() * 140), 5 + r() * 12); }
    ray(1.55 + r() * .3, 40 + r() * 30, 8); ray(-1.55 - r() * .3, 40 + r() * 30, 8);
    var cg = g.createRadialGradient(66, 128, 2, 66, 128, 46); cg.addColorStop(0, 'rgba(255,255,240,1)'); cg.addColorStop(.3, 'rgba(255,230,120,.95)'); cg.addColorStop(.7, 'rgba(255,120,20,.5)'); cg.addColorStop(1, 'rgba(255,60,0,0)');
    g.fillStyle = cg; g.beginPath(); g.arc(66, 128, 46, 0, 6.2832); g.fill(); return c;
  }
  var sprites = [11, 23, 37, 59].map(sprite), si = 0;
  var sparks = [], smokes = [], i2;
  for (i2 = 0; i2 < 8; i2++) sparks.push(el('div', 'position:absolute;left:0;top:0;width:3px;height:3px;border-radius:50%;background:#FFD36A;box-shadow:0 0 6px 1px #FF7A1A;opacity:0;will-change:transform,opacity', fx));
  for (i2 = 0; i2 < 3; i2++) smokes.push(el('div', 'position:absolute;left:0;top:0;border-radius:50%;opacity:0;background:radial-gradient(circle,rgba(200,210,220,.35),rgba(200,210,220,0) 70%);will-change:transform,opacity', fx));
  var dbg = el('div', 'position:absolute;inset:0;display:none', wrap);
  var W = 0, H = 0, s = 0, dx = 0, dy = 0, mux = 0, muy = 0, kick = 0, tgt = 0, e = 0, ee = 0, relA = 0, reloading = false, rStart = 0, rMs = 2600, lastF = -1, shots = 0, spi = 0, smi = 0, raf = 0, last = performance.now(), lastKick = -1;
  function place(n, x, y, w) { n.style.left = x + 'px'; n.style.top = y + 'px'; n.style.width = w + 'px'; }
  function layout() {
    W = root.clientWidth || innerWidth; H = root.clientHeight || innerHeight; s = H / 1512 * HIP.k;
    var cx = W / 2, cy = H / 2; mux = cx - AIM * H * UX; muy = cy - AIM * H * UY;
    dx = mux - cx - (MUZ[0] - 1344) * s; dy = muy - H - (MUZ[1] - 1512) * s;
    var b = HIP.bb; place(hip, cx + (b[0] - 1344) * s + dx, H + (b[1] - 1512) * s + dy, (b[2] - b[0]) * s);
    var sa = H / 1512 * ADS.k, a = ADS.a, c = ADS.bb; place(ads, cx + (c[0] - a[0]) * sa, cy + (c[1] - a[1]) * sa, (c[2] - c[0]) * sa);
    ads.style.transformOrigin = ((a[0] - c[0]) / (c[2] - c[0]) * 100) + '% ' + ((a[1] - c[1]) / (c[3] - c[1]) * 100) + '%';
    var rw = 2688 * s; rel.style.width = rw + 'px'; rel.style.height = (rw * 1512 / 2688) + 'px'; rel.style.left = (cx - 1344 * s + dx) + 'px'; rel.style.top = (H - 1512 * s + dy) + 'px';
    var gs = H * .9; glow.style.width = glow.style.height = gs + 'px'; glow.dataset.s = gs;
    var sm = H * .07; smokes.forEach(function (m) { m.style.width = m.style.height = sm + 'px'; });
    dbg.innerHTML = '<svg width="' + W + '" height="' + H + '" style="position:absolute;left:0;top:0"><line x1="' + mux + '" y1="' + muy + '" x2="' + (cx + UX * H * .35) + '" y2="' + (cy + UY * H * .35) + '" stroke="#FFB020" stroke-width="1.5" stroke-dasharray="6 4"/><circle cx="' + mux + '" cy="' + muy + '" r="5" fill="none" stroke="#FFB020"/><circle cx="' + cx + '" cy="' + cy + '" r="' + H * .075 + '" fill="none" stroke="#fff"/></svg>';
    applyScope();
  }
  function sm(a, b, x) { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); }
  function ease(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function applyScope() {
    ee = ease(e);
    var ho = 1 - sm(.25, .6, ee), ao = sm(.35, .75, ee), k = 1 - relA;
    hip.style.opacity = ho * k; ads.style.opacity = ao * k;
    hip.style.transform = 'translate3d(' + (-.30 * H * ee) + 'px,' + (-.03 * H * ee) + 'px,0) scale(' + (1 + .12 * ee) + ')';
    ads.style.transform = 'translate3d(0,' + ((1 - ee) * .16 * H) + 'px,0) scale(' + (.86 + .14 * ee) + ')';
    rel.style.opacity = relA; if (cfg.onScope) cfg.onScope(ee);
  }
  function applyKick() {
    var q = Math.round(kick * 1000); if (q === lastKick) return; lastKick = q; var f = 1 - .55 * ee;
    rec.style.transform = kick ? 'translate3d(' + (kick * .010 * H * f) + 'px,' + (kick * .016 * H * f) + 'px,0) rotate(' + (-kick * 1.2 * f) + 'deg)' : '';
  }
  function frame(now) {
    var dt = Math.min(64, now - last); last = now;
    if (kick > .002) kick *= Math.exp(-dt / 60); else kick = 0; applyKick();
    if (e !== tgt) { var st = dt / 260; e = tgt > e ? Math.min(tgt, e + st) : Math.max(tgt, e - st); applyScope(); }
    var rt = reloading ? 1 : 0; if (relA !== rt) { var rs = dt / 110; relA = rt > relA ? Math.min(rt, relA + rs) : Math.max(rt, relA - rs); applyScope(); }
    if (reloading) {
      var p = Math.min(1, (now - rStart) / rMs), f = p * (F - 1), i = Math.floor(f), fr = f - i, key = Math.round(f * 40);
      if (key !== lastF) { lastF = key; ctx.clearRect(0, 0, FW, FH); ctx.globalAlpha = 1; ctx.drawImage(sheet, (i % C) * FW, ((i / C) | 0) * FH, FW, FH, 0, 0, FW, FH);
        if (i < F - 1 && fr > .02) { ctx.globalAlpha = fr; ctx.drawImage(sheet, ((i + 1) % C) * FW, (((i + 1) / C) | 0) * FH, FW, FH, 0, 0, FW, FH); ctx.globalAlpha = 1; } }
      if (p >= 1) { reloading = false; if (cfg.onReloaded) cfg.onReloaded(); }
    }
    raf = requestAnimationFrame(frame);
  }
  function fire() {
    if (reloading) return; shots++; kick = Math.min(1, kick + .4);
    var sco = ee > .5, x = sco ? W / 2 : mux + UX * .012 * H, y = sco ? H / 2 : muy + UY * .012 * H, rot = sco ? -90 : AXD;
    var sc = (sco ? .55 : 1) * H * .0016 * (.85 + Math.random() * .4), fy = Math.random() < .5 ? 1 : -1, sp = sprites[si++ & 3];
    var bt = 'translate(' + (x - 60) + 'px,' + (y - 128) + 'px) rotate(' + rot + 'deg) scale(' + sc + ',' + (sc * fy) + ')';
    sp.animate([{ opacity: 1, transform: bt + ' scale(.7)' }, { opacity: 1, offset: .35, transform: bt + ' scale(1.05)' }, { opacity: 0, transform: bt + ' scale(1.25)' }], { duration: 75, easing: 'ease-out' });
    var gs = +glow.dataset.s || H * .9; glow.animate([{ opacity: sco ? .5 : 1, transform: 'translate(' + (x - gs / 2) + 'px,' + (y - gs / 2) + 'px)' }, { opacity: 0, transform: 'translate(' + (x - gs / 2) + 'px,' + (y - gs / 2) + 'px)' }], { duration: 95, easing: 'ease-out' });
    if (calm) return;
    var ns = sco ? 2 : 4;
    for (var i = 0; i < ns; i++) {
      var a = (sco ? -1.57 : AX) + (Math.random() - .5) * 1.2, d = H * (.08 + Math.random() * .2), n = sparks[spi++ & 7];
      n.animate([{ opacity: 1, transform: 'translate(' + x + 'px,' + y + 'px)' }, { opacity: 0, transform: 'translate(' + (x + Math.cos(a) * d) + 'px,' + (y + Math.sin(a) * d + H * .05) + 'px)' }], { duration: 140 + Math.random() * 140, easing: 'cubic-bezier(.2,.7,.3,1)' });
    }
    if (shots % 3 === 1) {
      var m = smokes[smi++ % 3], ms = H * .035, d2 = sco ? [0, -H * .1] : [UX * H * .1, UY * H * .1];
      m.animate([{ opacity: .55, transform: 'translate(' + (x - ms) + 'px,' + (y - ms) + 'px) scale(.8)' }, { opacity: 0, transform: 'translate(' + (x - ms + d2[0]) + 'px,' + (y - ms + d2[1]) + 'px) scale(2.6)' }], { duration: 520, easing: 'ease-out' });
    }
  }
  function setScoped(on) { if (on && reloading) return; tgt = on ? 1 : 0; }
  function reload(ms) { if (reloading) return false; tgt = 0; reloading = true; rMs = ms || 2600; rStart = performance.now(); lastF = -1; return true; }
  function cancelReload() { reloading = false; }
  layout(); raf = requestAnimationFrame(frame);
  return { layout: layout, fire: fire, setScoped: setScoped, isScoped: function () { return tgt === 1; }, reload: reload, cancelReload: cancelReload, isReloading: function () { return reloading; }, debug: function (on) { dbg.style.display = on ? 'block' : 'none'; }, destroy: function () { cancelAnimationFrame(raf); wrap.remove(); } };
}
