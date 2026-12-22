import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs-extra";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import {
  buildGenerationPlan,
  type GenerationPlan,
  type IsolatedStageResult,
} from "./isolated-stage";
import {
  classifyConflictPaths,
  mergeMetadataStages,
  resolveConflicts,
} from "./resolve-conflicts";

const REPOSITORY_ROOT = path.resolve(__dirname, "..", "..");
const tempRoots: string[] = [];
after(async () => {
  await Promise.all(
    tempRoots.map((root) => fs.rm(root, { recursive: true, force: true })),
  );
});

test("conflict classifier covers every planned output but no canonical skill inputs", async () => {
  const plan = await buildGenerationPlan(REPOSITORY_ROOT);
  const paths = [
    ...plan.declaredFiles,
    "skills/common/common-tdd/SKILL.md",
    "skills/common/common-tdd/references/quality-contract.md",
    ".agents/workflows/dev-fix.md",
  ];
  const generatedConflict =
    "<<<<<<< ours\nconflict\n=======\nother\n>>>>>>> theirs\n";
  const generatedDocs = ["AGENTS.md", "server/AGENTS.md", "skills/README.md"];
  const conflictContents = new Map(
    generatedDocs.map((file) => [
      file,
      `hand-written\n<!-- SKILLS_INDEX_START -->\n${generatedConflict}<!-- SKILLS_INDEX_END -->`,
    ]),
  );
  const oursContents = new Map(
    generatedDocs.map((file) => [
      file,
      "hand-written\n<!-- SKILLS_INDEX_START -->\nours generated section\n<!-- SKILLS_INDEX_END -->",
    ]),
  );
  const result = classifyConflictPaths(
    paths,
    plan,
    conflictContents,
    oursContents,
  );
  assert.deepEqual(result.blockedPaths, [
    ".agents/workflows/dev-fix.md",
    "CLAUDE.md",
    "README.md",
    "cli/README.md",
    "skills/common/common-tdd/SKILL.md",
    "skills/common/common-tdd/references/quality-contract.md",
  ]);
  assert.deepEqual(
    result.generatedPaths,
    plan.declaredFiles
      .filter(
        (file) =>
          ![
            "skills/metadata.json",
            "CLAUDE.md",
            "README.md",
            "cli/README.md",
          ].includes(file),
      )
      .sort(),
  );
});

test("all six mixed generated files reject hand-written conflicts", async () => {
  const plan = await buildGenerationPlan(REPOSITORY_ROOT);
  const markerFiles = ["AGENTS.md", "server/AGENTS.md", "skills/README.md"];
  const noMarkerFiles = ["CLAUDE.md", "README.md", "cli/README.md"];
  const markerConflict =
    "authored conflict\n<<<<<<< ours\nleft\n=======\nright\n>>>>>>> theirs\n<!-- SKILLS_INDEX_START -->\nindex\n<!-- SKILLS_INDEX_END -->";
  const conflictContents = new Map<string, string>([
    ...markerFiles.map((file) => [file, markerConflict] as const),
    ...noMarkerFiles.map(
      (file) =>
        [
          file,
          "authored conflict\n<<<<<<< ours\nleft\n=======\nright\n>>>>>>> theirs\n",
        ] as const,
    ),
  ]);
  const oursContents = new Map(
    markerFiles.map((file) => [
      file,
      "authored conflict\n<!-- SKILLS_INDEX_START -->\nours section\n<!-- SKILLS_INDEX_END -->",
    ]),
  );

  const result = classifyConflictPaths(
    [...markerFiles, ...noMarkerFiles],
    plan,
    conflictContents,
    oursContents,
  );

  assert.deepEqual(result.blockedPaths, [
    "AGENTS.md",
    "CLAUDE.md",
    "README.md",
    "cli/README.md",
    "server/AGENTS.md",
    "skills/README.md",
  ]);
  assert.deepEqual(result.generatedPaths, []);
});

test("hand-written conflicts outside generated sections are rejected", async () => {
  const plan = await buildGenerationPlan(REPOSITORY_ROOT);
  const content =
    "authored\n<<<<<<< ours\nleft\n=======\nright\n>>>>>>> theirs\n<!-- SKILLS_INDEX_START -->\nplain\n<!-- SKILLS_INDEX_END -->";
  const result = classifyConflictPaths(
    ["AGENTS.md"],
    plan,
    new Map([["AGENTS.md", content]]),
  );
  assert.deepEqual(result.blockedPaths, ["AGENTS.md"]);
  assert.deepEqual(result.generatedPaths, []);
});

test("metadata merge keeps independent fields, current-side token metrics, later dates, and rejects divergent edits", () => {
  const base = {
    categories: {
      common: {
        version: "1.0.0",
        last_updated: "2026-01-01",
        token_metrics: { total: 1 },
      },
      typescript: { version: "1.0.0", last_updated: "2026-01-01" },
    },
  };
  const ours = {
    categories: {
      common: {
        version: "2.0.0",
        last_updated: "2026-02-01",
        token_metrics: { total: 2 },
      },
      typescript: { version: "1.0.0", last_updated: "2026-01-01" },
    },
  };
  const theirs = {
    categories: {
      common: {
        version: "2.0.0",
        last_updated: "2026-03-01",
        token_metrics: { total: 3 },
      },
      typescript: { version: "3.0.0", last_updated: "2026-04-01" },
    },
  };

  const merged = mergeMetadataStages(base, ours, theirs);
  assert.equal(merged.conflicts.length, 0);
  assert.deepEqual(merged.value, {
    categories: {
      common: {
        version: "2.0.0",
        last_updated: "2026-03-01",
        token_metrics: { total: 2 },
      },
      typescript: { version: "3.0.0", last_updated: "2026-04-01" },
    },
  });

  const divergent = mergeMetadataStages(base, ours, {
    categories: {
      ...theirs.categories,
      common: { ...theirs.categories.common, version: "4.0.0" },
    },
  });
  assert.deepEqual(divergent.conflicts, ["categories.common.version"]);
});

test("first-run and second-run generator failures restore index, files, and lock", async () => {
  for (const failedCall of [1, 2]) {
    const fixture = await createRebaseFixture(`rollback-${failedCall}`, {
      lock: failedCall === 1,
    });
    const before = await captureFixtureState(fixture);
    let call = 0;
    const failOnce = async (): Promise<IsolatedStageResult> => {
      call += 1;
      await fs.writeFile(
        path.join(fixture.repo, "generated.txt"),
        `published-${call}`,
      );
      await fs.writeFile(
        path.join(fixture.repo, "published.txt"),
        `published-${call}`,
      );
      await fs.writeFile(
        path.join(fixture.repo, "new-output.txt"),
        `new-output-${call}`,
      );
      await fs.writeFile(
        path.join(fixture.repo, ".skills-lock.json"),
        `new-lock-${call}`,
      );
      return generatorResult(
        call !== failedCall,
        [
          "generated.txt",
          "published.txt",
          "new-output.txt",
          ".skills-lock.json",
        ],
        call === failedCall ? "injected failure" : undefined,
      );
    };
    const failed = await resolveConflicts(
      fixture.repo,
      failOnce,
      async () => fixture.plan,
    );
    assert.equal(failed, 1);
    assert.deepEqual(await captureFixtureState(fixture), before);

    let retries = 0;
    const succeeds = async (): Promise<IsolatedStageResult> => {
      retries += 1;
      if (retries === 1) {
        await fs.writeFile(
          path.join(fixture.repo, "generated.txt"),
          "regenerated",
        );
        await fs.writeFile(
          path.join(fixture.repo, "published.txt"),
          "newly published",
        );
        await fs.writeFile(
          path.join(fixture.repo, "new-output.txt"),
          "new output",
        );
        await fs.writeFile(
          path.join(fixture.repo, ".skills-lock.json"),
          "new lock",
        );
        return generatorResult(true, [
          "generated.txt",
          "published.txt",
          ".skills-lock.json",
        ]);
      }
      return generatorResult(true, []);
    };
    assert.equal(
      await resolveConflicts(fixture.repo, succeeds, async () => fixture.plan),
      0,
    );
    assert.equal(retries, 3);
    assert.deepEqual(
      await fs.readFile(path.join(fixture.repo, "generated.txt"), "utf8"),
      "regenerated",
    );
    assert.match(
      git(fixture.repo, ["status", "--porcelain=v2"]),
      /\.M .*notes\.md/,
    );
    assert.ok(
      git(fixture.repo, ["diff", "--", "notes.md"]).includes("unrelated edit"),
    );
  }
});

test("metadata conflicts with typed, copied, or duplicate unstaged owners are refused", async () => {
  for (const [name, owner] of [
    ["copied-owner", "shared-owner"],
    ["typed-owner", "manual-owner"],
    ["duplicate-owner-key", "typed by hand"],
  ]) {
    const fixture = await createRebaseFixture(`metadata-${name}`, {
      mergeableMetadata: true,
    });
    const metadataPath = path.join(fixture.repo, "skills/metadata.json");
    const current = await fs.readFile(metadataPath, "utf8");
    const edited =
      name === "duplicate-owner-key"
        ? current.replace(
            '      "owners": [',
            `      "owners": ["${owner}"],\n      "owners": [`,
          )
        : name === "typed-owner"
          ? current.replace(
              '"base-owner"',
              `"base-owner",\n          "${owner}"`,
            )
          : current.replace('"base-owner"', `"${owner}"`);
    assert.notEqual(edited, current);
    await fs.writeFile(metadataPath, edited);
    const before = await captureFixtureState(fixture);
    const messages: string[] = [];
    const originalError = console.error;
    console.error = (...values: unknown[]) => messages.push(values.join(" "));
    try {
      assert.equal(
        await resolveConflicts(
          fixture.repo,
          generatorResultForbid,
          async () => fixture.plan,
        ),
        1,
      );
    } finally {
      console.error = originalError;
    }
    assert.match(
      messages.join("\n"),
      /Edited by hand: skills\/metadata\.json \(finish it and run git add first\)/,
    );
    assert.deepEqual(await captureFixtureState(fixture), before);
  }
});

test("metadata clashes and hand-written conflicts are both reported without changes", async () => {
  const fixture = await createRebaseFixture("combined-refusal", {
    handConflict: true,
    divergentMetadata: true,
  });
  const before = await captureFixtureState(fixture);
  const messages: string[] = [];
  const originalError = console.error;
  console.error = (...values: unknown[]) => messages.push(values.join(" "));
  try {
    assert.equal(
      await resolveConflicts(
        fixture.repo,
        generatorResultForbid,
        async () => fixture.plan,
      ),
      1,
    );
  } finally {
    console.error = originalError;
  }
  assert.match(messages.join("\n"), /categories\.common\.version/);
  assert.match(messages.join("\n"), /handwritten\.md/);
  assert.deepEqual(await captureFixtureState(fixture), before);
});

test("marked-section rebase with authored drift is refused without changes", async () => {
  const fixture = await createMarkedSectionRebaseFixture();
  const before = await captureFixtureState(fixture);
  const messages: string[] = [];
  const originalError = console.error;
  console.error = (...values: unknown[]) => messages.push(values.join(" "));
  try {
    assert.equal(
      await resolveConflicts(
        fixture.repo,
        generatorResultForbid,
        async () => fixture.plan,
      ),
      1,
    );
  } finally {
    console.error = originalError;
  }
  assert.match(messages.join("\n"), /AGENTS\.md/);
  assert.deepEqual(await captureFixtureState(fixture), before);
});

test("stopped git am --3way is refused without changing repository state", async () => {
  const fixture = await createGitAmConflictFixture();
  assert.ok(await fs.pathExists(path.join(fixture.repo, ".git/rebase-apply")));
  assert.equal(
    await fs.pathExists(path.join(fixture.repo, ".git/rebase-apply/rebasing")),
    false,
  );
  const before = await captureFixtureState(fixture);
  const messages: string[] = [];
  const originalError = console.error;
  console.error = (...values: unknown[]) => messages.push(values.join(" "));
  try {
    assert.equal(
      await resolveConflicts(
        fixture.repo,
        generatorResultForbid,
        async () => fixture.plan,
      ),
      1,
    );
  } finally {
    console.error = originalError;
  }
  assert.match(messages.join("\n"), /no rebase is in progress/i);
  assert.deepEqual(await captureFixtureState(fixture), before);
});
test(
  "real rebase conflicts in generated outputs are rebuilt and can continue",
  { timeout: 300_000 },
  async () => {
    const tempRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "ags-rebase-resolve-"),
    );
    tempRoots.push(tempRoot);
    const repo = path.join(tempRoot, "repo");
    execFileSync("git", ["clone", "--quiet", REPOSITORY_ROOT, repo]);
    await fs.copyFile(
      path.join(REPOSITORY_ROOT, "scripts/generation/resolve-conflicts.ts"),
      path.join(repo, "scripts/generation/resolve-conflicts.ts"),
    );
    await fs.appendFile(
      path.join(repo, ".git/info/exclude"),
      "\nnode_modules\nartifacts\n.skills-lock.json\n",
    );
    configureRepo(repo);
    for (const subdir of ["", "cli", "mcp", "server", "website"]) {
      const source = path.join(REPOSITORY_ROOT, subdir, "node_modules");
      const destination = path.join(repo, subdir, "node_modules");
      if (await fs.pathExists(source))
        await fs.symlink(source, destination, "dir");
    }
    const base = git(repo, ["rev-parse", "HEAD"]).trim();

    setCategory(repo, "common", "900.0.0", "2026-12-23");
    generate(repo, ["--adopt-base", base]);
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-m", "upstream generated changes"]);
    const upstreamCommit = git(repo, ["rev-parse", "HEAD"]).trim();

    git(repo, ["checkout", "-b", "rebase-topic", base]);
    setCategory(repo, "common", "900.0.0", "2026-12-24");
    setCategory(repo, "typescript", "901.0.0", "2026-12-24");
    generate(repo, ["--adopt-base", base]);
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-m", "topic generated changes"]);
    let rebaseOutput = "";
    try {
      execFileSync("git", ["rebase", upstreamCommit], {
        cwd: repo,
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (error: unknown) {
      if (error instanceof Error && "stdout" in error) {
        const stdout = error.stdout;
        const stderr = "stderr" in error ? error.stderr : "";
        rebaseOutput = `${typeof stdout === "string" ? stdout : ""}${typeof stderr === "string" ? stderr : ""}`;
      }
    }
    assert.match(rebaseOutput, /CONFLICT/);
    const conflictPaths = git(repo, ["diff", "--name-only", "--diff-filter=U"])
      .trim()
      .split("\n");
    assert.ok(conflictPaths.includes("skills/metadata.json"));
    const conflictsBefore = new Map(
      await Promise.all(
        conflictPaths.map(
          async (file) =>
            [file, await fs.readFile(path.join(repo, file), "utf8")] as const,
        ),
      ),
    );
    const lock = path.join(repo, ".skills-lock.json");
    const lockBefore = Buffer.from("local lock state");
    await fs.writeFile(lock, lockBefore);
    const failure = await resolveConflicts(repo, async () =>
      generatorResult(false, [], "injected generator refusal"),
    );
    assert.equal(failure, 1);
    assert.deepEqual(
      git(repo, ["diff", "--name-only", "--diff-filter=U"]).trim().split("\n"),
      conflictPaths,
    );
    for (const [file, content] of conflictsBefore) {
      assert.equal(await fs.readFile(path.join(repo, file), "utf8"), content);
    }
    assert.deepEqual(await fs.readFile(lock), lockBefore);
    await fs.remove(lock);

    const command = execFileSync(
      "node",
      ["--import", "tsx", "scripts/generation/resolve-conflicts.ts"],
      {
        cwd: repo,
        encoding: "utf8",
        stdio: "pipe",
      },
    );
    assert.match(command, /git rebase --continue/);
    assert.match(command, /pnpm generate-indices/);
    execFileSync("git", ["rebase", "--continue"], {
      cwd: repo,
      env: { ...process.env, GIT_EDITOR: "true" },
      stdio: "pipe",
    });
    assert.equal(git(repo, ["status", "--porcelain"]).trim(), "");
  },
);

async function createMarkedSectionRebaseFixture(): Promise<RebaseFixture> {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "ags-marked-section-rebase-"),
  );
  tempRoots.push(root);
  const repo = path.join(root, "repo");
  await fs.ensureDir(repo);
  git(repo, ["init", "-q"]);
  configureRepo(repo);
  const base =
    "authored base\n<!-- SKILLS_INDEX_START -->\nbase section\n<!-- SKILLS_INDEX_END -->\n";
  await fs.writeFile(path.join(repo, "AGENTS.md"), base);
  git(repo, ["add", "AGENTS.md"]);
  git(repo, ["commit", "-m", "base"]);
  const baseCommit = git(repo, ["rev-parse", "HEAD"]).trim();

  git(repo, ["checkout", "-b", "onto"]);
  await fs.writeFile(
    path.join(repo, "AGENTS.md"),
    "authored base\n<!-- SKILLS_INDEX_START -->\nupstream section\n<!-- SKILLS_INDEX_END -->\n",
  );
  git(repo, ["commit", "-am", "upstream section"]);
  const onto = git(repo, ["rev-parse", "HEAD"]).trim();

  git(repo, ["checkout", "-b", "topic", baseCommit]);
  await fs.writeFile(
    path.join(repo, "AGENTS.md"),
    "authored base\ntopic authored line\n<!-- SKILLS_INDEX_START -->\ntopic section\n<!-- SKILLS_INDEX_END -->\n",
  );
  git(repo, ["commit", "-am", "topic section and authored line"]);
  try {
    git(repo, ["rebase", onto]);
  } catch {
    // Expected generated-section conflict.
  }
  return {
    repo,
    plan: {
      targetAgents: [],
      configuredCategories: [],
      selectedSkillIds: [],
      skillRefs: {},
      declaredFiles: ["AGENTS.md"],
      canonicalCategoryIndexes: [],
      hostCategoryIndexes: [],
      indexJsonCategories: [],
      mirrorFiles: [],
      ruleFiles: [],
      workflowSources: [],
      workflowOutputs: [],
      specialistOutputs: [],
      missingWorkflowSources: [],
    },
  };
}

async function createGitAmConflictFixture(): Promise<RebaseFixture> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-git-am-conflict-"));
  tempRoots.push(root);
  const repo = path.join(root, "repo");
  await fs.ensureDir(repo);
  git(repo, ["init", "-q"]);
  configureRepo(repo);
  await fs.writeFile(path.join(repo, "handwritten.md"), "base\n");
  git(repo, ["add", "handwritten.md"]);
  git(repo, ["commit", "-m", "base"]);
  const base = git(repo, ["rev-parse", "HEAD"]).trim();
  git(repo, ["checkout", "-b", "patch"]);
  await fs.writeFile(path.join(repo, "handwritten.md"), "patch side\n");
  git(repo, ["commit", "-am", "patch change"]);
  const patch = git(repo, ["format-patch", "-1", "--stdout"]);
  await fs.writeFile(path.join(root, "change.patch"), patch);
  git(repo, ["checkout", "-b", "target", base]);
  await fs.writeFile(path.join(repo, "handwritten.md"), "target side\n");
  git(repo, ["commit", "-am", "target change"]);
  try {
    git(repo, ["am", "--3way", path.join(root, "change.patch")]);
  } catch {
    // Expected patch conflict.
  }
  return {
    repo,
    plan: {
      targetAgents: [],
      configuredCategories: [],
      selectedSkillIds: [],
      skillRefs: {},
      declaredFiles: ["handwritten.md"],
      canonicalCategoryIndexes: [],
      hostCategoryIndexes: [],
      indexJsonCategories: [],
      mirrorFiles: [],
      ruleFiles: [],
      workflowSources: [],
      workflowOutputs: [],
      specialistOutputs: [],
      missingWorkflowSources: [],
    },
  };
}

interface RebaseFixture {
  repo: string;
  plan: GenerationPlan;
}

async function createRebaseFixture(
  name: string,
  options: {
    lock?: boolean;
    handConflict?: boolean;
    divergentMetadata?: boolean;
    mergeableMetadata?: boolean;
  } = {},
): Promise<RebaseFixture> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), `ags-${name}-`));
  tempRoots.push(root);
  const repo = path.join(root, "repo");
  await fs.ensureDir(repo);
  git(repo, ["init", "-q"]);
  await fs.appendFile(path.join(repo, ".git/info/exclude"), "\nartifacts\n");
  configureRepo(repo);
  const metadata = (version: string, lastUpdated = "2026-01-01"): string =>
    `${JSON.stringify(
      {
        categories: {
          common: {
            version,
            owners: ["base-owner"],
            token_metrics: { count: 1 },
            last_updated: lastUpdated,
          },
          typescript: {
            version: "1.0.0",
            owners: ["shared-owner"],
          },
        },
      },
      null,
      2,
    )}\n`;
  await fs.writeFile(path.join(repo, "generated.txt"), "base-generated");
  await fs.writeFile(path.join(repo, "published.txt"), "base-published");
  await fs.writeFile(path.join(repo, "handwritten.md"), "base-handwritten");
  await fs.writeFile(path.join(repo, "notes.md"), "base notes\n");
  await fs.ensureDir(path.join(repo, "skills"));
  await fs.writeFile(
    path.join(repo, "skills/metadata.json"),
    metadata("1.0.0"),
  );
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-m", "base"]);
  const base = git(repo, ["rev-parse", "HEAD"]).trim();

  git(repo, ["checkout", "-b", "onto"]);
  await fs.writeFile(path.join(repo, "generated.txt"), "onto-generated");
  await fs.writeFile(
    path.join(repo, "skills/metadata.json"),
    metadata("2.0.0", options.mergeableMetadata ? "2026-02-01" : "2026-01-01"),
  );
  if (options.handConflict)
    await fs.writeFile(path.join(repo, "handwritten.md"), "onto-handwritten");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-m", "onto changes"]);

  git(repo, ["checkout", "-b", "topic", base]);
  await fs.writeFile(path.join(repo, "generated.txt"), "topic-generated");
  await fs.writeFile(
    path.join(repo, "skills/metadata.json"),
    metadata(
      options.divergentMetadata ? "3.0.0" : "2.0.0",
      options.mergeableMetadata ? "2026-03-01" : "2026-01-01",
    ),
  );
  if (options.handConflict)
    await fs.writeFile(path.join(repo, "handwritten.md"), "topic-handwritten");
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-m", "topic changes"]);
  try {
    git(repo, ["rebase", "onto"]);
  } catch {
    // A stopped rebase is the fixture input.
  }
  await fs.writeFile(
    path.join(repo, "notes.md"),
    "base notes\nunrelated edit\n",
  );
  if (options.lock)
    await fs.writeFile(path.join(repo, ".skills-lock.json"), "old lock");
  return {
    repo,
    plan: {
      targetAgents: [],
      configuredCategories: [],
      selectedSkillIds: [],
      skillRefs: {},
      declaredFiles: ["generated.txt", "published.txt", "skills/metadata.json"],
      canonicalCategoryIndexes: [],
      hostCategoryIndexes: [],
      indexJsonCategories: [],
      mirrorFiles: [],
      ruleFiles: [],
      workflowSources: [],
      workflowOutputs: [],
      specialistOutputs: [],
      missingWorkflowSources: [],
    },
  };
}

async function captureFixtureState(fixture: RebaseFixture): Promise<{
  status: string;
  index: string;
  files: Record<string, string | null>;
}> {
  const files: Record<string, string | null> = {};
  for (const file of [
    "AGENTS.md",
    "generated.txt",
    "published.txt",
    "new-output.txt",
    "handwritten.md",
    "notes.md",
    "skills/metadata.json",
    ".skills-lock.json",
  ]) {
    try {
      files[file] = await fs.readFile(path.join(fixture.repo, file), "utf8");
    } catch {
      files[file] = null;
    }
  }
  return {
    status: git(fixture.repo, [
      "status",
      "--porcelain=v2",
      "--untracked-files=all",
    ]),
    index: git(fixture.repo, ["ls-files", "-s"]),
    files,
  };
}

function generatorResult(
  success: boolean,
  copiedBackFiles: string[],
  error?: string,
): IsolatedStageResult {
  return {
    success,
    attemptId: "test",
    checkOnly: false,
    copiedBackFiles,
    verifiedFiles: [],
    logPath: "injected-log",
    receiptPath: "injected-receipt",
    ...(error ? { error } : {}),
  };
}

async function generatorResultForbid(): Promise<IsolatedStageResult> {
  throw new Error("preflight must not call generator");
}

function configureRepo(repo: string): void {
  git(repo, ["config", "user.email", "probe@example.invalid"]);
  git(repo, ["config", "user.name", "probe"]);
  git(repo, ["config", "core.hooksPath", "/dev/null"]);
  git(repo, ["config", "rerere.enabled", "false"]);
}

function git(repo: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd: repo,
    encoding: "utf8",
    stdio: "pipe",
  });
}

function setCategory(
  repo: string,
  category: string,
  version: string,
  lastUpdated: string,
): void {
  const file = path.join(repo, "skills/metadata.json");
  const metadata = JSON.parse(fs.readFileSync(file, "utf8")) as {
    categories: Record<string, { version: string; last_updated: string }>;
  };
  metadata.categories[category].version = version;
  metadata.categories[category].last_updated = lastUpdated;
  fs.writeFileSync(file, `${JSON.stringify(metadata, null, 2)}\n`);
}

function generate(repo: string, args: string[]): void {
  execFileSync(
    "node",
    ["--import", "tsx", "scripts/generation/index.ts", ...args],
    {
      cwd: repo,
      encoding: "utf8",
      stdio: "pipe",
    },
  );
}
