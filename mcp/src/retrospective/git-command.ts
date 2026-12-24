import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const GIT_TIMEOUT_MS = 5000;
const GIT_MAX_OUTPUT_BYTES = 1048576;

const GIT_BASE_ARGS = [
  "-c",
  "core.fsmonitor=false",
  "-c",
  `core.hooksPath=${os.devNull}`,
  "-c",
  "core.pager=cat",
  "-c",
  "diff.external=",
  "-c",
  "core.untrackedCache=false",
];

export type GitCommandResult = {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
};

function buildGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: os.devNull,
    // A partial clone fetches a missing file from the remote when Git needs it,
    // and the consent text promises zero network requests. `GIT_NO_LAZY_FETCH`
    // stops that fetch, but only newer Git versions know it. A
    // `GIT_ALLOW_PROTOCOL` that names no real protocol refuses every one,
    // whatever the repository's own settings say; `none` is no protocol. A
    // `-c protocol.allow=never` would not be enough: a repository can override
    // it.
    GIT_NO_LAZY_FETCH: "1",
    GIT_ALLOW_PROTOCOL: "none",
    LC_ALL: "C",
  };
  const pathVal = process.env.PATH ?? process.env.Path;
  if (typeof pathVal === "string") {
    env.PATH = pathVal;
  }
  if (
    process.platform === "win32" &&
    typeof process.env.SystemRoot === "string"
  ) {
    env.SystemRoot = process.env.SystemRoot;
  }
  return env;
}

function readNumericExitCode(err: unknown): number | null {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = Reflect.get(err, "code");
    if (typeof code === "number") {
      return code;
    }
  }
  return null;
}

function readTextProperty(err: unknown, key: "stdout" | "stderr"): string {
  if (typeof err === "object" && err !== null && key in err) {
    const value = Reflect.get(err, key);
    if (typeof value === "string") {
      return value;
    }
  }
  return "";
}

/**
 * Runs Git in `folder` with the restricted environment and limits.
 *
 * A normal exit, also a non-zero one, is returned. A failure to start Git, a
 * timeout, too much output or an aborted signal throws.
 */
export async function runGitCommand(
  folder: string,
  args: readonly string[],
  signal: AbortSignal,
): Promise<GitCommandResult> {
  try {
    const result = await execFileAsync(
      "git",
      [...GIT_BASE_ARGS, "-C", folder, ...args],
      {
        env: buildGitEnv(),
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: GIT_MAX_OUTPUT_BYTES,
        windowsHide: true,
        signal,
      },
    );
    return { stdout: result.stdout, stderr: result.stderr, exitCode: 0 };
  } catch (err: unknown) {
    const exitCode = readNumericExitCode(err);
    if (exitCode === null) {
      throw err;
    }
    return {
      stdout: readTextProperty(err, "stdout"),
      stderr: readTextProperty(err, "stderr"),
      exitCode,
    };
  }
}
