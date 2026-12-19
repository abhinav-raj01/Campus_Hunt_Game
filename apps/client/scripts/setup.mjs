// Copies the MediaPipe WASM runtime into /public (so it works offline) and
// tries to download the person-detector model once. Safe to re-run.
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const wasmSrc = resolve(root, "node_modules/@mediapipe/tasks-vision/wasm");
const wasmDst = resolve(root, "public/mediapipe/wasm");
if (existsSync(wasmSrc)) {
  mkdirSync(wasmDst, { recursive: true });
  cpSync(wasmSrc, wasmDst, { recursive: true });
  console.log("[setup] wasm copied");
} else console.warn("[setup] run the package install first");

const modelPath = resolve(root, "public/models/efficientdet_lite0.tflite");
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite";
if (!existsSync(modelPath)) {
  try {
    const r = await fetch(MODEL);
    if (!r.ok) throw new Error(String(r.status));
    mkdirSync(dirname(modelPath), { recursive: true });
    writeFileSync(modelPath, Buffer.from(await r.arrayBuffer()));
    console.log("[setup] model downloaded");
  } catch (e) {
    console.warn(
      "[setup] model download skipped (the app will fetch it from Google at runtime):",
      e.message,
    );
  }
}
