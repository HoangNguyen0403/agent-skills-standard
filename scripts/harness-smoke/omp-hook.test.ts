import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { renderOmpHook } from "../../cli/src/services/hooks/ompHook";
import { runOmp } from "./omp-run";

const hasOmp = (() => {
  try {
    const result = require("node:child_process").spawnSync(
      "omp",
      ["--version"],
      { encoding: "utf8" },
    );
    return result.status === 0;
  } catch {
    return false;
  }
})();

test(
  "OMP hook reminder and finish checks use real OMP",
  { skip: !hasOmp && "SKIP: omp is not installed" },
  async () => {
    const project = mkdtempSync(
      path.join(os.tmpdir(), "ags-omp-hook-project-"),
    );
    try {
      const hookDir = path.join(project, ".omp/hooks/pre");
      mkdirSync(hookDir, { recursive: true });
      writeFileSync(
        path.join(hookDir, "ags.js"),
        renderOmpHook("1.0.0", "smoke"),
      );
      mkdirSync(path.join(project, ".ags"));
      mkdirSync(path.join(project, "src"));
      writeFileSync(path.join(project, "src/a.ts"), "before a\n");
      writeFileSync(path.join(project, "src/b.ts"), "before b\n");
      writeFileSync(
        path.join(project, ".ags/policy.json"),
        JSON.stringify({
          schema_version: 1,
          rules: [
            {
              id: "smoke-check",
              kind: "required_check",
              when_changed: ["src/**"],
              checks: ["node --test"],
              action: "block",
              reason: "smoke",
              source: { origin: "declared" },
            },
          ],
        }),
      );

      const patch =
        "@@:open src/a.ts\n@@:find\nbefore a\n@@:rep\nafter a\n@@:open src/b.ts\n@@:find\nbefore b\n@@:rep\nafter b";
      const run = await runOmp({
        project,
        script: [
          { tool: "edit", args: { input: patch } },
          { text: "done without checks" },
          { text: "still not verified" },
          {
            text: "NOT VERIFIED: node --test, because the smoke test did not run it",
          },
        ],
      });
      assert.equal(run.code, 0, run.err);
      assert.equal(run.left, 0);
      assert.equal(
        run.turns.length,
        4,
        "two reminders stop after two continuations, without running a check",
      );
      assert.match(
        JSON.stringify(run.turns[1]).replace(/\\"/g, '"'),
        /load_skills_for_files\(files=\["src\/a\.ts","src\/b\.ts"\]\)/,
      );
      assert.match(
        JSON.stringify(run.turns[1]),
        /When you are done, run `node --test` alone in one call before you finish: a `;`, `\|` or `&` after it can hide its result, and then the run does not count\. smoke/,
      );
      assert.match(
        JSON.stringify(run.turns[2]),
        /node --test has not passed since you changed src\/[ab]\.ts\. Run exactly this command, alone in one call\./,
      );
      assert.match(JSON.stringify(run.turns[3]), /NOT VERIFIED: node --test/);
      assert.match(
        readFileSync(path.join(project, "src/a.ts"), "utf8"),
        /after a/,
      );
      assert.match(
        readFileSync(path.join(project, "src/b.ts"), "utf8"),
        /after b/,
      );
    } finally {
      rmSync(project, { recursive: true, force: true });
    }

    const passedProject = mkdtempSync(
      path.join(os.tmpdir(), "ags-omp-hook-pass-"),
    );
    try {
      mkdirSync(path.join(passedProject, ".omp/hooks/pre"), {
        recursive: true,
      });
      mkdirSync(path.join(passedProject, ".ags"));
      mkdirSync(path.join(passedProject, "src"));
      writeFileSync(
        path.join(passedProject, ".omp/hooks/pre/ags.js"),
        renderOmpHook("1.0.0", "smoke"),
      );
      writeFileSync(
        path.join(passedProject, ".ags/policy.json"),
        JSON.stringify({
          schema_version: 1,
          rules: [
            {
              id: "smoke-check",
              kind: "required_check",
              when_changed: ["src/**"],
              checks: ["node --test"],
              action: "block",
              reason: "smoke",
              source: { origin: "declared" },
            },
          ],
        }),
      );
      writeFileSync(path.join(passedProject, "src/a.ts"), "before\n");
      const run = await runOmp({
        project: passedProject,
        script: [
          {
            tool: "edit",
            args: { input: "@@:open src/a.ts\n@@:find\nbefore\n@@:rep\nafter" },
          },
          { tool: "bash", args: { command: "node --test" } },
          { text: "done" },
        ],
      });
      assert.equal(run.code, 0, run.err);
      assert.equal(run.turns.length, 3, "a passing check adds no continuation");
    } finally {
      rmSync(passedProject, { recursive: true, force: true });
    }

    const warnProject = mkdtempSync(
      path.join(os.tmpdir(), "ags-omp-hook-warn-"),
    );
    try {
      mkdirSync(path.join(warnProject, ".omp/hooks/pre"), { recursive: true });
      mkdirSync(path.join(warnProject, ".ags"));
      mkdirSync(path.join(warnProject, "src"));
      writeFileSync(
        path.join(warnProject, ".omp/hooks/pre/ags.js"),
        renderOmpHook("1.0.0", "smoke"),
      );
      writeFileSync(
        path.join(warnProject, ".ags/policy.json"),
        JSON.stringify({
          schema_version: 1,
          rules: [
            {
              id: "smoke-warn",
              kind: "required_check",
              when_changed: ["src/**"],
              checks: ["node --test"],
              action: "warn",
              reason: "smoke",
              source: { origin: "declared" },
            },
          ],
        }),
      );
      writeFileSync(path.join(warnProject, "src/a.ts"), "before\\n");
      const run = await runOmp({
        project: warnProject,
        script: [
          {
            tool: "edit",
            args: {
              input: "@@:open src/a.ts\\n@@:find\\nbefore\\n@@:rep\\nafter",
            },
          },
          { text: "done" },
        ],
      });
      assert.equal(run.code, 0, run.err);
      assert.equal(
        run.turns.length,
        2,
        "warn check does not start another model turn",
      );
      // Print mode does not render display-only extension messages to stdout.
    } finally {
      rmSync(warnProject, { recursive: true, force: true });
    }
  },
);
