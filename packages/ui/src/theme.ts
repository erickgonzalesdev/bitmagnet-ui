import { darkTokens, lightTokens } from "@bitmagnet/config/tailwind-preset";

export const THEME_NAMES = [
  "default",
  "dark",
  "gruvbox-dark",
  "gruvbox-light",
  "nord",
  "catppuccin-mocha",
  "tokyo-night",
  "dracula",
  "solarized-dark",
  "solarized-light",
] as const;

export type ThemeName = (typeof THEME_NAMES)[number];

export const COLOR_OPTIONS = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "border",
  "input",
  "ring",
  "selection-bg",
  "hover-bg",
  "focus-ring",
  "disabled-fg",
  "state-busy",
  "state-error",
] as const;

export type ColorOption = (typeof COLOR_OPTIONS)[number];

export const COLOR_LABELS: Record<ColorOption, string> = {
  background: "Background",
  foreground: "Foreground",
  card: "Panel background",
  "card-foreground": "Panel foreground",
  popover: "Overlay background",
  "popover-foreground": "Overlay foreground",
  primary: "Primary",
  "primary-foreground": "Primary foreground",
  secondary: "Secondary",
  "secondary-foreground": "Secondary foreground",
  muted: "Muted background",
  "muted-foreground": "Muted foreground",
  accent: "Accent",
  "accent-foreground": "Accent foreground",
  destructive: "Destructive",
  border: "Border",
  input: "Input border",
  ring: "Ring",
  "selection-bg": "Selection background",
  "hover-bg": "Hover background",
  "focus-ring": "Focus ring",
  "disabled-fg": "Disabled foreground",
  "state-busy": "Busy state",
  "state-error": "Error state",
};

export const FONT_OPTIONS = ["default", "monospace", "size"] as const;

export type FontOption = (typeof FONT_OPTIONS)[number];

export const FONT_LABELS: Record<FontOption, string> = {
  default: "UI font",
  monospace: "Monospace font",
  size: "Base size",
};

export interface AppearanceSettings {
  theme: string;
  colors: Record<string, string>;
  fonts: Record<string, string>;
}

export interface ThemeDefinition {
  id: ThemeName;
  label: string;
  dark: boolean;
  tokens: Record<ColorOption, string>;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: "default",
  colors: {},
  fonts: {},
};

function mapTokens(source: Record<string, string>, disabled: string, busy: string): Record<ColorOption, string> {
  const token = (name: string, fallback: string) => source[name] ?? fallback;
  return {
    background: token("background", "#fafafa"),
    foreground: token("foreground", "#171717"),
    card: token("card", "#ffffff"),
    "card-foreground": token("card-foreground", "#171717"),
    popover: token("popover", "#ffffff"),
    "popover-foreground": token("popover-foreground", "#171717"),
    primary: token("primary", "#171717"),
    "primary-foreground": token("primary-foreground", "#ffffff"),
    secondary: token("secondary", "#f2f2f2"),
    "secondary-foreground": token("secondary-foreground", "#171717"),
    muted: token("muted", "#f2f2f2"),
    "muted-foreground": token("muted-foreground", "#4d4d4d"),
    accent: token("accent", "#f2f2f2"),
    "accent-foreground": token("accent-foreground", "#171717"),
    destructive: token("destructive", "#e5484d"),
    border: token("border", "#ebebeb"),
    input: token("input", "#ebebeb"),
    ring: token("ring", "#a8a8a8"),
    "selection-bg": token("selection-bg", token("selection", "#e8e8e8")),
    "hover-bg": token("hover-bg", token("hover", "#f5f5f5")),
    "focus-ring": token("focus-ring", token("focus", "#171717")),
    "disabled-fg": disabled,
    "state-busy": token("state-busy", busy),
    "state-error": token("state-error", token("destructive", "#e5484d")),
  };
}

const LIGHT = mapTokens(lightTokens, "#737373", "#4d4d4d");
const DARK = mapTokens(darkTokens, "#8f8f8f", "#a1a1a1");

function makeTheme(
  id: ThemeName,
  label: string,
  dark: boolean,
  overrides: Partial<Record<ColorOption, string>> = {},
): ThemeDefinition {
  return { id, label, dark, tokens: { ...(dark ? DARK : LIGHT), ...overrides } };
}

export const THEMES: ThemeDefinition[] = [
  makeTheme("default", "Default (light)", false),
  makeTheme("dark", "Dark", true),
  makeTheme("gruvbox-dark", "Gruvbox Dark", true, {
    background: "#282828",
    foreground: "#ebdbb2",
    card: "#1d2021",
    "card-foreground": "#ebdbb2",
    popover: "#1d2021",
    "popover-foreground": "#ebdbb2",
    primary: "#fabd2f",
    "primary-foreground": "#282828",
    secondary: "#3c3836",
    "secondary-foreground": "#ebdbb2",
    muted: "#3c3836",
    "muted-foreground": "#a89984",
    accent: "#3c3836",
    "accent-foreground": "#ebdbb2",
    destructive: "#fb4934",
    border: "#504945",
    input: "#504945",
    ring: "#83a598",
    "selection-bg": "#665c54",
    "hover-bg": "#32302f",
    "focus-ring": "#fabd2f",
    "disabled-fg": "#7c6f64",
    "state-busy": "#a89984",
    "state-error": "#fb4934",
  }),
  makeTheme("gruvbox-light", "Gruvbox Light", false, {
    background: "#fbf1c7",
    foreground: "#3c3836",
    card: "#f2e5bc",
    "card-foreground": "#3c3836",
    popover: "#f2e5bc",
    "popover-foreground": "#3c3836",
    primary: "#af3a03",
    "primary-foreground": "#fbf1c7",
    secondary: "#ebdbb2",
    "secondary-foreground": "#3c3836",
    muted: "#ebdbb2",
    "muted-foreground": "#665c54",
    accent: "#ebdbb2",
    "accent-foreground": "#3c3836",
    destructive: "#9d0006",
    border: "#d5c4a1",
    input: "#d5c4a1",
    ring: "#076678",
    "selection-bg": "#d5c4a1",
    "hover-bg": "#f2e5bc",
    "focus-ring": "#af3a03",
    "disabled-fg": "#928374",
    "state-busy": "#665c54",
    "state-error": "#9d0006",
  }),
  makeTheme("nord", "Nord", true, {
    background: "#2e3440",
    foreground: "#eceff4",
    card: "#3b4252",
    "card-foreground": "#eceff4",
    popover: "#3b4252",
    "popover-foreground": "#eceff4",
    primary: "#88c0d0",
    "primary-foreground": "#2e3440",
    secondary: "#3b4252",
    "secondary-foreground": "#eceff4",
    muted: "#434c5e",
    "muted-foreground": "#d8dee9",
    accent: "#434c5e",
    "accent-foreground": "#eceff4",
    destructive: "#bf616a",
    border: "#4c566a",
    input: "#4c566a",
    ring: "#81a1c1",
    "selection-bg": "#4c566a",
    "hover-bg": "#3b4252",
    "focus-ring": "#88c0d0",
    "disabled-fg": "#7b88a1",
    "state-busy": "#d8dee9",
    "state-error": "#bf616a",
  }),
  makeTheme("catppuccin-mocha", "Catppuccin Mocha", true, {
    background: "#1e1e2e",
    foreground: "#cdd6f4",
    card: "#181825",
    "card-foreground": "#cdd6f4",
    popover: "#181825",
    "popover-foreground": "#cdd6f4",
    primary: "#89b4fa",
    "primary-foreground": "#1e1e2e",
    secondary: "#313244",
    "secondary-foreground": "#cdd6f4",
    muted: "#313244",
    "muted-foreground": "#a6adc8",
    accent: "#313244",
    "accent-foreground": "#cdd6f4",
    destructive: "#f38ba8",
    border: "#45475a",
    input: "#45475a",
    ring: "#89b4fa",
    "selection-bg": "#45475a",
    "hover-bg": "#2a2a3c",
    "focus-ring": "#89b4fa",
    "disabled-fg": "#6c7086",
    "state-busy": "#a6adc8",
    "state-error": "#f38ba8",
  }),
  makeTheme("tokyo-night", "Tokyo Night", true, {
    background: "#1a1b26",
    foreground: "#c0caf5",
    card: "#16161e",
    "card-foreground": "#c0caf5",
    popover: "#16161e",
    "popover-foreground": "#c0caf5",
    primary: "#7aa2f7",
    "primary-foreground": "#1a1b26",
    secondary: "#24283b",
    "secondary-foreground": "#c0caf5",
    muted: "#24283b",
    "muted-foreground": "#9aa5ce",
    accent: "#24283b",
    "accent-foreground": "#c0caf5",
    destructive: "#f7768e",
    border: "#3b4261",
    input: "#3b4261",
    ring: "#7aa2f7",
    "selection-bg": "#33467c",
    "hover-bg": "#24283b",
    "focus-ring": "#7aa2f7",
    "disabled-fg": "#565f89",
    "state-busy": "#9aa5ce",
    "state-error": "#f7768e",
  }),
  makeTheme("dracula", "Dracula", true, {
    background: "#282a36",
    foreground: "#f8f8f2",
    card: "#21222c",
    "card-foreground": "#f8f8f2",
    popover: "#21222c",
    "popover-foreground": "#f8f8f2",
    primary: "#bd93f9",
    "primary-foreground": "#282a36",
    secondary: "#44475a",
    "secondary-foreground": "#f8f8f2",
    muted: "#44475a",
    "muted-foreground": "#bfbfd0",
    accent: "#44475a",
    "accent-foreground": "#f8f8f2",
    destructive: "#ff5555",
    border: "#44475a",
    input: "#44475a",
    ring: "#8be9fd",
    "selection-bg": "#44475a",
    "hover-bg": "#343746",
    "focus-ring": "#8be9fd",
    "disabled-fg": "#6272a4",
    "state-busy": "#bfbfd0",
    "state-error": "#ff5555",
  }),
  makeTheme("solarized-dark", "Solarized Dark", true, {
    background: "#002b36",
    foreground: "#839496",
    card: "#073642",
    "card-foreground": "#93a1a1",
    popover: "#073642",
    "popover-foreground": "#93a1a1",
    primary: "#b58900",
    "primary-foreground": "#002b36",
    secondary: "#073642",
    "secondary-foreground": "#93a1a1",
    muted: "#073642",
    "muted-foreground": "#657b83",
    accent: "#073642",
    "accent-foreground": "#93a1a1",
    destructive: "#dc322f",
    border: "#586e75",
    input: "#586e75",
    ring: "#268bd2",
    "selection-bg": "#586e75",
    "hover-bg": "#073642",
    "focus-ring": "#268bd2",
    "disabled-fg": "#586e75",
    "state-busy": "#839496",
    "state-error": "#dc322f",
  }),
  makeTheme("solarized-light", "Solarized Light", false, {
    background: "#fdf6e3",
    foreground: "#657b83",
    card: "#eee8d5",
    "card-foreground": "#586e75",
    popover: "#eee8d5",
    "popover-foreground": "#586e75",
    primary: "#268bd2",
    "primary-foreground": "#fdf6e3",
    secondary: "#eee8d5",
    "secondary-foreground": "#586e75",
    muted: "#eee8d5",
    "muted-foreground": "#839496",
    accent: "#eee8d5",
    "accent-foreground": "#586e75",
    destructive: "#dc322f",
    border: "#cec9b5",
    input: "#cec9b5",
    ring: "#268bd2",
    "selection-bg": "#e4ddc8",
    "hover-bg": "#f5efdc",
    "focus-ring": "#268bd2",
    "disabled-fg": "#93a1a1",
    "state-busy": "#839496",
    "state-error": "#dc322f",
  }),
];

export function themeDefinition(id: string | undefined | null): ThemeDefinition {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}

export function normalizeAppearance(appearance?: Partial<AppearanceSettings> | null): AppearanceSettings {
  const colors: Record<string, string> = {};
  for (const key of COLOR_OPTIONS) {
    const value = appearance?.colors?.[key]?.trim();
    if (value) colors[key] = value;
  }
  const fonts: Record<string, string> = {};
  for (const key of FONT_OPTIONS) {
    const value = appearance?.fonts?.[key]?.trim();
    if (value) fonts[key] = value;
  }
  return {
    theme: themeDefinition(appearance?.theme).id,
    colors,
    fonts,
  };
}

export function resolveTokens(appearance?: Partial<AppearanceSettings> | null): Record<ColorOption, string> {
  const normalized = normalizeAppearance(appearance);
  const theme = themeDefinition(normalized.theme);
  const colors = { ...theme.tokens };
  for (const key of COLOR_OPTIONS) {
    const value = normalized.colors[key];
    if (value) colors[key] = value;
  }
  return colors;
}

export function applyAppearance(
  appearance?: Partial<AppearanceSettings> | null,
  root: HTMLElement = document.documentElement,
): void {
  const normalized = normalizeAppearance(appearance);
  const theme = themeDefinition(normalized.theme);
  const colors = resolveTokens(normalized);
  for (const key of COLOR_OPTIONS) {
    root.style.setProperty(`--${key}`, colors[key]);
  }
  root.classList.toggle("dark", theme.dark);
  root.style.colorScheme = theme.dark ? "dark" : "light";
  root.dataset.theme = theme.id;
  if (normalized.fonts.default) root.style.setProperty("--font-sans", normalized.fonts.default);
  else root.style.removeProperty("--font-sans");
  if (normalized.fonts.monospace) root.style.setProperty("--font-mono", normalized.fonts.monospace);
  else root.style.removeProperty("--font-mono");
  if (normalized.fonts.size) root.style.fontSize = normalized.fonts.size;
  else root.style.removeProperty("font-size");
}

export function isHexColor(value: string | undefined): boolean {
  return Boolean(value && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim()));
}

export function colorPickerValue(appearance: AppearanceSettings, key: ColorOption): string {
  const override = appearance.colors[key];
  if (isHexColor(override)) return override.trim();
  const base = resolveTokens({ ...appearance, colors: {} })[key];
  return isHexColor(base) ? base : "#000000";
}
