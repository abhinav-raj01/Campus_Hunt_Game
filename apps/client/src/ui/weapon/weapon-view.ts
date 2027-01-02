/* Campus Hunt weapon view v1.1 (Account A), typed for @campus/client.
   const wv = createWeaponView(rootEl, { base: '/weapon/', onScope: t => {}, onReloaded: () => {}, debug: false });
   wv.fire() per shot | wv.setScoped(bool) | wv.reload(ms) | wv.layout() on resize | wv.destroy()
   Geometry: art canvas 2688x1512. Barrel tip (866,832); barrel axis points up-left at 206 deg, aimed at the screen centre. */

export interface WeaponViewSources {
  hip?: string;
  ads?: string;
  sheet?: string;
}

export interface WeaponViewConfig {
  base?: string;
  src?: WeaponViewSources;
  onScope?: (t: number) => void;
  onReloaded?: () => void;
  debug?: boolean;
}

export interface WeaponView {
  layout: () => void;
  fire: () => void;
  setScoped: (on: boolean) => void;
  isScoped: () => boolean;
  reload: (ms?: number) => boolean;
  cancelReload: () => void;
  isReloading: () => boolean;
  debug: (on: boolean) => void;
  destroy: () => void;
}

/** Creates the framework-free animated first-person weapon view inside `root`. */
export function createWeaponView(root: HTMLElement, cfg: WeaponViewConfig = {}): WeaponView {
  const base = cfg.base ?? "";
  const src = cfg.src ?? {};

  const MUZ = [866, 832] as const;
  const AXD = 206;
  const AX = (AXD * Math.PI) / 180;
  const UX = Math.cos(AX);
  const UY = Math.sin(AX);
  const HIP = { bb: [376, 654, 2195, 1512] as const, k: 0.9 };
  const ADS = { bb: [399, 620, 1712, 1512] as const, a: [1320.3, 737.3] as const, k: 1.5 };
  const F = 20;
  const C = 5;
  const FW = 640;
  const FH = 360;
  const AIM = 0.22;

  const calm = !!(
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  if (!document.getElementById("wv-style")) {
    const st = document.createElement("style");
    st.id = "wv-style";
    st.textContent =
      "@keyframes wvsway{from{transform:translate(0,0) rotate(0)}to{transform:translate(-.25vh,.35vh) rotate(.25deg)}}@media (prefers-reduced-motion:reduce){.wv-sway{animation:none!important}}";
    document.head.appendChild(st);
  }

  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    css?: string,
    parent?: HTMLElement,
  ): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (css) node.style.cssText = css;
    (parent ?? root).appendChild(node);
    return node;
  }

  const wrap = el("div", "position:absolute;inset:0;pointer-events:none;overflow:hidden");
  const sway = el(
    "div",
    "position:absolute;inset:0;animation:wvsway 3.8s ease-in-out infinite alternate;will-change:transform",
    wrap,
  );
  sway.className = "wv-sway";
  const rec = el(
    "div",
    "position:absolute;inset:0;transform-origin:85% 100%;will-change:transform",
    sway,
  );
  const hip = el(
    "img",
    "position:absolute;will-change:transform,opacity;transform-origin:30% 100%",
    rec,
  );
  hip.alt = "";
  hip.src = src.hip ?? `${base}rifle-hip.webp`;

  const ads = el("img", "position:absolute;opacity:0;will-change:transform,opacity", rec);
  ads.alt = "";
  ads.src = src.ads ?? `${base}rifle-ads.webp`;

  const rel = el("canvas", "position:absolute;opacity:0", rec);
  rel.width = FW;
  rel.height = FH;
  const ctx = rel.getContext("2d");
  const sheet = new Image();
  sheet.src = src.sheet ?? `${base}rifle-reload-sheet.webp`;

  const fx = el("div", "position:absolute;inset:0;pointer-events:none;overflow:hidden", wrap);
  const glow = el(
    "div",
    "position:absolute;left:0;top:0;opacity:0;border-radius:50%;background:radial-gradient(circle,rgba(255,170,60,.38),rgba(255,90,20,.14) 45%,rgba(255,60,0,0) 70%);will-change:transform,opacity",
    fx,
  );

  function rng(seed: number): () => number {
    let a = seed;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sprite(seed: number): HTMLCanvasElement {
    const c = el(
      "canvas",
      "position:absolute;left:0;top:0;width:256px;height:256px;opacity:0;transform-origin:60px 128px;mix-blend-mode:screen;will-change:transform,opacity",
      fx,
    );
    c.width = 256;
    c.height = 256;
    const g = c.getContext("2d");
    if (!g) return c;
    const r = rng(seed);
    g.globalCompositeOperation = "lighter";

    const gr = g.createRadialGradient(90, 128, 6, 90, 128, 120);
    gr.addColorStop(0, "rgba(255,190,70,.85)");
    gr.addColorStop(0.4, "rgba(255,100,20,.5)");
    gr.addColorStop(1, "rgba(180,20,0,0)");
    g.save();
    g.translate(90, 128);
    g.scale(1.15, 0.62);
    g.translate(-90, -128);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(90, 128, 120, 0, 6.2832);
    g.fill();
    g.restore();

    function ray(a: number, len: number, w: number) {
      if (!g) return;
      const bx = 60;
      const by = 128;
      const tx = bx + Math.cos(a) * len;
      const ty = by + Math.sin(a) * len;
      const nx = -Math.sin(a);
      const ny = Math.cos(a);
      const lg = g.createLinearGradient(bx, by, tx, ty);
      lg.addColorStop(0, "rgba(255,245,200,.95)");
      lg.addColorStop(0.35, "rgba(255,170,40,.85)");
      lg.addColorStop(0.8, "rgba(255,70,10,.5)");
      lg.addColorStop(1, "rgba(200,20,0,0)");
      g.fillStyle = lg;
      g.beginPath();
      g.moveTo(bx + nx * w, by + ny * w);
      g.lineTo(tx, ty);
      g.lineTo(bx - nx * w, by - ny * w);
      g.closePath();
      g.fill();
    }

    const n = 7 + ((r() * 4) | 0);
    for (let i = 0; i < n; i++) {
      const a = (r() - 0.5) * 1.7;
      ray(a, (Math.cos(a) * 0.6 + 0.4) * (90 + r() * 140), 5 + r() * 12);
    }
    ray(1.55 + r() * 0.3, 40 + r() * 30, 8);
    ray(-1.55 - r() * 0.3, 40 + r() * 30, 8);

    const cg = g.createRadialGradient(66, 128, 2, 66, 128, 46);
    cg.addColorStop(0, "rgba(255,255,240,1)");
    cg.addColorStop(0.3, "rgba(255,230,120,.95)");
    cg.addColorStop(0.7, "rgba(255,120,20,.5)");
    cg.addColorStop(1, "rgba(255,60,0,0)");
    g.fillStyle = cg;
    g.beginPath();
    g.arc(66, 128, 46, 0, 6.2832);
    g.fill();
    return c;
  }

  const sprites = [11, 23, 37, 59].map(sprite);
  let si = 0;
  const sparks: HTMLDivElement[] = [];
  const smokes: HTMLDivElement[] = [];
  for (let i = 0; i < 8; i++) {
    sparks.push(
      el(
        "div",
        "position:absolute;left:0;top:0;width:3px;height:3px;border-radius:50%;background:#FFD36A;box-shadow:0 0 6px 1px #FF7A1A;opacity:0;will-change:transform,opacity",
        fx,
      ),
    );
  }
  for (let i = 0; i < 3; i++) {
    smokes.push(
      el(
        "div",
        "position:absolute;left:0;top:0;border-radius:50%;opacity:0;background:radial-gradient(circle,rgba(200,210,220,.35),rgba(200,210,220,0) 70%);will-change:transform,opacity",
        fx,
      ),
    );
  }

  const dbg = el("div", `position:absolute;inset:0;display:${cfg.debug ? "block" : "none"}`, wrap);

  let W = 0;
  let H = 0;
  let s = 0;
  let dx = 0;
  let dy = 0;
  let mux = 0;
  let muy = 0;
  let kick = 0;
  let tgt = 0;
  let e = 0;
  let ee = 0;
  let relA = 0;
  let reloading = false;
  let rStart = 0;
  let rMs = 2600;
  let lastF = -1;
  let shots = 0;
  let spi = 0;
  let smi = 0;
  let raf = 0;
  let last = performance.now();
  let lastKick = -1;

  function place(node: HTMLElement, x: number, y: number, w: number) {
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    node.style.width = `${w}px`;
  }

  function layout(): void {
    W = root.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 0);
    H = root.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 0);
    s = (H / 1512) * HIP.k;
    const cx = W / 2;
    const cy = H / 2;
    mux = cx - AIM * H * UX;
    muy = cy - AIM * H * UY;
    dx = mux - cx - (MUZ[0] - 1344) * s;
    dy = muy - H - (MUZ[1] - 1512) * s;

    const b = HIP.bb;
    place(hip, cx + (b[0] - 1344) * s + dx, H + (b[1] - 1512) * s + dy, (b[2] - b[0]) * s);

    const sa = (H / 1512) * ADS.k;
    const a = ADS.a;
    const c = ADS.bb;
    place(ads, cx + (c[0] - a[0]) * sa, cy + (c[1] - a[1]) * sa, (c[2] - c[0]) * sa);
    ads.style.transformOrigin = `${((a[0] - c[0]) / (c[2] - c[0])) * 100}% ${((a[1] - c[1]) / (c[3] - c[1])) * 100}%`;

    const rw = 2688 * s;
    rel.style.width = `${rw}px`;
    rel.style.height = `${(rw * 1512) / 2688}px`;
    rel.style.left = `${cx - 1344 * s + dx}px`;
    rel.style.top = `${H - 1512 * s + dy}px`;

    const gs = H * 0.9;
    glow.style.width = glow.style.height = `${gs}px`;
    glow.dataset.s = String(gs);

    const smSize = H * 0.07;
    smokes.forEach((m) => {
      m.style.width = m.style.height = `${smSize}px`;
    });

    dbg.innerHTML = `<svg width="${W}" height="${H}" style="position:absolute;left:0;top:0"><line x1="${mux}" y1="${muy}" x2="${cx + UX * H * 0.35}" y2="${cy + UY * H * 0.35}" stroke="#FFB020" stroke-width="1.5" stroke-dasharray="6 4"/><circle cx="${mux}" cy="${muy}" r="5" fill="none" stroke="#FFB020"/><circle cx="${cx}" cy="${cy}" r="${H * 0.075}" fill="none" stroke="#fff"/></svg>`;
    applyScope();
  }

  function sm(a: number, b: number, x: number): number {
    const clamped = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return clamped * clamped * (3 - 2 * clamped);
  }

  function ease(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function applyScope() {
    ee = ease(e);
    const ho = 1 - sm(0.25, 0.6, ee);
    const ao = sm(0.35, 0.75, ee);
    const k = 1 - relA;
    hip.style.opacity = String(ho * k);
    ads.style.opacity = String(ao * k);
    hip.style.transform = `translate3d(${-0.3 * H * ee}px,${-0.03 * H * ee}px,0) scale(${1 + 0.12 * ee})`;
    ads.style.transform = `translate3d(0,${(1 - ee) * 0.16 * H}px,0) scale(${0.86 + 0.14 * ee})`;
    rel.style.opacity = String(relA);
    cfg.onScope?.(ee);
  }

  function applyKick() {
    const q = Math.round(kick * 1000);
    if (q === lastKick) return;
    lastKick = q;
    const f = 1 - 0.55 * ee;
    rec.style.transform = kick
      ? `translate3d(${kick * 0.01 * H * f}px,${kick * 0.016 * H * f}px,0) rotate(${-kick * 1.2 * f}deg)`
      : "";
  }

  function frame(now: number) {
    const dt = Math.min(64, now - last);
    last = now;
    if (kick > 0.002) kick *= Math.exp(-dt / 60);
    else kick = 0;
    applyKick();

    if (e !== tgt) {
      const st = dt / 260;
      e = tgt > e ? Math.min(tgt, e + st) : Math.max(tgt, e - st);
      applyScope();
    }

    const rt = reloading ? 1 : 0;
    if (relA !== rt) {
      const rs = dt / 110;
      relA = rt > relA ? Math.min(rt, relA + rs) : Math.max(rt, relA - rs);
      applyScope();
    }

    if (reloading) {
      const p = Math.min(1, (now - rStart) / rMs);
      const f = p * (F - 1);
      const i = Math.floor(f);
      const fr = f - i;
      const key = Math.round(f * 40);
      if (key !== lastF && ctx) {
        lastF = key;
        ctx.clearRect(0, 0, FW, FH);
        ctx.globalAlpha = 1;
        ctx.drawImage(sheet, (i % C) * FW, ((i / C) | 0) * FH, FW, FH, 0, 0, FW, FH);
        if (i < F - 1 && fr > 0.02) {
          ctx.globalAlpha = fr;
          ctx.drawImage(sheet, ((i + 1) % C) * FW, (((i + 1) / C) | 0) * FH, FW, FH, 0, 0, FW, FH);
          ctx.globalAlpha = 1;
        }
      }
      if (p >= 1) {
        reloading = false;
        cfg.onReloaded?.();
      }
    }

    raf = requestAnimationFrame(frame);
  }

  function fire(): void {
    if (reloading) return;
    shots++;
    kick = Math.min(1, kick + 0.4);
    const sco = ee > 0.5;
    const x = sco ? W / 2 : mux + UX * 0.012 * H;
    const y = sco ? H / 2 : muy + UY * 0.012 * H;
    const rot = sco ? -90 : AXD;
    const sc = (sco ? 0.55 : 1) * H * 0.0016 * (0.85 + Math.random() * 0.4);
    const fy = Math.random() < 0.5 ? 1 : -1;
    const sp = sprites[si++ & 3]!;
    const bt = `translate(${x - 60}px,${y - 128}px) rotate(${rot}deg) scale(${sc},${sc * fy})`;
    sp.animate?.(
      [
        { opacity: 1, transform: `${bt} scale(.7)` },
        { opacity: 1, offset: 0.35, transform: `${bt} scale(1.05)` },
        { opacity: 0, transform: `${bt} scale(1.25)` },
      ],
      { duration: 75, easing: "ease-out" },
    );

    const gs = Number(glow.dataset.s) || H * 0.9;
    glow.animate?.(
      [
        { opacity: sco ? 0.5 : 1, transform: `translate(${x - gs / 2}px,${y - gs / 2}px)` },
        { opacity: 0, transform: `translate(${x - gs / 2}px,${y - gs / 2}px)` },
      ],
      { duration: 95, easing: "ease-out" },
    );

    if (calm) return;

    const ns = sco ? 2 : 4;
    for (let i = 0; i < ns; i++) {
      const a = (sco ? -1.57 : AX) + (Math.random() - 0.5) * 1.2;
      const d = H * (0.08 + Math.random() * 0.2);
      const n = sparks[spi++ & 7]!;
      n.animate?.(
        [
          { opacity: 1, transform: `translate(${x}px,${y}px)` },
          {
            opacity: 0,
            transform: `translate(${x + Math.cos(a) * d}px,${y + Math.sin(a) * d + H * 0.05}px)`,
          },
        ],
        { duration: 140 + Math.random() * 140, easing: "cubic-bezier(.2,.7,.3,1)" },
      );
    }

    if (shots % 3 === 1) {
      const m = smokes[smi++ % 3]!;
      const ms = H * 0.035;
      const d2: readonly [number, number] = sco ? [0, -H * 0.1] : [UX * H * 0.1, UY * H * 0.1];
      m.animate?.(
        [
          { opacity: 0.55, transform: `translate(${x - ms}px,${y - ms}px) scale(.8)` },
          {
            opacity: 0,
            transform: `translate(${x - ms + d2[0]}px,${y - ms + d2[1]}px) scale(2.6)`,
          },
        ],
        { duration: 520, easing: "ease-out" },
      );
    }
  }

  function setScoped(on: boolean): void {
    if (on && reloading) return;
    tgt = on ? 1 : 0;
  }

  function reload(ms?: number): boolean {
    if (reloading) return false;
    tgt = 0;
    reloading = true;
    rMs = typeof ms === "number" && Number.isFinite(ms) ? Math.max(1, ms) : 2600;
    rStart = performance.now();
    lastF = -1;
    return true;
  }

  function cancelReload(): void {
    reloading = false;
  }

  layout();
  raf = requestAnimationFrame(frame);

  return {
    layout,
    fire,
    setScoped,
    isScoped: () => tgt === 1,
    reload,
    cancelReload,
    isReloading: () => reloading,
    debug: (on: boolean) => {
      dbg.style.display = on ? "block" : "none";
    },
    destroy: () => {
      cancelAnimationFrame(raf);
      cfg.onScope?.(0);
      wrap.remove();
    },
  };
}
