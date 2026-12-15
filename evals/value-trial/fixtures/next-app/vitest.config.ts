import { configDefaults, defineConfig } from "vitest/config";

// `ags sync` installs skill helper tests into agent folders; a root-level
// Vitest run must not pick them up.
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
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    globals: true,
    exclude: [...configDefaults.exclude, ...agentFolderExcludes],
  },
});
