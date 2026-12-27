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

let lastNav: HTMLElement | null = null;

function focusNav(next: HTMLElement | undefined) {
  if (!next) return;
  lastNav = next;
  next.focus();
  if (typeof next.scrollIntoView === "function") next.scrollIntoView({ block: "nearest" });
}

function visibleControl(el: HTMLElement): boolean {
  if (el.closest("[hidden]") || el.closest(".cmdline")) return false;
  if (el.matches(":disabled") || el.getAttribute("aria-disabled") === "true") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export const REGION_ORDER = ["main", "side", "top"] as const;

const CONTROL_SELECTOR = "a, button, select, [data-nav]";

export function regionOf(el: HTMLElement): string | null {
  const region = el.closest<HTMLElement>("[data-shell-region]");
  return region?.dataset.shellRegion ?? null;
}

export function navItems(region?: string | null): HTMLElement[] {
  const root = region === "top" ? document : (document.getElementById("content") ?? document);
  return [...root.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)].filter(
    (el) => visibleControl(el) && (!region || regionOf(el) === region),
  );
}

export function availableRegions(order: readonly string[] = REGION_ORDER): string[] {
  return order.filter((region) => navItems(region).length > 0);
}

export function nextRegion(current: string, delta: number, order: readonly string[] = REGION_ORDER): string | null {
  const regions = availableRegions(order);
  if (!regions.length) return null;
  const index = regions.indexOf(current);
  const nextIndex = index < 0 ? 0 : (index + delta + regions.length) % regions.length;
  return regions[nextIndex] ?? null;
}

export function focusNavItem(region: string, where: "first" | "last" = "first") {
  const items = navItems(region);
  focusNav(where === "first" ? items[0] : items[items.length - 1]);
}

export function moveNav(delta: number, region?: string | null) {
  const items = navItems(region);
  if (!items.length) return;
  const active =
    document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLElement>(CONTROL_SELECTOR) ?? document.activeElement
      : null;
  let index = active ? items.findIndex((item) => item === active || item.contains(active)) : -1;
  if (index < 0 && lastNav?.isConnected) index = items.indexOf(lastNav);
  const nextIndex =
    index < 0 ? 0 : Math.max(0, Math.min(items.length - 1, index + delta));
  focusNav(items[nextIndex]);
}

export function jumpNav(where: "first" | "last", region?: string | null) {
  const items = navItems(region);
  focusNav(where === "first" ? items[0] : items[items.length - 1]);
}

export function followNav() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return;
  const row = active.closest<HTMLElement>("[data-nav]") ?? active;
  if (row.matches("select, input, textarea")) return;
  if (row.matches("a, button")) {
    row.click();
    return;
  }
  const control = row.querySelector<HTMLElement>("a, button");
  control?.click();
}

export function hintTargets(): { el: HTMLElement; label: string }[] {
  const nodes = [
    ...document.querySelectorAll<HTMLElement>("a, button, select, [role='button'], [data-nav], input, textarea"),
  ].filter(visibleControl);
  const alphabet = "asdfghjkl";
  return nodes.slice(0, alphabet.length ** 2).map((el, index) => {
    const wide = nodes.length > alphabet.length;
    const a = wide ? alphabet[Math.floor(index / alphabet.length)] : "";
    const b = alphabet[index % alphabet.length];
    return { el, label: `${a}${b}` };
  });
}
