import { spawn } from "node:child_process";
import os from "node:os";
import fs from "fs-extra";
import * as path from "node:path";
import { answerPath, loadManifest, saveManifest } from "./manifest";
import { CURRENT_INSTRUCTION_VERSION } from "./constants";
import {
  assertCurrentSourceMatchesManifest,
  readCurrentSource,
  sourceKey,
} from "./snapshot";
import { aggregateUsage, mergeRunUsage, parseUsageFromJsonl } from "./usage";
import type {
  ArmName,
  ManifestSkill,
  TaskAttemptRecord,
  UsageSample,
} from "./types";

export type EvalRunnerResult =
  string | { answer: string; usage: UsageSample | null };
export type EvalRunner = (prompt: string) => Promise<EvalRunnerResult>;

export class EvalQuotaPausedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EvalQuotaPausedError";
  }
}

export const DEFAULT_EVALS_MODEL = "gpt-5.6-luna";
export const DEFAULT_EVALS_REASONING_EFFORT = "high";
export interface EvalWorkerConfig {
  model: string;
  reasoningEffort: "low" | "medium" | "high" | "xhigh";
}

export function evalWorkerConfig(
  env: NodeJS.ProcessEnv = process.env,
): EvalWorkerConfig {
  const reasoningEffort =
    env.EVALS_REASONING_EFFORT ?? DEFAULT_EVALS_REASONING_EFFORT;
  if (
    !(["low", "medium", "high", "xhigh"] as const).includes(
      reasoningEffort as EvalWorkerConfig["reasoningEffort"],
    )
  ) {
    throw new Error(
      "EVALS_REASONING_EFFORT must be one of: low, medium, high, xhigh.",
    );
  }
  return {
    model: env.EVALS_MODEL?.trim() || DEFAULT_EVALS_MODEL,
    reasoningEffort: reasoningEffort as EvalWorkerConfig["reasoningEffort"],
  };
}

export function codexExecArgs(
  repoRoot: string,
  config: EvalWorkerConfig,
): string[] {
  return [
    "exec",
    "--ephemeral",
    "--ignore-user-config",
    "--ignore-rules",
    "--model",
    config.model,
    "--config",
    `model_reasoning_effort=${JSON.stringify(config.reasoningEffort)}`,
    "--sandbox",
    "read-only",
    "--json",
    "-C",
    repoRoot,
  ];
}

function quotaPausedError(errorText: string): EvalQuotaPausedError | undefined {
  if (!/hit your usage limit|usage limit|rate limit/i.test(errorText)) {
    return undefined;
  }
  const retryAt = errorText.match(/try again at ([^.\n]+(?:\.[^.\n]+)?)/i)?.[1];
  return new EvalQuotaPausedError(
    retryAt
      ? `Codex usage limit reached; try again at ${retryAt}.`
      : "Codex usage limit reached; retry after quota access is restored.",
  );
}

/**
 * Read the terminal error from stdout JSON events. Codex 0.167 also prints
 * retryable errors on stdout but exits non-zero only for a terminal failure,
 * so the last `turn.failed` wins, then the last `error`, then stderr.
 */
function terminalStdoutError(stdout: string): string | undefined {
  let lastError: string | undefined;
  let lastTurnFailed: string | undefined;
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object") continue;
    const event = parsed as {
      type?: unknown;
      message?: unknown;
      error?: { message?: unknown };
    };
    if (event.type === "error" && typeof event.message === "string") {
      lastError = event.message;
      continue;
    }
    if (
      event.type === "turn.failed" &&
      typeof event.error?.message === "string"
    ) {
      lastTurnFailed = event.error.message;
    }
  }
  return lastTurnFailed ?? lastError;
}

/**
 * Classify a non-zero `codex exec` exit. Codex 0.167 reports failures on
 * stdout JSON with empty stderr, so the terminal stdout error is preferred
 * over stderr. Pure so this is testable without spawning a real worker.
 */
export function codexFailureError(stdout: string, stderr: string): Error {
  const terminalError = terminalStdoutError(stdout)?.trim();
  const quotaError = quotaPausedError(terminalError || stderr);
  if (quotaError) return quotaError;
  const detail = Array.from(
    new Set(
      [terminalError, stderr.trim()].filter((part): part is string =>
        Boolean(part),
      ),
    ),
  ).join("\n");
  return detail
    ? new Error(`Codex eval worker failed: ${detail}`)
    : new Error("Codex eval worker failed with no error output.");
}

/** Count unfilled lanes without starting a worker or reading prompt content. */
export function missingAnswerCount(runDir: string): number {
  const manifest = loadManifest(runDir);
  let missing = 0;
  for (const skill of manifest.skills) {
    for (const currentCase of skill.cases) {
      const arms: Array<ArmName | undefined> =
        currentCase.kind === "trigger"
          ? [undefined]
          : ["baseline", "with-skill"];
      for (const arm of arms) {
        if (
          !fs.existsSync(
            answerPath(runDir, manifest, skill, currentCase.id, arm),
          )
        ) {
          missing += 1;
        }
      }
    }
  }
  return missing;
}

function countAnswerFiles(runDir: string): number {
  const answersDir = path.join(runDir, "answers");
  if (!fs.existsSync(answersDir)) return 0;
  return fs
    .readdirSync(answersDir, { recursive: true })
    .filter((entry) => String(entry).endsWith(".md")).length;
}

function promptPath(
  runDir: string,
  category: string,
  skill: ManifestSkill,
  caseId: string,
): string {
  const aggregatePath = path.join(
    runDir,
    "prompts",
    ...(category === "all" ? [skill.category] : []),
    skill.skillName,
    `${caseId}.md`,
  );
  if (fs.existsSync(aggregatePath) || category !== "all") return aggregatePath;
  // Compatibility for selective aggregate manifests created before category paths were fixed.
  return path.join(runDir, "prompts", skill.skillName, `${caseId}.md`);
}

export function isolatedInstruction(
  prompt: string,
  skillMarkdown?: string,
  _kind?: "eval" | "pressure" | "trigger",
): string {
  const sections = [
    "You are an isolated evaluation worker. Respond to the task using only the supplied prompt and skill content. Do not inspect repository files, use tools, or infer hidden labels. These are prompt instructions, not host-enforced tool restrictions; read-only filesystem capability does not prove tool-free execution.",
    "Return only the answer to the supplied task. Do not describe this instruction.",
    "Answer the concrete task directly. State assumptions instead of refusing because no repository context was supplied.",
    `\n# Task\n${prompt}`,
  ];
  if (skillMarkdown) {
    sections.push(`\n# Loaded skill\n${skillMarkdown}`);
  }
  return sections.join("\n");
}
export function codexRunner(
  repoRoot: string,
  config = evalWorkerConfig(),
): EvalRunner {
  return (prompt) =>
    new Promise<EvalRunnerResult>((resolve, reject) => {
      const tempDir = fs.mkdtempSync(
        path.join(os.tmpdir(), "ags-eval-worker-"),
      );
      const outputPath = path.join(tempDir, "answer.md");
      const startedAt = Date.now();
      const execution = spawn(
        "codex",
        [
          ...codexExecArgs(repoRoot, config),
          "--output-last-message",
          outputPath,
          "-",
        ],
        { stdio: ["pipe", "pipe", "pipe"] },
      );
      let stderr = "";
      let stdout = "";
      execution.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      execution.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      execution.on("error", (error) => {
        fs.removeSync(tempDir);
        reject(error);
      });
      execution.on("close", (code) => {
        try {
          if (code !== 0) {
            throw codexFailureError(stdout, stderr);
          }
          const answer = fs.readFileSync(outputPath, "utf8").trim();
          if (!answer)
            throw new Error("Codex eval worker returned no final answer.");
          const usage = parseUsageFromJsonl(stdout, Date.now() - startedAt);
          resolve({ answer, usage });
        } catch (error) {
          reject(error);
        } finally {
          fs.removeSync(tempDir);
        }
      });
      execution.stdin.end(prompt);
    });
}

/** Execute only answer files not already reused from an immutable baseline. */
export async function executeMissingAnswers(
  runDir: string,
  options: {
    repoRoot: string;
    runner?: EvalRunner;
    now?: Date;
    concurrency?: number;
    workerConfig?: EvalWorkerConfig;
  },
): Promise<number> {
  const manifest = loadManifest(runDir);
  if (
    manifest.metadata.evidenceMode === "composite" ||
    /composite immutable evidence/i.test(manifest.metadata.agent ?? "")
  ) {
    throw new Error(
      `Cannot generate answers for immutable composite run '${manifest.runId}'. Create a fresh run to generate new evidence.`,
    );
  }
  const protocolVersion =
    manifest.schemaVersion === 2
      ? manifest.protocol?.instructionVersion
      : "governing-skill-v1";
  if (protocolVersion !== CURRENT_INSTRUCTION_VERSION) {
    throw new Error(
      `Cannot execute answers for protocol '${protocolVersion ?? "unknown"}'. Active generation requires '${CURRENT_INSTRUCTION_VERSION}'. Historical runs cannot be resumed or extended with new answer generation.`,
    );
  }
  const workerConfig = options.workerConfig ?? evalWorkerConfig();
  const runner = options.runner ?? codexRunner(options.repoRoot, workerConfig);
  const jobs: Array<{
    output: string;
    prompt: string;
    evidence: string;
    arm?: ArmName;
  }> = [];
  for (const skill of manifest.skills) {
    const source = readCurrentSource(options.repoRoot, skill);
    assertCurrentSourceMatchesManifest(
      manifest,
      sourceKey(skill.category, skill.skillName),
      source,
    );
    for (const currentCase of skill.cases) {
      const prompt = fs.readFileSync(
        promptPath(runDir, manifest.category, skill, currentCase.id),
        "utf8",
      );
      const arms: Array<ArmName | undefined> =
        currentCase.kind === "trigger"
          ? [undefined]
          : ["baseline", "with-skill"];
      for (const arm of arms) {
        const output = answerPath(runDir, manifest, skill, currentCase.id, arm);
        if (fs.existsSync(output)) continue;
        jobs.push({
          output,
          prompt: isolatedInstruction(
            prompt,
            arm === "with-skill" ? source.skillMarkdown : undefined,
            currentCase.kind,
          ),
          evidence: `${sourceKey(skill.category, skill.skillName)} ${currentCase.id}`,
          arm,
        });
      }
    }
  }
  const configuredConcurrency =
    options.concurrency ?? Number(process.env.EVALS_CONCURRENCY ?? 1);
  const concurrency = Math.max(1, Math.min(4, configuredConcurrency || 1));
  const initialMissing = new Set(jobs.map((job) => job.output));
  const attempts: TaskAttemptRecord[] = [];
  let quotaObserved = false;
  let next = 0;
  const executions = await Promise.allSettled(
    Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
      while (!quotaObserved && next < jobs.length) {
        const jobIndex = next++;
        if (jobIndex >= jobs.length) return;
        const job = jobs[jobIndex];
        if (!job) return;
        try {
          const result = await runner(job.prompt);
          if (!result) throw new Error(`Empty response for ${job.evidence}`);
          const { answer, usage } =
            typeof result === "string"
              ? { answer: result, usage: null as UsageSample | null }
              : result;
          if (!answer) throw new Error(`Empty response for ${job.evidence}`);
          fs.ensureDirSync(path.dirname(job.output));
          fs.writeFileSync(job.output, `${answer}\n`);
          attempts.push({ arm: job.arm, outcome: "completed", usage });
        } catch (error) {
          if (error instanceof EvalQuotaPausedError) {
            quotaObserved = true;
          }
          attempts.push({
            arm: job.arm,
            outcome:
              error instanceof EvalQuotaPausedError ? "interrupted" : "failed",
            usage: null,
          });
          throw error;
        }
      }
    }),
  );
  const failed = executions.find(
    (execution): execution is PromiseRejectedResult =>
      execution.status === "rejected",
  );
  const newlyWritten = [...initialMissing].filter((output) =>
    fs.existsSync(output),
  ).length;
  const completedAnswerCount = countAnswerFiles(runDir);
  const evidenceMode =
    manifest.metadata.evidenceMode ??
    (manifest.schemaVersion === 2 && manifest.baselineRunId
      ? "incremental"
      : "fresh");
  const freshUsage = aggregateUsage(
    attempts.map((attempt) => ({ arm: attempt.arm, usage: attempt.usage })),
    workerConfig.model,
  );
  manifest.metadata = {
    ...manifest.metadata,
    agent: "Codex CLI isolated worker",
    model: workerConfig.model,
    reasoningEffort: workerConfig.reasoningEffort,
    evidenceMode,
    freshAnswerCount:
      evidenceMode === "fresh"
        ? completedAnswerCount
        : (manifest.metadata.freshAnswerCount ?? 0) + newlyWritten,
    reusedAnswerCount: manifest.metadata.reusedAnswerCount ?? 0,
    usage: mergeRunUsage(
      manifest.metadata.usage,
      freshUsage,
      workerConfig.model,
    ),
    taskUsage: [...(manifest.metadata.taskUsage ?? []), ...attempts],
  };
  saveManifest(runDir, manifest);
  if (failed) {
    const quotaError = executions.find(
      (execution): execution is PromiseRejectedResult =>
        execution.status === "rejected" &&
        execution.reason instanceof EvalQuotaPausedError,
    );
    if (quotaError) {
      throw new EvalQuotaPausedError(
        `${quotaError.reason.message} Progress is saved; ${missingAnswerCount(runDir)} fresh answer(s) remain. Rerun the same command with --execute.`,
      );
    }
    throw failed.reason;
  }
  if (missingAnswerCount(runDir) === 0) {
    manifest.metadata.completedAt = (options.now ?? new Date()).toISOString();
    saveManifest(runDir, manifest);
  }
  return newlyWritten;
}
