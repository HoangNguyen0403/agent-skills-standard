import { CLIENT_INFO_META_KEY } from "@modelcontextprotocol/server";

/** The subset of the SDK's `Implementation` this module reads. */
export interface ClientImplementation {
  readonly name?: unknown;
}

function clientNameOf(value: unknown): string | null {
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
