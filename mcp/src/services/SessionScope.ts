import { HOST_AGENT_ID_ENV } from "../retrospective/discovery";

/**
 * Clients that reuse one stdio server process across sessions in the same
 * folder, and that stop a server of the stateless 2026-07-28 revision when it
 * is idle.
 * Exact, case-sensitive `clientInfo.name` values.
 */
export const PROCESS_SHARING_CLIENTS = ["omp-coding-agent"] as const;

export function isProcessSharingClient(
  name: string | null | undefined,
): boolean {
  if (typeof name !== "string") return false;
  return (PROCESS_SHARING_CLIENTS as readonly string[]).includes(name);
}

const HTTP_NOTE =
  "**This is not a record of your session.** This HTTP server keeps one list for all of its clients, so it can contain skills that others loaded.";

const NO_AGENT_ID_NOTE =
  "**This is not a record of your session.** Other sessions in this folder can use the same server process, and the host gives no session id to tell them apart. The list can contain skills they loaded.";

/**
 * Explains why the in-memory list cannot be treated as one session's record,
 * or returns `null` when the process is isolated to a single session.
 *
 * The named-agent case stays a condition rather than a statement: OMP hands
 * `PASEO_AGENT_ID` to the process whether or not the MCP entry names it, so
 * the value alone does not prove this process serves only that agent.
 */
export function recordScopeNote(options: {
  transport: "stdio" | "sse" | undefined;
  clientName: string | null | undefined;
  env: NodeJS.ProcessEnv;
}): string | null {
  if (options.transport === "sse") return HTTP_NOTE;
  if (!isProcessSharingClient(options.clientName)) return null;
  const agentId = options.env[HOST_AGENT_ID_ENV]?.trim();
  if (
    agentId === undefined ||
    agentId.length === 0 ||
    agentId.startsWith("${")
  ) {
    return NO_AGENT_ID_NOTE;
  }
  return `This server process was started for Paseo agent \`${agentId}\`. Other agents in this folder can use it too, unless the MCP entry names \`PASEO_AGENT_ID\`.`;
}
