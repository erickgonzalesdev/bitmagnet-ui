import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Shell } from "../src";
import type { Command } from "../src/commands";

const commands: Command[] = [
  { name: "install", desc: "Install an app" },
  { name: "launch", desc: "Open a service", values: [{ name: "trainer", desc: "trainer" }] },
];

function renderShell(overrides: Partial<Parameters<typeof Shell>[0]> = {}) {
  const onNavigate = vi.fn();
  const onRun = vi.fn(() => "done");
  const view = render(
    <Shell
      brand="bitmagnet"
      path="/"
      tags={[]}
      bindings={[]}
      commands={commands}
      onNavigate={onNavigate}
      onRun={onRun}
      {...overrides}
    >
      <button type="button" onClick={() => onNavigate("/target")}>
        Target
      </button>
      <input aria-label="site field" />
    </Shell>,
  );
  return { ...view, onNavigate, onRun };
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("Shell keyboard modes", () => {
  it("opens the command mode and executes a completed command", async () => {
    const { onRun } = renderShell();
    fireEvent.keyDown(window, { key: ":" });
    const input = screen.getByLabelText("Command") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "ins" } });
    expect(screen.getByRole("option", { name: /install/ })).toBeTruthy();
    fireEvent.keyDown(input, { key: "Tab" });
    expect(input.value).toBe("install");
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(onRun).toHaveBeenCalledWith("install"));
  });

  it("opens a prefixed binding in command mode", () => {
    renderShell({ bindings: [{ key: "l", command: "launch", prefix: true }] });
    fireEvent.keyDown(window, { key: "l" });
    fireEvent.keyDown(window, { key: "o" });
    expect((screen.getByLabelText("Command") as HTMLInputElement).value).toBe("launch ");
    fireEvent.keyDown(screen.getByLabelText("Command"), { key: "Escape" });
    expect(screen.queryByLabelText("Command")).toBeNull();
  });

  it("does not trigger normal-mode keys while typing in an input", () => {
    renderShell();
    const field = screen.getByLabelText("site field");
    field.focus();
    fireEvent.keyDown(field, { key: ":" });
    fireEvent.keyDown(field, { key: "j" });
    expect(screen.queryByLabelText("Command")).toBeNull();
  });

  it("enters hint mode and activates a hint target", () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ width: 100, height: 20, left: 10, top: 10, right: 110, bottom: 30, x: 10, y: 10, toJSON: () => ({}) }),
    );
    const { onNavigate } = renderShell();
    fireEvent.keyDown(window, { key: "f" });
    expect(document.querySelector(".hint-layer")).toBeTruthy();
    const target = screen.getByRole("button", { name: "Target" });
    const nodes = [...document.querySelectorAll<HTMLElement>("a, button, [data-nav], input, textarea")].filter(
      (el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && !el.closest("[hidden]") && !el.closest(".cmdline");
      },
    );
    const index = nodes.indexOf(target);
    const alphabet = "asdfghjkl";
    const wide = nodes.length > alphabet.length;
    const label =
      (wide ? alphabet[Math.floor(index / alphabet.length)] : "") + alphabet[index % alphabet.length];
    for (const key of label) fireEvent.keyDown(window, { key });
    expect(onNavigate).toHaveBeenCalledWith("/target");
  });

  it("moves through controls including sidebar buttons and activates them", () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ width: 100, height: 20, left: 10, top: 10, right: 110, bottom: 30, x: 10, y: 10, toJSON: () => ({}) }),
    );
    const onFacet = vi.fn();
    const onResult = vi.fn();
    render(
      <Shell brand="bitmagnet" path="/" tags={[]} bindings={[]} commands={commands} onNavigate={() => {}} onRun={() => {}}>
        <aside>
          <button type="button" onClick={onFacet}>
            Filter
          </button>
        </aside>
        <section>
          <a href="/t/abc" onClick={(event) => { event.preventDefault(); onResult(); }}>
            Result
          </a>
        </section>
      </Shell>,
    );
    fireEvent.keyDown(window, { key: "j" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Filter" }));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onFacet).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "j" });
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Result" }));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onResult).toHaveBeenCalledTimes(1);
  });

  it("switches focus areas with Tab and leaves a field with Escape", () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ width: 100, height: 20, left: 10, top: 10, right: 110, bottom: 30, x: 10, y: 10, toJSON: () => ({}) }),
    );
    render(
      <Shell brand="bitmagnet" path="/" tags={[]} bindings={[]} commands={commands} onNavigate={() => {}} onRun={() => {}}>
        <aside data-shell-region="side">
          <button type="button">Filter</button>
          <button type="button">Sort</button>
        </aside>
        <section data-shell-region="main">
          <a href="/t/abc">Result</a>
          <input aria-label="site query" />
        </section>
      </Shell>,
    );
    const field = screen.getByLabelText("site query");
    field.focus();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(document.activeElement).not.toBe(field);
    expect(document.body.dataset.vimMode).toBe("normal");

    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Filter" }));
    fireEvent.keyDown(window, { key: "j" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Sort" }));

    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "bitmagnet" }));
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Filter" }));
  });

  it("pages results and uses the back callback", () => {
    const onNext = vi.fn();
    const onPrev = vi.fn();
    const onBack = vi.fn(() => true);
    const { onNavigate } = renderShell({ onBack });
    const next = document.createElement("button");
    next.dataset.pageNext = "";
    next.addEventListener("click", onNext);
    const prev = document.createElement("button");
    prev.dataset.pagePrev = "";
    prev.addEventListener("click", onPrev);
    document.body.append(prev, next);
    fireEvent.keyDown(window, { key: "]" });
    expect(onNext).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "[" });
    expect(onPrev).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "h" });
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("navigates tags and parent paths", () => {
    const { onNavigate } = renderShell({
      path: "/apps/lessorg",
      tags: [{ key: "1", name: "outline", href: "/apps/lessorg" }],
    });
    fireEvent.keyDown(window, { key: "1" });
    expect(onNavigate).toHaveBeenCalledWith("/apps/lessorg");
    fireEvent.keyDown(window, { key: "h" });
    expect(onNavigate).toHaveBeenCalledWith("/apps");
  });
});
