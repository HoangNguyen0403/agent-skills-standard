import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";

export interface OmpStep {
  text?: string;
  tool?: string;
  args?: Record<string, unknown>;
}
export interface OmpRunResult {
  code: number | null;
  out: string;
  err: string;
  turns: unknown[][];
  tools: unknown[];
  left: number;
}

/** Run installed OMP with deterministic provider responses and no model calls. */
export async function runOmp(options: {
  project: string;
  script: OmpStep[];
  prompt?: string;
  timeoutMs?: number;
}): Promise<OmpRunResult> {
  const steps = [...options.script];
  const seen: Array<Record<string, unknown>> = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => {
      raw += chunk;
    });
    req.on("end", () => {
      if (req.url?.endsWith("/models")) {
        res.end(
          JSON.stringify({
            object: "list",
            data: [{ id: "stub-1", object: "model" }],
          }),
        );
        return;
      }
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      const real = Array.isArray(body.tools) && body.tools.length > 3;
      if (real) seen.push(body);
      const step = real
        ? (steps.shift() ?? { text: "Nothing left to do." })
        : { text: "391" };
      const chunk = (
        delta: Record<string, unknown>,
        finish: string | null = null,
      ) =>
        `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "stub-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      res.writeHead(200, { "content-type": "text/event-stream" });
      if (step.text !== undefined)
        res.write(
          chunk({ role: "assistant", content: step.text }) + chunk({}, "stop"),
        );
      else
        res.write(
          chunk({
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: `call_${seen.length}_${Date.now()}`,
                type: "function",
                function: {
                  name: step.tool,
                  arguments: JSON.stringify(step.args),
                },
              },
            ],
          }) + chunk({}, "tool_calls"),
        );
      res.end("data: [DONE]\n\n");
    });
  });
  const listening = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", listening.resolve);
  await listening.promise;
  const agentDir = mkdtempSync(path.join(os.tmpdir(), "ags-omp-agent-"));
  writeFileSync(
    path.join(agentDir, "models.yml"),
    `providers:\n  stub:\n    baseUrl: http://127.0.0.1:${(server.address() as { port: number }).port}/v1\n    api: openai-completions\n    auth: none\n    models:\n      - id: stub-1\n        name: Stub\n        contextWindow: 200000\n        maxTokens: 8000\n`,
  );
  writeFileSync(
    path.join(agentDir, "config.yml"),
    "tools:\n  approvalMode: yolo\n",
  );
  try {
    const args = [
      "-p",
      options.prompt ?? "do it",
      "--model",
      "stub/stub-1",
      "--session-dir",
      path.join(agentDir, "sessions"),
      "--no-skills",
      "--no-rules",
      "--no-lsp",
      "--no-title",
    ];
    const child = spawn("omp", args, {
      cwd: options.project,
      env: { ...process.env, PI_CODING_AGENT_DIR: agentDir },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timer = setTimeout(() => child.kill(), options.timeoutMs ?? 90_000);
    let out = "",
      err = "";
    child.stdout.on("data", (data: Buffer) => {
      out += data;
    });
    child.stderr.on("data", (data: Buffer) => {
      err += data;
    });
    const closed = Promise.withResolvers<number | null>();
    child.once("close", closed.resolve);
    const code = await closed.promise;
    clearTimeout(timer);
    return {
      code,
      out,
      err,
      turns: seen.map((body) =>
        Array.isArray(body.messages) ? (body.messages as unknown[]) : [],
      ),
      tools: Array.isArray(seen[0]?.tools) ? seen[0].tools : [],
      left: steps.length,
    };
  } finally {
    server.close();
    rmSync(agentDir, { recursive: true, force: true });
  }
}
