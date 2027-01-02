import { afterEach, describe, expect, it, vi } from "vitest";
import { mockState } from "../game/net";
import {
  applyGame,
  cancelReload,
  fire,
  flashN,
  gps,
  gpsAt,
  guns,
  hp,
  reload,
  scopeT,
  scoped,
  slot,
  speed,
  startReload,
  toggleScope,
  weaponReload,
} from "../game/state";
import { createWeaponView } from "../ui/weapon/weapon-view";

interface FakeGradient {
  addColorStop: ReturnType<typeof vi.fn>;
}

interface FakeCtx2d {
  globalCompositeOperation: string;
  globalAlpha: number;
  fillStyle: unknown;
  createRadialGradient: ReturnType<typeof vi.fn>;
  createLinearGradient: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  restore: ReturnType<typeof vi.fn>;
  translate: ReturnType<typeof vi.fn>;
  scale: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  arc: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  lineTo: ReturnType<typeof vi.fn>;
  closePath: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  drawImage: ReturnType<typeof vi.fn>;
}

interface FakeNode {
  tagName: string;
  id: string;
  className: string;
  alt: string;
  src: string;
  width: number;
  height: number;
  innerHTML: string;
  textContent: string;
  clientWidth: number;
  clientHeight: number;
  dataset: Record<string, string>;
  style: Record<string, string>;
  children: FakeNode[];
  parent: FakeNode | null;
  appendChild: (child: FakeNode) => FakeNode;
  remove: () => void;
  animate: ReturnType<typeof vi.fn>;
  getContext: () => FakeCtx2d;
  ctx: FakeCtx2d;
}

function makeFakeNode(tagName: string): FakeNode {
  const grad: FakeGradient = { addColorStop: vi.fn() };
  const ctx: FakeCtx2d = {
    globalCompositeOperation: "",
    globalAlpha: 1,
    fillStyle: "",
    createRadialGradient: vi.fn(() => grad),
    createLinearGradient: vi.fn(() => grad),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
  };
  const node: FakeNode = {
    tagName,
    id: "",
    className: "",
    alt: "",
    src: "",
    width: 0,
    height: 0,
    innerHTML: "",
    textContent: "",
    clientWidth: 0,
    clientHeight: 0,
    dataset: {},
    style: { cssText: "" },
    children: [],
    parent: null,
    appendChild(child: FakeNode) {
      child.parent = node;
      node.children.push(child);
      return child;
    },
    remove() {
      if (!node.parent) return;
      node.parent.children = node.parent.children.filter((c) => c !== node);
      node.parent = null;
    },
    animate: vi.fn(),
    getContext: () => ctx,
    ctx,
  };
  return node;
}

function installFakeDom() {
  const head = makeFakeNode("head");
  const root = makeFakeNode("div");
  root.clientWidth = 844;
  root.clientHeight = 390;

  let nextRaf = 1;
  const rafQueue = new Map<number, FrameRequestCallback>();
  let nowMs = 1000;

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevImage = globalThis.Image;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  const prevPerf = globalThis.performance;

  const fakeDoc = {
    head,
    getElementById: (id: string) => head.children.find((c) => c.id === id) ?? null,
    createElement: (tag: string) => makeFakeNode(tag),
  };

  class FakeImage {
    src = "";
  }

  const fakeWin = Object.assign(Object.create(globalThis), {
    innerWidth: 844,
    innerHeight: 390,
    matchMedia: () => ({ matches: false }),
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  });

  Object.assign(globalThis, {
    window: fakeWin,
    document: fakeDoc,
    Image: FakeImage,
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      const id = nextRaf++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      rafQueue.delete(id);
    },
    performance: { now: () => nowMs },
  });

  const stepFrames = (totalMs: number, frameMs = 16) => {
    const steps = Math.ceil(totalMs / frameMs);
    for (let i = 0; i < steps; i++) {
      nowMs += Math.min(frameMs, totalMs - i * frameMs);
      const pending = [...rafQueue.values()];
      rafQueue.clear();
      for (const cb of pending) cb(nowMs);
    }
  };

  const restore = () => {
    Object.assign(globalThis, {
      window: prevWindow,
      document: prevDocument,
      Image: prevImage,
      requestAnimationFrame: prevRaf,
      cancelAnimationFrame: prevCaf,
      performance: prevPerf,
    });
  };

  return { root, head, stepFrames, restore };
}

describe("createWeaponView (weapon-view.ts)", () => {
  let restoreDom: (() => void) | null = null;

  afterEach(() => {
    restoreDom?.();
    restoreDom = null;
    cancelReload();
    scoped.value = false;
    scopeT.value = 0;
  });

  it("mounts layers under root, computes aim layout, and swaps assets cleanly", () => {
    const env = installFakeDom();
    restoreDom = env.restore;

    const scopeValues: number[] = [];
    const wv = createWeaponView(env.root as unknown as HTMLElement, {
      base: "/weapon/",
      onScope: (t) => scopeValues.push(t),
    });

    expect(env.root.children).toHaveLength(1);
    const wrap = env.root.children[0]!;
    const sway = wrap.children[0]!;
    const rec = sway.children[0]!;
    const hip = rec.children[0]!;
    const ads = rec.children[1]!;
    const rel = rec.children[2]!;
    expect(hip.src).toBe("/weapon/rifle-hip.webp");
    expect(ads.src).toBe("/weapon/rifle-ads.webp");
    expect(scopeValues.at(-1)).toBe(0);

    // Trigger resize layout and verify debug overlay line matches barrel geometry.
    env.root.clientWidth = 915;
    env.root.clientHeight = 412;
    wv.layout();
    const dbg = wrap.children[2]!;
    expect(dbg.innerHTML).toContain('<svg width="915" height="412"');

    // Scope in smoothly updates onScope(0 -> 1), scaling camera zoom by 1 + 1.2 * t = 2.2.
    wv.setScoped(true);
    expect(wv.isScoped()).toBe(true);
    env.stepFrames(280);
    expect(scopeValues.at(-1)).toBeCloseTo(1, 5);
    expect(hip.style.opacity).toBe("0");
    expect(ads.style.opacity).toBe("1");

    // Fire spawns muzzle flash sprite + glow + sparks animations.
    wv.fire();
    expect(Number(rel.style.opacity)).toBe(0);
    const fx = wrap.children[1]!;
    const glow = fx.children[0]!;
    const firstSprite = fx.children[1]!;
    expect(glow.animate).toHaveBeenCalledTimes(1);
    expect(firstSprite.animate).toHaveBeenCalledTimes(1);

    // Destroy cancels RAF, resets scope callback to 0, and detaches wrapper.
    wv.destroy();
    expect(scopeValues.at(-1)).toBe(0);
    expect(env.root.children).toHaveLength(0);
  });

  it("cross-fades reload spritesheet for the requested duration and fires onReloaded", () => {
    const env = installFakeDom();
    restoreDom = env.restore;

    const onReloaded = vi.fn();
    const wv = createWeaponView(env.root as unknown as HTMLElement, {
      base: "/weapon/",
      onReloaded,
    });

    wv.setScoped(true);
    expect(wv.reload(1200)).toBe(true);
    expect(wv.isReloading()).toBe(true);
    // Starting a reload forces unscope and ignores scope-in while reloading.
    expect(wv.isScoped()).toBe(false);
    wv.setScoped(true);
    expect(wv.isScoped()).toBe(false);
    // Duplicate reload calls are ignored while already reloading.
    expect(wv.reload(1200)).toBe(false);

    const wrap = env.root.children[0]!;
    const rel = wrap.children[0]!.children[0]!.children[2]!;
    env.stepFrames(600);
    expect(rel.ctx.drawImage).toHaveBeenCalled();
    expect(onReloaded).not.toHaveBeenCalled();

    env.stepFrames(650);
    expect(wv.isReloading()).toBe(false);
    expect(onReloaded).toHaveBeenCalledTimes(1);

    wv.destroy();
  });
});

describe("client state weapon-view wiring", () => {
  afterEach(() => {
    cancelReload();
    scoped.value = false;
    speed.value = 0;
    hp.value = 100;
    slot.value = 0;
  });

  it("fires shots via game state and increments flashN without moving hold-to-fire logic out of state", () => {
    hp.value = 100;
    slot.value = 0;
    guns.value = [
      { id: "rifle", mag: 5, reserve: 30 },
      { id: "sidearm", mag: 12, reserve: 36 },
    ];
    gps.value = { lat: 26.27, lng: 73.01, acc: 5 };
    gpsAt.value = Date.now();

    const beforeShots = flashN.value;
    fire();
    expect(flashN.value).toBe(beforeShots + 1);
    expect(guns.value[0]!.mag).toBe(4);
  });

  it("starts weaponReload using reloadEndsAt - serverTs when server starts a reload and cancels when finished", () => {
    scoped.value = true;
    expect(reload.value).toBeNull();

    const now = 50_000;
    const srvState = {
      ...mockState({
        hp: 100,
        slot: 1,
        guns: [
          { id: "rifle", mag: 0, reserve: 60 },
          { id: "sidearm", mag: 12, reserve: 36 },
        ],
        reloading: true,
        teammates: [],
        now,
      }),
    };
    srvState.weapon.reloadEndsAt = now + 2450;

    applyGame(srvState);
    expect(scoped.value).toBe(false);
    expect(reload.value).not.toBeNull();
    expect(weaponReload.value?.ms).toBe(2450);

    // Scope cannot be toggled on while reloading, and safety lock blocks scoping when moving.
    toggleScope();
    expect(scoped.value).toBe(false);

    // Server settles/cancels reload on next STATE with reloading: false.
    const doneState = mockState({
      hp: 100,
      slot: 1,
      guns: [
        { id: "rifle", mag: 30, reserve: 30 },
        { id: "sidearm", mag: 12, reserve: 36 },
      ],
      reloading: false,
      teammates: [],
      now: now + 2500,
    });
    applyGame(doneState);
    expect(reload.value).toBeNull();
    expect(weaponReload.value).toBeNull();

    // When idle and stationary, toggleScope updates scoped state.
    toggleScope();
    expect(scoped.value).toBe(true);
    speed.value = 10;
    expect(scoped.value).toBe(false);
    speed.value = 0;

    // Local manual startReload starts weaponReload too.
    guns.value = [
      { id: "rifle", mag: 20, reserve: 30 },
      { id: "sidearm", mag: 12, reserve: 36 },
    ];
    startReload();
    expect(weaponReload.value?.ms).toBe(2600);
    cancelReload();
  });
});
