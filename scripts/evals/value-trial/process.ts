import { spawn, spawnSync } from "node:child_process";
import fs from "fs-extra";
import os from "node:os";
import path from "node:path";

export interface CommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
  wallMs: number;
  timedOut: boolean;
}

export class DiskLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DiskLimitError";
  }
}

export async function runCommand(
  command: string,
  args: readonly string[],
  options: {
    cwd: string;
    env?: NodeJS.ProcessEnv;
    timeoutSec?: number;
    input?: string;
    logPath?: string;
  },
): Promise<CommandResult> {
  const startedAt = Date.now();
  const { promise, resolve, reject } = Promise.withResolvers<CommandResult>();
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  let timedOut = false;
  let timeout: NodeJS.Timeout | undefined;
  if (options.timeoutSec && options.timeoutSec > 0) {
    timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutSec * 1000);
  }
  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  child.on("error", (error) => {
    clearTimeout(timeout);
    reject(error);
  });
  child.on("close", (code) => {
    clearTimeout(timeout);
    const result: CommandResult = {
      code,
      stdout,
      stderr,
      wallMs: Date.now() - startedAt,
      timedOut,
    };
    if (options.logPath) {
      fs.ensureDirSync(path.dirname(options.logPath));
      fs.writeFileSync(
        options.logPath,
        [
          `$ ${command} ${args.join(" ")}`,
          `cwd: ${options.cwd}`,
          `exit: ${code ?? "signal"}${timedOut ? " (timeout)" : ""}`,
          "",
          "--- stdout ---",
          stdout,
          "--- stderr ---",
          stderr,
        ].join("\n"),
      );
    }
    resolve(result);
  });
  if (options.input !== undefined) child.stdin.end(options.input);
  else child.stdin.end();
  return promise;
}

export function runShell(
  command: string,
  options: {
    cwd: string;
    timeoutSec?: number;
    env?: NodeJS.ProcessEnv;
    logPath?: string;
    input?: string;
  },
): Promise<CommandResult> {
  return runCommand("/bin/bash", ["-lc", command], options);
}

export function availableDiskBytes(target: string): number {
  const result = spawnSync("df", ["-k", target], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(
      `Cannot read disk space for ${target}: ${result.stderr || result.stdout}`,
    );
  }
  const line = result.stdout.trim().split(/\r?\n/)[1];
  const fields = line?.trim().split(/\s+/) ?? [];
  const availableKb = Number(fields[3]);
  if (!Number.isFinite(availableKb)) {
    throw new Error(`Cannot parse df output for ${target}: ${result.stdout}`);
  }
  return availableKb * 1024;
}

export function assertDiskHeadroom(minGb = 1.5): void {
  const available = availableDiskBytes(os.tmpdir());
  const minimum = minGb * 1024 ** 3;
  if (available < minimum) {
    throw new DiskLimitError(
      `Disk headroom ${(available / 1024 ** 3).toFixed(2)} GB is below ${minGb} GB; stopping before the next block.`,
    );
  }
}

export async function cloneRunCopy(
  template: string,
  destination: string,
): Promise<void> {
  await fs.ensureDir(path.dirname(destination));
  await fs.remove(destination);
  const result = await runCommand("cp", ["-c", "-R", template, destination], {
    cwd: path.dirname(destination),
    timeoutSec: 120,
  });
  if (result.code !== 0) {
    throw new Error(
      `APFS clone failed for ${template} -> ${destination}: ${result.stderr || result.stdout}. Refusing a full copy because disk is constrained.`,
    );
  }
}

export function tail(value: string, max = 4000): string {
  return value.length <= max ? value : value.slice(value.length - max);
}
