import type { ConsentRecord } from "../retrospective/consent";
import { readConsent } from "../retrospective/consent";
import {
  appendOutcomeRecord,
  outcomeInputSchema,
} from "../retrospective/outcome-store";
import type { ToolContext, ToolResult } from "./index";

export const recordOutcomeSchema = outcomeInputSchema;

export const RECORD_OUTCOME_DESCRIPTION = `<use_case>Record one agent-declared check attempt outcome for the bound local session tree. This is a declaration, not proof that a check passed, a human correction, an independent approval, or a tool-observed verdict.</use_case>

<important_notes>
- Supply canonical UUID v4 values for check_id, attempt_id, and optional retry_of or verifies. The server hashes them before storage; no raw identifier is kept.
- The actor reference hashes the collector's native host id and trusted host session id, never tool arguments. A missing trusted session context is rejected.
- Only an agent declaration is accepted: there is no source, approver, human, independent, or verdict field. A successful tool call is not a passed check.
- A record may declare retry_of or verifies, never both. References only link attempts in the same bound session tree when the explicit ids match.
- Requires the user's one-time opt-in via \`ags retrospective enable\` with current consent. Stored locally in the private store as allowlisted fields only; no command, message, output, label, path or raw session id.
- Stdio only. The tool returns a fixed receipt without record data.
</important_notes>`;

const DISABLED_TEXT =
  "Outcome recording is disabled. Ask the user to run `ags retrospective enable` in an interactive terminal to enable local retrospective collection.";

function invalidFields(error: {
  issues: Array<{ path: PropertyKey[] }>;
}): string {
  const fields = [
    ...new Set(
      error.issues.map((issue) =>
        issue.path.length > 0 ? String(issue.path[0]) : "input",
      ),
    ),
  ].sort();
  return `Invalid outcome fields: ${fields.join(", ")}.`;
}

function sameConsentGrant(
  original: ConsentRecord,
  current: ConsentRecord,
): boolean {
  return (
    original.schemaVersion === current.schemaVersion &&
    original.consentTextVersion === current.consentTextVersion &&
    original.grantedAt === current.grantedAt &&
    original.storeRoot === current.storeRoot &&
    original.storageRiskAcknowledged === current.storageRiskAcknowledged &&
    JSON.stringify(original.allowedSourceRoots) ===
      JSON.stringify(current.allowedSourceRoots) &&
    JSON.stringify(original.allowedAgentRecordRoots ?? null) ===
      JSON.stringify(current.allowedAgentRecordRoots ?? null)
  );
}

/** Test seam only; production callers use the default. */
export type RecordOutcomeHooks = {
  afterConsentRead?: () => Promise<void>;
};

export async function recordOutcome(
  args: unknown,
  ctx: ToolContext,
  hooks: RecordOutcomeHooks = {},
): Promise<ToolResult> {
  if (ctx.transport !== undefined && ctx.transport !== "stdio") {
    return {
      content: [
        {
          type: "text",
          text: "Outcome recording is unavailable on this transport.",
        },
      ],
      isError: true,
    };
  }

  const parsed = recordOutcomeSchema.safeParse(args);
  if (!parsed.success) {
    return {
      content: [{ type: "text", text: invalidFields(parsed.error) }],
      isError: true,
    };
  }

  const consent = await readConsent(ctx.consentPath);
  if (consent.state !== "enabled") {
    return {
      content: [{ type: "text", text: DISABLED_TEXT }],
      isError: true,
    };
  }

  await hooks.afterConsentRead?.();
  const originalGrant = consent.record;

  const result = await appendOutcomeRecord({
    storeRoot: originalGrant.storeRoot,
    env: ctx.hostEnv ?? process.env,
    outcome: parsed.data,
    revalidateConsent: async () => {
      const current = await readConsent(ctx.consentPath);
      return (
        current.state === "enabled" &&
        sameConsentGrant(originalGrant, current.record)
      );
    },
  });

  switch (result.state) {
    case "recorded":
      return { content: [{ type: "text", text: "Outcome record accepted." }] };
    case "duplicate":
      return {
        content: [{ type: "text", text: "Outcome record already accepted." }],
      };
    case "conflict":
      return {
        content: [
          {
            type: "text",
            text: "Outcome record conflicts with an existing attempt.",
          },
        ],
        isError: true,
      };
    case "no-trusted-context":
      return {
        content: [
          {
            type: "text",
            text: "Outcome record rejected: no trusted host session context.",
          },
        ],
        isError: true,
      };
    case "consent-revoked":
      return {
        content: [
          {
            type: "text",
            text: "Outcome record rejected: consent was revoked or rescoped.",
          },
        ],
        isError: true,
      };
    case "invalid":
      return {
        content: [{ type: "text", text: "Invalid outcome fields." }],
        isError: true,
      };
    case "unavailable":
      return {
        content: [
          { type: "text", text: "Outcome record could not be stored." },
        ],
        isError: true,
      };
  }
}
