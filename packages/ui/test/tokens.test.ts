import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { darkTokens, lightTokens, tokenNames } from "../src/tokens";

const css = readFileSync(resolve(process.cwd(), "src/tokens.css"), "utf8");

describe("design tokens", () => {
  it("exposes matching semantic token names in light and dark presets", () => {
    expect(Object.keys(lightTokens).sort()).toEqual(Object.keys(darkTokens).sort());
    for (const name of tokenNames) {
      expect(name in lightTokens).toBe(true);
      expect(name in darkTokens).toBe(true);
    }
  });

  it("keeps the CSS token foundation aligned with semantic names", () => {
    for (const variable of ["--background", "--foreground", "--border", "--selection-bg", "--hover-bg", "--focus-ring", "--state-busy", "--state-error"]) {
      expect(css).toContain(`${variable}:`);
    }
    expect(css).toContain(".dark");
  });
});
