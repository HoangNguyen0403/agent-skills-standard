#!/usr/bin/env node
import { createMcpHttpApp } from "./http";
import { createStdioServer } from "./stdio";
import { buildServer, SERVER_VERSION } from "./server";
import { resolveConfig } from "./config";
import { SessionTracker } from "./services/SessionTracker";
import {
  TelemetryWriter,
  buildTelemetryRecord,
} from "./services/TelemetryWriter";
import { resolveTelemetry } from "./services/telemetryConfig";
import {
  isRetrospectiveInvocation,
  runRetrospectiveCliFromProcess,
} from "./retrospective-cli";
import { readFolderIdentity } from "./retrospective/project-identity";

async function main() {
  if (process.argv.includes("--version") || process.argv.includes("-v")) {
    process.stdout.write(`${SERVER_VERSION}\n`);
    return;
  }
  if (isRetrospectiveInvocation(process.argv)) {
    process.exitCode = await runRetrospectiveCliFromProcess(
      process.argv.slice(3),
    );
    return;
  }
  // Read once at startup; a later path lookup could identify a replacement folder.
  const startFolder = await readFolderIdentity(process.cwd());
  const config = await resolveConfig();
  const transportMode = process.env.MCP_TRANSPORT || "stdio";
  const tracker = new SessionTracker();
  const telemetry = resolveTelemetry(config.projectRoot);
  const writer = new TelemetryWriter({
    enabled: telemetry.enabled,
    filePath: telemetry.filePath,
    debug: !!process.env.DEBUG,
  });
  if (telemetry.enabled) {
    process.stderr.write(
      `[ags-mcp] telemetry: on (${telemetry.source}) → ${telemetry.filePath}\n`,
    );
  }
  let flushed = false;
  const flushOnce = () => {
    if (flushed) return;
    flushed = true;
    writer.flush(
      buildTelemetryRecord(tracker, {
        mcpVersion: SERVER_VERSION,
      }),
    );
  };
  process.on("exit", flushOnce);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      flushOnce();
      process.exit(signal === "SIGINT" ? 130 : 143);
    });
  }

  // Log to stderr — stdout is reserved for MCP JSON-RPC frames in stdio mode.
  process.stderr.write(`[ags-mcp] transport: ${transportMode}\n`);
  if (config.skillsDir) {
    process.stderr.write(`[ags-mcp] serving skills from ${config.skillsDir}\n`);
  } else {
    process.stderr.write(
      `[ags-mcp] no skills installed yet (${config.setup.kind}). Tools will return setup guidance until you run \`agent-skills-standard sync\`.\n`,
    );
  }

  if (transportMode === "sse") {
    // The HTTP app creates a fresh SDK server and stateless transport per request.
    const app = createMcpHttpApp(config, tracker);
    const port = process.env.PORT || 8768;

    app.listen(port, () => {
      process.stderr.write(`[ags-mcp] SSE server listening on port ${port}\n`);
      process.stderr.write(
        `[ags-mcp] MCP endpoint: http://localhost:${port}/mcp\n`,
      );
      process.stderr.write(
        `[ags-mcp] (Legacy) SSE endpoint: http://localhost:${port}/sse\n`,
      );
      process.stderr.write(
        `[ags-mcp] (Legacy) Message endpoint: http://localhost:${port}/messages\n`,
      );
    });
  } else {
    // Build one instance before serving so a configuration or catalog error
    // exits non-zero instead of surfacing as a per-request -32603.
    const preflight = await buildServer(config, {
      tracker,
      transport: "stdio",
    });
    await preflight.close();
    createStdioServer(config, tracker, { onClose: flushOnce, startFolder });
    process.stderr.write(`[ags-mcp] stdio transport connected\n`);
  }
}

main().catch((err) => {
  process.stderr.write(
    `[ags-mcp] fatal: ${err instanceof Error ? err.stack : String(err)}\n`,
  );
  process.exit(1);
});
