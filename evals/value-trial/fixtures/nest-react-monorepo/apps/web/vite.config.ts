import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    // `ags sync` installs skill helper tests into agent folders; they are not
    // this project's tests.
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/coverage/**",
      ".codex/**",
      ".claude/**",
      ".agents/**",
      ".cursor/**",
      ".github/**",
      ".ags/**",
      ".ags-mcp/**",
    ],
  },
});
