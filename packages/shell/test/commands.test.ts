import { describe, expect, it } from "vitest";
import {
  commandHead,
  commandToRun,
  completionLine,
  matchCommand,
  prefixCommand,
  type Command,
} from "../src/commands";
import { isPathWithin, normalizePath, parentPath } from "../src/path";

const commands: Command[] = [
  { name: "install", desc: "Install app", values: [{ name: "lessorg", desc: "lessorg" }] },
  { name: "launch", desc: "Open service", aliases: ["open"], values: [{ name: "trainer", desc: "trainer" }] },
  { name: "logs", desc: "Show logs" },
];

describe("command matching", () => {
  it("matches command names and aliases", () => {
    expect(matchCommand(commands, "ins").map((item) => item.name)).toEqual(["install"]);
    expect(matchCommand(commands, "la", 10).map((item) => item.name)).toEqual(["launch"]);
    expect(matchCommand(commands, ":open").map((item) => item.name)).toEqual(["launch"]);
    expect(commandHead(":LAUNCH trainer")).toBe("launch");
  });

  it("prefers an exact command match over a longer prefix", () => {
    const extended = [...commands, { name: "logsplus", desc: "longer prefix" }];
    expect(matchCommand(extended, "logs").map((item) => item.name)).toEqual(["logs", "logsplus"]);
    expect(commandToRun(extended, "logs tail", matchCommand(extended, "logs tail"), 0)).toBe(
      "logs tail",
    );
  });

  it("resolves prefix values and completion lines", () => {
    expect(prefixCommand(commands, "launch tr")?.name).toBe("launch");
    expect(matchCommand(commands, "launch tr").map((item) => item.name)).toEqual(["trainer"]);
    expect(completionLine(commands, "launch tr", matchCommand(commands, "launch tr")[0])).toBe(
      "launch trainer",
    );
    expect(commandToRun(commands, "launch tr", matchCommand(commands, "launch tr"), 0)).toBe(
      "launch trainer",
    );
    expect(commandToRun(commands, "ins", matchCommand(commands, "ins"), 0)).toBe("install");
    expect(commandToRun(commands, ":unknown arg", matchCommand(commands, "unknown arg"), 0)).toBe(
      "unknown arg",
    );
  });
});

describe("path helpers", () => {
  it("normalizes and walks paths", () => {
    expect(normalizePath("lessorg/")).toBe("/lessorg");
    expect(parentPath("/apps/lessorg")).toBe("/apps");
    expect(parentPath("/")).toBe("/");
    expect(isPathWithin("/apps/lessorg", "/apps")).toBe(true);
    expect(isPathWithin("/apps2", "/apps")).toBe(false);
  });


});
