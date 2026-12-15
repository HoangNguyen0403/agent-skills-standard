import { configDefaults, defineConfig } from "vitest/config";

const agentFolderExcludes = [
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
