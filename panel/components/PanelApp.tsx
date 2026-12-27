"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  booksSearchUrl,
  createClient,
  jellyfinSearchUrl,
  parseDiscover,
  prowlarrSearchUrl,
  type AppearanceSettings,
  type Client,
  type Config,
  type SettingsView as SettingsData,
} from "@bitmagnet/api";
import { normalizePath, Shell, type Command } from "@bitmagnet/shell";
import {
  applyAppearance,
  COLOR_OPTIONS,
  DEFAULT_APPEARANCE,
  FONT_OPTIONS,
  normalizeAppearance,
  THEME_NAMES,
  type ColorOption,
  type FontOption,
} from "@bitmagnet/ui/theme";
import { BookReader } from "./BookReader";
import { NotFound } from "./NotFound";
import { Search } from "./Search";
import { SettingsView } from "./SettingsView";
import { SoulseekView } from "./SoulseekView";
import { StatusView } from "./StatusView";
import { Torrent } from "./Torrent";
import { TorrentsView } from "./TorrentsView";

const commands: Command[] = [
  { name: "search", desc: "search bitmagnet torrents [query]" },
  { name: "prowlarr", desc: "search prowlarr indexers <query>" },
  { name: "books", desc: "search books and open library [query]" },
  { name: "jellyfin", desc: "search and play Jellyfin media [query]" },
  { name: "torrents", desc: "manage qBittorrent torrents" },
  { name: "soulseek", desc: "search and download from Soulseek [query]" },
  { name: "status", desc: "bitmagnet status and queue" },
  { name: "settings", desc: "configure bitmagnet and providers" },
  { name: "set", desc: "set theme, colors.*, or fonts.* option" },
  { name: "torrent", desc: "open torrent <infoHash>" },
  { name: "help", desc: "show keys and search syntax" },
];

type Location = { path: string; search: string };
type NavState = { app: true; depth: number };

function parseSetCommand(
  arg: string,
  current: AppearanceSettings,
): { next: AppearanceSettings; option: string; value: string } | string {
  const match = arg.match(/^(\S+)\s+([\s\S]+)$/);
  if (!match) {
    return "usage: set <option> <value> — e.g. set theme nord, set colors.background #1a1b26, set fonts.monospace \"JetBrains Mono\"";
  }
  const option = match[1].toLowerCase();
  const value = match[2].trim();
  if (!value) return `set ${option}: value must not be empty`;
  if (option === "theme" || option === "colorscheme") {
    const nextTheme = value.toLowerCase();
    if (!THEME_NAMES.includes(nextTheme as (typeof THEME_NAMES)[number])) {
      return `set ${option}: unknown theme "${value}" (available: ${THEME_NAMES.join(", ")})`;
    }
    return { next: { ...current, theme: nextTheme }, option, value: nextTheme };
  }
  if (option.startsWith("colors.")) {
    const key = option.slice("colors.".length);
    if (!COLOR_OPTIONS.includes(key as ColorOption)) {
      return `set ${option}: unknown color option "${key}"`;
    }
    return {
      next: { ...current, colors: { ...current.colors, [key]: value } },
      option,
      value,
    };
  }
  if (option.startsWith("fonts.")) {
    const key = option.slice("fonts.".length);
    if (!FONT_OPTIONS.includes(key as FontOption)) {
      return `set ${option}: unknown font option "${key}"`;
    }
    return {
      next: { ...current, fonts: { ...current.fonts, [key]: value } },
      option,
      value,
    };
  }
  return `set: unknown setting "${option}" (use theme, colors.<name>, or fonts.<name>)`;
}

function navState(): NavState | null {
  const state = window.history.state as Partial<NavState> | null;
  return state?.app === true && typeof state.depth === "number" ? (state as NavState) : null;
}

function navigateTo(url: string, replace = false) {
  const target = new URL(url, window.location.origin);
  if (target.origin !== window.location.origin) return null;
  const next = target.pathname + target.search + target.hash;
  const current = navState();
  const state: NavState = { app: true, depth: replace ? (current?.depth ?? 0) : (current?.depth ?? 0) + 1 };
  if (replace) window.history.replaceState(state, "", next);
  else window.history.pushState(state, "", next);
  if (!replace) window.scrollTo({ top: 0 });
  return { path: target.pathname, search: target.search };
}

export function PanelApp() {
  const client = useMemo(() => createClient(), []);
  const [loc, setLoc] = useState<Location>({ path: "/", search: "" });
  const [config, setConfig] = useState<Config | null>(null);
  const [configRefresh, setConfigRefresh] = useState(0);
  const [appearance, setAppearance] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);

  useEffect(() => {
    if (!navState()) {
      window.history.replaceState(
        { app: true, depth: 0 } satisfies NavState,
        "",
        window.location.pathname + window.location.search + window.location.hash,
      );
    }
    const sync = () => setLoc({ path: window.location.pathname, search: window.location.search });
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  useEffect(() => {
    let active = true;
    void client.fetchConfig().then((res) => {
      if (active && res.ok) setConfig(res.data);
    });
    return () => {
      active = false;
    };
  }, [client, configRefresh]);

  useEffect(() => {
    let active = true;
    void client.fetchSettings().then((res) => {
      if (!active || !res.ok) return;
      const next = normalizeAppearance(res.data.appearance);
      setAppearance(next);
      applyAppearance(next);
    });
    return () => {
      active = false;
    };
  }, [client]);

  const settingsUpdated = useCallback((view?: SettingsData) => {
    if (view?.appearance) {
      const next = normalizeAppearance(view.appearance);
      setAppearance(next);
      applyAppearance(next);
    }
    setConfigRefresh((value) => value + 1);
  }, []);

  useEffect(() => {
    const path = normalizePath(loc.path);
    const torrentHash = path.startsWith("/t/") ? decodeURIComponent(path.slice(3)) : null;
    const readerId = path.startsWith("/reader/") ? decodeURIComponent(path.slice("/reader/".length)) : null;
    let title = "bitmagnet";
    if (path === "/status") title = "status · bitmagnet";
    else if (path === "/settings") title = "settings · bitmagnet";
    else if (path === "/torrents") title = "torrents · bitmagnet";
    else if (path === "/soulseek") title = "soulseek · bitmagnet";
    else if (torrentHash !== null) title = "torrent · bitmagnet";
    else if (readerId !== null) title = "reader · bitmagnet";
    else if (path === "/") {
      const source = parseDiscover(loc.search).source;
      if (source === "books") title = "books · bitmagnet";
      else if (source === "jellyfin") title = "jellyfin · bitmagnet";
      else if (source === "prowlarr") title = "prowlarr · bitmagnet";
    }
    document.title = title;
  }, [loc.path, loc.search]);

  const navigate = useCallback((url: string, opts: { replace?: boolean } = {}) => {
    const next = navigateTo(url, opts.replace);
    if (next) setLoc(next);
  }, []);

  const goBack = useCallback(() => {
    const state = navState();
    if (state && state.depth > 0) {
      window.history.back();
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = (event.target as HTMLElement | null)?.closest("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("//") || anchor.hasAttribute("download") || anchor.target) return;
      event.preventDefault();
      navigate(href);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [navigate]);

  const path = normalizePath(loc.path);
  const torrentHash = path.startsWith("/t/") ? decodeURIComponent(path.slice(3)) : null;
  const readerId = path.startsWith("/reader/") ? decodeURIComponent(path.slice("/reader/".length)) : null;
  const statusText = config ? `v${config.version}` : "";
  const source = path === "/" ? parseDiscover(loc.search).source : null;
  const tags = [
    { key: "s", name: "Search", href: "/", active: source === "bitmagnet" },
    { key: "p", name: "Prowlarr", href: "/?source=prowlarr", active: source === "prowlarr" },
    { key: "b", name: "Books", href: "/?source=books", active: source === "books" },
    { key: "e", name: "Jellyfin", href: "/?source=jellyfin", active: source === "jellyfin" },
    {
      key: "d",
      name: "Torrents",
      href: "/torrents",
      active: path === "/torrents" || torrentHash !== null,
    },
    { key: "m", name: "Soulseek", href: "/soulseek", active: path === "/soulseek" },
    { key: "o", name: "Status", href: "/status", active: path === "/status" },
    { key: "c", name: "Settings", href: "/settings", active: path === "/settings" },
  ];

  const onRun = async (line: string) => {
    const name = line.split(/\s+/, 1)[0];
    const arg = line.slice(name.length).trim();
    if (name === "set") {
      const parsed = parseSetCommand(arg, appearance);
      if (typeof parsed === "string") return parsed;
      const res = await client.updateSettings({ appearance: parsed.next });
      if (!res.ok) return `set: ${res.error.message}`;
      const next = normalizeAppearance(res.data.appearance);
      setAppearance(next);
      applyAppearance(next);
      setConfigRefresh((value) => value + 1);
      return `set ${parsed.option} = ${parsed.value}`;
    }
    if (name === "status") {
      navigate("/status");
      return;
    }
    if (name === "settings") {
      navigate("/settings");
      return;
    }
    if (name === "help") {
      return 'press ? for keys · search: "phrase", | or, !not, prefix*, .after';
    }
    if (name === "search") {
      const query = new URLSearchParams();
      if (arg) query.set("q", arg);
      navigate(query.toString() ? `/?${query}` : "/");
      return;
    }
    if (name === "prowlarr") {
      navigate(prowlarrSearchUrl({ q: arg, media: "all" }));
      return;
    }
    if (name === "books") {
      navigate(booksSearchUrl({ q: arg, format: "", language: "" }));
      return;
    }
    if (name === "jellyfin") {
      navigate(jellyfinSearchUrl(arg));
      return;
    }
    if (name === "torrents") {
      navigate("/torrents");
      return;
    }
    if (name === "soulseek") {
      navigate(arg ? `/soulseek?q=${encodeURIComponent(arg)}` : "/soulseek");
      return;
    }
    if (name === "torrent") {
      if (/^[0-9a-fA-F]{40}$/.test(arg)) navigate(`/t/${arg.toLowerCase()}`);
      else return "torrent: expected a 40-character info hash";
      return;
    }
    return `unknown command: ${name}`;
  };

  return (
    <Shell
      brand="bitmagnet"
      path={path}
      tags={tags}
      status={statusText}
      commands={commands}
      onNavigate={navigate}
      onBack={goBack}
      onRun={onRun}
    >
      {path === "/status" ? (
        <StatusView client={client} />
      ) : path === "/settings" ? (
        <SettingsView client={client} onUpdated={settingsUpdated} />
      ) : path === "/torrents" ? (
        <TorrentsView client={client} configured={config?.providers.qbittorrent.configured ?? false} />
      ) : path === "/soulseek" ? (
        <SoulseekView
          client={client}
          search={loc.search}
          navigate={navigate}
          configured={config?.providers.soulseek.configured ?? false}
        />
      ) : torrentHash !== null ? (
        <Torrent client={client} infoHash={torrentHash} />
      ) : readerId !== null ? (
        <BookReader client={client} bookId={readerId} />
      ) : path === "/" ? (
        <Search client={client} search={loc.search} navigate={navigate} providers={config?.providers} />
      ) : (
        <NotFound path={path} onNavigate={navigate} />
      )}
    </Shell>
  );
}

export type { Client };
