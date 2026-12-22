import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  collectChangeNotes,
  loadReleaseChangeNotes,
  parseChangeNote,
  renderChangeNotes,
  writeCollectedChanges,
  writeReleaseChangeNotes,
} from "./changes";

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ags-changes-"));
  try {
    await run(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

function note(stream: string, type: string, body: string): string {
  return `---\nstream: ${stream}\ntype: ${type}\n---\n${body}\n`;
}

test("parses exact front matter and rejects malformed notes", () => {
  assert.deepEqual(
    parseChangeNote("a.md", note("cli", "added", "New command")),
    { fileName: "a.md", stream: "cli", type: "added", body: "New command" },
  );
  for (const invalid of [
    note("unknown", "added", "Text"),
    note("cli", "unknown", "Text"),
    "---\nstream: cli\ntype: added\nextra: no\n---\nText",
    "---\ntype: added\n---\nText",
    "---\nstream: cli\ntype: added\n---\n   ",
  ]) {
    assert.throws(() => parseChangeNote("bad.md", invalid), /bad\.md/);
  }
});

test("renders categories in order and note bodies as name-sorted bullets", () => {
  assert.equal(
    renderChangeNotes([
      {
        fileName: "z.md",
        stream: "cli",
        type: "fixed",
        body: "Fixed it\nwith care",
      },
      { fileName: "b.md", stream: "cli", type: "added", body: "First\nsecond" },
      { fileName: "a.md", stream: "cli", type: "added", body: "- one\n- two" },
      { fileName: "c.md", stream: "cli", type: "security", body: "Secure" },
      {
        fileName: "d.md",
        stream: "cli",
        type: "added",
        body: "First line\n\nThird line",
      },
    ]),
    "### Added\n- one\n- two\n- First\n  second\n- First line\n\n  Third line\n\n### Fixed\n- Fixed it\n  with care\n\n### Security\n- Secure",
  );
});

test("collect treats a missing changes directory as empty", async () => {
  await withTempDir(async (root) => {
    assert.deepEqual(await collectChangeNotes(path.join(root, "changes")), []);
  });
});

test("collect ignores hidden files created by the operating system", async () => {
  await withTempDir(async (root) => {
    const changesDir = path.join(root, "changes");
    await fs.mkdir(changesDir);
    await fs.writeFile(path.join(changesDir, ".DS_Store"), "metadata");
    await fs.writeFile(
      path.join(changesDir, "note.md"),
      note("cli", "added", "Feature"),
    );
    const notes = await collectChangeNotes(changesDir);
    assert.deepEqual(
      notes.map((item) => item.fileName),
      ["note.md"],
    );
  });
});

test("collect validates all notes, refuses nested notes, and preserves invalid files", async () => {
  await withTempDir(async (root) => {
    const changesDir = path.join(root, "changes");
    const changelog = path.join(root, "CHANGELOG.md");
    await fs.mkdir(path.join(changesDir, "nested"), { recursive: true });
    await fs.writeFile(
      path.join(changesDir, "bad.md"),
      note("cli", "bogus", "Bad"),
    );
    await fs.writeFile(
      path.join(changesDir, "extra.md"),
      "---\nstream: cli\ntype: added\nextra: no\n---\nExtra",
    );
    await fs.writeFile(
      path.join(changesDir, "nested", "hidden.md"),
      note("cli", "added", "Hidden"),
    );
    await fs.writeFile(changelog, "# Changelog\n\n## [older] - 2026-01-01\n");
    await assert.rejects(
      collectChangeNotes(changesDir, "cli"),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /bad\.md: unknown type bogus/);
        assert.match(
          error.message,
          /extra\.md: front matter must contain exactly stream and type/,
        );
        assert.match(
          error.message,
          /nested: nested directories are not allowed/,
        );
        return true;
      },
    );
    assert.equal(
      await fs.readFile(path.join(changesDir, "bad.md"), "utf8").then(Boolean),
      true,
    );
  });
});

test("retains notes when an existing changelog cannot be written", async () => {
  await withTempDir(async (root) => {
    const changesDir = path.join(root, "changes");
    const changelog = path.join(root, "CHANGELOG.md");
    await fs.mkdir(changesDir);
    const file = path.join(changesDir, "a.md");
    await fs.writeFile(file, note("skills", "changed", "Updated skill"));
    const original = "# Changelog\n\n## [older] - 2026-01-01\n";
    await fs.writeFile(changelog, original);
    await fs.chmod(changelog, 0o444);
    await assert.rejects(
      writeCollectedChanges(
        changesDir,
        changelog,
        "skills",
        "[common-v2.10.3] - 2026-12-22",
      ),
    );
    assert.equal(await fs.readFile(changelog, "utf8"), original);
    assert.equal(await fs.readFile(file, "utf8").then(Boolean), true);
  });
});

test("blank release editor content keeps note files unchanged", async () => {
  await withTempDir(async (root) => {
    const changesDir = path.join(root, "changes");
    const changelog = path.join(root, "CHANGELOG.md");
    await fs.mkdir(changesDir);
    const file = path.join(changesDir, "a.md");
    await fs.writeFile(file, note("cli", "added", "Feature details"));
    const original = "# Changelog\n\n## [older] - 2026-01-01\n";
    await fs.writeFile(changelog, original);
    const changeNotes = await loadReleaseChangeNotes(root, "cli");

    await writeReleaseChangeNotes(
      root,
      changelog,
      "cli-v1.0.1",
      "CLI Tool",
      "  \n",
      changeNotes,
    );
    assert.equal(await fs.readFile(changelog, "utf8"), original);
    assert.equal(await fs.readFile(file, "utf8").then(Boolean), true);

    await writeReleaseChangeNotes(
      root,
      changelog,
      "cli-v1.0.1",
      "CLI Tool",
      "  \n",
      { ...changeNotes, files: [] },
    );
    assert.match(await fs.readFile(changelog, "utf8"), /## \[cli-v1\.0\.1\]/);
  });
});

test("refuses notes edited after a release starts", async () => {
  await withTempDir(async (root) => {
    const changesDir = path.join(root, "changes");
    const changelog = path.join(root, "CHANGELOG.md");
    await fs.mkdir(changesDir);
    const file = path.join(changesDir, "release.md");
    await fs.writeFile(file, note("cli", "added", "Initial note"));
    const originalChangelog = "# Changelog\n\n## [older] - 2026-01-01\n";
    await fs.writeFile(changelog, originalChangelog);
    const loaded = await loadReleaseChangeNotes(root, "cli");

    const editedNote = note("cli", "changed", "Maintainer correction");
    await fs.writeFile(file, editedNote);
    await assert.rejects(
      writeReleaseChangeNotes(
        root,
        changelog,
        "cli-v1.0.1",
        "CLI Tool",
        loaded.notes,
        loaded,
      ),
      /A note in changes\/ was added or edited after this release started/,
    );
    assert.equal(await fs.readFile(changelog, "utf8"), originalChangelog);
    assert.equal(await fs.readFile(file, "utf8"), editedNote);

    const originalNote = note("cli", "added", "Initial note");
    await fs.writeFile(file, originalNote);
    const loadedDuplicateCase = await loadReleaseChangeNotes(root, "cli");
    const duplicateFile = path.join(changesDir, "duplicate.md");
    const duplicateNote = note("cli", "added", "Initial note");
    await fs.writeFile(duplicateFile, duplicateNote);
    const reassignedNote = note("mcp", "changed", "Moved to MCP");
    await fs.writeFile(file, reassignedNote);

    await assert.rejects(
      writeReleaseChangeNotes(
        root,
        changelog,
        "cli-v1.0.1",
        "CLI Tool",
        loadedDuplicateCase.notes,
        loadedDuplicateCase,
      ),
      /A note in changes\/ was added or edited after this release started/,
    );
    assert.equal(await fs.readFile(changelog, "utf8"), originalChangelog);
    assert.equal(await fs.readFile(file, "utf8"), reassignedNote);
    assert.equal(await fs.readFile(duplicateFile, "utf8"), duplicateNote);
  });
});

test("quoted changelog headings are confirmed for release and collect entries", async () => {
  await withTempDir(async (root) => {
    const changesDir = path.join(root, "changes");
    const changelog = path.join(root, "CHANGELOG.md");
    await fs.mkdir(changesDir);
    await fs.writeFile(changelog, "# Changelog\n\n## [older] - 2026-01-01\n");
    const body = "- Example\n\n```md\n## [quoted] - 2026-01-01\n```";
    const notes =
      "### Added\n- Example\n\n```md\n## [quoted] - 2026-01-01\n```";

    const releaseFile = path.join(changesDir, "release.md");
    await fs.writeFile(releaseFile, note("cli", "added", body));
    const releaseNotes = await loadReleaseChangeNotes(root, "cli");
    await writeReleaseChangeNotes(
      root,
      changelog,
      "cli-v1.0.1",
      "CLI Tool",
      notes,
      releaseNotes,
    );
    assert.equal(await fs.readdir(changesDir).then((files) => files.length), 0);

    const collectedFile = path.join(changesDir, "collect.md");
    await fs.writeFile(collectedFile, note("skills", "changed", body));
    assert.equal(
      await writeCollectedChanges(
        changesDir,
        changelog,
        "skills",
        "[common-v2.10.3] - 2026-12-22",
      ),
      1,
    );
    assert.equal(await fs.readdir(changesDir).then((files) => files.length), 0);
  });
});

test("two branches add independent notes and collect each exactly once", async () => {
  await withTempDir(async (root) => {
    const runGit = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, stdio: "ignore" });
    runGit("init", "-b", "main");
    runGit("config", "user.email", "test@example.invalid");
    runGit("config", "user.name", "Test");
    await fs.mkdir(path.join(root, "changes"));
    await fs.writeFile(
      path.join(root, "CHANGELOG.md"),
      "# Changelog\n\n## [older] - 2026-01-01\n",
    );
    await fs.writeFile(path.join(root, "changes", "README.md"), "Notes\n");
    runGit("add", ".");
    runGit("commit", "-m", "base");
    runGit("checkout", "-b", "first");
    await fs.writeFile(
      path.join(root, "changes", "first.md"),
      note("skills", "added", "First feature"),
    );
    runGit("add", "changes/first.md");
    runGit("commit", "-m", "first note");
    runGit("checkout", "main");
    runGit("checkout", "-b", "second");
    await fs.writeFile(
      path.join(root, "changes", "second.md"),
      note("skills", "fixed", "Second fix"),
    );
    runGit("add", "changes/second.md");
    runGit("commit", "-m", "second note");
    runGit("checkout", "main");
    runGit("merge", "--no-ff", "first", "-m", "merge first");
    runGit("merge", "--no-ff", "second", "-m", "merge second");
    assert.equal(
      await writeCollectedChanges(
        path.join(root, "changes"),
        path.join(root, "CHANGELOG.md"),
        "skills",
        "[common-v2.10.3] - 2026-12-22",
      ),
      2,
    );
    const first = await fs.readFile(path.join(root, "CHANGELOG.md"), "utf8");
    assert.equal(first.split("First feature").length - 1, 1);
    assert.equal(first.split("Second fix").length - 1, 1);
    assert.equal(
      await writeCollectedChanges(
        path.join(root, "changes"),
        path.join(root, "CHANGELOG.md"),
        "skills",
        "[common-v2.10.4] - 2026-12-22",
      ),
      0,
    );
    const second = await fs.readFile(path.join(root, "CHANGELOG.md"), "utf8");
    assert.equal(second.split("First feature").length - 1, 1);
    assert.equal(second.split("Second fix").length - 1, 1);
  });
});
