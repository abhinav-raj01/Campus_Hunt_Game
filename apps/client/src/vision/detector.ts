import { FilesetResolver, ObjectDetector } from "@mediapipe/tasks-vision";
import { LOCK } from "../game/balance";
import type { Box } from "./geometry";

/** One detection pass. `at` = performance.now() when the frame was captured (used for claim.ageMs). */
export interface DetResult {
  boxes: Box[];
  at: number;
  ms: number;
  vw: number;
  vh: number;
}
export interface Detector {
  init(): Promise<void>;
  /** Offer the current frame; returns a result whenever a new one is ready (else null). Never blocks the UI. */
  step(video: HTMLVideoElement | null, now: number): DetResult | null;
}

const BASE = import.meta.env.BASE_URL;
const abs = (p: string) => new URL(p, location.href).href;
const WASM = abs(`${BASE}mediapipe/wasm`);
const LOCAL_MODEL = abs(`${BASE}models/efficientdet_lite0.tflite`); // downloaded by `pnpm setup`
const REMOTE_MODEL =
  (import.meta.env.VITE_MODEL_URL as string | undefined) ??
  "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite";
const WORKER_FRAME_W = 320; // roadmap 8.2: detect on a 320 px wide copy

async function modelUrl(): Promise<string> {
  try {
    // SPA hosts answer unknown paths with index.html (status 200), so also check the content type
    const r = await fetch(LOCAL_MODEL, { method: "HEAD" });
    if (r.ok && !(r.headers.get("content-type") ?? "").includes("text/html")) return LOCAL_MODEL;
  } catch {
    /* offline: stay remote */
  }
  return REMOTE_MODEL;
}

/** Preferred: inference runs in a Web Worker so the HUD stays at 60 fps. */
export class WorkerDetector implements Detector {
  private w?: Worker;
  private ready = false;
  private busy = false;
  private res: DetResult | null = null;

  init(): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (e: unknown) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          this.w?.terminate();
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      };
      const timer = setTimeout(() => fail(new Error("detector worker init timed out")), 25_000);
      void modelUrl().then((model) => {
        // MediaPipe needs importScripts, so production uses a CLASSIC worker (Vite builds it as IIFE).
        // The dev server only serves module workers; if that fails the main-thread fallback takes over.
        const w = (this.w = import.meta.env.DEV
          ? new Worker(new URL("./detector.worker.ts", import.meta.url), { type: "module" })
          : new Worker(new URL("./detector.worker.ts", import.meta.url)));
        w.onerror = (e) => fail(new Error(e.message || "worker error"));
        w.onmessage = (e) => {
          const m = e.data as { type: string; message?: string } & Partial<DetResult>;
          if (m.type === "ready") {
            settled = true;
            clearTimeout(timer);
            this.ready = true;
            resolve();
          } else if (m.type === "error") fail(new Error(m.message));
          else if (m.type === "result") {
            this.busy = false;
            this.res = { boxes: m.boxes!, at: m.at!, ms: m.ms!, vw: m.vw!, vh: m.vh! };
          }
        };
        w.postMessage({ type: "init", wasm: WASM, model, minScore: LOCK.minScore });
      });
    });
  }

  step(video: HTMLVideoElement | null, now: number): DetResult | null {
    if (this.ready && video && video.readyState >= 2 && !this.busy) {
      this.busy = true; // only one frame in flight: never queue up a backlog
      const vw = video.videoWidth,
        vh = video.videoHeight;
      createImageBitmap(video, { resizeWidth: WORKER_FRAME_W, resizeQuality: "low" })
        .then((bitmap) =>
          this.w!.postMessage({ type: "frame", bitmap, at: now, ts: now, vw, vh }, [bitmap]),
        )
        .catch(() => {
          this.busy = false;
        });
    }
    const r = this.res;
    this.res = null;
    return r;
  }
}

/** Fallback if the worker cannot start (some browsers cannot load MediaPipe inside a module worker). */
export class MainThreadDetector implements Detector {
  private det?: ObjectDetector;
  private lastTs = 0;

  async init() {
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const model = await modelUrl();
    const make = (delegate: "GPU" | "CPU") =>
      ObjectDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: model, delegate },
        runningMode: "VIDEO",
        scoreThreshold: LOCK.minScore,
        maxResults: 5,
        categoryAllowlist: ["person"],
      });
    try {
      this.det = await make("GPU");
    } catch {
      this.det = await make("CPU");
    }
  }

  step(video: HTMLVideoElement | null, now: number): DetResult | null {
    if (!this.det || !video || video.readyState < 2) return null;
    const t0 = performance.now();
    this.lastTs = Math.max(this.lastTs + 1, Math.round(now)); // timestamps must increase
    const out: Box[] = [];
    for (const d of this.det.detectForVideo(video, this.lastTs).detections) {
      const b = d.boundingBox;
      if (b)
        out.push({
          x: b.originX,
          y: b.originY,
          w: b.width,
          h: b.height,
          score: d.categories[0]?.score ?? 0,
        });
    }
    return {
      boxes: out,
      at: now,
      ms: performance.now() - t0,
      vw: video.videoWidth,
      vh: video.videoHeight,
    };
  }
}

/** Desk testing without a camera: a fake person walks across a 1280x720 frame. */
export class DemoDetector implements Detector {
  async init() {}
  step(_v: HTMLVideoElement | null, now: number): DetResult {
    const t = now / 1000,
      h = 330 + 40 * Math.sin(t * 0.3),
      w = h * 0.4;
    const cx = 640 + 300 * Math.sin(t * 0.55);
    return {
      boxes: [{ x: cx - w / 2, y: 610 - h, w, h, score: 0.88 }],
      at: now,
      ms: 1,
      vw: 1280,
      vh: 720,
    };
  }
}
