import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const requiredLight = [
  "--radius",
  "--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground",
  "--primary", "--primary-foreground", "--secondary", "--secondary-foreground",
  "--muted", "--muted-foreground", "--accent", "--accent-foreground",
  "--destructive", "--border", "--input", "--ring",
  "--selection-bg", "--hover-bg", "--focus-ring", "--focus-ring-width", "--focus-ring-offset",
  "--disabled-fg", "--state-busy", "--state-error",
  "--space-1", "--space-2", "--space-3", "--space-4",
  "--text-xs", "--text-sm", "--text-md", "--line-height",
  "--control-height", "--row-height", "--bar-height",
  "--duration-fast", "--ease",
];

const requiredDark = [
  "--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground",
  "--primary", "--primary-foreground", "--secondary", "--secondary-foreground",
  "--muted", "--muted-foreground", "--accent", "--accent-foreground",
  "--destructive", "--border", "--input", "--ring",
  "--selection-bg", "--hover-bg", "--focus-ring", "--disabled-fg", "--state-busy", "--state-error",
];

const requiredPrimitives = [
  ".ui-bar", ".ui-status", ".ui-control", ".ui-row", ".ui-toolbar", ".ui-field",
  ".ui-message", ".ui-empty", ".ui-busy", ".ui-focus", ".ui-selection",
];

function block(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`));
  return match ? match[1] : "";
}

function tokens(text) {
  return new Set([...text.matchAll(/--[a-z0-9-]+(?=\s*:)/g)].map((match) => match[0]));
}

function read(rootDir, relative, failures) {
  try {
    return readFileSync(path.join(rootDir, relative), "utf8");
  } catch {
    failures.push(`missing ${relative}`);
    return "";
  }
}

export async function checkWorkspace(rootDir = root) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(message);
  };

  const tokensCss = read(rootDir, "packages/ui/src/tokens.css", failures);
  const primitivesCss = read(rootDir, "packages/ui/src/primitives.css", failures);
  const light = tokens(block(tokensCss, ":root"));
  const dark = tokens(block(tokensCss, ".dark"));
  for (const token of requiredLight) expect(light.has(token), `packages/ui/src/tokens.css :root missing ${token}`);
  for (const token of requiredDark) expect(dark.has(token), `packages/ui/src/tokens.css .dark missing ${token}`);

  for (const name of requiredPrimitives) {
    expect(primitivesCss.includes(name), `packages/ui/src/primitives.css missing ${name}`);
  }
  const reduced = primitivesCss.match(/@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{([\s\S]*?)\n\}/);
  expect(Boolean(reduced), "packages/ui/src/primitives.css missing prefers-reduced-motion: reduce rule");
  if (reduced) {
    expect(/transition(?:-duration)?\s*:\s*(?:0(?:\.\d+)?m?s|none)/.test(reduced[1]), "reduced-motion rule must disable transitions");
    expect(/animation(?:-duration)?\s*:\s*(?:0(?:\.\d+)?m?s|none)/.test(reduced[1]), "reduced-motion rule must disable animations");
  }

  const css = read(rootDir, "panel/app/globals.css", failures);
  expect(css.includes('@import "@bitmagnet/ui/tokens.css";'), "panel/app/globals.css must import @bitmagnet/ui/tokens.css");
  expect(css.includes('@import "@bitmagnet/ui/primitives.css";'), "panel/app/globals.css must import @bitmagnet/ui/primitives.css");
  expect(css.includes('@import "@bitmagnet/ui/shell.css";'), "panel/app/globals.css must import @bitmagnet/ui/shell.css");
  expect(!/^\s*:root\s*\{/m.test(css), "panel/app/globals.css must not duplicate :root token definitions");
  expect(!/^\s*\.dark\s*\{/m.test(css), "panel/app/globals.css must not duplicate .dark token definitions");

  for (const file of [
    "packages/ui/src/index.tsx",
    "packages/ui/src/shell.css",
    "packages/shell/src/index.tsx",
    "packages/shell/src/path.ts",
    "packages/shell/src/commands.ts",
    "packages/shell/src/keys.ts",
    "packages/api/src/index.ts",
    "packages/api/src/client.ts",
  ]) {
    expect(existsSync(path.join(rootDir, file)), `missing ${file}`);
  }

  try {
    const presetUrl = pathToFileURL(path.join(rootDir, "packages/config/tailwind-preset.js")).href;
    const preset = await import(`${presetUrl}?check=${Date.now()}`);
    for (const name of preset.tokenNames ?? []) {
      expect(name in preset.lightTokens, `packages/config/tailwind-preset.js lightTokens missing ${name}`);
      expect(name in preset.darkTokens, `packages/config/tailwind-preset.js darkTokens missing ${name}`);
      expect(name in preset.tailwindPreset.theme.extend.colors, `packages/config/tailwind-preset.js colors missing ${name}`);
    }
  } catch (error) {
    failures.push(`packages/config/tailwind-preset.js could not be loaded: ${error instanceof Error ? error.message : String(error)}`);
  }

  return failures;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const failures = await checkWorkspace();
  if (failures.length) {
    process.stderr.write(`workspace check failed:\n- ${failures.join("\n- ")}\n`);
    process.exit(1);
  }
  process.stdout.write("workspace check passed\n");
}
