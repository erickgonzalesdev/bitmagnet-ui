export type Mode = "normal" | "insert" | "command" | "hint";

export type KeyBinding = {
  key: string;
  command: string;
  prefix: boolean;
};

export type AppKeysHandler = (event: KeyboardEvent, mode: Mode) => boolean;
export type AppCommandHandler = (line: string) => string | void | Promise<string | void>;

export const defaultBindings: KeyBinding[] = [];

export function findBinding(key: string, bindings: KeyBinding[] = defaultBindings): KeyBinding | undefined {
  return bindings.find((binding) => binding.key === key);
}

let appKeys: AppKeysHandler | null = null;
let appCommand: AppCommandHandler | null = null;

export function setAppKeys(next: AppKeysHandler | null) {
  appKeys = next;
}

export function currentAppKeys(): AppKeysHandler | null {
  return appKeys;
}

export function setAppCommand(next: AppCommandHandler | null) {
  appCommand = next;
}

export function currentAppCommand(): AppCommandHandler | null {
  return appCommand;
}

export function typingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export function navItems(): HTMLElement[] {
  const root = document.getElementById("content") ?? document;
  return [...root.querySelectorAll<HTMLElement>("[data-nav]")].filter((el) => {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

export function moveNav(delta: number) {
  const items = navItems();
  if (!items.length) return;
  const active =
    document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLElement>("[data-nav]")
      : null;
  const index = active ? items.indexOf(active) : -1;
  const next = items[Math.max(0, Math.min(items.length - 1, (index < 0 ? 0 : index) + delta))];
  next?.focus();
  if (next && typeof next.scrollIntoView === "function") next.scrollIntoView({ block: "nearest" });
}

export function jumpNav(where: "first" | "last") {
  const items = navItems();
  const next = where === "first" ? items[0] : items[items.length - 1];
  next?.focus();
  if (next && typeof next.scrollIntoView === "function") next.scrollIntoView({ block: "nearest" });
}

export function followNav() {
  const active = document.activeElement;
  if (active instanceof HTMLElement) {
    const row = active.closest<HTMLElement>("[data-nav]");
    if (row) {
      row.click();
      const link = row.matches("a,button") ? row : row.querySelector<HTMLElement>("a,button");
      if (link && link !== row) link.click();
    }
  }
}

export function hintTargets(): { el: HTMLElement; label: string }[] {
  const nodes = [...document.querySelectorAll<HTMLElement>("a, button, [data-nav], input, textarea")].filter(
    (el) => {
      const rect = el.getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        !el.closest("[hidden]") &&
        !el.closest(".cmdline")
      );
    },
  );
  const alphabet = "asdfghjkl";
  return nodes.slice(0, alphabet.length ** 2).map((el, index) => {
    const wide = nodes.length > alphabet.length;
    const a = wide ? alphabet[Math.floor(index / alphabet.length)] : "";
    const b = alphabet[index % alphabet.length];
    return { el, label: `${a}${b}` };
  });
}
