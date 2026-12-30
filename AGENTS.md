# javascript-apple-fm-sdk

JavaScript/TypeScript SDK for Apple's on-device Foundation Models (SystemLanguageModel / Apple Intelligence).

> For a detailed readout of how this project was planned and executed, see [.agents/implementation-readout.md](.agents/implementation-readout.md). This file is for quick project context only.

## Upstream pin

Compatible with **apple/python-apple-fm-sdk** `v0.2.3` (`715d7e1821d264175fa0287578eee27579bf1dfc`).

```bash
git submodule update --init --recursive
bun run verify:headers
```

Details: [reference/UPSTREAM.md](reference/UPSTREAM.md).


## Build Commands

```bash
bun install                # Install dependencies
bun run build:native       # Build the Swift dylib (macOS 26+; Xcode 27+ for images and model variant)
bun run build              # Compile TypeScript
bun run build:all          # Build native + TypeScript
bun run build:release      # Full release build + package verification
bun run check              # Type check (tsc --noEmit)
bun run test               # Run all tests (bun:test)
FM_NATIVE=1 bun run test   # Run all tests including native FFI integration tests
npm pack                   # Create release tarball (runs prepack → build:release)

# Bun is primary for dev. Node/tsx runs TypeScript sources without tsc emit:
bun run start              # smoke entry (Bun)
bun run start:node         # smoke entry (Node via tsx)
bun run example            # examples/simple-inference.ts (Bun)
bun run example:node       # same example under Node/tsx
```

### npm Publishing

The published tarball ships prebuilt `build/libFoundationModels.dylib` and `build/apple_fm_sdk_napi.node` for macOS arm64. Publishing must happen on a macOS 26+ machine with the reference `foundation-models-c` sources present.

```bash
bun run build:release         # verify headers + build all artifacts
npm pack --dry-run --ignore-scripts
gh auth login                 # GitHub Releases
npm login                     # npm publish auth
./scripts/release.sh current --yes   # first publish of package.json version
./scripts/release.sh patch --yes     # bump patch + publish
```

### N-API Rust Addon (Node.js backend)

The `native/` directory contains a Rust/NAPI-RS addon that wraps the Foundation Models C FFI for use under Node.js (as an alternative to Bun FFI).

```bash
# Build the Rust addon (requires Rust + Cargo)
cd native && cargo build --release

# Copy the artifact to the expected location
cp native/target/release/libapple_fm_sdk_napi.dylib build/apple_fm_sdk_napi.node

# Sanity check
node -e "require('./build/apple_fm_sdk_napi.node').ping()"  # prints 42

# Full integration test with the on-device model (macOS 26+ with Apple Intelligence)
FM_NATIVE=1 node -e "
  import { createRequire } from 'module';
  const require = createRequire(import.meta.url);
  const addon = require('./build/apple_fm_sdk_napi.node');
  const model = addon.systemLanguageModelGetDefault();
  const session = addon.languageModelSessionCreateDefault();
  const prompt = addon.composedPromptInitialize();
  addon.composedPromptAddText(prompt, 'Hi, say a one word greeting');
  addon.languageModelSessionRespond(session, prompt, null, (json) => {
    console.log('callback:', json);
  });
" --input-type=module
```

**N-API design notes:**
- All `StringCallback` TSFNs use `ErrorStrategy::Fatal` so the JS callback receives the JSON string as its **first** argument (no leading `null` error parameter).  The default `CalleeHandled` strategy prepends `null` (on success) before the actual value, which broke the TypeScript wrapper in `native.ts`.
- `FMLanguageModelSessionRespond` calls its callback exactly once with the full response; the Rust trampoline synthesises a follow-up `{type:"done"}` event so the TypeScript promise-based API can resolve.
- napi-derive converts Rust `snake_case` with acronyms like `json` as a single word → JS `camelCase`: `get_json_string` → `getJsonString` (not `getJSONString`). The `native.ts` bindings use the correct camelCase names.

## Architecture

- **FFI Layer**: The Rust N-API addon in `build/apple_fm_sdk_napi.node` loads `libFoundationModels.dylib` compiled from `foundation-models-c`; works under both Bun and Node.js
- **Abstraction**: `src/ffi/native.ts` provides runtime-agnostic NativeBindings interface
- **Guided Generation**: Zod schemas + `guide()` helper (TypeScript-idiomatic equivalent of Python's `@generable` + `fm.guide()`)
- **Entrypoints**: library API is `src/index.ts` (published as `dist/`). Runnable smoke entry is `src/entry.ts` (`bun run start` / `bun run start:node` via tsx).
- **Tests**: `bun:test`. Pure logic tests run everywhere; FFI tests gated by `FM_NATIVE` env var

## Test Categories

- **Unit tests** (always run): errors, generation-options, guides, generable, tool logic, prompts
- **Integration tests** (require `FM_NATIVE=1`): core (SystemLanguageModel), session, streaming, transcript, token-count, tool-with-session, guided-generation with model

## Reference Codebases

- `reference/python-apple-fm-sdk/` — Python SDK being translated
- `reference/apple-on-device-ai/` — Prior TypeScript implementation (Rust N-API)
