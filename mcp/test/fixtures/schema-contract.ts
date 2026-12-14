import { expect } from "vitest";
import type { z } from "zod";

export const DRAFT_07_SCHEMA = "http://json-schema.org/draft-07/schema#";

interface JsonSchemaConverter {
  (options: { target: string }): Record<string, unknown>;
}

interface StandardSchemaLike {
  readonly "~standard": {
    readonly validate: (value: unknown) => unknown;
    readonly jsonSchema: { readonly input: JsonSchemaConverter };
  };
}

function isStandardSchemaLike(value: unknown): value is StandardSchemaLike {
  if (typeof value !== "object" || value === null) return false;
  if (!("~standard" in value)) return false;
  const standard = value["~standard"];
  if (typeof standard !== "object" || standard === null) return false;
  if (!("validate" in standard) || typeof standard.validate !== "function") {
    return false;
  }
  if (!("jsonSchema" in standard)) return false;
  const jsonSchema = standard.jsonSchema;
  if (typeof jsonSchema !== "object" || jsonSchema === null) return false;
  return "input" in jsonSchema && typeof jsonSchema.input === "function";
}

/**
 * Asserts that a registered tool `inputSchema` behaves like the exported zod
 * schema it was built from: identical Standard Schema validation outcomes for
 * one valid and one invalid input, and an identical draft-07 JSON Schema (the
 * server forces draft-07 no matter which target the MCP SDK requests).
 */
export async function expectRegisteredSchemaContract(
  registered: unknown,
  exported: z.ZodType,
  samples: { readonly valid: unknown; readonly invalid: unknown },
  label: string,
): Promise<void> {
  if (!isStandardSchemaLike(registered)) {
    throw new TypeError(
      `${label}: registered inputSchema is not a Standard Schema with a JSON Schema converter`,
    );
  }
  if (!isStandardSchemaLike(exported)) {
    throw new TypeError(
      `${label}: exported schema is not a Standard Schema with a JSON Schema converter`,
    );
  }

  for (const sample of [samples.valid, samples.invalid]) {
    expect(await registered["~standard"].validate(sample), label).toEqual(
      await exported["~standard"].validate(sample),
    );
  }

  const registeredJson = registered["~standard"].jsonSchema.input({
    target: "draft-2020-12",
  });
  const exportedJson = exported["~standard"].jsonSchema.input({
    target: "draft-07",
  });
  expect(registeredJson.$schema, label).toBe(DRAFT_07_SCHEMA);
  expect(registeredJson, label).toEqual(exportedJson);
}
