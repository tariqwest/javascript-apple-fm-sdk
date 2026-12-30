# Upstream pin

This SDK tracks Apple’s Python Foundation Models SDK and its in-tree
`foundation-models-c` C ABI.

| Field | Value |
|-------|--------|
| Repository | https://github.com/apple/python-apple-fm-sdk |
| Compatible with | **v0.2.3** |
| Commit | `715d7e1821d264175fa0287578eee27579bf1dfc` |
| Tag | `v0.2.3` |
| Submodule path | `reference/python-apple-fm-sdk` |
| C package path | `reference/python-apple-fm-sdk/foundation-models-c` |

## Setup

```bash
git submodule update --init --recursive
bun install
bun run verify:headers   # ensure C header symbols match the baseline
bun run build:all        # Swift dylib + N-API + tsc (macOS 26+)
```

## Local patch on top of the pin

`scripts/patches/macos27-language-model-error.patch` is applied to the vendored
submodule by `build.sh` before compiling. It teaches the C bindings to catch
macOS 27's `FoundationModels.LanguageModelError` (the replacement for the
deprecated `LanguageModelSession.GenerationError`) and map its cases to the
existing status codes, so callers get `ExceededContextWindowSizeError`,
`GuardrailViolationError`, etc. instead of an unknown error (status 255). The
new code is guarded by `FM_HAS_MACOS_27_SDK` and `#available(macOS 27.0, *)`,
so older SDKs and older OS versions build and run unchanged. The submodule pin
stays at the upstream commit; remove the patch once upstream ships the fix.

## Bumping the pin

1. Update the submodule to the desired commit/tag.
2. Refresh or drop `scripts/patches/macos27-language-model-error.patch` (it
   must apply cleanly, or `build.sh` fails).
3. Run `bun run verify:headers`.
4. If the header gained symbols the SDK needs, extend
   `scripts/foundation-models-required-symbols.txt` and the Rust N-API layer.
5. Rebuild native artifacts and run `FM_NATIVE=1 bun run test`.
6. Update this file’s commit/tag fields and the “Compatible with” notes in
   `README.md` / `AGENTS.md`.
