import { defineConfig } from "vitest/config";

/**
 * Unit tests for the pure logic the console depends on: window bucketing, the
 * sampled-vs-exact stats split, CSV escaping and the URL search parsers. No DOM
 * is needed, so the suite stays fast and has no browser dependency.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
