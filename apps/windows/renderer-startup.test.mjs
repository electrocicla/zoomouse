import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

test("the shipped React renderer loads with the installed React runtime", async () => {
  // A mismatched renderer throws React error 527 before createRoot can draw.
  // TypeScript and Vite can both succeed while this import fails at runtime.
  const renderer = await import("react-dom/client");
  assert.equal(typeof renderer.createRoot, "function");
  assert.equal(require("react/package.json").version, require("react-dom/package.json").version);
});
