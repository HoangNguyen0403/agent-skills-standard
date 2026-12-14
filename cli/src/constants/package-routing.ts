/**
 * Framework categories gated by MCP package-aware routing.
 *
 * This is deliberately separate from `SUPPORTED_FRAMEWORKS`: the CLI table
 * drives repository-level detection (files such as `angular.json`, `pyproject.toml`
 * or `go.mod`), which cannot be reused per package. Only dependency-evidenced
 * web frameworks are gated here, and only their package manifests count.
 */
export interface PackageGatedFramework {
  category: string;
  dependencies: string[];
}

export const PACKAGE_GATED_FRAMEWORKS: PackageGatedFramework[] = [
  {
    category: "nestjs",
    dependencies: ["@nestjs/core", "@nestjs/common"],
  },
  { category: "nextjs", dependencies: ["next"] },
  { category: "react", dependencies: ["react", "react-dom"] },
  { category: "react-native", dependencies: ["react-native"] },
  // `@angular/ssr` is Angular evidence too: #384 already treated an SSR-only
  // package as Angular rather than removing angular-ssr guidance.
  { category: "angular", dependencies: ["@angular/core", "@angular/ssr"] },
];
