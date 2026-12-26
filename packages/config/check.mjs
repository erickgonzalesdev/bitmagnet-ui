import assert from "node:assert/strict";
import preset, { darkTokens, lightTokens, tokenNames, tailwindPreset } from "./tailwind-preset.js";
import { baseVitestConfig, createVitestConfig } from "./vitest.config.js";

assert.equal(preset, tailwindPreset);
assert.ok(baseVitestConfig.test.globals);
assert.ok(createVitestConfig({ test: { environment: "jsdom" } }));
assert.ok(Array.isArray(tokenNames) && tokenNames.length > 10);
for (const name of tokenNames) {
  assert.ok(name in lightTokens, `missing light token ${name}`);
  assert.ok(name in darkTokens, `missing dark token ${name}`);
  assert.ok(name in tailwindPreset.theme.extend.colors, `missing preset token ${name}`);
}
console.log(`config check passed: ${tokenNames.length} semantic tokens`);
