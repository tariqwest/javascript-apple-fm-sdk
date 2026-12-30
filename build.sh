#!/usr/bin/env bash
# Build the foundation-models-c Swift package into a dynamic library.
set -euo pipefail

echo "Building Apple Foundation Models C bindings …"

# macOS only
if [[ "$OSTYPE" != "darwin"* ]]; then
  echo "Error: This library can only be built on macOS" >&2
  exit 1
fi

# Require macOS 26+
MACOS_MAJOR=$(sw_vers -productVersion | cut -d. -f1)
if (( MACOS_MAJOR < 26 )); then
  echo "Error: Need macOS 26.0+ (FoundationModels). Current: $(sw_vers -productVersion)" >&2
  exit 1
fi

FM_C_DIR="reference/python-apple-fm-sdk/foundation-models-c"

if [[ ! -d "$FM_C_DIR" ]]; then
  echo "Error: foundation-models-c not found at $FM_C_DIR" >&2
  exit 1
fi

mkdir -p build

# Image attachments and the model variant are compiled in only with this flag,
# and they need the macOS 27 SDK. Mirrors build_backend.py in the Python SDK.
SWIFT_FLAGS=()
SDK_VERSION=$(xcrun --sdk macosx --show-sdk-version 2>/dev/null || true)
SDK_MAJOR=${SDK_VERSION%%.*}
if [[ "$SDK_MAJOR" =~ ^[0-9]+$ ]] && (( SDK_MAJOR >= 27 )); then
  SWIFT_FLAGS+=(-Xswiftc -DFM_HAS_MACOS_27_SDK)
else
  echo "Warning: macOS SDK ${SDK_VERSION:-unknown} is older than 27; image prompts and the model variant will be unavailable." >&2
fi

# macOS 27 raises the new FoundationModels.LanguageModelError, which the pinned
# bindings do not catch (they only know the deprecated GenerationError). Apply
# the checked-in patch to the vendored submodule before building; the submodule
# pin itself stays at the documented upstream commit. See reference/UPSTREAM.md.
PATCH_FILE="scripts/patches/macos27-language-model-error.patch"
if [[ ! -f "$PATCH_FILE" ]]; then
  echo "Error: missing bindings patch at $PATCH_FILE" >&2
  exit 1
fi
if git -C reference/python-apple-fm-sdk apply --reverse --check "../../$PATCH_FILE" 2>/dev/null; then
  echo "Bindings patch already applied."
elif git -C reference/python-apple-fm-sdk apply "../../$PATCH_FILE"; then
  echo "Applied $PATCH_FILE to the vendored bindings."
else
  echo "Error: $PATCH_FILE does not apply to the vendored bindings." >&2
  echo "The submodule pin may have changed; refresh the patch (see reference/UPSTREAM.md)." >&2
  exit 1
fi

echo "Building Swift package (release) …"
pushd "$FM_C_DIR" > /dev/null
# The expansion guard keeps an empty array safe under `set -u` in bash 3.2.
swift build -c release ${SWIFT_FLAGS[@]+"${SWIFT_FLAGS[@]}"} 2>&1
popd > /dev/null

# Copy the built dylib to build/
DYLIB_SRC="$FM_C_DIR/.build/release/libFoundationModels.dylib"
if [[ -f "$DYLIB_SRC" ]]; then
  cp "$DYLIB_SRC" build/libFoundationModels.dylib
  echo "Copied to build/libFoundationModels.dylib"
else
  echo "Error: dylib not found at $DYLIB_SRC" >&2
  echo "Checking available build artifacts …"
  find "$FM_C_DIR/.build/release" -name "*.dylib" -o -name "*.a" 2>/dev/null || true
  exit 1
fi

echo "Build complete."
