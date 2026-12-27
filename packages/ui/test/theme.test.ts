import { describe, expect, it } from "vitest";
import {
  applyAppearance,
  COLOR_OPTIONS,
  DEFAULT_APPEARANCE,
  normalizeAppearance,
  resolveTokens,
  themeDefinition,
  THEME_NAMES,
} from "../src/theme";

describe("appearance themes", () => {
  it("defines every named theme with a complete token set", () => {
    for (const name of THEME_NAMES) {
      const theme = themeDefinition(name);
      expect(theme.id).toBe(name);
      for (const token of COLOR_OPTIONS) {
        expect(theme.tokens[token]).toBeTruthy();
      }
    }
    expect(themeDefinition("missing").id).toBe("default");
    expect(themeDefinition("nord").dark).toBe(true);
  });

  it("normalizes unknown values and applies overrides to the root element", () => {
    const normalized = normalizeAppearance({
      theme: "nord",
      colors: { background: "#123456", bogus: "#ffffff" },
      fonts: { default: "Inter", monospace: "Fira Code", size: "15px", bogus: "serif" },
    });
    expect(normalized).toEqual({
      theme: "nord",
      colors: { background: "#123456" },
      fonts: { default: "Inter", monospace: "Fira Code", size: "15px" },
    });
    expect(resolveTokens(normalized).background).toBe("#123456");

    applyAppearance(normalized);
    expect(document.documentElement.dataset.theme).toBe("nord");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.getPropertyValue("--background")).toBe("#123456");
    expect(document.documentElement.style.getPropertyValue("--font-sans")).toBe("Inter");
    expect(document.documentElement.style.fontSize).toBe("15px");

    applyAppearance(DEFAULT_APPEARANCE);
    expect(document.documentElement.dataset.theme).toBe("default");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.getPropertyValue("--font-sans")).toBe("");
    expect(document.documentElement.style.fontSize).toBe("");
  });
});
