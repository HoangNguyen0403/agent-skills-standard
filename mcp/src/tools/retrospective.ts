import { z } from "zod";
import type { ToolContext, ToolResult } from "./index";
import { readConsent, statusNotice } from "../retrospective/consent";
import { StoreError } from "../retrospective/store";
import { preparationRunMessage } from "../retrospective/run-messages";
import {
  parseIndexQuery,
  prepareIndexPage,
  type IndexQueryError,
} from "../retrospective/index-report";
import {
  runRetrospective,
  type RunDeps,
  type RunResult,
} from "../retrospective/run";
import { DEFAULT_LIMITS } from "../retrospective/contracts";
import type { CompletionReadiness } from "../services/WorkflowTelemetry";
import { sessionSelectionEnv } from "../services/ClientIdentity";
import { reportScopeNote } from "../services/SessionScope";

/** Results that are about a session, so they can name the agent whose it is. */
const ABOUT_A_SESSION: ReadonlySet<RunResult["state"]> = new Set([
  "prepared",
  "already-prepared",
  "not-substantive",
  "ambiguous-session",
  "child-session",
  "unavailable-session",
]);

export const prepareRetrospectiveSchema = z.object({
  title: z
    .string()
    .max(200)
    .optional()
    .describe(
      "One line saying what this session was for; it is shown as agent-supplied and unverified.",
    ),
});
export const getRetrospectiveStatusSchema = z.object({});
export const prepareRetrospectiveIndexSchema = z.object({
  since: z
    .string()
    .optional()
    .describe(
      "Start date (YYYY-MM-DD, UTC, inclusive). Defaults to 29 days before until.",
    ),
  until: z
    .string()
    .optional()
    .describe("End date (YYYY-MM-DD, UTC, inclusive). Defaults to today."),
  folder: z
    .string()
    .max(120)
    .optional()
    .describe("Filter by folder name or parent/name (max 120 characters)."),
});

export const DISABLED_RETROSPECTIVE_TEXT =
  "Retrospective preparation is disabled. Ask the user to run `ags retrospective enable` in an interactive terminal to enable local retrospective collection.";

export const RETROSPECTIVE_NUDGE_TEXT =
  "Retrospective pending. If you hold an assignment packet (you are a worker), ignore this section. Otherwise call `prepare_retrospective` now (pass `title` = one line saying what this session was for; it is shown as agent-supplied and unverified), then tell the user the coverage, the counts and the file paths (summary, ledger and HTML report) it returns, and that they can open either.";

export const AUTO_RETROSPECTIVE_WORKFLOW_SKIPPED_TEXT =
  "Automatic retrospective skipped: only an `implement-feature` completion with outcome `implemented` is eligible.";
export const AUTO_RETROSPECTIVE_WORKER_SKIPPED_TEXT =
  "Automatic retrospective skipped: workers holding an assignment packet never prepare retrospectives.";
export const AUTO_RETROSPECTIVE_TASKS_SKIPPED_TEXT =
  "Automatic retrospective skipped: the caller declared active or pending plan tasks.";
export const AUTO_RETROSPECTIVE_TRANSPORT_SKIPPED_TEXT =
  "Automatic retrospective skipped: automatic preparation is stdio-only.";

/**
 * Caller-declared completion readiness accepted by `get_session_cost`. This is a
 * claim, not host-authenticated proof that the plan actually finished.
 */
export type CompletionTriggerArgs = {
  workflow?: string;
  outcome?: string;
  completion?: CompletionReadiness;
};

/**
 * Progress that can justify asking for a retrospective: every recorded tool
 * call except `get_session_cost` itself. Cost reporting is the deliverable the
 * nudge asks for, so repeated reporting must not manufacture new work.
 */
function substantiveProgress(ctx: ToolContext): number {
  const summary = ctx.tracker.summary();
  const costCalls = summary.callsByTool.get_session_cost ?? 0;
  return Math.max(0, summary.toolCalls - costCalls);
}

function renderPrepared(
  result: Extract<RunResult, { state: "prepared" | "already-prepared" }>,
): string {
  const statusLine =
    result.state === "already-prepared"
      ? `Retrospective already prepared (artifact id: ${result.artifactId}, evidence mode: ${result.evidenceMode}).`
      : `Retrospective prepared (artifact id: ${result.artifactId}, evidence mode: ${result.evidenceMode}).`;
  const coverageLine =
    result.knownSessions === null || result.gappedSessions === null
      ? `Coverage: ${result.coverage} (${result.fullyRead} sessions read; known inventory not re-read or not measured).`
      : `Coverage: ${result.coverage} (${result.fullyRead}/${result.knownSessions} fully read; ${result.gappedSessions} not fully read: ${result.missingSources ?? "missing count not measured"} missing sources, ${result.inaccessibleSources ?? "inaccessible count not measured"} inaccessible sources, ${result.incompleteReads ?? "incomplete count not measured"} incomplete reads; ${result.unresolvedLaunches ?? "unresolved-launch count not measured"} unresolved launches).`;
  const countsLabel =
    result.evidenceMode === "native-files" && result.coverage === "partial"
      ? "Observed-only counts:"
      : "Counts:";
  const countsLine =
    result.evidenceMode === "tracker-only"
      ? `Counts: delegation and session links not measured; failed tool calls not measured; error stops not measured; ${result.counts.claims} claims, ${result.counts.hypotheses} hypotheses.`
      : `${countsLabel} ${result.counts.agentsCreated} agents created, ${result.counts.sessionsLinked} sessions linked, ${result.counts.failedToolCalls} failed tool calls, ${result.counts.errorStops} error stops, ${result.counts.claims} claims, ${result.counts.hypotheses} hypotheses.`;
  const pathsLine = `View paths:\n- Summary: ${result.viewPaths.summary}\n- Ledger: ${result.viewPaths.ledger}\n- Report (HTML, open in a browser): ${result.viewPaths.reportHtml}`;
  const relayInstruction = `Relay to the user: the coverage (${result.coverage}), the counts line above, and the file paths (summary, ledger and HTML report). Inform the user that they can open either path.`;

  return [
    statusLine,
    coverageLine,
    countsLine,
    pathsLine,
    relayInstruction,
  ].join("\n\n");
}

function renderFailedRunResultText(
  code: string | undefined,
  automatic: boolean,
  consentPath?: string,
): string {
  const runMessage = preparationRunMessage(code, consentPath);
  if (runMessage !== null) return runMessage;
  switch (code) {
    case "SOURCE_TOO_LARGE": {
      const mib = DEFAULT_LIMITS.sourceBytes / (1024 * 1024);
      const detail = `selected native session source exceeds the ${DEFAULT_LIMITS.sourceBytes.toLocaleString("en-US")}-byte (${mib} MiB) limit (SOURCE_TOO_LARGE)`;
      return automatic
        ? `Automatic retrospective preparation failed: ${detail}; no retrospective was published.`
        : `Retrospective preparation failed: ${detail}.`;
    }
    case "NATIVE_UNSUPPORTED_TARGET":
      return automatic
        ? "Automatic retrospective preparation failed: native ingress is unsupported on this runtime target (NATIVE_UNSUPPORTED_TARGET); no retrospective was published."
        : "Retrospective preparation failed: native ingress is unsupported on this runtime target (NATIVE_UNSUPPORTED_TARGET).";
    case "NATIVE_ARTIFACT_MISSING":
      return automatic
        ? "Automatic retrospective preparation failed: native ingress artifact is missing (NATIVE_ARTIFACT_MISSING); no retrospective was published."
        : "Retrospective preparation failed: native ingress artifact is missing (NATIVE_ARTIFACT_MISSING).";
    case "NATIVE_LOAD_FAILED":
      return automatic
        ? "Automatic retrospective preparation failed: native ingress could not be loaded (NATIVE_LOAD_FAILED); no retrospective was published."
        : "Retrospective preparation failed: native ingress could not be loaded (NATIVE_LOAD_FAILED).";
    default:
      return automatic
        ? "Automatic retrospective preparation failed: no retrospective was published."
        : "Retrospective preparation failed.";
  }
}

export function renderRunResultText(
  result: RunResult,
  consentPath?: string,
): string {
  switch (result.state) {
    case "prepared":
    case "already-prepared":
      return renderPrepared(result);
    case "disabled":
      return DISABLED_RETROSPECTIVE_TEXT;
    case "not-substantive":
      return "Retrospective skipped: session is not substantive.";
    case "ambiguous-session":
      return "Retrospective aborted: candidate session binding is ambiguous.";
    case "child-session":
      return "Retrospective skipped: current session is a child or worker session.";
    case "unavailable-session":
      if (
        result.agentRecords === "not-allowed" ||
        result.agentRecords === "not-found"
      ) {
        return "Retrospective skipped: AGS did not find this agent in the places it may read. A person can allow the place where Paseo keeps its agent records: run `ags retrospective enable` in a terminal. Paseo 0.23 and newer keep them in a new place, so an earlier permission does not cover them. No session content was read.";
      }
      if (result.agentRecords === "not-readable") {
        return "Retrospective skipped: AGS could not read Paseo's agent records, so it did not find this agent. Try again, because Paseo may just have started or stopped. If that does not help, update AGS, because this Paseo may be newer than AGS knows. With Node older than 22.15, update Node, too. No session content was read.";
      }
      return "Retrospective skipped: no trusted host session binding or explicit local selection was available; no session content was read.";
    case "no-native-evidence":
      return "Retrospective skipped: automatic preparation requires a positively bound native session.";
    case "failed":
      return renderFailedRunResultText(result.code, false, consentPath);
  }
}

/** Runs the real preparation engine under the shared 60s deadline. */
async function executeRetrospective(
  ctx: ToolContext,
  options: {
    title?: string;
    requireNativeMain?: boolean;
    requestContext?: unknown;
  },
): Promise<RunResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, 60_000);

  try {
    return await runRetrospective(
      {
        tracker: ctx.tracker,
        workspace: ctx.projectRoot,
        ...(ctx.consentPath ? { consentPath: ctx.consentPath } : {}),
        // A client whose sessions AGS cannot read gets no selection from the
        // environment, whatever its launcher passed in.
        ...(ctx.hostEnv === undefined
          ? {}
          : {
              hostEnv: sessionSelectionEnv(
                ctx.clientNameOf?.(options.requestContext) ?? null,
                ctx.hostEnv,
              ),
            }),
        ...(ctx.startFolder === undefined
          ? {}
          : { startFolder: ctx.startFolder }),
        ...options,
      } as RunDeps,
      controller.signal,
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

function markPrepared(ctx: ToolContext): void {
  ctx.retrospectiveMark ??= { preparedAtProgress: 0 };
  ctx.retrospectiveMark.preparedAtProgress = substantiveProgress(ctx);
}

/**
 * Automatic preparation for an eligible `implement-feature` completion call.
 * Returns `null` when the caller supplied no completion object, so legacy cost
 * output stays byte-identical. Every other outcome returns an honest fixed
 * disposition: skip reason, refusal, or failure — never a delivery claim.
 */
export async function automaticRetrospectiveText(
  args: CompletionTriggerArgs,
  ctx: ToolContext,
  requestContext?: unknown,
): Promise<string | null> {
  const completion = args.completion;
  if (!completion) return null;

  const eligibility =
    args.workflow !== "implement-feature" || args.outcome !== "implemented"
      ? AUTO_RETROSPECTIVE_WORKFLOW_SKIPPED_TEXT
      : completion.role === "worker"
        ? AUTO_RETROSPECTIVE_WORKER_SKIPPED_TEXT
        : completion.activeTasks !== 0 || completion.pendingTasks !== 0
          ? AUTO_RETROSPECTIVE_TASKS_SKIPPED_TEXT
          : ctx.transport !== "stdio"
            ? AUTO_RETROSPECTIVE_TRANSPORT_SKIPPED_TEXT
            : null;
  if (eligibility) return eligibility;

  let result: RunResult;
  try {
    result = await executeRetrospective(ctx, {
      requireNativeMain: true,
      requestContext,
    });
  } catch {
    return "Automatic retrospective preparation failed.";
  }

  const header =
    "Automatic retrospective triggered by caller-declared completion (implement-feature, outcome implemented, zero active/pending tasks). The caller's claim is not host-authenticated proof of delivery.";

  if (result.state === "prepared" || result.state === "already-prepared") {
    markPrepared(ctx);
    return `${header}\n\n${renderPrepared(result)}`;
  }
  if (result.state === "failed") {
    return renderFailedRunResultText(result.code, true, ctx.consentPath);
  }
  return `${header}\n\n${renderRunResultText(result, ctx.consentPath)}`;
}

export async function prepareRetrospective(
  ctx: ToolContext,
): Promise<ToolResult>;
export async function prepareRetrospective(
  args: { title?: string },
  ctx: ToolContext,
  requestContext?: unknown,
): Promise<ToolResult>;
export async function prepareRetrospective(
  argsOrCtx: { title?: string } | ToolContext,
  maybeCtx?: ToolContext,
  requestContext?: unknown,
): Promise<ToolResult> {
  let title: string | undefined;
  let ctx: ToolContext;

  if (maybeCtx !== undefined) {
    ctx = maybeCtx;
    if ("title" in argsOrCtx && typeof argsOrCtx.title === "string") {
      title = argsOrCtx.title;
    }
  } else if ("projectRoot" in argsOrCtx) {
    ctx = argsOrCtx;
  } else {
    throw new Error("Invalid arguments: ToolContext required");
  }

  try {
    const result = await executeRetrospective(ctx, { title, requestContext });

    if (result.state === "prepared" || result.state === "already-prepared") {
      markPrepared(ctx);
    }

    const note = ABOUT_A_SESSION.has(result.state)
      ? reportScopeNote({
          transport: ctx.transport,
          clientName: ctx.clientNameOf?.(requestContext),
          env: ctx.hostEnv ?? process.env,
        })
      : null;
    const text = renderRunResultText(result, ctx.consentPath);
    return {
      content: [
        { type: "text", text: note === null ? text : `${note}\n\n${text}` },
      ],
      ...(result.state === "failed" ? { isError: true } : {}),
    };
  } catch {
    return {
      content: [{ type: "text", text: "Retrospective preparation failed." }],
      isError: true,
    };
  }
}

export async function getRetrospectiveStatus(
  ctx: ToolContext,
): Promise<ToolResult> {
  try {
    const consent = await readConsent(ctx.consentPath);
    if (consent.state === "enabled") {
      const notice = await statusNotice(consent.record);
      return {
        content: [
          {
            type: "text",
            text: `Retrospective consent is enabled (version: ${consent.record.consentTextVersion}). Allowed source roots: ${consent.record.allowedSourceRoots.length}.${notice === null ? "" : ` ${notice}`}`,
          },
        ],
      };
    }
    return {
      content: [
        {
          type: "text",
          text: `Retrospective consent is disabled (reason: ${consent.reason}). Ask the user to run \`ags retrospective enable\` in an interactive terminal to enable local retrospective collection.`,
        },
      ],
    };
  } catch {
    return {
      content: [
        {
          type: "text",
          text: "Retrospective consent check failed.",
        },
      ],
      isError: true,
    };
  }
}

export async function retrospectiveNudge(ctx: ToolContext): Promise<string> {
  try {
    if (ctx.transport !== "stdio") {
      return "";
    }
    const progress = substantiveProgress(ctx);
    if (progress <= 0) {
      return "";
    }
    const preparedAtProgress = ctx.retrospectiveMark?.preparedAtProgress ?? 0;
    if (progress - preparedAtProgress < 20) {
      return "";
    }
    const consent = await readConsent(ctx.consentPath);
    if (consent.state !== "enabled") {
      return "";
    }
    return RETROSPECTIVE_NUDGE_TEXT;
  } catch {
    return "";
  }
}

export function renderIndexQueryErrorText(code: IndexQueryError): string {
  return `Retrospective index query invalid: ${code}.`;
}

export async function prepareRetrospectiveIndex(
  ctx: ToolContext,
): Promise<ToolResult>;
export async function prepareRetrospectiveIndex(
  args: { since?: string; until?: string; folder?: string },
  ctx: ToolContext,
): Promise<ToolResult>;
export async function prepareRetrospectiveIndex(
  argsOrCtx: { since?: string; until?: string; folder?: string } | ToolContext,
  maybeCtx?: ToolContext,
): Promise<ToolResult> {
  let args: { since?: unknown; until?: unknown; folder?: unknown } = {};
  let ctx: ToolContext;

  if (maybeCtx !== undefined) {
    ctx = maybeCtx;
    if (
      typeof argsOrCtx === "object" &&
      argsOrCtx !== null &&
      !("projectRoot" in argsOrCtx)
    ) {
      args = argsOrCtx;
    }
  } else if (
    typeof argsOrCtx === "object" &&
    argsOrCtx !== null &&
    "projectRoot" in argsOrCtx
  ) {
    ctx = argsOrCtx as ToolContext;
  } else {
    throw new Error("Invalid arguments: ToolContext required");
  }

  const parsed = parseIndexQuery(args, new Date());
  if (!parsed.ok) {
    return {
      content: [
        {
          type: "text",
          text: renderIndexQueryErrorText(parsed.code),
        },
      ],
      isError: true,
    };
  }

  try {
    const page = await prepareIndexPage(ctx.consentPath, parsed.query);
    if (page.state === "disabled") {
      return {
        content: [{ type: "text", text: DISABLED_RETROSPECTIVE_TEXT }],
      };
    }

    const text = `Retrospective index written: ${page.result.rows.length} sessions (${page.result.omitted} older in range not shown), ${page.result.unreadable} unreadable, window ${page.result.query.since} to ${page.result.query.until}. Open: ${page.path}`;
    return {
      content: [{ type: "text", text }],
    };
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text:
            error instanceof StoreError
              ? (preparationRunMessage(error.code, ctx.consentPath) ??
                "Retrospective index preparation failed.")
              : "Retrospective index preparation failed.",
        },
      ],
      isError: true,
    };
  }
}
