import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { Bar, Message } from "@bitmagnet/ui";
import {
  completionLine,
  commandToRun,
  matchCommand,
  prefixCommand,
  type Command,
} from "./commands";
import {
  currentAppCommand,
  currentAppKeys,
  defaultBindings,
  findBinding,
  followNav,
  hintTargets,
  jumpNav,
  moveNav,
  typingTarget,
  type AppCommandHandler,
  type AppKeysHandler,
  type KeyBinding,
  type Mode,
} from "./keys";
import { parentPath } from "./path";

export * from "./path";
export * from "./commands";
export * from "./keys";

export type ShellTag = { key: string; name: string; href: string };

export type ShellProps = {
  brand: string;
  path: string;
  tags: ShellTag[];
  status?: string;
  bindings?: KeyBinding[];
  commands: Command[];
  onNavigate: (href: string) => void;
  onRun: (line: string) => string | void | Promise<string | void>;
  appKeys?: AppKeysHandler | null;
  appCommand?: AppCommandHandler | null;
  children: ReactNode;
};

type HintBox = { label: string; left: number; top: number };

export function Shell({
  brand,
  path,
  tags,
  status = "",
  bindings = defaultBindings,
  commands,
  onNavigate,
  onRun,
  appKeys,
  appCommand,
  children,
}: ShellProps) {
  const [mode, setModeState] = useState<Mode>("normal");
  const [line, setLine] = useState("");
  const [query, setQuery] = useState("");
  const [completion, setCompletion] = useState(0);
  const [valueChosen, setValueChosen] = useState(false);
  const [message, setMessage] = useState("");
  const [help, setHelp] = useState(false);
  const [hints, setHints] = useState<HintBox[]>([]);
  const [hintQuery, setHintQuery] = useState("");
  const [pending, setPending] = useState("");
  const [clock, setClock] = useState("");
  const [appMode, setAppMode] = useState("");
  const hintEls = useRef<{ el: HTMLElement; label: string }[]>([]);
  const history = useRef<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const helpRef = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => matchCommand(commands, query, 12), [commands, query]);

  const setMode = useCallback((next: Mode) => {
    setModeState(next);
    document.body.dataset.vimMode = next;
    if (next !== "hint") {
      setHints([]);
      setHintQuery("");
      hintEls.current = [];
    }
    if (next === "command") {
      setLine("");
      setQuery("");
      setCompletion(0);
      setValueChosen(false);
      queueMicrotask(() => inputRef.current?.focus());
    }
  }, []);

  const flash = useCallback((text: string) => {
    setMessage(text);
  }, []);

  const execute = useCallback(
    (raw: string) => {
      const text = raw.trim().replace(/^:/, "");
      if (!text) return;
      history.current = [text, ...history.current.filter((item) => item !== text)].slice(0, 40);
      const handler = appCommand ?? currentAppCommand();
      void Promise.resolve(handler ? handler(text) : undefined).then((handled) => {
        if (handled !== undefined) {
          if (handled) flash(handled);
          return;
        }
        return Promise.resolve(onRun(text)).then((result) => {
          if (result) flash(result);
        });
      });
    },
    [appCommand, flash, onRun],
  );

  const openHints = useCallback(() => {
    hintEls.current = hintTargets();
    setHints(
      hintEls.current.map((item) => {
        const rect = item.el.getBoundingClientRect();
        return { label: item.label, left: rect.left, top: rect.top };
      }),
    );
    setHintQuery("");
    setMode("hint");
  }, [setMode]);

  const typeHint = useCallback(
    (key: string) => {
      const nextQuery = hintQuery + key;
      setHintQuery(nextQuery);
      const hit = hintEls.current.find((item) => item.label === nextQuery);
      if (hit) {
        hit.el.click();
        hit.el.focus();
        setMode("normal");
        return;
      }
      if (!hintEls.current.some((item) => item.label.startsWith(nextQuery))) setMode("normal");
    },
    [hintQuery, setMode],
  );

  const onKey = useCallback(
    (event: KeyboardEvent) => {
      if (help && (event.key === "Escape" || event.key === "?" || event.key === "q")) {
        setHelp(false);
        event.preventDefault();
        return;
      }
      if (event.key === "Escape" && mode === "command") {
        event.preventDefault();
        setMode("normal");
        return;
      }
      if (mode === "command") return;
      if (mode === "hint") {
        event.preventDefault();
        if (event.key === "Escape") setMode("normal");
        else if (event.key.length === 1) typeHint(event.key);
        return;
      }
      const activeAppKeys = appKeys ?? currentAppKeys();
      if (activeAppKeys && activeAppKeys(event, mode)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (typingTarget(event.target) && mode !== "normal") return;
      if (typingTarget(event.target) && event.key !== "Escape") return;
      if (mode === "normal" && !typingTarget(event.target)) {
        const binding = findBinding(event.key, bindings);
        if (binding) {
          event.preventDefault();
          if (binding.prefix) {
            setMode("command");
            setLine(`${binding.command} `);
            setQuery(`${binding.command} `);
          } else execute(binding.command);
          return;
        }
      }
      if (event.key === "Escape") {
        setPending("");
        setMode("normal");
        (document.activeElement as HTMLElement | null)?.blur();
        return;
      }
      if (mode === "insert") return;
      if (event.key === ":") {
        event.preventDefault();
        setMode("command");
        return;
      }
      if (event.key === "f") {
        event.preventDefault();
        openHints();
        return;
      }
      if (event.key === "?") {
        event.preventDefault();
        setHelp(true);
        return;
      }
      if (event.key === "i") {
        const field = document.querySelector<HTMLElement>("input, textarea");
        if (field) {
          event.preventDefault();
          setMode("insert");
          field.focus();
        }
        return;
      }
      const tag = tags.find((item) => item.key === event.key);
      if (tag) {
        event.preventDefault();
        onNavigate(tag.href);
        return;
      }
      if (event.key === "j") {
        event.preventDefault();
        moveNav(1);
        return;
      }
      if (event.key === "k") {
        event.preventDefault();
        moveNav(-1);
        return;
      }
      if (event.key === "g") {
        if (pending === "g") {
          jumpNav("first");
          setPending("");
        } else setPending("g");
        return;
      }
      if (event.key === "G") {
        event.preventDefault();
        jumpNav("last");
        return;
      }
      if (event.key === "Enter" || event.key === "l") {
        if (document.activeElement?.closest("[data-nav]")) {
          event.preventDefault();
          followNav();
        }
        return;
      }
      if (event.key === "h" || event.key === "u") {
        if (path !== "/") {
          event.preventDefault();
          onNavigate(parentPath(path));
        }
        return;
      }
      if (event.key === "/") {
        const filter = document.querySelector<HTMLInputElement>("[data-search-input], [data-filter]");
        if (filter) {
          event.preventDefault();
          setMode("insert");
          filter.focus();
        }
        return;
      }
      setPending("");
    },
    [appKeys, bindings, execute, help, mode, onNavigate, openHints, path, pending, setMode, tags, typeHint],
  );

  const onFocus = useCallback(
    (event: FocusEvent) => {
      if (mode === "command" || mode === "hint") return;
      if (typingTarget(event.target)) setMode("insert");
    },
    [mode, setMode],
  );

  const onBlur = useCallback(() => {
    queueMicrotask(() => {
      if (mode === "insert" && !typingTarget(document.activeElement) && !document.body.dataset.appMode) {
        setMode("normal");
      }
    });
  }, [mode, setMode]);

  useEffect(() => {
    const tick = () => {
      setClock(
        new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      );
    };
    tick();
    const timer = window.setInterval(tick, 15000);
    const sync = () => setAppMode(document.body.dataset.appMode || "");
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { attributes: true, attributeFilter: ["data-app-mode"] });
    window.addEventListener("keydown", onKey);
    window.addEventListener("focusin", onFocus);
    window.addEventListener("focusout", onBlur);
    return () => {
      window.clearInterval(timer);
      observer.disconnect();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("focusout", onBlur);
    };
  }, [onBlur, onFocus, onKey]);

  useEffect(() => {
    if (mode !== "command" || !matches.length) return;
    const item = listRef.current?.children[completion];
    if (item && typeof item.scrollIntoView === "function") item.scrollIntoView({ block: "nearest" });
  }, [completion, matches.length, mode]);

  useEffect(() => {
    if (help) helpRef.current?.focus();
  }, [help]);

  const onCmdKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setMode("normal");
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      if (!matches.length) return;
      const next = (completion + (event.shiftKey ? -1 : 1) + matches.length) % matches.length;
      setCompletion(next);
      const hit = matches[next];
      if (hit) {
        setLine(completionLine(commands, query, hit));
        if (prefixCommand(commands, query)) setValueChosen(true);
      }
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      if (!matches.length) return;
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next = Math.max(0, Math.min(matches.length - 1, completion + delta));
      setCompletion(next);
      const hit = matches[next];
      if (hit) {
        setLine(completionLine(commands, query, hit));
        if (prefixCommand(commands, query)) setValueChosen(true);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const value = commandToRun(commands, query, matches, completion, valueChosen);
      setMode("normal");
      execute(value);
    }
  };

  const displayedMode = appMode || mode;

  return (
    <div className="shell">
      <Bar className="dwmbar" aria-label="Status">
        <span className="mode">{displayedMode.toUpperCase()}</span>
        <a
          className="brand"
          href="/"
          data-nav=""
          onClick={(event) => {
            event.preventDefault();
            onNavigate("/");
          }}
        >
          {brand}
        </a>
        {tags.map((tag) => (
          <a
            key={tag.href}
            className={path === tag.href || (tag.href !== "/" && path.startsWith(tag.href)) ? "tag here" : "tag"}
            href={tag.href}
            data-nav=""
            onClick={(event) => {
              event.preventDefault();
              onNavigate(tag.href);
            }}
          >
            {tag.key} {tag.name}
          </a>
        ))}
        <span className="grow" />
        <Message className="msg" title={message}>
          {message}
        </Message>
        <span className="stat">{status}</span>
        <span className="stat">{clock}</span>
      </Bar>

      <main id="content" className="work">
        {children}
      </main>

      {mode === "command" && (
        <div className="cmdline">
          {matches.length ? (
            <ul className="completions" role="listbox" aria-label="Commands" ref={listRef}>
              {matches.map((item, index) => (
                <li
                  key={`${item.name}-${index}`}
                  className={index === completion ? "active ui-selection" : ""}
                  role="option"
                  aria-selected={index === completion}
                >
                  <span>{item.name}</span>
                  <span className="muted">{item.desc}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="completions ui-empty ui-message" role="status">
              no matching commands
            </p>
          )}
          <label className="line">
            <span>:</span>
            <input
              ref={inputRef}
              className="ui-focus"
              id="vim-cmd"
              value={line}
              onKeyDown={onCmdKeyDown}
              onChange={(event) => {
                setLine(event.target.value);
                setQuery(event.target.value);
                setCompletion(0);
                setValueChosen(false);
              }}
              autoComplete="off"
              spellCheck={false}
              aria-label="Command"
            />
          </label>
        </div>
      )}

      <footer className="statusline ui-status">
        <span>: command · / search · f hint · j/k move · h back · ? help</span>
        <span className="mono">{path}</span>
      </footer>

      {hints.length > 0 && (
        <div className="hint-layer" aria-hidden="true">
          {hints
            .filter((hint) => hint.label.startsWith(hintQuery))
            .map((hint) => (
              <span
                key={hint.label}
                className="hint-tag"
                style={{ left: `${hint.left}px`, top: `${hint.top}px` }}
              >
                {hint.label}
              </span>
            ))}
        </div>
      )}

      {help && (
        <div
          className="help-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Keys"
          tabIndex={-1}
          ref={helpRef}
          onClick={() => setHelp(false)}
        >
          <div className="help-panel" onClick={(event) => event.stopPropagation()}>
            <p className="help-head">
              keys <span>Esc</span>
            </p>
            <p>
              <kbd>Esc</kbd> normal · <kbd>i</kbd> insert · <kbd>:</kbd> command · <kbd>f</kbd> hint
            </p>
            <p>
              <kbd>j</kbd>
              <kbd>k</kbd> move · <kbd>Enter</kbd> open · <kbd>h</kbd> back · <kbd>g</kbd>
              <kbd>g</kbd> top · <kbd>G</kbd> end
            </p>
            <p>
              <kbd>/</kbd> search · <kbd>?</kbd> this list
            </p>
            <p>
              Type <kbd>:</kbd> for a command. Tab completes. Up and Down move the command list.
              Escape closes the command bar or returns to normal mode.
            </p>
            <p>
              <kbd>i</kbd> insert · <kbd>:</kbd> command · <kbd>f</kbd> hint · <kbd>?</kbd> help
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
