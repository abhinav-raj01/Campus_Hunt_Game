#!/usr/bin/env node
import process from "node:process";
import { Buffer } from "node:buffer";
import console from "node:console";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { computeMapHash } from "@campus/shared";
import { validateMap } from "./validate.mjs";

const args = process.argv.slice(2);
const seal = args.includes("--seal");
const mapsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
let files = args.filter((a) => !a.startsWith("--")).map((a) => resolve(a));
if (files.length === 0)
  files = readdirSync(mapsDir)
    .filter((f) => f.endsWith(".geojson"))
    .map((f) => join(mapsDir, f));
if (files.length === 0) {
  console.error("no .geojson files found");
  process.exit(1);
}

let failed = false;
for (const file of files) {
  const raw = readFileSync(file, "utf8");
  let map;
  try {
    map = JSON.parse(raw);
  } catch (e) {
    console.error(`${file}: invalid JSON: ${e.message}`);
    failed = true;
    continue;
  }
  if (seal) {
    const { hash: _old, ...meta } = map.meta ?? {};
    map.meta = { ...meta, hash: await computeMapHash({ ...map, meta }) };
    const text = JSON.stringify(map, null, 2) + "\n";
    writeFileSync(file, text);
    console.log(`sealed ${file}: ${map.meta.hash}`);
    map = JSON.parse(text);
  }
  const { errors, warnings } = await validateMap(map, {
    bytes: Buffer.byteLength(seal ? JSON.stringify(map, null, 2) + "\n" : raw),
  });
  console.log(`${file}: ${errors.length} error(s), ${warnings.length} warning(s)`);
  errors.forEach((e) => console.log("  ERROR  " + e));
  warnings.forEach((w) => console.log("  warn   " + w));
  if (errors.length) failed = true;
}
process.exit(failed ? 1 : 0);
