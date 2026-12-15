import { configDefaults, defineConfig } from "vitest/config";

// `ags sync` installs skill helper files into agent folders (for example
// `.codex/skills/common/common-stitch-design/scripts/audit_html.test.js`).
// Those are not this project's tests, so every Vitest root excludes them.
export const agentFolderExcludes = [
  ".codex/**",
  ".claude/**",
  ".agents/**",
  ".cursor/**",
  ".github/**",
  ".ags/**",
  ".ags-mcp/**",
];

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, ...agentFolderExcludes],
  },
});
