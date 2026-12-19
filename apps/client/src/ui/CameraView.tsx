import { useEffect, useRef } from "preact/hooks";
import { LOCK } from "../game/balance";
import { demo, detMode, detStatus, lock, scoped, spotted } from "../game/state";
import { getStream } from "../camera";
import {
  DemoDetector,
  MainThreadDetector,
  WorkerDetector,
  type Detector,
} from "../vision/detector";
import { videoToScreen } from "../vision/geometry";
import { LockTracker } from "../vision/lock";

/** Full-screen live camera + on-device detection loop + the lock brackets. */
export function CameraView() {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const v = video.current!,
      c = canvas.current!,
      w = wrap.current!;
    const ctx = c.getContext("2d")!;
    const stream = demo.value ? null : getStream();
    const isDemo = demo.value || !stream;
    let alive = true,
      W = 0,
      H = 0;
    let zoom = 1,
      last = 0,
      fps = 12,
      avg = 30,
      raf = 0;
    let boxesNow: ReturnType<typeof videoToScreen>[] = [];

    const resize = () => {
      const r = w.getBoundingClientRect(),
        d = window.devicePixelRatio || 1;
      W = r.width;
      H = r.height;
      c.width = W * d;
      c.height = H * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
    };
    resize();
    addEventListener("resize", resize);

    if (stream) {
      v.srcObject = stream;
      void v.play().catch(() => {});
    }

    let det: Detector | null = null;
    detStatus.value = isDemo ? "demo" : "loading";
    const boot = async () => {
      if (isDemo) {
        det = new DemoDetector();
        detMode.value = "demo";
        return;
      }
      try {
        const d = new WorkerDetector();
        await d.init();
        det = d;
        detMode.value = "worker";
      } catch (err) {
        console.warn("Detector worker failed, using main thread:", err);
        const d = new MainThreadDetector();
        await d.init();
        det = d;
        detMode.value = "main";
      }
      detStatus.value = "ready";
    };
    boot().catch((err) => {
      console.error("Detector failed to load:", err);
      detStatus.value = "error";
    }); // fire stays disabled

    const tracker = new LockTracker();
    const loop = (now: number) => {
      if (!alive) return;
      // smooth scope zoom, applied to the video AND to the box mapping so they always agree
      const target = scoped.value ? LOCK.scopeZoom : 1;
      zoom += (target - zoom) * 0.25;
      if (Math.abs(target - zoom) < 0.003) zoom = target;
      v.style.transform = `scale(${zoom})`;

      if (det && now - last >= 1000 / fps) {
        last = now;
        const res = det.step(isDemo ? null : v, now);
        if (res) {
          avg = avg * 0.8 + res.ms * 0.2;
          fps = avg > 90 ? 8 : avg < 50 ? 12 : fps; // roadmap 8.2: drop to 8 fps if inference is slow
          const sb = res.boxes.map((b) => videoToScreen(b, res.vw, res.vh, W, H, zoom));
          lock.value = tracker.update(sb, W / 2, H / 2, res.vw, res.vh, res.at);
          boxesNow = sb;
          spotted.value = sb.length > 0;
        }
      }
      {
        const sb = boxesNow;
        ctx.clearRect(0, 0, W, H);
        if (isDemo)
          for (const b of sb) {
            // stand-in person: there is no camera picture in demo mode
            ctx.fillStyle = "rgba(22,28,38,.92)";
            ctx.beginPath();
            ctx.arc(b.x + b.w / 2, b.y + b.h * 0.11, b.w * 0.26, 0, 7);
            ctx.fill();
            ctx.beginPath();
            ctx.roundRect(b.x + b.w * 0.1, b.y + b.h * 0.2, b.w * 0.8, b.h * 0.8, b.w * 0.2);
            ctx.fill();
          }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      removeEventListener("resize", resize);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div class="camera" ref={wrap}>
      {demo.value || !getStream() ? <div class="demo-bg" /> : null}
      <video ref={video} playsInline muted autoplay />
      <canvas ref={canvas} />
    </div>
  );
}
