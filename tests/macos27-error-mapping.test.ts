/**
 * Regression tests for macOS 27 LanguageModelError mapping.
 *
 * macOS 27 raises FoundationModels.LanguageModelError instead of the
 * deprecated LanguageModelSession.GenerationError. The bindings patch
 * (scripts/patches/macos27-language-model-error.patch) maps its cases to the
 * existing status codes; these tests pin the JS side of that contract:
 * status code -> typed error, and respond/stream paths -> typed rejection.
 */
import { describe, it, expect, afterEach } from "bun:test";
import { setNativeBindingsForTests } from "../src/ffi/native.js";
import { LanguageModelSession } from "../src/session.js";
import {
  GenerationErrorCode,
  ExceededContextWindowSizeError,
  GuardrailViolationError,
  statusCodeToError,
} from "../src/errors.js";
import { createMockNative } from "./helpers/mock-native.js";

afterEach(() => {
  setNativeBindingsForTests(null);
});

// The exact localized descriptions macOS 27 sends through the C layer for
// LanguageModelError cases 0 (contextSizeExceeded) and 2 (guardrailViolation),
// captured live on macOS 27.4 (see the SDK parity live-test report).
const CONTEXT_FULL_DESCRIPTION =
  "The session's transcript exceeded the model's context size.";
const GUARDRAIL_DESCRIPTION = "The model's safety guardrails were triggered.";

describe("macOS 27 status-code mapping (offline)", () => {
  it("maps contextSizeExceeded (status 1) to ExceededContextWindowSizeError with the native description", () => {
    const err = statusCodeToError(
      GenerationErrorCode.EXCEEDED_CONTEXT_WINDOW_SIZE,
      CONTEXT_FULL_DESCRIPTION,
    );
    expect(err).toBeInstanceOf(ExceededContextWindowSizeError);
    expect(err.message).toContain(CONTEXT_FULL_DESCRIPTION);
  });

  it("maps guardrailViolation (status 3) to GuardrailViolationError with the native description", () => {
    const err = statusCodeToError(
      GenerationErrorCode.GUARDRAIL_VIOLATION,
      GUARDRAIL_DESCRIPTION,
    );
    expect(err).toBeInstanceOf(GuardrailViolationError);
    expect(err.message).toContain(GUARDRAIL_DESCRIPTION);
  });
});

describe("macOS 27 error surfacing through respond (offline)", () => {
  it("respond rejects with ExceededContextWindowSizeError when the bindings report contextSizeExceeded", async () => {
    const mock = createMockNative();
    mock.languageModelSessionRespond = (_s, _p, _o, callback) => {
      queueMicrotask(() => {
        callback(
          GenerationErrorCode.EXCEEDED_CONTEXT_WINDOW_SIZE,
          CONTEXT_FULL_DESCRIPTION,
        );
      });
      return mock.nextPtr();
    };
    setNativeBindingsForTests(mock);

    const session = new LanguageModelSession();
    await expect(session.respond("too long")).rejects.toBeInstanceOf(
      ExceededContextWindowSizeError,
    );
  });

  it("respond rejects with GuardrailViolationError when the bindings report guardrailViolation", async () => {
    const mock = createMockNative();
    mock.languageModelSessionRespond = (_s, _p, _o, callback) => {
      queueMicrotask(() => {
        callback(
          GenerationErrorCode.GUARDRAIL_VIOLATION,
          GUARDRAIL_DESCRIPTION,
        );
      });
      return mock.nextPtr();
    };
    setNativeBindingsForTests(mock);

    const session = new LanguageModelSession();
    await expect(session.respond("blocked")).rejects.toBeInstanceOf(
      GuardrailViolationError,
    );
  });

  it("streamResponse throws ExceededContextWindowSizeError when the stream reports contextSizeExceeded", async () => {
    const mock = createMockNative();
    mock.languageModelSessionResponseStreamIterate = (_stream, callback) => {
      callback(
        GenerationErrorCode.EXCEEDED_CONTEXT_WINDOW_SIZE,
        CONTEXT_FULL_DESCRIPTION,
      );
    };
    setNativeBindingsForTests(mock);

    const session = new LanguageModelSession();
    let caught: unknown;
    try {
      for await (const _ of session.streamResponse("too long")) {
        // drain
      }
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ExceededContextWindowSizeError);
  });
});

// Live checks against the on-device model. macOS 27 must surface the new
// LanguageModelError cases as typed errors, not "Unknown generation error
// (status: 255)".
describe.skipIf(!process.env.FM_NATIVE)(
  "macOS 27 error surfacing (native)",
  () => {
    it("context-full prompt throws ExceededContextWindowSizeError", async () => {
      const { SystemLanguageModel } = await import("../src/core.js");
      const model = new SystemLanguageModel();
      const session = new LanguageModelSession({ model });
      // ~20k tokens against a 4096-token context window.
      const hugePrompt =
        "The quick brown fox jumps over the lazy dog. ".repeat(2000);

      let caught: unknown;
      try {
        await session.respond(hugePrompt);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ExceededContextWindowSizeError);
      expect((caught as Error).message).toMatch(/context/i);
    });

    it("context-full stream throws ExceededContextWindowSizeError", async () => {
      const { LanguageModelSession } = await import("../src/session.js");
      const session = new LanguageModelSession();
      const hugePrompt =
        "The quick brown fox jumps over the lazy dog. ".repeat(2000);

      let caught: unknown;
      try {
        for await (const _ of session.streamResponse(hugePrompt)) {
          // drain
        }
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ExceededContextWindowSizeError);
    });
  },
);
