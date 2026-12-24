import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.spec.ts"],
    environment: "node",
    // Many tests write real files, and the report store flushes each one to
    // disk. Slowest measured pass: 16.3 s on a busy Mac, 12.1 s on Windows,
    // where a helper is asked about every owner.
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      exclude: ["dist/**", "test/**", "**/*.config.ts"],
    },
  },
});
