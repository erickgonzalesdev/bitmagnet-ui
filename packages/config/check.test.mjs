import test from "node:test";
import assert from "node:assert/strict";
import { darkTokens, lightTokens, tokenNames } from "./tailwind-preset.js";

test("light and dark presets expose the same semantic token names", () => {
  assert.deepEqual(Object.keys(lightTokens).sort(), Object.keys(darkTokens).sort());
  assert.ok(tokenNames.every((name) => name in lightTokens && name in darkTokens));
});
