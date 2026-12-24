import { CLIENT_INFO_META_KEY } from "@modelcontextprotocol/server";
import {
  HOST_AGENT_ID_ENV,
  HOST_SESSION_FILE_ENV,
  HOST_SESSION_ID_ENV,
} from "../retrospective/discovery";

/**
 * Clients whose session files AGS cannot read (it reads OMP sessions only).
 * Exact, case-sensitive names: a session inherited from the environment would
 * belong to another agent's work, so these never select one.
 */
export const SESSION_SELECTION_IGNORING_CLIENTS = [
  "claude-code",
  "codex-mcp-client",
] as const;

/**
 * Environment a preparation may take a session selection from. For a client
 * whose sessions AGS cannot read, the selection keys are dropped, so the run
 * behaves as it does with no host selection: counts only when a person asks,
 * nothing for the automatic run. An unknown client name keeps its selection.
 */
export function sessionSelectionEnv(
  clientName: string | null,
  env: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  if (!SESSION_SELECTION_IGNORING_CLIENTS.some((name) => name === clientName)) {
    return env;
  }
  const keys = [HOST_AGENT_ID_ENV, HOST_SESSION_FILE_ENV, HOST_SESSION_ID_ENV];
  if (!keys.some((key) => key in env)) return env;
  const filtered = { ...env };
  for (const key of keys) delete filtered[key];
  return filtered;
}

/** The subset of the SDK's `Implementation` this module reads. */
export interface ClientImplementation {
  readonly name?: unknown;
}

export function clientNameOf(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("name" in value)) {
    return null;
  }
  return typeof value.name === "string" ? value.name : null;
}

/**
 * Client name carried by this request's 2026-07-28 `_meta` envelope. That era
 * states identity per request, so a stateless HTTP server never has to
 * remember another client's identity.
 */
export function clientNameFromRequest(requestContext: unknown): string | null {
  if (typeof requestContext !== "object" || requestContext === null) {
    return null;
  }
  if (!("mcpReq" in requestContext)) return null;
  const mcpReq = requestContext.mcpReq;
  if (typeof mcpReq !== "object" || mcpReq === null) return null;
  if (!("envelope" in mcpReq)) return null;
  const envelope = mcpReq.envelope;
  if (typeof envelope !== "object" || envelope === null) return null;
  if (!(CLIENT_INFO_META_KEY in envelope)) return null;
  return clientNameOf(envelope[CLIENT_INFO_META_KEY]);
}

/**
 * Resolve the connected client's name for one tool call.
 *
 * Identity is read per request from the envelope and otherwise from the
 * server instance that serves this connection. On stdio one instance serves
 * the only client; on HTTP the SDK builds an instance per request, so a value
 * that arrives here cannot belong to a different client.
 */
export function createClientNameResolver(
  readConnectionIdentity: () => ClientImplementation | undefined,
): (requestContext?: unknown) => string | null {
  return (requestContext) =>
    clientNameFromRequest(requestContext) ??
    clientNameOf(readConnectionIdentity());
}
