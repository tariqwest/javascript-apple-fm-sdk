import { afterEach, describe, expect, it } from "bun:test";
import { setNativeBindingsForTests } from "../src/ffi/native.js";
import { GenerationOptions, SamplingMode } from "../src/generation-options.js";
import { GeneratedContent } from "../src/generable.js";
import { GenerationSchema } from "../src/generation-schema.js";
import { LanguageModelSession } from "../src/session.js";
import { GenerationErrorCode, RefusalError } from "../src/errors.js";
import { createMockNative } from "./helpers/mock-native.js";

afterEach(() => setNativeBindingsForTests(null));

describe("response generation options", () => {
  it("forwards identical options to plain and structured generation", async () => {
    const mock = createMockNative();
    const received: Array<string | null> = [];
    mock.languageModelSessionRespond = (_session, _prompt, options, callback) => {
      received.push(options);
      queueMicrotask(() => {
        callback(GenerationErrorCode.SUCCESS, "ok");
        callback(GenerationErrorCode.SUCCESS, null);
      });
      return mock.nextPtr();
    };
    mock.languageModelSessionRespondWithSchema = (_session, _prompt, _schema, options, callback) => {
      received.push(options);
      queueMicrotask(() => callback(GenerationErrorCode.SUCCESS, mock.nextPtr()));
      return mock.nextPtr();
    };
    setNativeBindingsForTests(mock);
    const session = new LanguageModelSession();
    const schema = new GenerationSchema("Result", {}, new Map(), []);
    const options = new GenerationOptions({ sampling: SamplingMode.random({ top: 5, seed: 42 }), temperature: 0.5, maximumResponseTokens: 30 });
    await session.respond("hello", { options });
    await session.respond("hello", { options, generating: schema });
    expect(received).toEqual([JSON.stringify(options.toJSON()), JSON.stringify(options.toJSON())]);
    schema.release();
    session.release();
  });
});

describe("structured response errors", () => {
  it("includes the native description in the error", async () => {
    const mock = createMockNative();
    mock.languageModelSessionRespondWithSchema = (_s, _p, _schema, _o, callback) => {
      queueMicrotask(() => callback(GenerationErrorCode.REFUSAL, null, "why it refused"));
      return mock.nextPtr();
    };
    setNativeBindingsForTests(mock);
    const session = new LanguageModelSession();
    const generating = new GenerationSchema("Result", {}, new Map(), []);
    const error = await session.respond("hello", { generating }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RefusalError);
    expect((error as Error).message).toContain("why it refused");
  });
});

describe("jsonSchema option", () => {
  const jsonSchema = {
    title: "Cat",
    type: "object",
    properties: { name: { type: "string" } },
    required: ["name"],
  };

  it("sends the schema and options as JSON and returns generated content", async () => {
    const mock = createMockNative();
    const received: Array<[string, string | null]> = [];
    mock.languageModelSessionRespondWithSchemaFromJSON = (_s, _p, schema, options, callback) => {
      received.push([schema, options]);
      queueMicrotask(() => callback(GenerationErrorCode.SUCCESS, mock.nextPtr()));
      return mock.nextPtr();
    };
    mock.generatedContentGetJSONString = () => JSON.stringify({ name: "Whiskers" });
    setNativeBindingsForTests(mock);
    const options = new GenerationOptions({ temperature: 0.5 });
    const content = await new LanguageModelSession().respond("a cat", { jsonSchema, options });
    expect(received).toEqual([
      [JSON.stringify(jsonSchema), JSON.stringify(options.toJSON())],
    ]);
    expect(content).toBeInstanceOf(GeneratedContent);
    expect((content as GeneratedContent).value<string>("name")).toBe("Whiskers");
  });

  it("cannot be combined with generating, and leaves the session usable", async () => {
    setNativeBindingsForTests(createMockNative());
    const session = new LanguageModelSession();
    const generating = new GenerationSchema("Result", {}, new Map(), []);
    await expect(session.respond("a cat", { jsonSchema, generating })).rejects.toThrow(
      "Cannot specify both",
    );
    expect(await session.respond("hello")).toBe("ok");
  });
});
