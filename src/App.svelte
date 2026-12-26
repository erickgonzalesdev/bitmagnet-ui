<script lang="ts">
  import { onMount, tick } from "svelte";
  import Search from "$lib/Search.svelte";
  import Status from "$lib/Status.svelte";
  import Torrent from "$lib/Torrent.svelte";
  import { fetchConfig, type Config } from "$lib/api";

  let pathname = $state(location.pathname);
  let search = $state(location.search);
  let config = $state<Config | null>(null);
  let showHelp = $state(false);
  let cmdOpen = $state(false);
  let cmd = $state("");
  let msg = $state("");
  let clock = $state("");
  let cmdInput = $state<HTMLInputElement | null>(null);

  const path = $derived(pathname.replace(/\/+$/, "") || "/");
  const torrentHash = $derived(
    path.startsWith("/t/") ? decodeURIComponent(path.slice(3)) : null,
  );

  function navigate(url: string, opts: { replace?: boolean } = {}) {
    const target = new URL(url, location.origin);
    if (target.origin !== location.origin) {
      location.href = url;
      return;
    }
    const next = target.pathname + target.search + target.hash;
    if (opts.replace) history.replaceState(null, "", next);
    else history.pushState(null, "", next);
    pathname = target.pathname;
    search = target.search;
    if (!opts.replace) window.scrollTo({ top: 0 });
  }

  function onPop() {
    pathname = location.pathname;
    search = location.search;
  }

  function onClick(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const anchor = (event.target as HTMLElement | null)?.closest("a");
    if (!anchor) return;
    const href = anchor.getAttribute("href");
    if (
      !href ||
      !href.startsWith("/") ||
      href.startsWith("//") ||
      anchor.hasAttribute("download") ||
      anchor.target
    ) {
      return;
    }
    event.preventDefault();
    navigate(href);
  }

  function flash(text: string) {
    msg = text;
    setTimeout(() => {
      if (msg === text) msg = "";
    }, 3000);
  }

  function runCmd() {
    const line = cmd.trim();
    cmdOpen = false;
    cmd = "";
    if (!line) return;
    const name = line.split(/\s+/, 1)[0];
    const arg = line.slice(name.length).trim();
    if (name === "status") navigate("/status");
    else if (name === "help") showHelp = true;
    else if (name === "search") {
      const query = new URLSearchParams();
      if (arg) query.set("q", arg);
      navigate(query.toString() ? `/?${query}` : "/");
    } else if (name === "torrent") {
      if (/^[0-9a-fA-F]{40}$/.test(arg)) navigate(`/t/${arg.toLowerCase()}`);
      else flash("torrent: expected a 40-character info hash");
    } else {
      flash(`unknown command: ${name}`);
    }
  }

  function onKeydown(event: KeyboardEvent) {
    const el = event.target as HTMLElement | null;
    const typing =
      !!el &&
      (el.tagName === "INPUT" ||
        el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT" ||
        el.isContentEditable);
    if (event.key === "Escape") {
      showHelp = false;
      cmdOpen = false;
      cmd = "";
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      return;
    }
    if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === ":") {
      event.preventDefault();
      cmdOpen = true;
      cmd = "";
      tick().then(() => cmdInput?.focus());
    } else if (event.key === "?") {
      event.preventDefault();
      showHelp = !showHelp;
    } else if (event.key === "/") {
      event.preventDefault();
      const input = document.querySelector<HTMLInputElement>("[data-search-input]");
      if (input) input.focus();
      else navigate("/");
    }
  }

  $effect(() => {
    document.title =
      path === "/status"
        ? "status · bitmagnet"
        : torrentHash !== null
          ? "torrent · bitmagnet"
          : "bitmagnet";
  });

  onMount(() => {
    fetchConfig()
      .then((next) => (config = next))
      .catch(() => {});
    const tickClock = () => {
      clock = new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    };
    tickClock();
    const interval = setInterval(tickClock, 15_000);
    return () => clearInterval(interval);
  });
</script>

<svelte:window onkeydown={onKeydown} onpopstate={onPop} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="shell" onclick={onClick}>
  <header class="dwmbar">
    <a class="brand" href="/">bitmagnet</a>
    <span class="mode">ui</span>
    <a class={["tag", path === "/" && "here"]} href="/">s search</a>
    <a class={["tag", path === "/status" && "here"]} href="/status">i status</a>
    <span class="grow"></span>
    {#if msg}
      <span class="msg">{msg}</span>
    {/if}
    {#if config}
      <span class="stat">v{config.version}</span>
    {/if}
    <button class="help" onclick={() => (showHelp = !showHelp)} aria-label="Help">
      ?
    </button>
    <span class="stat">{clock}</span>
  </header>

  <main class="work">
    {#if path === "/status"}
      <Status />
    {:else if torrentHash !== null}
      <Torrent infoHash={torrentHash} />
    {:else if path === "/"}
      <Search {search} {navigate} />
    {:else}
      <div class="notice">
        <p>not found: {path}</p>
        <a class="inline-btn" href="/">go to search</a>
      </div>
    {/if}
  </main>

  {#if cmdOpen}
    <div class="cmdline">
      <form
        class="line"
        onsubmit={(event) => {
          event.preventDefault();
          runCmd();
        }}
      >
        <span>:</span>
        <input
          bind:this={cmdInput}
          bind:value={cmd}
          aria-label="Command"
          autocomplete="off"
          spellcheck="false"
        />
      </form>
    </div>
  {/if}

  <footer class="statusline">
    <span>{config ? config.upstream : "bitmagnet"}</span>
    <span>: command · / search · ? help</span>
  </footer>
</div>

{#if showHelp}
  <div class="help-overlay" role="dialog" aria-modal="true" aria-label="Help">
    <div class="help-panel">
      <div class="help-head">
        <span>keys & commands</span>
        <button class="inline-btn" onclick={() => (showHelp = false)}>esc</button>
      </div>
      <div class="help-body">
        <p><code>:</code> command bar · <code>/</code> focus search · <code>?</code> help</p>
        <p>
          <code>:search [query]</code> · <code>:status</code> ·
          <code>:torrent &lt;infoHash&gt;</code> · <code>:help</code>
        </p>
        <h3>search syntax</h3>
        <p>
          <code>"exact phrase"</code> · <code>a | b</code> either · <code>!word</code>
          exclude · <code>prefix*</code> wildcard · <code>(...)</code> group ·
          <code>.after</code> must follow
        </p>
      </div>
    </div>
  </div>
{/if}
