import { describe, expect, it } from "vitest";
import {
  decidePackageRouting,
  parseRoutingSettings,
  projectRelative,
  type FrameworkDetection,
  type PackageLookup,
} from "../src/services/PackageRouting";

const GATED: FrameworkDetection = {
  nestjs: { dependencies: ["@nestjs/core", "@nestjs/common"] },
  nextjs: { dependencies: ["next"] },
  react: { dependencies: ["react", "react-dom"] },
  "react-native": { dependencies: ["react-native"] },
  angular: { dependencies: ["@angular/core", "@angular/ssr"] },
};

const LEGACY = [
  "nestjs",
  "nextjs",
  "react",
  "react-native",
  "angular",
  "python",
  "ios",
  "typescript",
  "common",
];

function lookup(
  relativePath: string,
  dependencies: string[] = [],
  hasDependencySections = true,
): PackageLookup {
  return {
    evidence: {
      relativePath,
      dependencies: new Set(dependencies),
      hasDependencySections,
      manifestKind: "package.json",
    },
    reason: null,
  };
}

function decide(
  file: string,
  evidence: PackageLookup,
  options: {
    legacy?: string[];
    angularPathEvidence?: boolean;
    packages?: { path: string; frameworks: string[] }[];
    gated?: FrameworkDetection;
  } = {},
) {
  return decidePackageRouting({
    file,
    lookup: evidence,
    settings: {
      packageAware: true,
      packages: options.packages ?? [],
      warnings: [],
    },
    gated: options.gated ?? GATED,
    legacyCategories: options.legacy ?? LEGACY,
    angularPathEvidence: options.angularPathEvidence ?? false,
  });
}

describe("routing settings", () => {
  it("defaults to package-aware without a routing block", () => {
    expect(
      parseRoutingSettings("registry: https://example.com/repo\n"),
    ).toEqual({ packageAware: true, packages: [], warnings: [] });
  });

  it("honours the opt-out and rejects Windows-style paths by entry index", () => {
    const settings = parseRoutingSettings(
      [
        "routing:",
        "  package_aware: false",
        "  packages:",
        "    - path: C:/repo/packages/api",
        "      frameworks: [nestjs]",
        "    - path: packages/api",
        "      frameworks: [react]",
      ].join("\n"),
    );
    expect(settings).toEqual({
      packageAware: false,
      packages: [{ path: "packages/api", frameworks: ["react"] }],
      warnings: ["routing.packages entry 0 is not project-relative; ignored"],
    });
  });

  it("falls back to defaults on malformed YAML", () => {
    expect(parseRoutingSettings("routing: [unterminated\n")).toEqual({
      packageAware: true,
      packages: [],
      warnings: [],
    });
  });
});

describe("narrow Angular exclusion", () => {
  it("drops only angular-ssr for a manifest with no sections and a Node import", () => {
    const decision = decide(
      "packages/plain/src/server.ts",
      lookup("packages/plain", [], false),
      {
        legacy: ["angular", "typescript"],
        nodeSideEffectImport: true,
      },
    );
    expect(decision.excludedCategories.size).toBe(0);
    expect([...decision.excludedSkillIds]).toEqual(["angular/angular-ssr"]);
    expect(decision.uncertain).toBe(false);
  });

  it("counts @angular/ssr as Angular evidence", () => {
    const decision = decide(
      "packages/ssr/src/server.ts",
      lookup("packages/ssr", ["@angular/ssr"]),
      {
        legacy: ["angular", "typescript"],
        nodeSideEffectImport: true,
      },
    );
    expect(decision.excludedCategories.has("angular")).toBe(false);
    expect(decision.excludedSkillIds.size).toBe(0);
  });

  it("marks missing evidence as uncertain and a successful gate as certain", () => {
    const missing = decidePackageRouting({
      file: "lonely.ts",
      lookup: { evidence: null, reason: "no supported package manifest found" },
      settings: { packageAware: true, packages: [], warnings: [] },
      gated: GATED,
      legacyCategories: ["typescript", "nestjs"],
      nodeSideEffectImport: false,
    });
    expect(missing.uncertain).toBe(true);

    const certain = decide(
      "packages/nest/src/config.ts",
      lookup("packages/nest", ["@nestjs/core"]),
      { legacy: ["typescript", "nestjs"] },
    );
    expect(certain.uncertain).toBe(false);
    expect(certain.excludedCategories.size).toBe(0);
  });
});

describe("explicit settings", () => {
  it("beat evidence and use the longest path", () => {
    const decision = decide(
      "packages/plain/src/config.ts",
      lookup("packages/plain", ["typescript"]),
      {
        packages: [
          { path: "", frameworks: ["react"] },
          { path: "packages/plain", frameworks: ["nestjs"] },
        ],
      },
    );
    expect(decision.configured).toBe(true);
    expect(decision.frameworks).toEqual(["nestjs"]);
    expect(decision.excludedCategories.has("react")).toBe(true);
    expect(decision.excludedCategories.has("angular")).toBe(true);
  });

  it("keep everything and explain unknown and non-gated frameworks", () => {
    const unknown = decide(
      "packages/plain/src/config.ts",
      lookup("packages/plain"),
      {
        packages: [{ path: "packages/plain", frameworks: ["svelte"] }],
      },
    );
    expect(unknown.note).toContain("unknown framework(s) svelte");
    expect(unknown.excludedCategories.size).toBe(0);

    const nonGated = decide(
      "packages/plain/src/config.ts",
      lookup("packages/plain"),
      {
        packages: [{ path: "packages/plain", frameworks: ["python"] }],
        gated: { ...GATED, python: { dependencies: [] } },
      },
    );
    expect(nonGated.note).toContain("not gated: python");
    expect(nonGated.note).not.toContain("unknown framework");
  });

  it("never remove the last route", () => {
    const decision = decide(
      "packages/nest/src/main.ts",
      lookup("packages/nest", ["typescript"]),
      {
        legacy: ["nestjs"],
      },
    );
    expect(decision.excludedCategories.size).toBe(0);
    expect(decision.note).toContain("last route");
  });
});

describe("evidence gating", () => {
  it("excludes gated categories with no matching dependency", () => {
    const decision = decide(
      "packages/plain/src/config.ts",
      lookup("packages/plain", ["typescript"]),
      { legacy: ["nestjs", "typescript"] },
    );
    expect(decision.excludedCategories.has("nestjs")).toBe(true);
    expect(decision.excludedCategories.has("typescript")).toBe(false);
  });

  it("reads dependencies, devDependencies and peerDependencies", () => {
    for (const evidence of [["@nestjs/core"], ["@nestjs/common"]]) {
      const decision = decide(
        "packages/api/src/app.ts",
        lookup("packages/api", evidence),
        {
          legacy: ["nestjs", "typescript"],
        },
      );
      expect(decision.excludedCategories.has("nestjs")).toBe(false);
    }
    const peer = decide(
      "libs/ui/src/app.component.ts",
      lookup("libs/ui", ["@angular/core"]),
      {
        legacy: ["angular", "typescript"],
      },
    );
    expect(peer.excludedCategories.has("angular")).toBe(false);
  });

  it("keeps Angular when the package path has Angular evidence", () => {
    const angularWorkspace = decide(
      "src/app.server.ts",
      lookup("", ["typescript"]),
      {
        legacy: ["angular", "nestjs", "typescript"],
        angularPathEvidence: true,
      },
    );
    expect(angularWorkspace.excludedCategories.has("angular")).toBe(false);
    expect(angularWorkspace.excludedCategories.has("nestjs")).toBe(true);
    expect(angularWorkspace.note).toContain("angular kept");

    const noEvidence = decide("src/app.server.ts", lookup("", ["typescript"]), {
      legacy: ["angular", "typescript"],
      angularPathEvidence: false,
    });
    expect(noEvidence.excludedCategories.has("angular")).toBe(true);
  });

  it("never gates python, ios or language categories", () => {
    for (const legacy of [["python"], ["ios"], ["typescript"], ["common"]]) {
      const decision = decide("api/app.py", lookup("", ["@nestjs/core"]), {
        legacy,
      });
      expect(decision.excludedCategories.size, legacy.join()).toBe(0);
    }
  });

  it("keeps everything for a manifest with no dependency sections", () => {
    const decision = decide(
      "packages/empty/src/config.ts",
      lookup("packages/empty", [], false),
      { legacy: ["nestjs", "typescript"] },
    );
    expect(decision.excludedCategories.size).toBe(0);
    expect(decision.note).toContain("no dependency sections");
  });

  it("keeps everything for a non-package.json manifest or unreadable package", () => {
    const other = decide(
      "apps/app/src/main.ts",
      {
        evidence: {
          relativePath: "apps/app",
          dependencies: new Set(),
          hasDependencySections: false,
          manifestKind: "other",
        },
        reason: null,
      },
      { legacy: ["nestjs", "typescript"] },
    );
    expect(other.excludedCategories.size).toBe(0);

    const missing = decide(
      "src/main.ts",
      { evidence: null, reason: "no supported package manifest found" },
      { legacy: ["nestjs", "typescript"] },
    );
    expect(missing.excludedCategories.size).toBe(0);
    expect(missing.note).toContain("kept all legacy categories");
  });
});

describe("project-relative input normalization", () => {
  const ROOT = "/work/app";

  it("maps host-absolute input with path.relative, even with repeated folder names", () => {
    expect(
      projectRelative(
        ROOT,
        ROOT,
        `${ROOT}/nested/app/packages/plain/src/config.ts`,
      ),
    ).toEqual({
      rel: "nested/app/packages/plain/src/config.ts",
      outside: false,
    });
  });

  it("maps a foreign Windows path with exactly one root folder match", () => {
    expect(
      projectRelative(
        ROOT,
        ROOT,
        "C:\\work\\app\\packages\\plain\\src\\config.ts",
      ),
    ).toEqual({ rel: "packages/plain/src/config.ts", outside: false });
  });

  it("treats ambiguous or rootless foreign drive matches as outside", () => {
    expect(
      projectRelative(
        ROOT,
        ROOT,
        "C:\\work\\app\\copy\\app\\packages\\plain\\src\\config.ts",
      ).outside,
    ).toBe(true);
    expect(
      projectRelative(ROOT, ROOT, "C:\\other\\packages\\src\\a.ts").outside,
    ).toBe(true);
  });

  it("treats a different-drive Windows path as outside and keeps same-drive input", () => {
    expect(
      projectRelative(
        "C:\\work\\app",
        "C:\\work\\app",
        "D:\\work\\app\\src\\config.ts",
        "win32",
      ).outside,
    ).toBe(true);
    expect(
      projectRelative(
        "C:\\work\\app",
        "C:\\work\\app",
        "C:\\work\\app\\src\\config.ts",
        "win32",
      ),
    ).toEqual({ rel: "src/config.ts", outside: false });
  });
});
