import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkWorkspace } from "./check-workspace.mjs";

test("workspace check fails when a required token is removed from a fixture", async () => {
  const fixture = mkdtempSync(path.join(tmpdir(), "bitmagnet-workspace-check-"));
  try {
    mkdirSync(path.join(fixture, "packages/ui/src"), { recursive: true });
    writeFileSync(
      path.join(fixture, "packages/ui/src/tokens.css"),
      ":root { --foreground: #000; }\n.dark { --foreground: #fff; }\n",
    );
    const failures = await checkWorkspace(fixture);
    assert.ok(
      failures.some((failure) => failure.includes("packages/ui/src/tokens.css :root missing --background")),
      failures.join("\n"),
    );
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test("workspace check passes on the migrated packages", async () => {
  assert.deepEqual(await checkWorkspace(), []);
});
