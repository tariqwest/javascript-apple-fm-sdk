import { afterEach, describe, expect, it } from "bun:test";
import z from "zod";
import { generable } from "../src/generable.js";
import { guide } from "../src/generation-guide.js";
import { dispatchResponseEvent, dispatchStructuredResponseEvent } from "../src/ffi/events.js";
import { setNativeBindingsForTests } from "../src/ffi/native.js";
import { createMockNative } from "./helpers/mock-native.js";

afterEach(() => setNativeBindingsForTests(null));

describe("schema regressions", () => {
  it("encodes nested objects, optional arrays, and count guides", () => {
    const mock = createMockNative();
    const properties: Array<[string, string, boolean]> = [];
    const counts: boolean[] = [];
    const references: number[] = [];
    mock.generationSchemaPropertyCreate = (name, _description, type, optional) => {
      properties.push([name, type, optional]);
      return mock.nextPtr();
    };
    mock.generationSchemaPropertyAddCountGuide = (_prop, _count, wrapped) => { counts.push(wrapped); };
    mock.generationSchemaAddReferenceSchema = (_schema, reference) => { references.push(reference); };
    setNativeBindingsForTests(mock);
    const schema = generable(z.object({
      profile: z.object({ name: z.string() }),
      friends: guide(z.array(z.object({ name: z.string() })).optional(), { count: 2 }),
    }), "Root").generationSchema();
    expect(properties).toContainEqual(["profile", "Root_profile", false]);
    expect(properties).toContainEqual(["friends", "array<Root_friends>", true]);
    expect(counts).toEqual([false]);
    expect(references).toHaveLength(2);
    schema.release();
  });

  it("preserves native error descriptions", () => {
    let result: unknown[] = [];
    dispatchResponseEvent(JSON.stringify({ type: "error", payload: { status: 255, description: "native detail" } }), (status, text) => { result = [status, text]; });
    expect(result).toEqual([255, "native detail"]);
  });

  it("keeps generable descriptions at the top level and when nested", () => {
    const mock = createMockNative();
    const schemas: Array<[string, string | null]> = [];
    mock.generationSchemaCreate = (name, description) => {
      schemas.push([name, description]);
      return mock.nextPtr();
    };
    setNativeBindingsForTests(mock);

    const Age = generable(z.object({ years: z.number().int() }), "A cat's age");
    generable(
      z.object({
        age: Age.zodSchema,
        pastAges: z.array(Age.zodSchema).optional(),
        toy: z.object({ name: z.string() }),
      }),
      "Cat",
    ).generationSchema();

    expect(schemas).toContainEqual(["Cat", "Cat"]);
    expect(schemas).toContainEqual(["Cat_age", "A cat's age"]);
    expect(schemas).toContainEqual(["Cat_pastAges", "A cat's age"]);
    expect(schemas).toContainEqual(["Cat_toy", null]);
  });

  it("sends no description when none is given", () => {
    const mock = createMockNative();
    const descriptions: Array<string | null> = [];
    mock.generationSchemaCreate = (_name, description) => {
      descriptions.push(description);
      return mock.nextPtr();
    };
    setNativeBindingsForTests(mock);
    generable(z.object({ name: z.string() })).generationSchema();
    expect(descriptions).toEqual([null]);
  });

  it("gives nested schemas names the native array parser accepts", () => {
    const mock = createMockNative();
    const types: string[] = [];
    const schemaNames: string[] = [];
    mock.generationSchemaCreate = (name) => {
      schemaNames.push(name);
      return mock.nextPtr();
    };
    mock.generationSchemaPropertyCreate = (_name, _description, type) => {
      types.push(type);
      return mock.nextPtr();
    };
    setNativeBindingsForTests(mock);

    const item = () => z.object({ name: z.string() });
    const Pets = generable(
      z.object({
        "old pets": z.array(item()),
        "old-pets": z.array(item()),
        owner: item(),
      }),
      "A pet profile",
    );
    Pets.generationSchema();

    expect(Pets.name).toBe("A pet profile");
    expect(schemaNames).toContain("A pet profile");
    expect(types).toContain("array<A_pet_profile_old_pets>");
    expect(types).toContain("array<A_pet_profile_old_pets_2>");
    expect(types).toContain("A_pet_profile_owner");
    for (const type of types.filter((t) => t.startsWith("array<"))) {
      expect(type).toMatch(/^array<\w+>$/);
      expect(schemaNames).toContain(type.slice("array<".length, -1));
    }
  });

  it("releases each property once the schema holds it", () => {
    const mock = createMockNative();
    const created: number[] = [];
    mock.generationSchemaPropertyCreate = () => {
      const ptr = mock.nextPtr();
      created.push(ptr);
      return ptr;
    };
    setNativeBindingsForTests(mock);
    generable(z.object({ a: z.string(), b: z.number() }), "Two").generationSchema();
    expect(created).toHaveLength(2);
    expect(mock.releaseCalls.map(Number)).toEqual(created);
  });

  it("preserves descriptions of structured response errors", () => {
    let result: unknown[] = [];
    dispatchStructuredResponseEvent(
      JSON.stringify({ type: "error", payload: { status: 9, description: "why it refused" } }),
      (...args) => { result = args; },
    );
    expect(result).toEqual([9, null, "why it refused"]);
  });

  it("applies an empty-string constant", () => {
    const mock = createMockNative();
    const choices: string[][] = [];
    mock.generationSchemaPropertyAddAnyOfGuide = (_prop, values) => { choices.push(values); };
    setNativeBindingsForTests(mock);
    generable(z.object({ blank: guide(z.string(), { constant: "" }) }), "Blank").generationSchema();
    expect(choices).toEqual([[""]]);
  });
});
