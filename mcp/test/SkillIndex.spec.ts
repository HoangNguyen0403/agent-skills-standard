import { execFileSync } from "node:child_process";
import fs from "fs-extra";
import os from "os";
import path from "path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { fileURLToPath } from "node:url";
import { SkillIndex } from "../src/services/SkillIndex";
import { loadNativeIngress } from "../src/retrospective/native-ingress";
import { loadPolicyView } from "../src/services/PolicyIndex";
import { SessionTracker } from "../src/services/SessionTracker";
import { loadSkillsForFiles, loadSkillsForKeywords } from "../src/tools";
const repositorySkillsDir = fileURLToPath(
  new URL("../../skills", import.meta.url),
);

async function makeFixture(): Promise<{
  root: string;
  cleanup: () => Promise<void>;
}> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-fixture-"));
  const skills = path.join(root, "skills");
  await fs.ensureDir(skills);

  // Registry metadata
  await fs.writeJson(path.join(skills, "metadata.json"), {
    file_routing: { dart: ["flutter"], go: ["golang"] },
    broad_globs: ["**/*.dart", "**/*.go"],
    base_language_skills: {
      flutter: "flutter-language",
      golang: "golang-language",
    },
  });

  // flutter base-language skill — KEEPS broad glob
  await writeSkill(skills, "flutter", "flutter-language", {
    triggers: { files: ["**/*.dart"], keywords: [] },
  });

  // flutter narrower skill — narrow glob, always matches
  await writeSkill(skills, "flutter", "flutter-bloc", {
    triggers: { files: ["**/blocs/**/*.dart"], keywords: ["bloc", "state"] },
  });

  // flutter broad-glob non-base skill — should be DEMOTED (not match on file alone)
  await writeSkill(skills, "flutter", "flutter-perf", {
    triggers: { files: ["**/*.dart"], keywords: ["performance", "render"] },
  });

  // skill with exclude
  await writeSkill(skills, "flutter", "flutter-no-tests", {
    triggers: {
      files: ["**/*.dart"],
      keywords: [],
      exclude: ["**/*_test.dart"],
    },
  });

  // golang base-language
  await writeSkill(skills, "golang", "golang-language", {
    triggers: { files: ["**/*.go"], keywords: [] },
  });

  // Top-level marker so config.findProjectRoot would work in real use
  await fs.writeFile(path.join(root, "AGENTS.md"), "# fixture\n");

  return { root, cleanup: () => fs.remove(root) };
}

async function writeSkill(
  skillsDir: string,
  category: string,
  id: string,
  metadata: {
    triggers: { files?: string[]; keywords?: string[]; exclude?: string[] };
  },
): Promise<void> {
  const dir = path.join(skillsDir, category, id);
  await fs.ensureDir(dir);
  const fm = `---\nname: ${id}\ndescription: ${id} description\nmetadata:\n  triggers:\n    files: ${JSON.stringify(metadata.triggers.files ?? [])}\n    keywords: ${JSON.stringify(metadata.triggers.keywords ?? [])}\n    exclude: ${JSON.stringify(metadata.triggers.exclude ?? [])}\n---\n# ${id}\nbody`;
  await fs.writeFile(path.join(dir, "SKILL.md"), fm);
}

async function writeFlattenedSkill(
  skillsDir: string,
  packageName: string,
  id: string,
  metadata: {
    triggers: { files?: string[]; keywords?: string[]; exclude?: string[] };
  },
  displayName = id,
): Promise<void> {
  const dir = path.join(skillsDir, packageName);
  await fs.ensureDir(dir);
  const fm = `---\nname: ${displayName}\ndescription: ${id} description\nmetadata:\n  triggers:\n    files: ${JSON.stringify(metadata.triggers.files ?? [])}\n    keywords: ${JSON.stringify(metadata.triggers.keywords ?? [])}\n    exclude: ${JSON.stringify(metadata.triggers.exclude ?? [])}\n---\n# ${id}\nbody`;
  await fs.writeFile(path.join(dir, "SKILL.md"), fm);
}

describe("SkillIndex", () => {
  let fixture: { root: string; cleanup: () => Promise<void> };
  let index: SkillIndex;

  beforeEach(async () => {
    fixture = await makeFixture();
    index = new SkillIndex(
      path.join(fixture.root, "skills"),
      path.join(fixture.root, "skills", "metadata.json"),
    );
    await index.load();
  });

  afterEach(async () => {
    await fixture.cleanup();
  });

  it("lists categories from disk", () => {
    expect(index.listCategories().sort()).toEqual(["flutter", "golang"]);
  });

  it("routes file extensions through file_routing", () => {
    const matches = index.matchFiles(["lib/cart/blocs/cart_bloc.dart"]);
    const ids = matches.map((m) => m.skill.id).sort();
    // flutter-language (broad glob, base) + flutter-bloc (narrow glob)
    // flutter-perf is broad-glob and NOT base — demoted, must NOT appear
    // flutter-no-tests has broad glob, not base — also demoted
    expect(ids).toEqual(["flutter-bloc", "flutter-language"]);
  });

  it("demotes non-base broad-glob skills (tier model)", () => {
    const matches = index.matchFiles(["lib/cart/cart.dart"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids).toContain("flutter-language");
    expect(ids).not.toContain("flutter-perf");
    expect(ids).not.toContain("flutter-no-tests");
  });

  it("honors exclude patterns", () => {
    // flutter-no-tests is broad-glob non-base so already demoted on file match.
    // Verify exclude semantics by giving it a NARROW glob and asserting that the excluded path still skips.
    const matches = index.matchFiles(["lib/cart/cart_test.dart"]);
    expect(
      matches.find((m) => m.skill.id === "flutter-no-tests"),
    ).toBeUndefined();
  });

  it("matches keywords case-insensitively", () => {
    const matches = index.matchKeywords(["PERFORMANCE issue"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids).toContain("flutter-perf");
  });

  it("matches multiple keyword variants", () => {
    const matches = index.matchKeywords(["bloc"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids).toContain("flutter-bloc");
  });

  it("ranks narrow file-glob matches ahead of broad-glob base-language matches", () => {
    const matches = index.matchFiles(["lib/cart/blocs/cart_bloc.dart"]);
    const ids = matches.map((m) => m.skill.id);
    // flutter-bloc (narrow glob, tier 0) must be ranked before
    // flutter-language (broad glob base-language skill, tier 1).
    expect(ids.indexOf("flutter-bloc")).toBeLessThan(
      ids.indexOf("flutter-language"),
    );
  });

  it("does not match a short keyword embedded inside an unrelated word", () => {
    // "state" as a keyword trigger must not match inside "understatement".
    const matches = index.matchKeywords(["understatement"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids).not.toContain("flutter-bloc");
  });

  it("ranks exact keyword matches ahead of partial word-boundary matches", () => {
    // "bloc" is an exact match; "render" is a partial word-boundary match
    // against flutter-perf's "render" trigger via a longer phrase.
    const matches = index.matchKeywords(["bloc", "render pipeline"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids.indexOf("flutter-bloc")).toBeLessThan(
      ids.indexOf("flutter-perf"),
    );
  });

  it("returns empty when no extension is routed", () => {
    expect(index.matchFiles(["readme.txt"])).toEqual([]);
  });

  it("findSkill returns undefined for missing skill", () => {
    expect(index.findSkill("flutter", "does-not-exist")).toBeUndefined();
  });

  it("findSkill returns the skill metadata", () => {
    const skill = index.findSkill("flutter", "flutter-bloc");
    expect(skill?.id).toBe("flutter-bloc");
    expect(skill?.category).toBe("flutter");
  });

  it("handles non-existent metadata path", async () => {
    const missingIndex = new SkillIndex(
      path.join(fixture.root, "skills"),
      path.join(fixture.root, "skills", "non-existent.json"),
    );
    await missingIndex.load();
    expect(missingIndex.isEmpty()).toBe(false);
  });

  it("derives file_routing from SKILL.md globs when metadata.json is absent", async () => {
    // Build a fresh skills dir with NO metadata.json to simulate a user who never ran sync.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-no-meta-"));
    const skills = path.join(root, "skills");
    await writeSkill(skills, "flutter", "flutter-language", {
      triggers: { files: ["**/*.dart"], keywords: [] },
    });
    await writeSkill(skills, "flutter", "flutter-bloc", {
      triggers: { files: ["**/blocs/**/*.dart"], keywords: ["bloc"] },
    });
    await writeSkill(skills, "golang", "golang-language", {
      triggers: { files: ["**/*.go"], keywords: [] },
    });

    const noMetaIndex = new SkillIndex(skills /* metadataPath omitted */);
    await noMetaIndex.load();

    // Dart files should match flutter skills derived from **/*.dart and **/blocs/**/*.dart
    const dartMatches = noMetaIndex.matchFiles(["lib/blocs/cart_bloc.dart"]);
    const dartIds = dartMatches.map((m) => m.skill.id).sort();
    expect(dartIds).toContain("flutter-language");
    expect(dartIds).toContain("flutter-bloc");

    // Go files should match golang skill
    const goMatches = noMetaIndex.matchFiles(["internal/service/order.go"]);
    expect(goMatches.map((m) => m.skill.id)).toContain("golang-language");

    // Unrelated extension returns nothing
    expect(noMetaIndex.matchFiles(["readme.txt"])).toEqual([]);

    await fs.remove(root);
  });

  it("throws if query called before load", () => {
    const freshIndex = new SkillIndex(path.join(fixture.root, "skills"));
    expect(() => freshIndex.listCategories()).toThrow(
      "SkillIndex.load() must be called before querying.",
    );
  });

  it("reads Kiro's flattened packages using the metadata category list", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-kiro-"));
    const skills = path.join(root, ".kiro", "skills");
    await fs.ensureDir(skills);
    const metadataPath = path.join(skills, "metadata.json");
    await fs.writeJson(metadataPath, {
      categories: {
        typescript: { version: "1.0.0" },
        common: { version: "1.0.0" },
        "react-native": { version: "1.0.0" },
      },
      file_routing: { ts: ["typescript"], tsx: ["react-native"] },
      broad_globs: [],
      base_language_skills: {},
    });
    await writeFlattenedSkill(
      skills,
      "typescript-typescript-language",
      "typescript-language",
      { triggers: { files: ["**/*.ts"], keywords: [] } },
    );
    await writeFlattenedSkill(skills, "common-common-alpha", "common-alpha", {
      triggers: { files: [], keywords: ["alpha"] },
    });
    await writeFlattenedSkill(
      skills,
      "react-native-react-native-architecture",
      "react-native-architecture",
      { triggers: { files: ["**/*.tsx"], keywords: [] } },
    );

    const kiroIndex = new SkillIndex(skills, metadataPath);
    await kiroIndex.load();

    expect(kiroIndex.listCategories()).toEqual([
      "common",
      "react-native",
      "typescript",
    ]);
    expect(
      kiroIndex.findSkill("react-native", "react-native-architecture")?.path,
    ).toBe(
      path.join(skills, "react-native-react-native-architecture", "SKILL.md"),
    );
    expect(
      kiroIndex.matchFiles(["src/app.ts"]).map((match) => match.skill.id),
    ).toContain("typescript-language");
    expect(
      kiroIndex.matchFiles(["src/App.tsx"]).map((match) => match.skill.id),
    ).toContain("react-native-architecture");
    expect(
      (await kiroIndex.matchFilesForProject(["src/app.ts"], root)).map(
        (match) => match.skill.id,
      ),
    ).toContain("typescript-language");
    await fs.remove(root);
  });

  it("reads Kiro's flattened packages from display names when no category list exists", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-kiro-"));
    const skills = path.join(root, ".kiro", "skills");
    await fs.ensureDir(skills);
    await writeFlattenedSkill(
      skills,
      "typescript-typescript-language",
      "typescript-language",
      { triggers: { files: ["**/*.ts"], keywords: [] } },
      "Typescript - typescript-language",
    );
    await writeFlattenedSkill(
      skills,
      "react-native-react-native-architecture",
      "react-native-architecture",
      { triggers: { files: ["**/*.tsx"], keywords: [] } },
      "React-native - react-native-architecture",
    );

    const kiroIndex = new SkillIndex(skills);
    await kiroIndex.load();

    expect(kiroIndex.listCategories()).toEqual(["react-native", "typescript"]);
    expect(
      kiroIndex.findSkill("react-native", "react-native-architecture")?.path,
    ).toBe(
      path.join(skills, "react-native-react-native-architecture", "SKILL.md"),
    );
    expect(
      kiroIndex.matchFiles(["src/App.tsx"]).map((match) => match.skill.id),
    ).toContain("react-native-architecture");
    await fs.remove(root);
  });
});

describe("SkillIndex — multi-dot file routing", () => {
  let root: string;
  let index: SkillIndex;

  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-multidot-"));
    const skills = path.join(root, "skills");
    await fs.ensureDir(skills);
    await fs.writeJson(path.join(skills, "metadata.json"), {
      file_routing: {
        // Real metadata.json stores a documentation string here; the fixture
        // stores a route so a leaked `_comment` key is visible to the test.
        _comment: ["docs"],
        ts: ["typescript", "nestjs"],
        tsx: ["react"],
        "entity.ts": ["database"],
        "spec.ts": ["common"],
        "spec.tsx": ["react-testing"],
        "_test.go": ["golang"],
      },
      broad_globs: ["**/*.ts", "**/*.tsx"],
      base_language_skills: {
        typescript: "typescript-language",
        react: "react-language",
      },
    });
    await writeSkill(skills, "typescript", "typescript-language", {
      triggers: { files: ["**/*.ts"], keywords: [] },
    });
    await writeSkill(skills, "nestjs", "nestjs-testing", {
      triggers: { files: ["**/*.spec.ts"], keywords: [] },
    });
    await writeSkill(skills, "react", "react-language", {
      triggers: { files: ["**/*.tsx"], keywords: [] },
    });
    await writeSkill(skills, "database", "database-entity", {
      triggers: { files: ["**/*.entity.ts"], keywords: [] },
    });
    await writeSkill(skills, "database", "database-entity-exact", {
      triggers: { files: ["entity.ts"], keywords: [] },
    });
    await writeSkill(skills, "common", "common-tdd", {
      triggers: { files: ["**/*.spec.ts"], keywords: [] },
    });
    await writeSkill(skills, "react-testing", "react-testing-rtl", {
      triggers: { files: ["**/*.spec.tsx"], keywords: [] },
    });
    await writeSkill(skills, "golang", "golang-testing", {
      triggers: { files: ["**/*_test.go"], keywords: [] },
    });
    await writeSkill(skills, "docs", "docs-catchall", {
      triggers: { files: ["**/*"], keywords: [] },
    });
    index = new SkillIndex(skills, path.join(skills, "metadata.json"));
    await index.load();
  });

  afterAll(async () => {
    await fs.remove(root);
  });

  const ids = (file: string): string[] =>
    index
      .matchFiles([file])
      .map((match) => match.skill.id)
      .sort();

  it("adds the bare-extension categories after the multi-dot route", () => {
    expect(ids("src/User.entity.ts")).toEqual([
      "database-entity",
      "typescript-language",
    ]);
  });

  it("keeps framework guidance for compound spec files", () => {
    expect(ids("src/users.service.spec.ts")).toEqual([
      "common-tdd",
      "nestjs-testing",
      "typescript-language",
    ]);
  });

  it("prefers the longest matching multi-dot key", () => {
    expect(ids("src/user.spec.tsx")).toEqual([
      "react-language",
      "react-testing-rtl",
    ]);
  });

  it("matches a file whose exact name is a routing key", () => {
    expect(ids("entity.ts")).toEqual([
      "database-entity-exact",
      "typescript-language",
    ]);
  });

  it("normalizes Windows separators before routing", () => {
    expect(ids("src\\User.entity.ts")).toEqual([
      "database-entity",
      "typescript-language",
    ]);
  });

  it("ignores the _comment documentation key", () => {
    expect(ids("readme._comment")).toEqual([]);
  });

  it("falls back to the bare extension when no multi-dot key matches", () => {
    expect(ids("src/user.ts")).toEqual(["typescript-language"]);
  });

  it("matches underscore-prefixed keys as suffixes like the CLI router", () => {
    expect(ids("internal/order_test.go")).toEqual(["golang-testing"]);
  });
});

describe("SkillIndex — repository trigger routing", () => {
  let registryIndex: SkillIndex;

  // Stack-specific async runtimes. Each declares only stack-qualified async
  // concepts, so a normalized stack concept selects its own runtime and no
  // sibling stack. Bare async/await/promise are ambiguous across stacks and
  // must not be declared by any of them.
  const stackAsyncSkillIds = [
    "dart-language",
    "java-concurrency",
    "javascript-language",
    "kotlin-coroutines",
    "php-concurrency",
    "python-async-runtime",
    "swift-concurrency",
    "typescript-best-practices",
  ];

  beforeAll(async () => {
    registryIndex = new SkillIndex(
      repositorySkillsDir,
      path.join(repositorySkillsDir, "metadata.json"),
    );
    await registryIndex.load();
  });

  it.each([
    ["golang", "golang-language"],
    ["metrics", "common-observability"],
  ])("workload bounds routing: selects %s guidance", (keyword, expected) => {
    const ids = registryIndex
      .matchKeywords([keyword])
      .map((match) => match.skill.id);

    expect(ids).toContain(expected);
  });

  it("workload bounds routing: leaves unrelated UI work out", () => {
    const ids = registryIndex
      .matchKeywords(["react component"])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("golang-language");
    expect(ids).not.toContain("common-observability");
  });

  it("does not route an operator profile query to unrelated framework skills", () => {
    const ids = registryIndex
      .matchKeywords(["operator profile"])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("react-tooling");
    expect(ids).not.toContain("react-state-management");
    expect(ids).not.toContain("ios-swiftui");
    expect(ids).not.toContain("swift-concurrency");
  });

  it("does not route a task complexity query to unrelated framework skills", () => {
    const ids = registryIndex
      .matchKeywords(["task complexity"])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("react-tooling");
    expect(ids).not.toContain("react-state-management");
    expect(ids).not.toContain("ios-swiftui");
    expect(ids).not.toContain("swift-concurrency");
  });

  it("does not route an approval state query to unrelated framework skills", () => {
    const ids = registryIndex
      .matchKeywords(["approval state"])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("react-tooling");
    expect(ids).not.toContain("react-state-management");
    expect(ids).not.toContain("ios-swiftui");
    expect(ids).not.toContain("swift-concurrency");
  });

  it("does not route a worker role query to unrelated framework skills", () => {
    const ids = registryIndex
      .matchKeywords(["worker role"])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("react-tooling");
    expect(ids).not.toContain("react-state-management");
    expect(ids).not.toContain("ios-swiftui");
    expect(ids).not.toContain("swift-concurrency");
  });

  it("does not route a standalone profile keyword to React tooling", () => {
    const ids = registryIndex
      .matchKeywords(["profile"])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("react-tooling");
  });

  it("does not route a standalone state keyword to framework skills", () => {
    const ids = registryIndex
      .matchKeywords(["state"])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("ios-swiftui");
    expect(ids).not.toContain("react-state-management");
  });

  it("does not route a standalone Task keyword to Swift concurrency", () => {
    const ids = registryIndex
      .matchKeywords(["Task"])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("swift-concurrency");
  });

  it("does not route bare async vocabulary to stack-specific runtimes", () => {
    for (const concept of ["async", "await", "promise"]) {
      const ids = registryIndex
        .matchKeywords([concept])
        .map((match) => match.skill.id);

      for (const stackId of stackAsyncSkillIds) {
        expect(ids, `${concept} → ${stackId}`).not.toContain(stackId);
      }
    }
  });

  it("routes a normalized stack async concept to exactly its own runtime", () => {
    const cases: Array<[string, string]> = [
      ["dart async", "dart-language"],
      ["java async", "java-concurrency"],
      ["javascript async", "javascript-language"],
      ["javascript await", "javascript-language"],
      ["javascript promise", "javascript-language"],
      ["kotlin async", "kotlin-coroutines"],
      ["php async", "php-concurrency"],
      ["python async", "python-async-runtime"],
      ["python await", "python-async-runtime"],
      ["swift async", "swift-concurrency"],
      ["swift await", "swift-concurrency"],
      ["typescript async", "typescript-best-practices"],
      ["typescript promise", "typescript-best-practices"],
    ];

    for (const [concept, expectedId] of cases) {
      const ids = registryIndex
        .matchKeywords([concept])
        .map((match) => match.skill.id);

      expect(ids, concept).toContain(expectedId);
      for (const stackId of stackAsyncSkillIds) {
        if (stackId !== expectedId) {
          expect(ids, `${concept} → ${stackId}`).not.toContain(stackId);
        }
      }
    }
  });

  it("routes neutral backend latency symptoms to common-debugging", () => {
    for (const query of [
      "connection pool wait",
      "upstream timeout",
      "Investigate upstream timeout and cancellation after the client disconnects",
    ]) {
      const ids = registryIndex
        .matchKeywords([query])
        .map((match) => match.skill.id);

      expect(ids, query).toContain("common-debugging");
      expect(ids, query).not.toContain("python-async-runtime");
    }

    const unqualifiedPython = registryIndex
      .matchKeywords(["upstream timeout", "python"])
      .map((match) => match.skill.id);

    expect(unqualifiedPython).not.toContain("python-async-runtime");
  });

  it("keeps routine CRUD work off common-debugging", () => {
    const ids = registryIndex
      .matchKeywords(["implement CRUD endpoints for user profiles"])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("common-debugging");
  });

  it("routes stack-qualified Python async timeout and cancellation to its runtime", () => {
    for (const concept of [
      "asyncio",
      "python timeout",
      "python cancellation",
    ]) {
      const ids = registryIndex
        .matchKeywords([concept])
        .map((match) => match.skill.id);

      expect(ids, concept).toContain("python-async-runtime");
    }

    for (const concept of ["timeout", "cancellation"]) {
      const ids = registryIndex
        .matchKeywords([concept])
        .map((match) => match.skill.id);

      expect(ids, concept).not.toContain("python-async-runtime");
    }
  });

  it("still routes slow query work to database-query-performance", () => {
    const ids = registryIndex
      .matchKeywords(["slow query"])
      .map((match) => match.skill.id);

    expect(ids).toContain("database-query-performance");
  });

  it("keeps async runtime routing additive across contrasting stacks", () => {
    const ids = registryIndex
      .matchKeywords(["javascript async", "python async", "swift async"])
      .map((match) => match.skill.id);

    expect(ids).toContain("javascript-language");
    expect(ids).toContain("python-async-runtime");
    expect(ids).toContain("swift-concurrency");
    expect(ids).not.toContain("kotlin-coroutines");
    expect(ids).not.toContain("php-concurrency");
  });

  it("keeps file routing on the registered base-language skills only", () => {
    const ids = registryIndex
      .matchFiles(["src/worker.ts", "app/worker.py"])
      .map((match) => match.skill.id);

    expect(ids).toContain("typescript-language");
    expect(ids).toContain("python-language");
    expect(ids).not.toContain("typescript-best-practices");
    expect(ids).not.toContain("python-async-runtime");
  });

  it("keeps a SwiftUI @State request on the SwiftUI skill", () => {
    const ids = registryIndex
      .matchKeywords(["SwiftUI @State"])
      .map((match) => match.skill.id);

    expect(ids).toContain("ios-swiftui");
  });

  it("keeps a Swift Task request on the Swift concurrency skill", () => {
    const ids = registryIndex
      .matchKeywords(["Swift Task"])
      .map((match) => match.skill.id);

    expect(ids).toContain("swift-concurrency");
  });

  it("keeps a React state-management request on its relevant skill", () => {
    const ids = registryIndex
      .matchKeywords(["manage state in React"])
      .map((match) => match.skill.id);

    expect(ids).toContain("react-state-management");
  });

  it("routes ordinary context-cost intents without framework context false positives", () => {
    for (const query of [
      "optimize context",
      "context management",
      "prompt caching",
      "orchestration cost",
    ]) {
      const ids = registryIndex
        .matchKeywords([query])
        .map((match) => match.skill.id);

      expect(ids, query).toContain("common-context-optimization");
      expect(ids, query).not.toContain("golang-concurrency");
      expect(ids, query).not.toContain("react-state-management");
    }
  });

  it("keeps qualified Go context queries on Go concurrency", () => {
    const ids = registryIndex
      .matchKeywords(["Go context"])
      .map((match) => match.skill.id);

    expect(ids).toContain("golang-concurrency");
  });

  it("keeps qualified React context queries on React state management", () => {
    const ids = registryIndex
      .matchKeywords(["React context"])
      .map((match) => match.skill.id);

    expect(ids).toContain("react-state-management");
  });

  it("keeps a React component profiling request on React tooling", () => {
    const ids = registryIndex
      .matchKeywords(["profile React components"])
      .map((match) => match.skill.id);

    expect(ids).toContain("react-tooling");
  });

  it("does not infer Next.js DAL from generic TypeScript service filenames", () => {
    const ids = registryIndex
      .matchFiles([
        "mcp/src/services/SkillIndex.ts",
        "cli/src/services/SkillLoader.ts",
      ])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("nextjs-data-access-layer");
  });

  it("does not route general service-layer review language to Next.js DAL", () => {
    const ids = registryIndex
      .matchKeywords([
        "review access approval for data in the CLI service layer",
      ])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("nextjs-data-access-layer");
  });

  it("keeps an explicit React request on its relevant skill", () => {
    const ids = registryIndex
      .matchKeywords(["React useReducer"])
      .map((match) => match.skill.id);

    expect(ids).toContain("react-state-management");
  });

  it("keeps explicit React DevTools Profiler requests relevant", () => {
    const ids = registryIndex
      .matchKeywords(["React DevTools Profiler"])
      .map((match) => match.skill.id);

    expect(ids).toContain("react-tooling");
  });

  it("keeps explicit SwiftUI state requests relevant", () => {
    const ids = registryIndex
      .matchKeywords(["SwiftUI State"])
      .map((match) => match.skill.id);

    expect(ids).toContain("ios-swiftui");
  });

  it("keeps explicit Swift concurrency task requests relevant", () => {
    const ids = registryIndex
      .matchKeywords(["Swift concurrency Task"])
      .map((match) => match.skill.id);

    expect(ids).toContain("swift-concurrency");
  });

  it("matches the narrow Next.js data module filename", () => {
    const ids = registryIndex
      .matchFiles(["lib/data.ts"])
      .map((match) => match.skill.id);

    expect(ids).toContain("nextjs-data-access-layer");
  });

  it("matches the narrow Next.js DAL directory", () => {
    const ids = registryIndex
      .matchFiles(["src/dal/users.ts"])
      .map((match) => match.skill.id);

    expect(ids).toContain("nextjs-data-access-layer");
  });

  it("keeps Swift base-language routing without implying SwiftUI", () => {
    const ids = registryIndex
      .matchFiles(["Sources/Example.swift"])
      .map((match) => match.skill.id);

    expect(ids).toContain("swift-language");
    expect(ids).not.toContain("ios-swiftui");
  });

  // Held-out worker bootstrap cases from the operator profile/task complexity
  // and code review reports. Selection must keep the applicable standard and
  // drop unrelated standards that only matched through keyword or composite
  // substring collisions.

  it("does not surface performance or accessibility for an operator profile query", () => {
    const ids = registryIndex
      .matchKeywords(["operator profile"])
      .map((match) => match.skill.id);

    expect(ids).toContain("common-operator-profile");
    expect(ids).not.toContain("common-performance-engineering");
    expect(ids).not.toContain("common-accessibility");
  });

  it("keeps a combined operator/task complexity bootstrap on routing policy skills", () => {
    const ids = registryIndex
      .matchKeywords(["operator profile", "task complexity"])
      .map((match) => match.skill.id);

    expect(ids).toContain("common-operator-profile");
    expect(ids).toContain("common-task-complexity-routing");
    expect(ids).not.toContain("common-performance-engineering");
    expect(ids).not.toContain("common-accessibility");
  });

  it("does not pull accessibility or mobile UX into a code review query", () => {
    const ids = registryIndex
      .matchKeywords(["code review"])
      .map((match) => match.skill.id);

    expect(ids).toContain("common-code-review");
    expect(ids).toContain("common-architecture-audit");
    expect(ids).not.toContain("common-accessibility");
    expect(ids).not.toContain("common-mobile-ux-core");
    expect(ids).not.toContain("common-stitch-design");
    expect(ids).not.toContain("quality-engineering-appium-mcp");
    expect(ids).not.toContain("quality-engineering-playwright-cli");
  });

  it("keeps a subagent query on the worker delegation policy skill", () => {
    const ids = registryIndex
      .matchKeywords(["subagent"])
      .map((match) => match.skill.id);

    expect(ids).toContain("common-subagent-driven-development");
    expect(ids).not.toContain("common-stitch-design");
    expect(ids).not.toContain("quality-engineering-appium-mcp");
    expect(ids).not.toContain("quality-engineering-playwright-cli");
    expect(ids).not.toContain("common-mobile-ux-core");
  });

  it("keeps a bounded worker-routing query off unrelated mobile and design tooling", () => {
    const ids = registryIndex
      .matchKeywords(["subagent driven worker dispatch"])
      .map((match) => match.skill.id);

    expect(ids).toContain("common-subagent-driven-development");
    expect(ids).not.toContain("common-stitch-design");
    expect(ids).not.toContain("quality-engineering-appium-mcp");
    expect(ids).not.toContain("quality-engineering-playwright-cli");
    expect(ids).not.toContain("common-mobile-ux-core");
  });

  it("does not route Next.js Pages Router to mobile UX", () => {
    const ids = registryIndex
      .matchKeywords(["Pages Router"])
      .map((match) => match.skill.id);

    expect(ids).toContain("nextjs-pages-router");
    expect(ids).not.toContain("common-mobile-ux-core");
  });

  it("keeps literal tool and UI requests on their own standards", () => {
    const cases: Array<[string, string]> = [
      ["stitch mcp", "common-stitch-design"],
      ["playwright mcp", "quality-engineering-playwright-cli"],
      ["appium doctor", "quality-engineering-appium-mcp"],
      ["mobile touch targets", "common-mobile-ux-core"],
      ["accessibility audit", "common-accessibility"],
      ["performance bottleneck", "common-performance-engineering"],
      ["component props", "react-component-patterns"],
    ];

    for (const [query, expectedId] of cases) {
      const ids = registryIndex
        .matchKeywords([query])
        .map((match) => match.skill.id);

      expect(ids, query).toContain(expectedId);
    }
  });

  it("still expands accessibility for real form and view standards", () => {
    const formIds = registryIndex
      .matchKeywords(["reactive forms"])
      .map((match) => match.skill.id);
    expect(formIds).toContain("angular-forms");
    expect(formIds).toContain("common-accessibility");

    const viewIds = registryIndex
      .matchKeywords(["ViewBinding"])
      .map((match) => match.skill.id);
    expect(viewIds).toContain("android-xml-views");
    expect(viewIds).toContain("common-accessibility");
    expect(viewIds).toContain("common-mobile-ux-core");
  });

  // LLM routing language and database data-model skills must not share a bare
  // `model` trigger. Domain discovery survives through qualified phrases.

  it("does not route LLM model intent to MongoDB or Eloquent", () => {
    const cases = [
      "model routing",
      "Model Routing",
      "LLM model selection",
      "llm Model Selection",
      "thinking level",
      "Thinking Level",
      "model routing and thinking level",
    ];

    for (const query of cases) {
      const ids = registryIndex
        .matchKeywords([query])
        .map((match) => match.skill.id);

      expect(ids, query).not.toContain("database-mongodb");
      expect(ids, query).not.toContain("laravel-eloquent");
    }
  });

  it("keeps explicit MongoDB and Mongoose model requests on the MongoDB skill", () => {
    const cases = [
      "MongoDB model design",
      "mongodb MODEL indexing",
      "Mongoose model",
    ];

    for (const query of cases) {
      const ids = registryIndex
        .matchKeywords([query])
        .map((match) => match.skill.id);

      expect(ids, query).toContain("database-mongodb");
    }
  });

  it("keeps explicit Laravel and Eloquent model requests on the Eloquent skill", () => {
    const cases = [
      "Laravel model relationships",
      "laravel MODEL casting",
      "Eloquent model scopes",
    ];

    for (const query of cases) {
      const ids = registryIndex
        .matchKeywords([query])
        .map((match) => match.skill.id);

      expect(ids, query).toContain("laravel-eloquent");
    }
  });

  it("keeps a model-tier request on the task complexity standard", () => {
    const ids = registryIndex
      .matchKeywords(["model tier"])
      .map((match) => match.skill.id);

    expect(ids).toContain("common-task-complexity-routing");
  });

  it("preserves explicit MongoDB model discovery inside a mixed LLM routing request", () => {
    const ids = registryIndex
      .matchKeywords(["LLM model selection for MongoDB model design"])
      .map((match) => match.skill.id);

    expect(ids).toContain("database-mongodb");
    expect(ids).not.toContain("laravel-eloquent");
  });

  it("routes broad system architect queries to system-design-methodology", () => {
    const cases = [
      "system architect",
      "System Architect",
      "need a system architect for review",
      "system architect guidance",
    ];

    for (const query of cases) {
      const ids = registryIndex
        .matchKeywords([query])
        .map((match) => match.skill.id);

      expect(ids, query).toContain("system-design-methodology");
    }
  });

  it("rejects phrase fragments and embedded near misses from routing to system-design-methodology", () => {
    const cases = [
      "architect",
      "system",
      "system architecting",
      "ecosystem architect",
    ];

    for (const query of cases) {
      const ids = registryIndex
        .matchKeywords([query])
        .map((match) => match.skill.id);

      expect(ids, query).not.toContain("system-design-methodology");
    }
  });

  it("keeps broad system architect queries separate from specialist-system-architect", () => {
    const ids = registryIndex
      .matchKeywords(["system architect"])
      .map((match) => match.skill.id);

    expect(ids).toContain("system-design-methodology");
    expect(ids).not.toContain("specialist-system-architect");
  });

  it("preserves additive co-matching on mixed broad and narrow architecture inputs", () => {
    const ids = registryIndex
      .matchKeywords(["system architect component design"])
      .map((match) => match.skill.id);

    expect(ids).toContain("system-design-methodology");
    expect(ids).toContain("specialist-system-architect");
  });

  it("routes backend fundamentals discovery aliases to system-design-methodology only", () => {
    for (const query of ["backend fundamentals", "backend engineering"]) {
      const matches = registryIndex.matchKeywords([query]);
      const ids = matches.map((match) => match.skill.id);

      expect(ids, query).toEqual(["system-design-methodology"]);
    }
  });

  it("keeps bare backend and routine CRUD off the backend fundamentals discovery lane", () => {
    for (const query of [
      "backend",
      "implement CRUD endpoints for user profiles",
    ]) {
      const ids = registryIndex
        .matchKeywords([query])
        .map((match) => match.skill.id);

      expect(ids, query).not.toContain("system-design-methodology");
    }
  });

  it("keeps connection-pool latency diagnosis on common-debugging, not the discovery lane", () => {
    const ids = registryIndex
      .matchKeywords(["connection pool wait"])
      .map((match) => match.skill.id);

    expect(ids).toContain("common-debugging");
    expect(ids).not.toContain("system-design-methodology");
  });

  it("does not route the observed authoring query to Flutter CI/CD", () => {
    const ids = registryIndex
      .matchKeywords([
        "prompt engineering",
        "agent autonomy",
        "workflow",
        "skill authoring",
      ])
      .map((match) => match.skill.id);

    expect(ids).not.toContain("flutter-cicd");
    expect(ids).not.toContain("common-tdd");
  });

  it("does not route authoring paraphrases with generic pipeline vocabulary to Flutter CI/CD", () => {
    const cases = [
      ["workflow", "prompt design", "skill authoring"],
      ["agent autonomy", "authoring workflow"],
      ["build an agent workflow guidance"],
      ["delivery pipeline for skill authoring"],
      ["prompt engineering", "release and workflow docs"],
    ];

    for (const query of cases) {
      const ids = registryIndex
        .matchKeywords(query)
        .map((match) => match.skill.id);

      expect(ids, query.join(" | ")).not.toContain("flutter-cicd");
    }
  });

  it("routes the atomic Flutter CI/CD concept to its skill and composite", () => {
    const ids = registryIndex
      .matchKeywords(["flutter cicd"])
      .map((match) => match.skill.id);

    expect(ids).toContain("flutter-cicd");
    expect(ids).toContain("common-tdd");
  });

  it("does not join split Flutter CI/CD tokens or unrelated concepts", () => {
    for (const concepts of [
      ["flutter", "cicd"],
      ["flutter navigation", "workflow authoring"],
      ["prompt engineering", "skill authoring"],
    ]) {
      const ids = registryIndex
        .matchKeywords(concepts)
        .map((match) => match.skill.id);

      expect(ids, concepts.join(" | ")).not.toContain("flutter-cicd");
      expect(ids, concepts.join(" | ")).not.toContain("common-tdd");
    }
  });

  it("keeps the Flutter workflow file route discoverable", async () => {
    const derivedIndex = new SkillIndex(
      repositorySkillsDir,
      path.join(repositorySkillsDir, "absent-derived-routing-metadata.json"),
    );
    await derivedIndex.load();

    const ids = derivedIndex
      .matchFiles([".github/workflows/flutter-release.yml"])
      .map((match) => match.skill.id);

    expect(ids).toContain("flutter-cicd");
  });

  it("uses unambiguous package path evidence for Angular SSR only", async (context) => {
    const ingress = await loadNativeIngress();
    if (ingress.state !== "available") context.skip();
    const root = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-root-")),
    );
    const missingRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "ags-routing-missing-"),
    );
    const outsideRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "ags-routing-outside-"),
    );
    const rootAlias = path.join(
      os.tmpdir(),
      `ags-routing-alias-${process.pid}`,
    );
    const ancestorAlias = path.join(
      os.tmpdir(),
      `ags-routing-ancestor-${process.pid}`,
    );
    const ancestorAliasedRoot = path.join(ancestorAlias, path.basename(root));
    try {
      await fs.writeJson(path.join(root, "package.json"), {
        name: "qa-node",
        private: true,
        devDependencies: { typescript: "5.9.0" },
      });
      await fs.writeFile(path.join(root, "server.ts"), 'import "node:http";\n');
      await fs.writeFile(path.join(root, "sum.ts"), "export {};\n");
      await fs.ensureDir(path.join(root, "packages", "api"));
      await fs.writeJson(path.join(root, "packages", "api", "package.json"), {
        name: "api",
        private: true,
        devDependencies: { typescript: "5.9.0" },
      });
      await fs.writeFile(
        path.join(root, "packages", "api", "server.ts"),
        'import "node:http";\n',
      );
      await fs.ensureDir(path.join(root, "packages", "web"));
      await fs.writeJson(path.join(root, "packages", "web", "package.json"), {
        name: "web",
        dependencies: { "@angular/core": "^20.0.0" },
      });
      await fs.writeFile(
        path.join(root, "packages", "web", "server.ts"),
        'import "node:http";\n',
      );
      await fs.writeFile(
        path.join(root, "packages", "web", "app.component.ts"),
        "export class AppComponent {}\n",
      );
      await fs.ensureDir(path.join(root, "packages", "ambiguous"));
      await fs.writeJson(
        path.join(root, "packages", "ambiguous", "package.json"),
        {
          dependencies: {
            "@angular/core": "^20.0.0",
            "@nestjs/core": "^10.0.0",
          },
        },
      );
      await fs.writeFile(
        path.join(root, "packages", "ambiguous", "server.ts"),
        'import "node:http";\n',
      );
      await fs.ensureDir(path.join(root, "packages", "malformed"));
      await fs.writeFile(
        path.join(root, "packages", "malformed", "package.json"),
        "{",
      );
      await fs.writeFile(
        path.join(root, "packages", "malformed", "server.ts"),
        'import "node:http";\n',
      );
      await fs.writeJson(path.join(outsideRoot, "package.json"), {
        name: "outside-node",
        private: true,
        devDependencies: { typescript: "5.9.0" },
      });
      await fs.writeFile(
        path.join(outsideRoot, "server.ts"),
        'import "node:http";\n',
      );
      await fs.symlink(outsideRoot, path.join(root, "external"), "dir");
      await fs.symlink(root, rootAlias, "dir");
      await fs.symlink(path.dirname(root), ancestorAlias, "dir");

      await fs.writeFile(
        path.join(missingRoot, "server.ts"),
        'import "node:http";\n',
      );
      const nodeIds = (
        await registryIndex.matchFilesForProject(["server.ts"], root)
      ).map((match) => match.skill.id);
      expect(nodeIds).not.toContain("angular-ssr");
      expect(nodeIds).not.toContain("common-performance-engineering");
      expect(nodeIds).toContain("typescript-language");

      const legacySumIds = registryIndex
        .matchFiles(["sum.ts"])
        .map((match) => `${match.skill.category}/${match.skill.id}`);
      const projectSumIds = (
        await registryIndex.matchFilesForProject(["sum.ts"], missingRoot)
      ).map((match) => `${match.skill.category}/${match.skill.id}`);
      expect(projectSumIds).toHaveLength(2);
      expect(projectSumIds).toEqual(legacySumIds);

      const angularIds = (
        await registryIndex.matchFilesForProject(
          ["packages/web/server.ts", "packages/web/app.component.ts"],
          root,
        )
      ).map((match) => match.skill.id);
      expect(angularIds).toContain("angular-ssr");

      const apiFirst = (
        await registryIndex.matchFilesForProject(
          [
            "packages/api/server.ts",
            "packages/web/server.ts",
            "packages/web/app.component.ts",
          ],
          root,
        )
      )
        .map((match) => `${match.skill.category}/${match.skill.id}`)
        .sort();
      const webFirst = (
        await registryIndex.matchFilesForProject(
          [
            "packages/web/app.component.ts",
            "packages/web/server.ts",
            "packages/api/server.ts",
          ],
          root,
        )
      )
        .map((match) => `${match.skill.category}/${match.skill.id}`)
        .sort();
      expect(apiFirst).toEqual(webFirst);
      expect(
        apiFirst.filter((id) => id === "angular/angular-ssr"),
      ).toHaveLength(1);

      for (const file of [
        "packages/ambiguous/server.ts",
        "packages/malformed/server.ts",
      ]) {
        const projectIds = (
          await registryIndex.matchFilesForProject([file], root)
        ).map((match) => `${match.skill.category}/${match.skill.id}`);
        const legacyIds = registryIndex
          .matchFiles([file])
          .map((match) => `${match.skill.category}/${match.skill.id}`);
        expect(projectIds, file).toEqual(legacyIds);
        expect(projectIds, file).toContain("angular/angular-ssr");
      }
      const missingProjectIds = (
        await registryIndex.matchFilesForProject(["server.ts"], missingRoot)
      ).map((match) => `${match.skill.category}/${match.skill.id}`);
      const missingLegacyIds = registryIndex
        .matchFiles(["server.ts"])
        .map((match) => `${match.skill.category}/${match.skill.id}`);
      expect(missingProjectIds).toEqual(missingLegacyIds);
      expect(missingProjectIds).toContain("angular/angular-ssr");
      // A root reached through a symlink is canonicalized, so it now gets the
      // same package evidence as the real path instead of falling back.
      const canonicalNodeIds = (
        await registryIndex.matchFilesForProject(["server.ts"], root)
      ).map((match) => `${match.skill.category}/${match.skill.id}`);
      for (const aliasedRoot of [rootAlias, ancestorAliasedRoot]) {
        const aliasedIds = (
          await registryIndex.matchFilesForProject(["server.ts"], aliasedRoot)
        ).map((match) => `${match.skill.category}/${match.skill.id}`);
        expect(aliasedIds).toEqual(canonicalNodeIds);
        expect(aliasedIds).not.toContain("angular/angular-ssr");
      }
      for (const file of [
        path.relative(root, path.join(outsideRoot, "server.ts")),
        "external/server.ts",
      ]) {
        expect(
          (await registryIndex.matchFilesForProject([file], root)).map(
            (match) => match.skill.id,
          ),
          file,
        ).toContain("angular-ssr");
      }
      const angularEvidenceIds = (
        await registryIndex.matchFilesForProject(
          ["packages/web/server.ts"],
          root,
        )
      ).map((match) => `${match.skill.category}/${match.skill.id}`);
      const angularEvidenceLegacy = registryIndex
        .matchFiles(["packages/web/server.ts"])
        .map((match) => `${match.skill.category}/${match.skill.id}`);
      expect(angularEvidenceIds).toEqual(angularEvidenceLegacy);
      expect(angularEvidenceIds).toContain("angular/angular-ssr");
    } finally {
      await Promise.all([
        fs.remove(root),
        fs.remove(missingRoot),
        fs.remove(outsideRoot),
        fs.remove(rootAlias),
        fs.remove(ancestorAlias),
      ]);
    }
  });

  it("uses the package path, not file contents, for Angular SSR evidence", async (context) => {
    const ingress = await loadNativeIngress();
    if (ingress.state !== "available") context.skip();
    const plainRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-plain-")),
    );
    const ancestorRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-ancestor-")),
    );
    const angularJsonRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-workspace-")),
    );
    const emptyRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-empty-")),
    );
    const invalidRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-invalid-")),
    );
    const oversizedRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-oversized-")),
    );
    const ambiguousRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-ambiguous-")),
    );
    const entryRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-entry-")),
    );
    const mixedDepthRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-depth-")),
    );
    const sectionsRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-sections-")),
    );

    const ids = async (root: string, files: string[]) =>
      (await registryIndex.matchFilesForProject(files, root)).map(
        (match) => `${match.skill.category}/${match.skill.id}`,
      );
    const legacy = (files: string[]) =>
      registryIndex
        .matchFiles(files)
        .map((match) => `${match.skill.category}/${match.skill.id}`);
    const keptWithLegacy = async (root: string, file: string) => {
      const projectIds = await ids(root, [file]);
      expect(projectIds, file).toEqual(legacy([file]));
      expect(projectIds, file).toContain("angular/angular-ssr");
    };

    try {
      // Plain Node package: no Angular anywhere on the path, and the file
      // itself only has binding imports, which the old rule treated as inert.
      await fs.writeJson(path.join(plainRoot, "package.json"), {
        name: "qa-plain-node",
        private: true,
        devDependencies: { typescript: "5.9.0" },
      });
      await fs.ensureDir(path.join(plainRoot, "src"));
      await fs.writeFile(
        path.join(plainRoot, "src", "server.ts"),
        'import { createServer } from "node:http";\nexport { createServer };\n',
      );
      await fs.ensureDir(path.join(plainRoot, "fanout"));
      await fs.writeJson(path.join(plainRoot, "fanout", "package.json"), {
        name: "qa-fanout",
        private: true,
      });
      const fanOut = Array.from(
        { length: 33 },
        (_, index) => `fanout/server-${index}.server.ts`,
      );
      for (const file of fanOut) {
        await fs.writeFile(
          path.join(plainRoot, file),
          'import { readFile } from "node:fs/promises";\nexport { readFile };\n',
        );
      }

      const plainIds = await ids(plainRoot, ["src/server.ts"]);
      expect(plainIds).not.toContain("angular/angular-ssr");
      expect(plainIds).not.toContain("common/common-performance-engineering");
      expect(plainIds).toContain("typescript/typescript-language");
      const fanOutIds = await ids(plainRoot, fanOut);
      expect(fanOutIds).not.toContain("angular/angular-ssr");
      expect(fanOutIds).toContain("typescript/typescript-language");

      // Nearest manifest is Node-only, but an ancestor manifest declares
      // Angular: the legacy match is kept.
      await fs.writeJson(path.join(ancestorRoot, "package.json"), {
        name: "qa-angular-workspace",
        dependencies: { "@angular/core": "^20.0.0" },
      });
      await fs.ensureDir(path.join(ancestorRoot, "packages", "app"));
      await fs.writeJson(
        path.join(ancestorRoot, "packages", "app", "package.json"),
        { name: "app", private: true },
      );
      await fs.writeFile(
        path.join(ancestorRoot, "packages", "app", "server.ts"),
        'import { bootstrap } from "./bootstrap";\nexport { bootstrap };\n',
      );
      await keptWithLegacy(ancestorRoot, "packages/app/server.ts");

      // An Angular workspace marker anywhere on the path keeps the match.
      await fs.writeJson(path.join(angularJsonRoot, "package.json"), {
        name: "qa-workspace",
        private: true,
      });
      await fs.writeJson(path.join(angularJsonRoot, "angular.json"), {
        version: 1,
        projects: {},
      });
      await fs.ensureDir(path.join(angularJsonRoot, "src"));
      await fs.writeFile(
        path.join(angularJsonRoot, "src", "server.ts"),
        'import { AppModule } from "./app.module";\nexport { AppModule };\n',
      );
      await keptWithLegacy(angularJsonRoot, "src/server.ts");

      // No package.json anywhere between the file and the project root.
      await fs.ensureDir(path.join(emptyRoot, "src"));
      await fs.writeFile(
        path.join(emptyRoot, "src", "server.ts"),
        'import { createServer } from "node:http";\nexport { createServer };\n',
      );
      await keptWithLegacy(emptyRoot, "src/server.ts");

      // An invalid ancestor manifest can never prove a Node-only path.
      await fs.writeFile(path.join(invalidRoot, "package.json"), "{");
      await fs.ensureDir(path.join(invalidRoot, "src"));
      await fs.writeJson(path.join(invalidRoot, "src", "package.json"), {
        name: "src",
        private: true,
      });
      await fs.writeFile(
        path.join(invalidRoot, "src", "server.ts"),
        'import { createServer } from "node:http";\nexport { createServer };\n',
      );
      await keptWithLegacy(invalidRoot, "src/server.ts");

      // An oversized manifest read is unsafe evidence, not Node-only.
      await fs.writeFile(
        path.join(oversizedRoot, "package.json"),
        `{"name":"oversized","pad":"${"x".repeat(70 * 1024)}"}`,
      );
      await fs.ensureDir(path.join(oversizedRoot, "src"));
      await fs.writeJson(path.join(oversizedRoot, "src", "package.json"), {
        name: "src",
        private: true,
      });
      await fs.writeFile(
        path.join(oversizedRoot, "src", "server.ts"),
        'import { createServer } from "node:http";\nexport { createServer };\n',
      );
      await keptWithLegacy(oversizedRoot, "src/server.ts");

      // Angular plus Nest in one manifest stays ambiguous, so legacy wins.
      await fs.writeJson(path.join(ambiguousRoot, "package.json"), {
        name: "qa-ambiguous",
        private: true,
      });
      await fs.ensureDir(path.join(ambiguousRoot, "src"));
      await fs.writeJson(path.join(ambiguousRoot, "src", "package.json"), {
        dependencies: {
          "@angular/core": "^20.0.0",
          "@nestjs/core": "^10.0.0",
        },
      });
      await fs.writeFile(
        path.join(ambiguousRoot, "src", "server.ts"),
        'import { NestFactory } from "@nestjs/core";\nexport { NestFactory };\n',
      );
      await keptWithLegacy(ambiguousRoot, "src/server.ts");

      // A well-formed section with a non-string entry is unknown, not Node.
      await fs.writeJson(path.join(entryRoot, "package.json"), {
        name: "qa-entry",
        private: true,
      });
      await fs.ensureDir(path.join(entryRoot, "src"));
      await fs.writeFile(
        path.join(entryRoot, "src", "package.json"),
        '{"dependencies": {"@angular/core": 5}}',
      );
      await fs.writeFile(
        path.join(entryRoot, "src", "server.ts"),
        'import { createServer } from "node:http";\nexport { createServer };\n',
      );
      await keptWithLegacy(entryRoot, "src/server.ts");

      // A shallower prefix must never absorb evidence from directories below
      // it: the project root has no manifest, so its own server.ts can never
      // be proven Node-only, whatever order a batch lists the files in.
      await fs.ensureDir(path.join(mixedDepthRoot, "apps"));
      await fs.writeJson(path.join(mixedDepthRoot, "apps", "package.json"), {
        name: "apps",
        private: true,
      });
      for (const file of ["apps/server.ts", "server.ts"]) {
        await fs.writeFile(
          path.join(mixedDepthRoot, file),
          'import { createServer } from "node:http";\nexport { createServer };\n',
        );
      }
      expect(await ids(mixedDepthRoot, ["apps/server.ts"])).not.toContain(
        "angular/angular-ssr",
      );
      await keptWithLegacy(mixedDepthRoot, "server.ts");
      const deepFirst = await ids(mixedDepthRoot, [
        "apps/server.ts",
        "server.ts",
      ]);
      const shallowFirst = await ids(mixedDepthRoot, [
        "server.ts",
        "apps/server.ts",
      ]);
      expect(deepFirst).toEqual(shallowFirst);
      expect(deepFirst).toContain("angular/angular-ssr");
      // The per-request cache must not leak into a later lookup either.
      expect(await ids(mixedDepthRoot, ["apps/server.ts"])).not.toContain(
        "angular/angular-ssr",
      );

      // Non-object dependency sections stay unknown, so legacy routing wins.
      await fs.writeJson(path.join(sectionsRoot, "package.json"), {
        name: "qa-sections",
        private: true,
      });
      const malformedSections: Record<string, string> = {
        "array-section": '{"dependencies": []}',
        "null-section": '{"dependencies": null}',
        "string-section": '{"devDependencies": "typescript"}',
      };
      for (const [name, manifest] of Object.entries(malformedSections)) {
        await fs.ensureDir(path.join(sectionsRoot, name));
        await fs.writeFile(
          path.join(sectionsRoot, name, "package.json"),
          manifest,
        );
        await fs.writeFile(
          path.join(sectionsRoot, name, "server.ts"),
          'import { createServer } from "node:http";\nexport { createServer };\n',
        );
        await keptWithLegacy(sectionsRoot, `${name}/server.ts`);
      }
    } finally {
      await Promise.all([
        fs.remove(plainRoot),
        fs.remove(ancestorRoot),
        fs.remove(angularJsonRoot),
        fs.remove(emptyRoot),
        fs.remove(invalidRoot),
        fs.remove(oversizedRoot),
        fs.remove(ambiguousRoot),
        fs.remove(entryRoot),
        fs.remove(mixedDepthRoot),
        fs.remove(sectionsRoot),
      ]);
    }
  });

  it("uses the complete legacy file match set when native routing is unavailable", async () => {
    const unavailableIndex = new SkillIndex(
      repositorySkillsDir,
      path.join(repositorySkillsDir, "metadata.json"),
      async () => ({
        state: "artifact-missing",
        code: "NATIVE_ARTIFACT_MISSING",
        message: "native ingress asset is absent",
      }),
    );
    await unavailableIndex.load();

    const expected = unavailableIndex
      .matchFiles(["server.ts"])
      .map((match) => `${match.skill.category}/${match.skill.id}`);
    const actual = (
      await unavailableIndex.matchFilesForProject(
        ["server.ts"],
        path.resolve("/configured/project"),
      )
    ).map((match) => `${match.skill.category}/${match.skill.id}`);

    expect(actual).toEqual(expected);
  });

  it("drops Angular SSR at exactly 256 candidates and keeps it above the ceiling", async (context) => {
    const ingress = await loadNativeIngress();
    if (ingress.state !== "available") context.skip();
    const root = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-ceiling-")),
    );
    try {
      await fs.writeJson(path.join(root, "package.json"), {
        name: "qa-ceiling",
        private: true,
        devDependencies: { typescript: "5.9.0" },
      });
      const files = Array.from(
        { length: 257 },
        (_, index) => `server-${index}.server.ts`,
      );
      for (const file of files) {
        await fs.writeFile(path.join(root, file), 'import "node:http";\n');
      }

      const atCeiling = (
        await registryIndex.matchFilesForProject(files.slice(0, 256), root)
      ).map((match) => `${match.skill.category}/${match.skill.id}`);
      expect(atCeiling).not.toContain("angular/angular-ssr");
      expect(atCeiling).toContain("typescript/typescript-language");

      const overCeiling = (
        await registryIndex.matchFilesForProject(files, root)
      ).map((match) => `${match.skill.category}/${match.skill.id}`);
      expect(overCeiling).toContain("angular/angular-ssr");
      expect(overCeiling).toEqual(
        registryIndex
          .matchFiles(files)
          .map((match) => `${match.skill.category}/${match.skill.id}`),
      );
    } finally {
      await fs.remove(root);
    }
  });

  it("retries a rejected routing ingress load on a later lookup", async (context) => {
    const ingress = await loadNativeIngress();
    if (ingress.state !== "available") context.skip();
    const root = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-retry-")),
    );
    let loads = 0;
    const retryingIndex = new SkillIndex(
      repositorySkillsDir,
      path.join(repositorySkillsDir, "metadata.json"),
      async () => {
        loads += 1;
        if (loads === 1) throw new Error("transient ingress load failure");
        return loadNativeIngress();
      },
    );
    try {
      await retryingIndex.load();
      await fs.writeJson(path.join(root, "package.json"), {
        name: "qa-retry",
        private: true,
        devDependencies: { typescript: "5.9.0" },
      });
      await fs.writeFile(path.join(root, "server.ts"), 'import "node:http";\n');

      const first = (
        await retryingIndex.matchFilesForProject(["server.ts"], root)
      ).map((match) => `${match.skill.category}/${match.skill.id}`);
      expect(loads).toBe(1);
      expect(first).toContain("angular/angular-ssr");

      const second = (
        await retryingIndex.matchFilesForProject(["server.ts"], root)
      ).map((match) => `${match.skill.category}/${match.skill.id}`);
      expect(loads).toBe(2);
      expect(second).not.toContain("angular/angular-ssr");

      await retryingIndex.matchFilesForProject(["server.ts"], root);
      expect(loads).toBe(2);
    } finally {
      await fs.remove(root);
    }
  });

  it("returns full legacy routing when the native ingress is unavailable", async () => {
    const root = await fs.mkdtemp(
      path.join(os.tmpdir(), "ags-routing-no-ingress-"),
    );
    try {
      await fs.writeJson(path.join(root, "package.json"), {
        name: "qa-node-no-ingress",
        private: true,
        devDependencies: { typescript: "5.9.0" },
      });
      await fs.writeFile(path.join(root, "server.ts"), 'import "node:http";\n');
      const unavailableIndex = new SkillIndex(
        repositorySkillsDir,
        path.join(repositorySkillsDir, "metadata.json"),
        async () =>
          ({
            state: "artifact-missing",
            code: "NATIVE_ARTIFACT_MISSING",
            message: "test: native ingress unavailable",
          }) as const,
      );
      await unavailableIndex.load();
      const projectIds = (
        await unavailableIndex.matchFilesForProject(["server.ts"], root)
      ).map((match) => `${match.skill.category}/${match.skill.id}`);
      const legacyIds = unavailableIndex
        .matchFiles(["server.ts"])
        .map((match) => `${match.skill.category}/${match.skill.id}`);
      expect(projectIds).toEqual(legacyIds);
      expect(projectIds).toContain("angular/angular-ssr");
    } finally {
      await fs.remove(root);
    }
  });

  it.skipIf(process.platform === "win32")(
    "treats a named-pipe manifest as unsafe without blocking",
    async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await fs.realpath(
        await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-fifo-")),
      );
      try {
        await fs.writeJson(path.join(root, "package.json"), {
          name: "qa-fifo",
          private: true,
        });
        execFileSync("mkfifo", [path.join(root, "pipe.server.ts")]);
        const nested = path.join(root, "packages", "pipe-manifest");
        await fs.ensureDir(nested);
        await fs.writeFile(
          path.join(nested, "server.server.ts"),
          'import "node:http";\n',
        );
        execFileSync("mkfifo", [path.join(nested, "package.json")]);

        const file = "packages/pipe-manifest/server.server.ts";
        const projectIds = (
          await registryIndex.matchFilesForProject([file], root)
        ).map((match) => `${match.skill.category}/${match.skill.id}`);
        const legacyIds = registryIndex
          .matchFiles([file])
          .map((match) => `${match.skill.category}/${match.skill.id}`);
        expect(projectIds, file).toEqual(legacyIds);
        expect(projectIds, file).toContain("angular/angular-ssr");

        // The candidate file is never opened: a FIFO at its path cannot block
        // the lookup or suppress the Node-only correction.
        expect(
          (
            await registryIndex.matchFilesForProject(["pipe.server.ts"], root)
          ).map((match) => `${match.skill.category}/${match.skill.id}`),
        ).not.toContain("angular/angular-ssr");
      } finally {
        await fs.remove(root);
      }
    },
    30000,
  );
  describe("package-aware routing", () => {
    const ids = (matches: { skill: { category: string; id: string } }[]) =>
      matches.map((match) => `${match.skill.category}/${match.skill.id}`);

    async function routingRoot(): Promise<string> {
      return fs.realpath(
        await fs.mkdtemp(path.join(os.tmpdir(), "ags-package-routing-")),
      );
    }

    it("keeps Angular for nested files when only the root declares it, in any order", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          private: true,
          dependencies: { "@angular/core": "^20.0.0" },
        });
        await fs.outputJson(path.join(root, "packages/api/package.json"), {
          dependencies: { "@nestjs/core": "^10.0.0" },
        });
        // Only the second file routes an Angular skill that the first one
        // cannot supply, so a per-folder cache that short-circuits the walk
        // drops it whenever the first file occupies the shared key.
        const first = "packages/api/src/one.server.ts";
        const component = "packages/api/src/deep/app.component.ts";
        await fs.outputFile(path.join(root, first), 'import "node:http";\n');
        await fs.outputFile(
          path.join(root, component),
          "export class App {}\n",
        );
        const firstOnly = registryIndex
          .matchFiles([first])
          .map((match) => `${match.skill.category}/${match.skill.id}`);
        expect(firstOnly).not.toContain("angular/angular-components");
        for (const order of [
          [first, component],
          [component, first],
        ]) {
          // One request per order: the per-request cache must not make the
          // answer depend on which file was resolved first.
          const result = await registryIndex.matchFilesForProjectRouting(
            order,
            root,
          );
          expect(ids(result.matches), order.join(",")).toContain(
            "angular/angular-components",
          );
        }
      } finally {
        await fs.remove(root);
      }
    });

    it("keeps everything when Angular evidence on the path is uncertain", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputFile(path.join(root, "package.json"), "{");
        await fs.outputFile(path.join(root, "src/server.ts"), "export {};\n");
        const malformed = await registryIndex.matchFilesForProjectRouting(
          ["src/server.ts"],
          root,
        );
        expect(ids(malformed.matches)).toContain("angular/angular-ssr");
        expect(malformed.report?.entries[0]?.note).toContain(
          "kept all legacy categories",
        );
      } finally {
        await fs.remove(root);
      }

      if (process.platform === "win32") return;
      const symlinkRoot = await routingRoot();
      try {
        await fs.outputJson(path.join(symlinkRoot, "package.json"), {
          private: true,
          devDependencies: { typescript: "5.9.0" },
        });
        await fs.outputFile(
          path.join(symlinkRoot, "real-angular.json"),
          "{}\n",
        );
        await fs.symlink(
          path.join(symlinkRoot, "real-angular.json"),
          path.join(symlinkRoot, "angular.json"),
        );
        await fs.outputFile(
          path.join(symlinkRoot, "src/server.ts"),
          "export {};\n",
        );
        const symlinked = await registryIndex.matchFilesForProjectRouting(
          ["src/server.ts"],
          symlinkRoot,
        );
        expect(ids(symlinked.matches)).toContain("angular/angular-ssr");
        expect(symlinked.report?.entries[0]?.note).toContain("uncertain");
      } finally {
        await fs.remove(symlinkRoot);
      }
    });

    it("gates a root reached through a symlink exactly like its real path", async (context) => {
      if (process.platform === "win32") context.skip();
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      const linkRoot = `${root}-link`;
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          private: true,
          devDependencies: { typescript: "5.9.0" },
        });
        await fs.outputFile(path.join(root, "src/config.ts"), "export {};\n");
        await fs.symlink(root, linkRoot);

        const real = await registryIndex.matchFilesForProjectRouting(
          ["src/config.ts"],
          root,
        );
        const linked = await registryIndex.matchFilesForProjectRouting(
          ["src/config.ts"],
          linkRoot,
          root,
        );
        expect(linked.matches).toEqual(real.matches);
        expect(ids(linked.matches)).toContain("typescript/typescript-language");
        expect(ids(linked.matches)).not.toContain(
          "nestjs/nestjs-configuration",
        );
        expect(linked.report).not.toBeNull();
      } finally {
        await fs.remove(linkRoot);
        await fs.remove(root);
      }
    });

    it("still refuses a manifest symlink escaping the canonical root", async (context) => {
      if (process.platform === "win32") context.skip();
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      const linkRoot = `${root}-link`;
      const outside = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          private: true,
          devDependencies: { typescript: "5.9.0" },
        });
        await fs.outputJson(path.join(outside, "angular.json"), {});
        await fs.symlink(
          path.join(outside, "angular.json"),
          path.join(root, "angular.json"),
        );
        await fs.outputFile(path.join(root, "src/server.ts"), "export {};\n");
        await fs.symlink(root, linkRoot);
        const result = await registryIndex.matchFilesForProjectRouting(
          ["src/server.ts"],
          linkRoot,
          root,
        );
        // The escaping link is never followed: Angular evidence stays
        // uncertain and every legacy category is kept.
        expect(ids(result.matches)).toContain("angular/angular-ssr");
        expect(result.report?.entries[0]?.note).toMatch(/uncertain/i);
        expect(result.report?.entries[0]?.frameworks ?? []).toEqual([]);
      } finally {
        await fs.remove(linkRoot);
        await fs.remove(root);
        await fs.remove(outside);
      }
    });

    it("falls back with a path-free reason when the project root cannot be resolved", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      const missing = path.join(root, "does-not-exist");
      try {
        const result = await registryIndex.matchFilesForProjectRouting(
          ["src/config.ts"],
          missing,
        );
        expect(result.report?.entries).toHaveLength(1);
        expect(result.report?.entries[0]).toMatchObject({
          outside: false,
          note: expect.stringContaining("could not be resolved"),
        });
        expect(JSON.stringify(result.report)).not.toContain(root);
        expect(JSON.stringify(result.report)).not.toContain("does-not-exist");
        expect(result.matches).toEqual(
          await registryIndex.matchFilesForProject(["src/config.ts"], root),
        );
      } finally {
        await fs.remove(root);
      }
    });

    it("does not report an unresolvable root for non-gated routes", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      const missing = path.join(root, "does-not-exist");
      try {
        const result = await registryIndex.matchFilesForProjectRouting(
          ["README.md"],
          missing,
        );
        expect(result.report).toBeNull();
      } finally {
        await fs.remove(root);
      }
    });

    it("reports an unopenable root even when the project opted out", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputFile(
          path.join(root, ".skillsrc"),
          "routing:\n  package_aware: false\n",
        );
        const failing = new SkillIndex(
          repositorySkillsDir,
          path.join(repositorySkillsDir, "metadata.json"),
          async () => ({
            state: "available",
            api: {
              ...ingress.api,
              openRoot: async () => {
                throw new Error("openRoot refused");
              },
            },
          }),
        );
        await failing.load();
        const result = await failing.matchFilesForProjectRouting(
          ["src/config.ts"],
          root,
        );
        // Settings need the root, so the opt-out cannot suppress this entry.
        expect(result.report?.entries[0]).toMatchObject({
          outside: false,
          note: expect.stringContaining("could not be opened"),
        });
        expect(result.matches.length).toBeGreaterThan(0);
      } finally {
        await fs.remove(root);
      }
    });

    it("reports an unopenable root after canonicalization for gated routes", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        const failing = new SkillIndex(
          repositorySkillsDir,
          path.join(repositorySkillsDir, "metadata.json"),
          async () => ({
            state: "available",
            api: {
              ...ingress.api,
              openRoot: async () => {
                throw new Error("openRoot refused");
              },
            },
          }),
        );
        await failing.load();
        const result = await failing.matchFilesForProjectRouting(
          ["src/config.ts"],
          root,
        );
        expect(result.report?.entries[0]).toMatchObject({
          outside: false,
          note: expect.stringContaining("could not be opened"),
        });
        expect(JSON.stringify(result.report)).not.toContain(root);
      } finally {
        await fs.remove(root);
      }
    });

    it("never keeps angular-ssr where #400 removes it", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();

      const sectionlessRoot = await routingRoot();
      try {
        await fs.outputJson(path.join(sectionlessRoot, "package.json"), {
          name: "sectionless",
        });
        await fs.outputFile(
          path.join(sectionlessRoot, "src/server.ts"),
          "export {};\n",
        );
        const result = await registryIndex.matchFilesForProjectRouting(
          ["src/server.ts"],
          sectionlessRoot,
        );
        expect(ids(result.matches)).not.toContain("angular/angular-ssr");
      } finally {
        await fs.remove(sectionlessRoot);
      }

      const goRoot = await routingRoot();
      try {
        await fs.outputJson(path.join(goRoot, "package.json"), {
          private: true,
          devDependencies: { typescript: "5.9.0" },
        });
        await fs.outputFile(
          path.join(goRoot, "packages/api/go.mod"),
          "module api\n",
        );
        await fs.outputFile(
          path.join(goRoot, "packages/api/server.ts"),
          "export {};\n",
        );
        const result = await registryIndex.matchFilesForProjectRouting(
          ["packages/api/server.ts"],
          goRoot,
        );
        expect(ids(result.matches)).not.toContain("angular/angular-ssr");
      } finally {
        await fs.remove(goRoot);
      }

      const explicitRoot = await routingRoot();
      try {
        await fs.outputJson(path.join(explicitRoot, "package.json"), {
          private: true,
          devDependencies: { typescript: "5.9.0" },
        });
        await fs.outputFile(
          path.join(explicitRoot, ".skillsrc"),
          [
            "routing:",
            "  packages:",
            "    - path: src",
            "      frameworks: [unknown-framework]",
          ].join("\n"),
        );
        await fs.outputFile(
          path.join(explicitRoot, "src/server.ts"),
          "export {};\n",
        );
        const result = await registryIndex.matchFilesForProjectRouting(
          ["src/server.ts"],
          explicitRoot,
        );
        expect(ids(result.matches)).not.toContain("angular/angular-ssr");
        expect(ids(result.matches)).toContain("typescript/typescript-language");
      } finally {
        await fs.remove(explicitRoot);
      }
    });

    it("routes a mixed workspace by nearest package and explains it", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          private: true,
          workspaces: ["packages/*"],
          dependencies: { "@nestjs/core": "^10.0.0" },
        });
        await fs.outputJson(path.join(root, "packages/plain/package.json"), {
          dependencies: { typescript: "^5.0.0" },
        });
        await fs.outputFile(
          path.join(root, "packages/plain/src/config.ts"),
          "",
        );
        await fs.outputJson(path.join(root, "packages/nest/package.json"), {
          dependencies: { "@nestjs/core": "^10.0.0", typescript: "^5.0.0" },
        });
        await fs.outputFile(path.join(root, "packages/nest/src/config.ts"), "");

        const plain = await registryIndex.matchFilesForProjectRouting(
          ["packages/plain/src/config.ts"],
          root,
        );
        expect(ids(plain.matches)).toContain("typescript/typescript-language");
        expect(ids(plain.matches)).not.toContain("nestjs/nestjs-configuration");
        expect(plain.report?.entries[0]?.packagePath).toBe("packages/plain");
        expect(plain.report?.entries[0]?.excludedCategories).toContain(
          "nestjs",
        );

        const nest = await registryIndex.matchFilesForProjectRouting(
          ["packages/nest/src/config.ts"],
          root,
        );
        expect(ids(nest.matches)).toContain("nestjs/nestjs-configuration");
      } finally {
        await fs.remove(root);
      }
    });

    it("keeps python, iOS and non-gated categories", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          dependencies: {
            "@nestjs/core": "^10.0.0",
            "react-native": "^0.74.0",
          },
        });
        await fs.outputFile(
          path.join(root, "api/app.py"),
          "def handler():\n  pass\n",
        );
        await fs.outputFile(
          path.join(root, "ios/AppDelegate.swift"),
          "import UIKit\n",
        );

        const python = await registryIndex.matchFilesForProject(
          ["api/app.py"],
          root,
        );
        expect(ids(python).some((id) => id.startsWith("python/"))).toBe(true);

        const ios = await registryIndex.matchFilesForProject(
          ["ios/AppDelegate.swift"],
          root,
        );
        expect(ids(ios).some((id) => id.startsWith("ios/"))).toBe(true);
      } finally {
        await fs.remove(root);
      }
    });

    it("keeps Angular through peer dependencies and an Nx root", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const peerRoot = await routingRoot();
      const nxRoot = await routingRoot();
      try {
        await fs.outputJson(path.join(peerRoot, "libs/ui/package.json"), {
          peerDependencies: { "@angular/core": "^17.0.0" },
        });
        await fs.outputFile(
          path.join(peerRoot, "libs/ui/src/app.component.ts"),
          "export class AppComponent {}\n",
        );
        const peer = await registryIndex.matchFilesForProject(
          ["libs/ui/src/app.component.ts"],
          peerRoot,
        );
        expect(ids(peer).some((id) => id.startsWith("angular/"))).toBe(true);

        await fs.outputJson(path.join(nxRoot, "package.json"), {
          devDependencies: { "@angular/core": "^17.0.0" },
        });
        await fs.outputFile(
          path.join(nxRoot, "apps/web/src/app.component.ts"),
          "export class AppComponent {}\n",
        );
        const nx = await registryIndex.matchFilesForProject(
          ["apps/web/src/app.component.ts"],
          nxRoot,
        );
        expect(ids(nx).some((id) => id.startsWith("angular/"))).toBe(true);
      } finally {
        await Promise.all([fs.remove(peerRoot), fs.remove(nxRoot)]);
      }
    });

    it("keeps every category for a hoisted empty member", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          private: true,
          workspaces: ["packages/*"],
          dependencies: { "@nestjs/core": "^10.0.0" },
        });
        await fs.outputJson(path.join(root, "packages/empty/package.json"), {
          name: "empty",
        });
        await fs.outputFile(
          path.join(root, "packages/empty/src/config.ts"),
          "",
        );
        const hoisted = await registryIndex.matchFilesForProjectRouting(
          ["packages/empty/src/config.ts"],
          root,
        );
        expect(ids(hoisted.matches)).toContain("nestjs/nestjs-configuration");
        expect(hoisted.report?.entries[0]?.note).toContain(
          "no dependency sections",
        );
      } finally {
        await fs.remove(root);
      }
    });

    it("applies explicit packages over evidence and honours the opt-out", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "packages/plain/package.json"), {
          dependencies: { typescript: "^5.0.0" },
        });
        await fs.outputFile(
          path.join(root, "packages/plain/src/config.ts"),
          "",
        );
        await fs.outputFile(
          path.join(root, ".skillsrc"),
          [
            "routing:",
            "  packages:",
            "    - path: packages/plain",
            "      frameworks: [nestjs]",
          ].join("\n"),
        );
        const configured = await registryIndex.matchFilesForProjectRouting(
          ["packages/plain/src/config.ts"],
          root,
        );
        expect(ids(configured.matches)).toContain(
          "nestjs/nestjs-configuration",
        );
        expect(configured.report?.entries[0]?.configured).toBe(true);

        await fs.outputFile(
          path.join(root, ".skillsrc"),
          "routing:\n  package_aware: false\n",
        );
        const optedOut = await registryIndex.matchFilesForProjectRouting(
          ["packages/plain/src/config.ts"],
          root,
        );
        expect(optedOut.report).toBeNull();
        expect(optedOut.matches).toEqual(
          await registryIndex.matchFilesForProject(
            ["packages/plain/src/config.ts"],
            root,
          ),
        );
      } finally {
        await fs.remove(root);
      }
    });

    it("keeps the merged Angular SSR rule when routing is opted out", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          private: true,
          devDependencies: { typescript: "5.9.0" },
        });
        await fs.outputFile(
          path.join(root, "server.ts"),
          'import "node:http";\n',
        );
        await fs.outputFile(path.join(root, "app.server.ts"), "export {};\n");
        await fs.outputFile(
          path.join(root, ".skillsrc"),
          "routing:\n  package_aware: false\n",
        );
        for (const file of ["server.ts", "app.server.ts"]) {
          const actual = await registryIndex.matchFilesForProjectRouting(
            [file],
            root,
          );
          expect(actual.report, file).toBeNull();
          expect(actual.matches, file).toEqual(
            await registryIndex.matchFilesForProject([file], root),
          );
        }
        // #400 removes the Angular SSR match whenever the path has no
        // Angular evidence, independent of the file contents.
        for (const file of ["server.ts", "app.server.ts"]) {
          const opted = await registryIndex.matchFilesForProjectRouting(
            [file],
            root,
          );
          expect(ids(opted.matches), file).not.toContain("angular/angular-ssr");
        }
        await fs.outputFile(path.join(root, "angular.json"), "{}\n");
        const angular = await registryIndex.matchFilesForProjectRouting(
          ["app.server.ts"],
          root,
        );
        expect(ids(angular.matches)).toContain("angular/angular-ssr");
      } finally {
        await fs.remove(root);
      }
    });

    it("emits Package context only for removal, explicit settings, warnings or uncertainty", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          dependencies: { "@nestjs/core": "^10.0.0" },
        });
        await fs.outputFile(path.join(root, "api/app.py"), "pass\n");
        await fs.outputFile(path.join(root, "notes.md"), "# notes\n");

        for (const file of ["api/app.py", "notes.md"]) {
          const result = await registryIndex.matchFilesForProjectRouting(
            [file],
            root,
          );
          expect(result.report, file).toBeNull();
          expect(result.matches, file).toEqual(
            await registryIndex.matchFilesForProject([file], root),
          );
        }

        await fs.outputJson(path.join(root, "packages/plain/package.json"), {
          dependencies: { typescript: "^5.0.0" },
        });
        await fs.outputFile(
          path.join(root, "packages/plain/src/config.ts"),
          "",
        );
        const removed = await registryIndex.matchFilesForProjectRouting(
          ["packages/plain/src/config.ts"],
          root,
        );
        expect(removed.report).not.toBeNull();

        await fs.outputFile(
          path.join(root, ".skillsrc"),
          [
            "routing:",
            "  packages:",
            "    - path: packages/plain",
            "      frameworks: [nestjs]",
          ].join("\n"),
        );
        const configured = await registryIndex.matchFilesForProjectRouting(
          ["packages/plain/src/config.ts"],
          root,
        );
        expect(configured.report).not.toBeNull();

        await fs.outputFile(
          path.join(root, ".skillsrc"),
          [
            "routing:",
            "  packages:",
            "    - path: C:/repo/packages/plain",
            "      frameworks: [nestjs]",
          ].join("\n"),
        );
        const warned = await registryIndex.matchFilesForProjectRouting(
          ["api/app.py"],
          root,
        );
        expect(warned.report?.warnings?.[0]).toContain("entry 0");

        await fs.outputFile(
          path.join(root, ".skillsrc"),
          "routing:\n  package_aware: true\n",
        );
        await fs.outputJson(
          path.join(root, "packages/uncertain/package.json"),
          {
            name: "uncertain",
          },
        );
        await fs.outputFile(
          path.join(root, "packages/uncertain/src/config.ts"),
          "",
        );
        const uncertain = await registryIndex.matchFilesForProjectRouting(
          ["packages/uncertain/src/config.ts"],
          root,
        );
        expect(uncertain.report).not.toBeNull();

        const bareRoot = await routingRoot();
        try {
          await fs.outputFile(
            path.join(bareRoot, "src/server.ts"),
            'import "node:http";\n',
          );
          const noManifest = await registryIndex.matchFilesForProjectRouting(
            ["src/server.ts"],
            bareRoot,
          );
          expect(noManifest.report).not.toBeNull();
          expect(noManifest.report?.entries[0]?.note).toContain(
            "no supported package manifest found",
          );
        } finally {
          await fs.remove(bareRoot);
        }
      } finally {
        await fs.remove(root);
      }
    });

    it("applies the candidate ceiling only to files with a gated route", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          dependencies: { "@nestjs/core": "^10.0.0" },
        });
        for (let index = 0; index < 260; index++) {
          await fs.outputFile(path.join(root, `notes-${index}.md`), "# n\n");
        }
        await fs.outputJson(path.join(root, "packages/plain/package.json"), {
          dependencies: { typescript: "^5.0.0" },
        });
        await fs.outputFile(
          path.join(root, "packages/plain/src/config.ts"),
          "",
        );
        const files = [
          ...Array.from({ length: 260 }, (_, index) => `notes-${index}.md`),
          "packages/plain/src/config.ts",
        ];
        const result = await registryIndex.matchFilesForProjectRouting(
          files,
          root,
        );
        expect(result.report).not.toBeNull();
        expect(ids(result.matches)).not.toContain(
          "nestjs/nestjs-configuration",
        );
      } finally {
        await fs.remove(root);
      }
    });

    it("normalizes absolute and Windows-style inputs", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "packages/plain/package.json"), {
          dependencies: { typescript: "^5.0.0" },
        });
        await fs.outputFile(
          path.join(root, "packages/plain/src/config.ts"),
          "",
        );
        const absolute = path.join(root, "packages/plain/src/config.ts");
        const windows = `C:\\work\\${path.basename(root)}\\packages\\plain\\src\\config.ts`;
        for (const file of [absolute, windows]) {
          const result = await registryIndex.matchFilesForProjectRouting(
            [file],
            root,
          );
          expect(ids(result.matches), file).not.toContain(
            "nestjs/nestjs-configuration",
          );
          expect(result.report?.entries[0]?.file, file).toBe(
            "packages/plain/src/config.ts",
          );
        }
      } finally {
        await fs.remove(root);
      }
    });

    it("uses the bundled table when metadata has no framework_detection", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "packages/plain/package.json"), {
          dependencies: { typescript: "^5.0.0" },
        });
        await fs.outputFile(
          path.join(root, "packages/plain/src/config.ts"),
          "",
        );
        const bundled = new SkillIndex(
          repositorySkillsDir,
          path.join(repositorySkillsDir, "absent-framework-metadata.json"),
        );
        await bundled.load();
        const result = await bundled.matchFilesForProjectRouting(
          ["packages/plain/src/config.ts"],
          root,
        );
        expect(ids(result.matches)).toContain("typescript/typescript-language");
        expect(ids(result.matches)).not.toContain(
          "nestjs/nestjs-configuration",
        );
      } finally {
        await fs.remove(root);
      }
    });

    it("reports a missing folder as not existing yet", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          private: true,
          dependencies: { react: "^19.0.0" },
        });
        await fs.ensureDir(path.join(root, "src"));
        const file = "src/newdir/App.tsx";
        const legacy = registryIndex.matchFiles([file]);
        const result = await registryIndex.matchFilesForProjectRouting(
          [file],
          root,
        );
        expect(result.report?.entries[0]?.note).toBe(
          "folder does not exist yet; kept all legacy categories",
        );
        // Uncertainty still keeps every legacy category.
        expect(ids(result.matches)).toEqual(ids(legacy));
      } finally {
        await fs.remove(root);
      }
    });

    it("keeps the unsafe reason for an invalid route component", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          private: true,
          dependencies: { react: "^19.0.0" },
        });
        // For relative and absolute inputs, path.resolve removes dot segments
        // first (the POSIX drive-letter branch in PackageRouting.ts:162 can
        // still pass `..`, rejected at SkillIndex.ts:116-118). A NUL component
        // reaches the same guard from here.
        const file = `src/bad${String.fromCharCode(0)}name.ts`;
        const result = await registryIndex.matchFilesForProjectRouting(
          [file],
          root,
        );
        expect(result.report?.entries[0]?.note).toBe(
          "file path is not safe to resolve; kept all legacy categories",
        );
      } finally {
        await fs.remove(root);
      }
    });

    it.skipIf(process.platform === "win32")(
      "keeps the unsafe reason for a rejected non-missing child directory",
      async (context) => {
        const ingress = await loadNativeIngress();
        if (ingress.state !== "available") context.skip();
        const root = await routingRoot();
        try {
          await fs.outputJson(path.join(root, "package.json"), {
            private: true,
            dependencies: { react: "^19.0.0" },
          });
          await fs.ensureDir(path.join(root, "src/real"));
          await fs.symlink(
            path.join(root, "src/real"),
            path.join(root, "src/linked"),
          );
          const result = await registryIndex.matchFilesForProjectRouting(
            ["src/linked/App.tsx"],
            root,
          );
          // The native ingress rejects symlinked children as SYMLINK_REJECTED or
          // NOT_DIRECTORY, never as NATIVE_NOT_FOUND.
          expect(result.report?.entries[0]?.note).toBe(
            "file path is not safe to resolve; kept all legacy categories",
          );
        } finally {
          await fs.remove(root);
        }
      },
    );

    it("keeps the unsafe reason when a path component is a regular file", async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== "available") context.skip();
      const root = await routingRoot();
      try {
        await fs.outputJson(path.join(root, "package.json"), {
          private: true,
          dependencies: { react: "^19.0.0" },
        });
        await fs.outputFile(path.join(root, "src/file.ts"), "export {};\n");
        const file = "src/file.ts/inner/App.tsx";
        const legacy = registryIndex.matchFiles([file]);
        const result = await registryIndex.matchFilesForProjectRouting(
          [file],
          root,
        );
        // ENOTDIR is not an absence signal: only NATIVE_NOT_FOUND may report a
        // missing folder.
        expect(result.report?.entries[0]?.note).toBe(
          "file path is not safe to resolve; kept all legacy categories",
        );
        expect(ids(result.matches)).toEqual(ids(legacy));
      } finally {
        await fs.remove(root);
      }
    });
  });
});

// ---------- composite-trigger expansion ----------

async function makeCompositeFixture(): Promise<{
  root: string;
  cleanup: () => Promise<void>;
}> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-composite-"));
  const skills = path.join(root, "skills");
  await fs.ensureDir(skills);

  await fs.writeJson(path.join(skills, "metadata.json"), {
    file_routing: { dart: ["flutter"], ts: ["nestjs"] },
    broad_globs: ["**/*.dart", "**/*.ts"],
    base_language_skills: {
      flutter: "flutter-bloc-state-management",
      nestjs: "nestjs-architecture",
    },
    foundational_composite_rules: {
      // common-best-practices fires when ANY skill containing these substrings loads
      "common/best-practices": [
        "architecture",
        "controller",
        "state-management",
      ],
      // common-error-handling fires only on more specific overlap
      "common/error-handling": ["controller", "service"],
    },
  });

  // common foundational skills (declared in composite rules)
  await writeSkill(skills, "common", "common-best-practices", {
    triggers: { files: [], keywords: ["solid", "naming"] },
  });
  await writeSkill(skills, "common", "common-error-handling", {
    triggers: { files: [], keywords: ["try catch", "error"] },
  });
  // a foundational rule that points at a skill that doesn't exist on disk —
  // must be tolerated silently
  await writeSkill(skills, "common", "common-unrelated", {
    triggers: { files: [], keywords: ["noop"] },
  });

  // base-language skills that should TRIGGER the composites
  await writeSkill(skills, "flutter", "flutter-bloc-state-management", {
    triggers: { files: ["**/*.dart"], keywords: [] },
  });
  await writeSkill(skills, "nestjs", "nestjs-architecture", {
    triggers: { files: ["**/*.ts"], keywords: [] },
  });
  // a non-foundational, non-triggering skill
  await writeSkill(skills, "flutter", "flutter-misc", {
    triggers: { files: ["**/*.misc.dart"], keywords: ["misc"] },
  });

  await fs.writeFile(path.join(root, "AGENTS.md"), "# fixture\n");
  return { root, cleanup: () => fs.remove(root) };
}

describe("SkillIndex — composite triggers", () => {
  let fixture: { root: string; cleanup: () => Promise<void> };
  let index: SkillIndex;

  beforeEach(async () => {
    fixture = await makeCompositeFixture();
    index = new SkillIndex(
      path.join(fixture.root, "skills"),
      path.join(fixture.root, "skills", "metadata.json"),
    );
    await index.load();
  });

  afterEach(async () => {
    await fixture.cleanup();
  });

  it("surfaces common-best-practices via composite when a base-language skill loads", () => {
    const matches = index.matchFiles(["lib/cart/cart_bloc.dart"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids).toContain("flutter-bloc-state-management"); // direct
    expect(ids).toContain("common-best-practices"); // composite (via "state-management" pattern)
  });

  it("marks composite results with matchedBy:composite + reason naming the trigger", () => {
    const matches = index.matchFiles(["src/orders.controller.ts"]);
    // nestjs-architecture matches "architecture" pattern → triggers common-best-practices
    const composite = matches.find(
      (m) => m.skill.id === "common-best-practices",
    );
    expect(composite).toBeDefined();
    expect(composite?.matchedBy).toBe("composite");
    expect(composite?.reason).toContain("nestjs-architecture");
  });

  it("triggers multiple foundational rules at once when multiple patterns match", () => {
    // nestjs-architecture id contains "architecture" (triggers best-practices)
    // but does NOT contain "controller" or "service" — so error-handling should NOT trigger
    const matches = index.matchFiles(["src/auth.ts"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids).toContain("common-best-practices");
    expect(ids).not.toContain("common-error-handling");
  });

  it("does not duplicate when a foundational skill is also matched directly", () => {
    // Pretend best-practices was matched via keyword; composite expansion
    // must not add it a second time.
    const direct = index.matchKeywords(["solid"]);
    const ids = direct.map((m) => m.skill.id);
    const occurrences = ids.filter(
      (id) => id === "common-best-practices",
    ).length;
    expect(occurrences).toBe(1);
  });

  it("triggers composites from keyword matches too, not only from file matches", () => {
    // matchKeywords for "solid" loads common-best-practices directly. That
    // shouldn't itself trigger more composites because best-practices isn't
    // referenced by any rule's pattern list — assert no infinite loop and
    // no extra composite spam.
    const matches = index.matchKeywords(["solid"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids).toEqual(["common-best-practices"]);
  });

  it("skips composite rules whose foundational skill is missing on disk", async () => {
    // Drop the common-best-practices SKILL.md and reload; the rule should not crash.
    await fs.remove(
      path.join(fixture.root, "skills", "common", "common-best-practices"),
    );
    const reloaded = new SkillIndex(
      path.join(fixture.root, "skills"),
      path.join(fixture.root, "skills", "metadata.json"),
    );
    await reloaded.load();
    const matches = reloaded.matchFiles(["lib/cart/cart_bloc.dart"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids).toContain("flutter-bloc-state-management");
    expect(ids).not.toContain("common-best-practices");
  });

  it("does not trigger composites when no direct match overlaps a pattern", () => {
    // Match a keyword-only skill whose id contains none of the composite
    // patterns ("architecture", "controller", "state-management", "service").
    // common-unrelated has keyword "noop" — match via that to avoid pulling in
    // any base-language skill that would itself trigger composites.
    const matches = index.matchKeywords(["noop"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids).toContain("common-unrelated");
    expect(ids).not.toContain("common-best-practices");
    expect(ids).not.toContain("common-error-handling");
  });

  it("expandComposites is non-recursive — composites do not trigger more composites", () => {
    // Manually craft a seed with a composite-marked result and verify the next
    // pass returns the same as the first (idempotent).
    const matches = index.matchFiles(["lib/cart/cart_bloc.dart"]);
    const second = index.expandComposites(matches);
    // matches already contains the composite; expanding it again should yield
    // nothing new (no recursion).
    expect(second).toEqual([]);
  });
});

// ---------- delimiter-qualified composite patterns ----------

async function makeDelimitedCompositeFixture(): Promise<{
  root: string;
  cleanup: () => Promise<void>;
}> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-delimited-"));
  const skills = path.join(root, "skills");
  await fs.ensureDir(skills);

  await fs.writeJson(path.join(skills, "metadata.json"), {
    file_routing: {},
    broad_globs: [],
    base_language_skills: {},
    foundational_composite_rules: {
      // Delimiter-qualified so singular and plural skill ids match, while
      // ids that merely embed the letters (performance, review) do not.
      "common/accessibility": ["-form", "-view"],
      "common/mobile-ux-core": ["-view"],
    },
  });

  await writeSkill(skills, "common", "common-accessibility", {
    triggers: { files: [], keywords: ["a11y"] },
  });
  await writeSkill(skills, "common", "common-mobile-ux-core", {
    triggers: { files: [], keywords: ["mobile"] },
  });
  await writeSkill(skills, "web", "web-form", {
    triggers: { files: [], keywords: ["web form"] },
  });
  await writeSkill(skills, "web", "detail-view", {
    triggers: { files: [], keywords: ["detail view"] },
  });
  await writeSkill(skills, "common", "common-performance-engineering", {
    triggers: { files: [], keywords: ["profile"] },
  });
  await writeSkill(skills, "common", "common-code-review", {
    triggers: { files: [], keywords: ["code review"] },
  });

  return { root, cleanup: () => fs.remove(root) };
}

describe("SkillIndex — delimiter-qualified composite patterns", () => {
  let fixture: { root: string; cleanup: () => Promise<void> };
  let index: SkillIndex;

  beforeEach(async () => {
    fixture = await makeDelimitedCompositeFixture();
    index = new SkillIndex(
      path.join(fixture.root, "skills"),
      path.join(fixture.root, "skills", "metadata.json"),
    );
    await index.load();
  });

  afterEach(async () => {
    await fixture.cleanup();
  });

  it("keeps singular and plural -form/-view ids triggering foundations", () => {
    const formIds = index.matchKeywords(["web form"]).map((m) => m.skill.id);
    expect(formIds).toContain("web-form");
    expect(formIds).toContain("common-accessibility");

    const viewIds = index.matchKeywords(["detail view"]).map((m) => m.skill.id);
    expect(viewIds).toContain("detail-view");
    expect(viewIds).toContain("common-accessibility");
    expect(viewIds).toContain("common-mobile-ux-core");
  });

  it("does not treat embedded form/view letters in performance or review ids as a trigger", () => {
    const performanceIds = index
      .matchKeywords(["profile"])
      .map((m) => m.skill.id);
    expect(performanceIds).toContain("common-performance-engineering");
    expect(performanceIds).not.toContain("common-accessibility");
    expect(performanceIds).not.toContain("common-mobile-ux-core");

    const reviewIds = index
      .matchKeywords(["code review"])
      .map((m) => m.skill.id);
    expect(reviewIds).toContain("common-code-review");
    expect(reviewIds).not.toContain("common-accessibility");
    expect(reviewIds).not.toContain("common-mobile-ux-core");
  });
});

async function makeProductEvidenceFixture(): Promise<{
  root: string;
  cleanup: () => Promise<void>;
}> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-pe-fixture-"));
  const skills = path.join(root, "skills");
  await fs.ensureDir(skills);
  const commonSkill = path.join(
    __dirname,
    "../../skills/common/common-software-requirements",
  );
  await fs.copy(
    commonSkill,
    path.join(skills, "common", "common-software-requirements"),
  );

  await fs.writeJson(path.join(skills, "metadata.json"), {
    file_routing: {
      json: ["common", "product-management"],
      md: ["common", "product-management"],
    },
    broad_globs: [],
    base_language_skills: {},
  });

  await writeSkill(skills, "product-management", "product-evidence", {
    triggers: {
      files: ["docs/product/*/evidence.json"],
      keywords: [
        "product evidence ledger",
        "product decision authority",
        "product evidence freshness",
      ],
    },
  });

  await writeSkill(skills, "product-management", "product-market-research", {
    triggers: {
      files: [],
      keywords: ["product market research", "product competitive analysis"],
    },
  });
  await writeSkill(skills, "product-management", "product-customer-discovery", {
    triggers: {
      files: [],
      keywords: ["product customer discovery", "product research synthesis"],
    },
  });
  await writeSkill(skills, "product-management", "product-strategy", {
    triggers: {
      files: [],
      keywords: ["product strategy decision", "product opportunity framing"],
    },
  });
  await writeSkill(skills, "product-management", "product-investment", {
    triggers: {
      files: [],
      keywords: ["product investment analysis", "product ROI scenario"],
    },
  });
  await writeSkill(skills, "product-management", "product-experimentation", {
    triggers: {
      files: [],
      keywords: ["product hypothesis validation", "product experiment design"],
    },
  });
  await writeSkill(skills, "product-management", "product-metrics", {
    triggers: {
      files: [],
      keywords: ["product measurement contract", "product value review"],
    },
  });
  await writeSkill(skills, "product-management", "product-roadmap", {
    triggers: {
      files: [],
      keywords: [
        "product roadmap prioritization",
        "product portfolio trade-off",
      ],
    },
  });

  for (const skillName of [
    "product-business-requirements",
    "product-requirements",
  ]) {
    await fs.copy(
      path.join(__dirname, "../../skills/product-management", skillName),
      path.join(skills, "product-management", skillName),
    );
  }

  await fs.writeFile(path.join(root, "AGENTS.md"), "# fixture\n");
  return { root, cleanup: () => fs.remove(root) };
}

describe("SkillIndex — product evidence routing & qualified keywords", () => {
  let fixture: { root: string; cleanup: () => Promise<void> };
  let index: SkillIndex;

  beforeEach(async () => {
    fixture = await makeProductEvidenceFixture();
    index = new SkillIndex(
      path.join(fixture.root, "skills"),
      path.join(fixture.root, "skills", "metadata.json"),
    );
    await index.load();
  });

  afterEach(async () => {
    await fixture.cleanup();
  });

  it("routes narrow JSON docs/product/*/evidence.json to product-evidence under product-management", () => {
    const matches = index.matchFiles(["docs/product/analytics/evidence.json"]);
    const ids = matches.map((m) => m.skill.id);
    expect(ids).toEqual(["product-evidence"]);
    expect(matches[0].skill.category).toBe("product-management");
  });

  it("does not match unrelated JSON files or generic docs paths", () => {
    expect(index.matchFiles(["package.json"])).toEqual([]);
    expect(index.matchFiles(["tsconfig.json"])).toEqual([]);
    expect(index.matchFiles(["docs/product/strategy.json"])).toEqual([]);
    expect(index.matchFiles(["docs/evidence.json"])).toEqual([]);
    expect(index.matchFiles(["README.md"])).toEqual([]);
  });

  it("routes BRD and PRD paths to their real PM foundation skills only", () => {
    expect(
      index
        .matchFiles(["docs/brd/brd-onboarding.md"])
        .map((match) => match.skill.id),
    ).toEqual(["product-business-requirements"]);
    expect(
      index
        .matchFiles(["docs/prd/prd-onboarding.md"])
        .map((match) => match.skill.id),
    ).toEqual(["product-requirements"]);
    expect(index.matchFiles(["docs/notes.md"])).toEqual([]);
    expect(index.matchFiles(["docs/product/strategy.json"])).toEqual([]);
  });

  it("keeps advanced product-management skills keyword-only (files: [])", () => {
    expect(index.matchFiles(["docs/product/strategy.md"])).toEqual([]);
    const evidenceMatches = index.matchFiles([
      "docs/product/core/evidence.json",
    ]);
    const pmNonEvidenceMatches = evidenceMatches.filter(
      (m) =>
        m.skill.category === "product-management" &&
        m.skill.id !== "product-evidence",
    );
    expect(pmNonEvidenceMatches).toEqual([]);
  });

  it("matches qualified PM keywords exactly", () => {
    const research = index.matchKeywords(["product market research"]);
    expect(research.map((m) => m.skill.id)).toEqual([
      "product-market-research",
    ]);

    const competitive = index.matchKeywords(["product competitive analysis"]);
    expect(competitive.map((m) => m.skill.id)).toEqual([
      "product-market-research",
    ]);

    const discovery = index.matchKeywords(["product customer discovery"]);
    expect(discovery.map((m) => m.skill.id)).toEqual([
      "product-customer-discovery",
    ]);

    const strategy = index.matchKeywords(["product strategy decision"]);
    expect(strategy.map((m) => m.skill.id)).toEqual(["product-strategy"]);

    const investment = index.matchKeywords(["product investment analysis"]);
    expect(investment.map((m) => m.skill.id)).toEqual(["product-investment"]);

    const experiment = index.matchKeywords(["product hypothesis validation"]);
    expect(experiment.map((m) => m.skill.id)).toEqual([
      "product-experimentation",
    ]);

    const metrics = index.matchKeywords(["product measurement contract"]);
    expect(metrics.map((m) => m.skill.id)).toEqual(["product-metrics"]);

    const roadmap = index.matchKeywords(["product roadmap prioritization"]);
    expect(roadmap.map((m) => m.skill.id)).toEqual(["product-roadmap"]);
  });

  it("matches qualified phrases case-insensitively", () => {
    const matches = index.matchKeywords(["PRODUCT INVESTMENT ANALYSIS"]);
    expect(matches.map((m) => m.skill.id)).toEqual(["product-investment"]);
  });

  it("rejects bare negative keywords without qualified phrase context", () => {
    expect(index.matchKeywords(["market"])).toEqual([]);
    expect(index.matchKeywords(["metrics"])).toEqual([]);
    expect(index.matchKeywords(["ROI"])).toEqual([]);
    expect(index.matchKeywords(["strategy"])).toEqual([]);
    expect(index.matchKeywords(["research"])).toEqual([]);
    expect(index.matchKeywords(["discovery"])).toEqual([]);
    expect(index.matchKeywords(["roadmap"])).toEqual([]);
    expect(index.matchKeywords(["experiment"])).toEqual([]);
  });

  it("handles absence/exclusion cleanly when category is omitted", async () => {
    await fs.remove(path.join(fixture.root, "skills", "product-management"));
    const omittedIndex = new SkillIndex(
      path.join(fixture.root, "skills"),
      path.join(fixture.root, "skills", "metadata.json"),
    );
    await omittedIndex.load();

    expect(omittedIndex.listCategories()).toEqual(["common"]);
    expect(
      omittedIndex.findSkill("product-management", "product-investment"),
    ).toBeUndefined();
    expect(
      index.findSkill("product-management", "product-investment"),
    ).toBeDefined();
    expect(omittedIndex.matchKeywords(["product investment analysis"])).toEqual(
      [],
    );
  });
});

async function makeRealProductEvidenceFixture(): Promise<{
  root: string;
  cleanup: () => Promise<void>;
}> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-real-pe-"));
  const skills = path.join(root, "skills");
  await fs.ensureDir(skills);

  const realMetadataPath = path.join(__dirname, "../../skills/metadata.json");
  await fs.copy(realMetadataPath, path.join(skills, "metadata.json"));

  const realArchAudit = path.join(
    __dirname,
    "../../skills/common/common-architecture-audit",
  );
  if (await fs.pathExists(realArchAudit)) {
    await fs.copy(
      realArchAudit,
      path.join(skills, "common", "common-architecture-audit"),
    );
  }

  const realPm = path.join(__dirname, "../../skills/product-management");
  await fs.copy(realPm, path.join(skills, "product-management"));

  await fs.writeFile(path.join(root, "AGENTS.md"), "# fixture\n");
  return { root, cleanup: () => fs.remove(root) };
}

describe("SkillIndex — real registry byte-backed product evidence routing", () => {
  let realFixture: { root: string; cleanup: () => Promise<void> };
  let realIndex: SkillIndex;

  beforeEach(async () => {
    realFixture = await makeRealProductEvidenceFixture();
    realIndex = new SkillIndex(
      path.join(realFixture.root, "skills"),
      path.join(realFixture.root, "skills", "metadata.json"),
    );
    await realIndex.load();
  });

  afterEach(async () => {
    await realFixture.cleanup();
  });

  it("parses real product-evidence and all real PM skills", () => {
    expect(
      realIndex.findSkill("product-management", "product-evidence"),
    ).toBeDefined();

    const expectedPmSkills = [
      "product-market-research",
      "product-customer-discovery",
      "product-strategy",
      "product-investment",
      "product-experimentation",
      "product-metrics",
      "product-roadmap",
      "product-evidence",
      "product-requirements",
      "product-business-requirements",
    ];
    for (const id of expectedPmSkills) {
      expect(realIndex.findSkill("product-management", id)).toBeDefined();
    }
  });

  it("routes approved qualified phrases to real skills from real metadata", () => {
    const cases: Array<[string, string]> = [
      ["product market research", "product-market-research"],
      ["product competitive analysis", "product-market-research"],
      ["product customer discovery", "product-customer-discovery"],
      ["product research synthesis", "product-customer-discovery"],
      ["product strategy decision", "product-strategy"],
      ["product opportunity framing", "product-strategy"],
      ["product investment analysis", "product-investment"],
      ["product ROI scenario", "product-investment"],
      ["product hypothesis validation", "product-experimentation"],
      ["product experiment design", "product-experimentation"],
      ["product measurement contract", "product-metrics"],
      ["product value review", "product-metrics"],
      ["product roadmap prioritization", "product-roadmap"],
      ["product portfolio trade-off", "product-roadmap"],
      ["product evidence ledger", "product-evidence"],
      ["product decision authority", "product-evidence"],
      ["product evidence freshness", "product-evidence"],
    ];

    for (const [phrase, expectedId] of cases) {
      const matches = realIndex.matchKeywords([phrase]);
      expect(
        matches.map((m) => m.skill.id),
        `Phrase "${phrase}" must route to ${expectedId}`,
      ).toContain(expectedId);
    }
  });

  it("rejects bare keywords on real skills", () => {
    const bareWords = [
      "market",
      "metrics",
      "ROI",
      "strategy",
      "research",
      "discovery",
      "roadmap",
      "experiment",
    ];
    for (const word of bareWords) {
      const matches = realIndex.matchKeywords([word]);
      const pmMatches = matches.filter(
        (m) => m.skill.category === "product-management",
      );
      expect(
        pmMatches,
        `Bare word "${word}" must never match any product-management skill`,
      ).toEqual([]);
    }
  });

  it("routes package.json to common audit skills and NEVER to product-management", () => {
    const matches = realIndex.matchFiles(["package.json"]);
    const pmMatches = matches.filter(
      (m) => m.skill.category === "product-management",
    );
    expect(pmMatches).toEqual([]);

    const matchIds = matches.map((m) => m.skill.id);
    expect(matchIds).toContain("common-architecture-audit");
  });

  it("routes docs/product/*/evidence.json to product-evidence under product-management", () => {
    const matches = realIndex.matchFiles(["docs/product/beta/evidence.json"]);
    expect(matches.map((m) => m.skill.id)).toContain("product-evidence");
    const pmMatches = matches.filter(
      (m) => m.skill.category === "product-management",
    );
    expect(pmMatches.map((m) => m.skill.id)).toEqual(["product-evidence"]);
  });
  it("routes BRD and PRD paths to their real PM foundations only", () => {
    const brdMatches = realIndex.matchFiles(["docs/brd/brd-onboarding.md"]);
    expect(brdMatches.map((match) => match.skill.id)).toEqual([
      "product-business-requirements",
    ]);
    expect(brdMatches[0].skill.category).toBe("product-management");

    const prdMatches = realIndex.matchFiles(["docs/prd/prd-onboarding.md"]);
    expect(prdMatches.map((match) => match.skill.id)).toEqual([
      "product-requirements",
    ]);
    expect(prdMatches[0].skill.category).toBe("product-management");

    expect(realIndex.matchFiles(["docs/product/strategy.json"])).toEqual([]);
    expect(realIndex.matchFiles(["src/feature.ts"])).toEqual([]);
    expect(realIndex.matchFiles(["docs/notes.md"])).toEqual([]);
    expect(realIndex.matchFiles(["README.md"])).toEqual([]);
  });

  it("routes requirements keywords to the relocated PM foundations", () => {
    expect(realIndex.matchKeywords(["business requirements"])).toContainEqual(
      expect.objectContaining({
        skill: expect.objectContaining({
          id: "product-business-requirements",
          category: "product-management",
        }),
      }),
    );
    expect(realIndex.matchKeywords(["product requirements"])).toContainEqual(
      expect.objectContaining({
        skill: expect.objectContaining({
          id: "product-requirements",
          category: "product-management",
        }),
      }),
    );
  });

  it("still routes the evidence ledger only to product-evidence", () => {
    const matches = realIndex.matchFiles(["docs/product/beta/evidence.json"]);
    const pmMatches = matches.filter(
      (match) => match.skill.category === "product-management",
    );
    expect(pmMatches.map((match) => match.skill.id)).toEqual([
      "product-evidence",
    ]);
  });

  it("retains existing product discovery keyword routing", () => {
    expect(
      realIndex
        .matchKeywords(["product customer discovery"])
        .map((match) => match.skill.id),
    ).toContain("product-customer-discovery");
  });
});

describe("SkillIndex — marketing category routing & isolation", () => {
  let fixture: { root: string; cleanup: () => Promise<void> };
  let index: SkillIndex;

  beforeEach(async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-marketing-"));
    const skills = path.join(root, "skills");
    await fs.ensureDir(skills);

    await fs.writeJson(path.join(skills, "metadata.json"), {
      file_routing: {
        json: ["common"],
        md: ["common"],
      },
      broad_globs: [],
      base_language_skills: {},
    });

    // Common baseline
    await writeSkill(skills, "common", "common-audit", {
      triggers: { files: ["package.json"], keywords: ["audit dependencies"] },
    });

    // Marketing skills: mostly keyword-only, some narrow files
    await writeSkill(skills, "marketing", "marketing-audience-research", {
      triggers: {
        files: [],
        keywords: [
          "marketing audience research",
          "developer audience discovery",
        ],
      },
    });
    await writeSkill(skills, "marketing", "marketing-copywriting", {
      triggers: {
        files: [],
        keywords: ["marketing copywriting", "write marketing copy"],
      },
    });
    await writeSkill(skills, "marketing", "marketing-landing", {
      triggers: {
        files: ["website/src/landing/**"],
        keywords: ["landing page audit"],
      },
    });

    await fs.writeFile(path.join(root, "AGENTS.md"), "# fixture\n");

    fixture = { root, cleanup: () => fs.remove(root) };
    index = new SkillIndex(
      path.join(fixture.root, "skills"),
      path.join(fixture.root, "skills", "metadata.json"),
    );
    await index.load();
  });

  afterEach(async () => {
    await fixture.cleanup();
  });

  it("lists marketing in categories when installed", () => {
    expect(index.listCategories().sort()).toEqual(["common", "marketing"]);
  });

  it("routes qualified marketing keywords", () => {
    const matches = index.matchKeywords(["marketing audience research"]);
    expect(matches.map((m) => m.skill.id)).toContain(
      "marketing-audience-research",
    );
    expect(matches[0].skill.category).toBe("marketing");
  });

  it("does not match files to marketing when marketing is keyword-only without file_routing entries", () => {
    const matches = index.matchFiles(["website/src/landing/Hero.tsx"]);
    expect(matches.filter((m) => m.skill.category === "marketing")).toEqual([]);
  });
  it("does not match unrelated source files to marketing", () => {
    expect(index.matchFiles(["src/server.ts"])).toEqual([]);
    expect(index.matchFiles(["package.json"]).map((m) => m.skill.id)).toEqual([
      "common-audit",
    ]);
  });

  it("handles absence/exclusion cleanly when marketing is omitted", async () => {
    await fs.remove(path.join(fixture.root, "skills", "marketing"));
    const omittedIndex = new SkillIndex(
      path.join(fixture.root, "skills"),
      path.join(fixture.root, "skills", "metadata.json"),
    );
    await omittedIndex.load();

    expect(omittedIndex.listCategories()).toEqual(["common"]);
    expect(
      omittedIndex.findSkill("marketing", "marketing-copywriting"),
    ).toBeUndefined();
    expect(omittedIndex.matchKeywords(["marketing copywriting"])).toEqual([]);
  });
});

describe("SkillIndex — C# category routing & isolation", () => {
  let csharpIndex: SkillIndex;

  beforeAll(async () => {
    csharpIndex = new SkillIndex(
      repositorySkillsDir,
      path.join(repositorySkillsDir, "metadata.json"),
    );
    await csharpIndex.load();
  });

  const csharpFileIds = (files: string[]): string[] =>
    csharpIndex
      .matchFiles(files)
      .filter((match) => match.skill.category === "csharp")
      .map((match) => match.skill.id)
      .sort();

  it("registers one C# routing source for source and project files", () => {
    expect(csharpIndex.getRouting().cs).toEqual(["csharp"]);
    expect(csharpIndex.getRouting().csproj).toEqual(["csharp"]);
    expect(csharpIndex.getRouting().sln).toBeUndefined();
  });

  it("routes src/Order.cs only to csharp-language within C#", () => {
    expect(csharpFileIds(["src/Order.cs"])).toEqual(["csharp-language"]);
    const allIds = csharpIndex
      .matchFiles(["src/Order.cs"])
      .map((match) => match.skill.id);
    expect(allIds).toContain("common-best-practices");
  });

  it("routes .csproj files to csharp-tooling", () => {
    expect(csharpFileIds(["src/Orders.csproj"])).toEqual(["csharp-tooling"]);
  });

  it("routes conventional C# test paths to csharp-testing", () => {
    for (const file of [
      "tests/OrderServiceTests.cs",
      "src/Orders.Tests/OrderTests.cs",
      "test/CartTest.cs",
    ]) {
      const ids = csharpFileIds([file]);
      expect(ids, file).toContain("csharp-testing");
      expect(ids, file).not.toContain("csharp-async");
    }
  });

  it("routes qualified C# async and cancellation phrases to csharp-async", () => {
    for (const phrase of [
      "C# async",
      "C# cancellation",
      "ConfigureAwait(false) in C#",
      "ValueTask in C#",
      "C# IAsyncEnumerable",
    ]) {
      const ids = csharpIndex
        .matchKeywords([phrase])
        .map((match) => match.skill.id);
      expect(ids, phrase).toContain("csharp-async");
    }
  });

  it("does not activate C# skills for generic async, cancellation, or test phrases", () => {
    for (const phrase of [
      "async",
      "await",
      "cancellation",
      "test",
      "unit test",
      "test cancellation",
      "generic async design",
    ]) {
      const csharpIds = csharpIndex
        .matchKeywords([phrase])
        .filter((match) => match.skill.category === "csharp")
        .map((match) => match.skill.id);
      expect(csharpIds, phrase).toEqual([]);
    }
  });

  it("does not acquire C# standards for other stacks or unrelated JSON", () => {
    for (const file of [
      "App.sln",
      "global.json",
      "src/Program.fs",
      "src/Project.fsproj",
      "src/Module.vb",
      "src/Project.vbproj",
      "src/Main.java",
      "src/app.ts",
      "package.json",
      "tsconfig.json",
    ]) {
      expect(csharpFileIds([file]), file).toEqual([]);
    }
  });
});

describe("SkillIndex — Unity/C# registry routing", () => {
  let registryIndex: SkillIndex;
  let metadataFreeIndex: SkillIndex;

  const matchedFiles = (index: SkillIndex, files: string[]): string[] =>
    index
      .matchFiles(files)
      .map((match) => `${match.skill.category}/${match.skill.id}`);
  const matchedKeywords = (index: SkillIndex, keywords: string[]): string[] =>
    index
      .matchKeywords(keywords)
      .map((match) => `${match.skill.category}/${match.skill.id}`);

  const toolContext = (index: SkillIndex) => ({
    projectRoot: repositorySkillsDir,
    index,
    tracker: new SessionTracker(),
    setup: { kind: "ready" as const },
    policy: loadPolicyView(repositorySkillsDir),
  });
  const rendered = (result: {
    content: Array<{ type: "text"; text: string }>;
  }): string => result.content.map((part) => part.text).join("\n");

  beforeAll(async () => {
    registryIndex = new SkillIndex(
      repositorySkillsDir,
      path.join(repositorySkillsDir, "metadata.json"),
    );
    await registryIndex.load();
    metadataFreeIndex = new SkillIndex(repositorySkillsDir);
    await metadataFreeIndex.load();
  });

  it("routes a standalone .cs file to C# only", () => {
    const ids = matchedFiles(registryIndex, ["src/Service.cs"]);

    expect(ids).toContain("csharp/csharp-language");
    expect(ids.filter((id) => id.startsWith("unity/"))).toEqual([]);
    expect(ids).not.toContain("unity/unity-core");
  });

  it("routes a Unity Assets .cs file to C# only without inferring Unity", () => {
    const ids = matchedFiles(registryIndex, ["Assets/Player.cs"]);

    expect(ids).toContain("csharp/csharp-language");
    expect(ids.filter((id) => id.startsWith("unity/"))).toEqual([]);
  });

  it("declares cs as a C#-only route and the broad glob on the base skill", () => {
    expect(registryIndex.getRouting().cs).toEqual(["csharp"]);
    expect(
      registryIndex
        .listSkillsInCategory("csharp")
        .filter((skill) => skill.triggers.files.includes("**/*.cs"))
        .map((skill) => skill.id),
    ).toEqual(["csharp-language"]);
  });

  it("never puts a .cs glob on a Unity skill", () => {
    const unityGlobs = registryIndex
      .listSkillsInCategory("unity")
      .flatMap((skill) => skill.triggers.files);

    expect(unityGlobs.filter((glob) => glob.endsWith(".cs"))).toEqual([]);
  });

  it("routes Unity asset and marker extensions only to the unity category", () => {
    const routing = registryIndex.getRouting();
    for (const extension of [
      "unity",
      "prefab",
      "asmdef",
      "asmref",
      "meta",
      "txt",
    ]) {
      expect(routing[extension], extension).toEqual(["unity"]);
    }
  });

  it.each([
    ["Assets/Player.prefab", "unity-serialization-assets"],
    ["Assets/Player.prefab.meta", "unity-serialization-assets"],
    ["Assets/Game.asmdef", "unity-testing-builds"],
    ["ProjectSettings/ProjectVersion.txt", "unity-core"],
  ])("routes %s to %s", (file, skillId) => {
    expect(matchedFiles(registryIndex, [file])).toContain(`unity/${skillId}`);
  });

  it.each([
    ["Unity project", "unity-core"],
    ["Unity lifecycle", "unity-lifecycle"],
    ["Unity serialization", "unity-serialization-assets"],
    ["Unity profiling", "unity-performance"],
    ["Unity Play Mode tests", "unity-testing-builds"],
  ])("routes the qualified intent %s to %s", (keyword, skillId) => {
    expect(matchedKeywords(registryIndex, [keyword])).toContain(
      `unity/${skillId}`,
    );
  });

  it.each(["update", "build", "testing", "profiling", "play mode"])(
    "does not activate Unity for the generic keyword %s",
    (keyword) => {
      expect(
        matchedKeywords(registryIndex, [keyword]).filter((id) =>
          id.startsWith("unity/"),
        ),
      ).toEqual([]);
    },
  );

  it("does not select Unity for arbitrary .meta or .txt paths", () => {
    for (const file of ["record.meta", "notes.txt"]) {
      expect(
        matchedFiles(registryIndex, [file]).filter((id) =>
          id.startsWith("unity/"),
        ),
        file,
      ).toEqual([]);
    }
  });

  it("keeps the same C#/Unity routing without metadata.json", () => {
    expect(matchedFiles(metadataFreeIndex, ["src/Service.cs"])).toContain(
      "csharp/csharp-language",
    );
    expect(matchedFiles(metadataFreeIndex, ["Assets/Player.cs"])).toContain(
      "csharp/csharp-language",
    );
    expect(
      matchedFiles(metadataFreeIndex, ["Assets/Player.cs"]).filter((id) =>
        id.startsWith("unity/"),
      ),
    ).toEqual([]);
    expect(matchedFiles(metadataFreeIndex, ["Assets/Player.prefab"])).toContain(
      "unity/unity-serialization-assets",
    );
    expect(
      matchedFiles(metadataFreeIndex, ["ProjectSettings/ProjectVersion.txt"]),
    ).toContain("unity/unity-core");
    expect(
      matchedFiles(metadataFreeIndex, ["record.meta"]).filter((id) =>
        id.startsWith("unity/"),
      ),
    ).toEqual([]);
    expect(matchedKeywords(metadataFreeIndex, ["Unity lifecycle"])).toContain(
      "unity/unity-lifecycle",
    );
  });

  it("applies package-aware routing when the project root is a symlink", async (context) => {
    if (process.platform === "win32") context.skip();
    const ingress = await loadNativeIngress();
    if (ingress.state !== "available") context.skip();
    const root = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-symlink-root-")),
    );
    const linkRoot = `${root}-link`;
    try {
      await fs.outputJson(path.join(root, "package.json"), {
        private: true,
        devDependencies: { typescript: "5.9.0" },
      });
      await fs.outputFile(path.join(root, "src/config.ts"), "export {};\n");
      await fs.symlink(root, linkRoot);

      const output = rendered(
        await loadSkillsForFiles(
          { files: ["src/config.ts"] },
          {
            ...toolContext(registryIndex),
            projectRoot: linkRoot,
            policy: loadPolicyView(linkRoot),
          },
        ),
      );
      expect(output).toContain("Package context");
      expect(output).toContain("<!-- skill: typescript/typescript-language");
      expect(output).not.toContain("<!-- skill: nestjs/");
    } finally {
      await fs.remove(linkRoot);
      await fs.remove(root);
    }
  });

  it("returns the C# body and no Unity body for a .cs file", async () => {
    const output = rendered(
      await loadSkillsForFiles(
        { files: ["src/Service.cs"] },
        toolContext(registryIndex),
      ),
    );

    expect(output).toContain("<!-- skill: csharp/csharp-language");
    expect(output).toContain("# C# Language Patterns");
    expect(output).not.toContain("<!-- skill: unity/");
  });

  it("returns the Unity serialization body for a prefab path", async () => {
    const output = rendered(
      await loadSkillsForFiles(
        { files: ["Assets/Player.prefab"] },
        toolContext(registryIndex),
      ),
    );

    expect(output).toContain("<!-- skill: unity/unity-serialization-assets");
    expect(output).toContain("# Unity Serialization and Assets");
    expect(output).not.toContain("<!-- skill: csharp/");
  });

  it("loads Unity guidance for explicit Unity intent alongside a C# file", async () => {
    const context = toolContext(registryIndex);
    const fileOutput = rendered(
      await loadSkillsForFiles({ files: ["Assets/Player.cs"] }, context),
    );
    const keywordOutput = rendered(
      await loadSkillsForKeywords({ keywords: ["Unity lifecycle"] }, context),
    );

    expect(fileOutput).toContain("<!-- skill: csharp/csharp-language");
    expect(fileOutput).not.toContain("<!-- skill: unity/");
    expect(keywordOutput).toContain("<!-- skill: unity/unity-lifecycle");
    expect(keywordOutput).toContain("# Unity Lifecycle and Session State");
  });

  it("does not present categories listed in no-match prose as returned bodies", async () => {
    const output = rendered(
      await loadSkillsForFiles(
        { files: ["notes.txt"] },
        toolContext(registryIndex),
      ),
    );

    expect(output).toContain("**Available categories**");
    expect(output).toContain("unity");
    expect(output).not.toContain("<!-- skill:");
  });
});

describe("SkillIndex — backend migration routing", () => {
  let registryIndex: SkillIndex;

  beforeAll(async () => {
    registryIndex = new SkillIndex(
      repositorySkillsDir,
      path.join(repositorySkillsDir, "metadata.json"),
    );
    await registryIndex.load();
  });

  const matchedIds = (files: string[]): string[] =>
    registryIndex.matchFiles(files).map((match) => match.skill.id);

  it("loads database-migrations and database-postgresql for Prisma SQL migrations", () => {
    const ids = matchedIds(["prisma/migrations/20260101_init/migration.sql"]);
    expect(ids).toContain("database-migrations");
    expect(ids).toContain("database-postgresql");
  });

  it("loads database-migrations and database-postgresql for flat SQL migrations", () => {
    const ids = matchedIds(["db/migrations/001_add_index.sql"]);
    expect(ids).toContain("database-migrations");
    expect(ids).toContain("database-postgresql");
  });

  it("loads nestjs-database for TypeORM TypeScript migrations", () => {
    const ids = matchedIds(["src/migrations/1700000000-AddIndex.ts"]);
    expect(ids).toContain("nestjs-database");
  });

  it("does not load database-migrations for src/config.ts", () => {
    const ids = matchedIds(["src/config.ts"]);
    expect(ids).not.toContain("database-migrations");
  });

  it("keeps the complete service-file skill set unchanged from the pre-change patterns", () => {
    const ids = matchedIds(["src/orders/orders.service.ts"]).sort();
    expect(ids).toEqual([
      "angular-dependency-injection",
      "angular-http-client",
      "common-api-design",
      "common-best-practices",
      "common-performance-engineering",
      "common-security-standards",
      "nestjs-caching",
      "nestjs-controllers-services",
      "nestjs-scheduling",
      "nestjs-search",
      "typescript-language",
    ]);
    expect(ids).not.toContain("database-redis");
    expect(ids).not.toContain("database-migrations");
  });
});
