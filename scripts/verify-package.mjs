#!/usr/bin/env node
/**
 * Verify the package is ready for npm publish.
 * Checks compiled output, native artifacts, and basic addon loading.
 */

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

const requiredPaths = [
  "dist/index.js",
  "dist/index.d.ts",
  "dist/entry.js",
  "dist/entry.d.ts",
  "build/apple_fm_sdk_napi.node",
  "build/libFoundationModels.dylib",
  "README.md",
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
];

let failed = false;

for (const rel of requiredPaths) {
  const path = resolve(root, rel);
  if (!existsSync(path)) {
    console.error(`missing required file: ${rel}`);
    failed = true;
  }
}

// Reject stale compiled artifacts from removed source files.
const staleArtifacts = [
  "dist/ffi/bindings.js",
  "dist/ffi/helpers.js",
];
for (const rel of staleArtifacts) {
  if (existsSync(resolve(root, rel))) {
    console.error(`stale artifact present (run 'bun run build'): ${rel}`);
    failed = true;
  }
}

// Without the macOS 27 SDK the library builds fine but silently lacks image
// prompts and the model variant, so look for the framework symbols they use.
const dylib = resolve(root, "build/libFoundationModels.dylib");
if (existsSync(dylib)) {
  const contents = readFileSync(dylib);
  for (const symbol of [
    "$s16FoundationModels10AttachmentV",
    "$s16FoundationModels19SystemLanguageModelC7VariantV",
  ]) {
    if (!contents.includes(symbol)) {
      console.error(
        `libFoundationModels.dylib lacks ${symbol}; rebuild it with Xcode 27 or later (bun run build:native)`,
      );
      failed = true;
    }
  }
}

if (failed) {
  process.exit(1);
}

try {
  const addon = require(resolve(root, "build/apple_fm_sdk_napi.node"));
  if (addon.ping?.() !== 42) {
    console.error("N-API addon ping() did not return 42");
    process.exit(1);
  }
} catch (error) {
  console.error("failed to load N-API addon:", error);
  process.exit(1);
}

console.log("package verification passed");