import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const verdictValueSchema = z.enum(["accepted", "needs_fix", "failed"]);

export const verdictHistoryEntrySchema = z.object({
  at: z.string(),
  value: verdictValueSchema,
});

export const resolvedVerdictSchema = z.object({
  id: z.string(),
  at: z.string(),
  value: verdictValueSchema,
  agentId: z.string(),
  workspaceId: z.string(),
  reason: z.string().optional(),
  history: z.array(verdictHistoryEntrySchema),
});

export const chatVerdictStateSchema = z.object({
  agentId: z.string(),
  verdicts: z.array(resolvedVerdictSchema),
  lastVerdict: resolvedVerdictSchema.nullable(),
  latestLineId: z.string().nullable(),
});

export const getVerdictsRpc = defineRpc({
  name: "verdicts.get",
  input: z.object({
    agentId: z.string().min(1),
  }),
  output: chatVerdictStateSchema,
});

export const saveVerdictRpc = defineRpc({
  name: "verdicts.save",
  input: z.object({
    agentId: z.string().min(1),
    workspaceId: z.string().min(1),
    value: verdictValueSchema,
    mode: z.enum(["new", "correct"]).optional(),
    expectedLatestLineId: z.string().nullable(),
  }),
  output: z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      verdictId: z.string(),
      state: chatVerdictStateSchema,
    }),
    z.object({
      ok: z.literal(false),
      reason: z.enum(["stale", "mode_required", "invalid_mode"]),
      state: chatVerdictStateSchema,
    }),
  ]),
});

export const addReasonRpc = defineRpc({
  name: "verdicts.add-reason",
  input: z.object({
    agentId: z.string().min(1),
    verdictId: z.string().min(1),
    reason: z.string().min(1),
  }),
  output: z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      state: chatVerdictStateSchema,
    }),
    z.object({
      ok: z.literal(false),
      reason: z.enum(["empty_reason", "verdict_not_found"]),
      state: chatVerdictStateSchema,
    }),
  ]),
});
