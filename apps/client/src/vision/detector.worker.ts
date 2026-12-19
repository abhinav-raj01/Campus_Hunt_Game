import { FilesetResolver, ObjectDetector } from "@mediapipe/tasks-vision";

// Minimal typing for the worker scope (the project compiles with the DOM lib, not WebWorker).
const ctx = self as unknown as {
  postMessage(m: unknown): void;
  onmessage: ((e: MessageEvent) => void) | null;
};
let det: ObjectDetector | undefined;
let lastTs = 0;

ctx.onmessage = async (e: MessageEvent) => {
  const m = e.data as
    | { type: "init"; wasm: string; model: string; minScore: number }
    | { type: "frame"; bitmap: ImageBitmap; at: number; ts: number; vw: number; vh: number };
  if (m.type === "init") {
    try {
      const fileset = await FilesetResolver.forVisionTasks(m.wasm);
      const make = (delegate: "GPU" | "CPU") =>
        ObjectDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: m.model, delegate },
          runningMode: "VIDEO",
          scoreThreshold: m.minScore,
          maxResults: 5,
          categoryAllowlist: ["person"],
        });
      try {
        det = await make("GPU");
      } catch {
        det = await make("CPU");
      }
      ctx.postMessage({ type: "ready" });
    } catch (err) {
      ctx.postMessage({ type: "error", message: String(err) });
    }
    return;
  }
  const { bitmap, at, ts, vw, vh } = m;
  const t0 = performance.now();
  const boxes: Array<{ x: number; y: number; w: number; h: number; score: number }> = [];
  try {
    lastTs = Math.max(lastTs + 1, Math.round(ts)); // timestamps must increase
    const k = vw / bitmap.width; // map boxes from the 320 px copy back to camera-frame pixels
    for (const d of det!.detectForVideo(bitmap, lastTs).detections) {
      const b = d.boundingBox;
      if (b)
        boxes.push({
          x: b.originX * k,
          y: b.originY * k,
          w: b.width * k,
          h: b.height * k,
          score: d.categories[0]?.score ?? 0,
        });
    }
  } catch {
    /* drop this frame */
  } finally {
    bitmap.close();
  }
  ctx.postMessage({ type: "result", boxes, at, ms: performance.now() - t0, vw, vh });
};
