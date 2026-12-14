import type { Express, RequestHandler } from "express";
import { createMcpExpressApp } from "@modelcontextprotocol/express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { ResolvedConfig } from "./config";
import { buildServer } from "./server";
import { SessionTracker } from "./services/SessionTracker";

function logHttpRejection(error: unknown): void {
  process.stderr.write(
    `[ags-mcp] HTTP error: ${error instanceof Error ? error.message : String(error)}\n`,
  );
}

function logHttpFailure(error: unknown): void {
  process.stderr.write(
    `[ags-mcp] HTTP request failed: ${error instanceof Error ? error.stack : String(error)}\n`,
  );
}

export function createMcpHttpApp(
  config: ResolvedConfig,
  tracker: SessionTracker,
): Express {
  const app = createMcpExpressApp();

  // `createMcpHandler` owns era negotiation and per-request server instances,
  // so the HTTP surface keeps stateless 2025-era serving while also answering
  // 2026-07-28 requests (including the Skills extension).
  const handler = createMcpHandler(
    () => buildServer(config, { tracker, transport: "sse" }),
    { onerror: logHttpRejection },
  );
  const nodeHandler = toNodeHandler(handler);

  const handleRequest: RequestHandler = (req, res, next) => {
    // `req.body` comes from the app's JSON parser; passing it explicitly keeps
    // the adapter from re-reading a stream that Express already consumed.
    void nodeHandler(req, res, req.body).catch((error: unknown) => {
      logHttpFailure(error);
      if (res.headersSent) {
        next(error);
        return;
      }
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    });
  };

  app.all("/mcp", handleRequest);
  app.all("/sse", handleRequest);
  app.all("/messages", handleRequest);
  return app;
}
