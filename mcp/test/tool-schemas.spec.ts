import { once } from "node:events";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "fs-extra";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  Client,
  InMemoryTransport,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { ResolvedConfig } from "../src/config";
import { createMcpHttpApp } from "../src/http";
import { createStdioServer } from "../src/stdio";
import { SessionTracker } from "../src/services/SessionTracker";
import {
  auditSessionComplianceSchema,
  getCategoryGuideSchema,
  getEvalReportSchema,
  getRetrospectiveStatusSchema,
  getRoutingStatusSchema,
  getSessionCostSchema,
  getSkillSchema,
  getWorkflowSchema,
  listCategoriesSchema,
  listWorkflowsSchema,
  loadSkillsForFilesSchema,
  loadSkillsForKeywordsSchema,
  prepareRetrospectiveIndexSchema,
  prepareRetrospectiveSchema,
  recordDecisionSchema,
  recordOutcomeSchema,
  verifyEvalRunSchema,
} from "../src/tools";
import { DRAFT_07_SCHEMA } from "./fixtures/schema-contract";

/**
 * Every tool's zoo schema, keyed by advertised name. The loop below fails on a
 * listed tool missing here, so a new tool cannot silently skip the contract.
 */
const TOOL_SCHEMAS: Readonly<Record<string, z.ZodType | undefined>> = {
  load_skills_for_files: loadSkillsForFilesSchema,
  load_skills_for_keywords: loadSkillsForKeywordsSchema,
  get_skill: getSkillSchema,
  get_category_guide: getCategoryGuideSchema,
  list_categories: listCategoriesSchema,
  audit_session_compliance: auditSessionComplianceSchema,
  list_workflows: listWorkflowsSchema,
  get_workflow: getWorkflowSchema,
  get_session_cost: getSessionCostSchema,
  verify_eval_run: verifyEvalRunSchema,
  get_eval_report: getEvalReportSchema,
  get_routing_status: getRoutingStatusSchema,
  record_decision: recordDecisionSchema,
  record_outcome: recordOutcomeSchema,
  prepare_retrospective: prepareRetrospectiveSchema,
  get_retrospective_status: getRetrospectiveStatusSchema,
  prepare_retrospective_index: prepareRetrospectiveIndexSchema,
};

function configFor(root: string): ResolvedConfig {
  return {
    projectRoot: root,
    skillsDir: null,
    setup: { kind: "no-skills-dir", projectRoot: root, candidates: [] },
  };
}

function draft07Of(schema: z.ZodType): Record<string, unknown> {
  return schema["~standard"].jsonSchema.input({ target: "draft-07" });
}

function expectDraft07Schema(
  tool: { name: string; inputSchema: unknown },
  zodSchema: z.ZodType,
): void {
  const inputSchema = tool.inputSchema as Record<string, unknown>;
  expect(inputSchema.$schema, tool.name).toBe(DRAFT_07_SCHEMA);
  expect(inputSchema.type, tool.name).toBe("object");
  expect(inputSchema, tool.name).toEqual(draft07Of(zodSchema));
}

async function startHttp(root: string): Promise<{
  httpServer: Server;
  endpoint: URL;
}> {
  const app = createMcpHttpApp(configFor(root), new SessionTracker());
  const httpServer = app.listen(0);
  await once(httpServer, "listening");
  const address = httpServer.address();
  if (!address || typeof address === "string") {
    throw new Error("HTTP test server did not bind a TCP port.");
  }
  return {
    httpServer,
    endpoint: new URL(`http://127.0.0.1:${address.port}/mcp`),
  };
}

function closeServer(httpServer: Server): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    httpServer.close((error) => (error ? reject(error) : resolve()));
  });
}

/** Advertised HTTP tool surface: the 17 stdio tools minus the 5 stdio-only ones. */
const HTTP_TOOL_NAMES = [
  "audit_session_compliance",
  "get_category_guide",
  "get_eval_report",
  "get_routing_status",
  "get_session_cost",
  "get_skill",
  "get_workflow",
  "list_categories",
  "list_workflows",
  "load_skills_for_files",
  "load_skills_for_keywords",
  "verify_eval_run",
].sort();

/**
 * Literal `record_outcome` inputSchema as listed over stdio, matching the
 * 0.9.0 wire shape. Converter-independent on purpose: a future zod keyword
 * change must fail here rather than silently ride along with the comparison.
 */
const RECORD_OUTCOME_INPUT_SCHEMA = {
  type: "object",
  $schema: "http://json-schema.org/draft-07/schema#",
  properties: {
    check_id: {
      type: "string",
      pattern:
        "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    },
    attempt_id: {
      type: "string",
      pattern:
        "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    },
    outcome: { type: "string", enum: ["passed", "failed"] },
    retry_of: {
      type: "string",
      pattern:
        "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    },
    verifies: {
      type: "string",
      pattern:
        "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    },
  },
  required: ["check_id", "attempt_id", "outcome"],
  additionalProperties: false,
};

describe("tool input schemas", () => {
  it("advertises draft-07 schemas identical to zod's conversion over stdio and HTTP", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-tool-schemas-"));
    const tracker = new SessionTracker();
    const [stdioClientTransport, stdioServerTransport] =
      InMemoryTransport.createLinkedPair();
    createStdioServer(configFor(root), tracker, {
      transport: stdioServerTransport,
    });
    const stdioClient = new Client({ name: "schema-stdio", version: "1.0.0" });
    const { httpServer, endpoint } = await startHttp(root);
    const httpClient = new Client({ name: "schema-http", version: "1.0.0" });
    try {
      await stdioClient.connect(stdioClientTransport);
      const stdioTools = (await stdioClient.listTools()).tools;
      expect(stdioTools.map((tool) => tool.name).sort()).toEqual(
        Object.keys(TOOL_SCHEMAS).sort(),
      );
      for (const tool of stdioTools) {
        const zodSchema = TOOL_SCHEMAS[tool.name];
        if (!zodSchema)
          throw new Error(`No zod schema mapped for ${tool.name}`);
        expectDraft07Schema(tool, zodSchema);
      }

      await httpClient.connect(new StreamableHTTPClientTransport(endpoint));
      const httpTools = (await httpClient.listTools()).tools;
      expect(httpTools.map((tool) => tool.name).sort()).toEqual(
        HTTP_TOOL_NAMES,
      );
      for (const tool of httpTools) {
        const zodSchema = TOOL_SCHEMAS[tool.name];
        if (!zodSchema)
          throw new Error(`No zod schema mapped for ${tool.name}`);
        expectDraft07Schema(tool, zodSchema);
      }

      // zod validation still owns tool-call input, so an empty `files` list is
      // rejected before the handler runs even though the wire schema is draft-07.
      const invalidCall = await stdioClient.callTool({
        name: "load_skills_for_files",
        arguments: { files: [] },
      });
      expect(invalidCall.isError).toBe(true);
      const invalidText = (
        invalidCall.content as Array<{
          type: string;
          text?: string;
        }>
      )
        .filter((part) => part.type === "text")
        .map((part) => part.text ?? "")
        .join("");
      expect(invalidText).toContain(
        "Input validation error: Invalid arguments for tool load_skills_for_files",
      );
      expect(invalidText).toContain("Too small: expected array to have >=1");
    } finally {
      await stdioClient.close();
      await httpClient.close();
      await closeServer(httpServer);
      await fs.remove(root);
    }
  });

  it("lists the exact record_outcome inputSchema as a literal snapshot", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-tool-schemas-"));
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    createStdioServer(configFor(root), new SessionTracker(), {
      transport: serverTransport,
    });
    const client = new Client({ name: "schema-snapshot", version: "1.0.0" });
    try {
      await client.connect(clientTransport);
      const tools = (await client.listTools()).tools;
      const recordOutcome = tools.find(
        (tool) => tool.name === "record_outcome",
      );
      expect(
        recordOutcome,
        "record_outcome must be listed over stdio",
      ).toBeDefined();
      expect(recordOutcome?.inputSchema).toEqual(RECORD_OUTCOME_INPUT_SCHEMA);
    } finally {
      await client.close();
      await fs.remove(root);
    }
  });
});
