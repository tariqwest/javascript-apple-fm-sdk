/**
 * Prompt types for composing model inputs.
 *
 * Mirrors the Python SDK's Prompt, Attachment, ImageAttachment, and
 * related types from prompt.py.
 */

import { statSync } from "node:fs";
import { getNativeBindings, requirePointer } from "./ffi/native.js";
import {
  FMComposedPromptAddImageError,
  type FMComposedPrompt,
} from "./ffi/types.js";

// --- Errors ---

export class PromptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PromptError";
  }
}

export class ImagePromptError extends PromptError {
  constructor(message: string) {
    super(message);
    this.name = "ImagePromptError";
  }
}

// --- Attachment types ---

/**
 * Abstract base class for prompt attachments.
 */
export abstract class Attachment {
  /** Add this attachment to a C composed prompt. */
  abstract addToComposedPrompt(composedPromptPtr: FMComposedPrompt): void;
}

function describeImageError(error: FMComposedPromptAddImageError): string {
  switch (error) {
    case FMComposedPromptAddImageError.UnsupportedOS:
      return "this version of macOS does not support images in prompts (macOS 27 or later is required)";
    case FMComposedPromptAddImageError.UnsupportedSDK:
      return "libFoundationModels.dylib was built without the macOS 27 SDK; rebuild it with Xcode 27 or later";
    default:
      return "an unknown error occurred";
  }
}

/**
 * Image attachment for including images in prompts.
 *
 * The file must exist when the prompt is sent.
 */
export class ImageAttachment extends Attachment {
  readonly path: string;
  readonly label?: string;

  constructor(path: string, label?: string) {
    super();
    this.path = path;
    this.label = label;
  }

  addToComposedPrompt(composedPromptPtr: FMComposedPrompt): void {
    if (!statSync(this.path, { throwIfNoEntry: false })?.isFile()) {
      throw new ImagePromptError(
        `Failed to add image attachment: file does not exist at ${this.path}`,
      );
    }

    const native = getNativeBindings();
    const error = native.composedPromptAddAttachment(
      composedPromptPtr,
      this.path,
      this.label ?? null,
    );

    if (error !== FMComposedPromptAddImageError.None) {
      throw new ImagePromptError(
        `Failed to add image attachment: ${describeImageError(error)}`,
      );
    }
  }
}

// --- Prompt type aliases ---

/** A single component of a prompt: either text or an attachment. */
export type PromptComponent = string | Attachment;

/** A prompt: a single component or an array of components. */
export type Prompt = PromptComponent | PromptComponent[];

// --- Prompt composition helpers ---

/**
 * Compose a Prompt into a C FMComposedPrompt.
 *
 * Creates a new FMComposedPrompt via FFI and adds all text/attachment
 * components to it. The caller is responsible for releasing the returned
 * pointer via FMRelease.
 */
export function composePrompt(prompt: Prompt): FMComposedPrompt {
  const native = getNativeBindings();
  const composedPtr = requirePointer(
    native.composedPromptInitialize(),
    "composedPromptInitialize",
  );

  try {
    const components = Array.isArray(prompt) ? prompt : [prompt];

    for (const component of components) {
      if (typeof component === "string") {
        native.composedPromptAddText(composedPtr, component);
      } else if (component instanceof Attachment) {
        component.addToComposedPrompt(composedPtr);
      } else {
        throw new PromptError(
          `Invalid prompt component type: ${typeof component}`,
        );
      }
    }

    return composedPtr;
  } catch (error) {
    // Match Python #18 hygiene: never leak a partially built composed prompt.
    native.fmRelease(composedPtr);
    throw error;
  }
}
