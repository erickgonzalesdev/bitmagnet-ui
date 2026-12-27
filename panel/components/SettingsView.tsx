"use client";

import { useEffect, useState, type FormEvent } from "react";
import type {
  AppearanceSettings,
  Client,
  SettingsPatch,
  SettingsView as SettingsData,
} from "@bitmagnet/api";
import { Busy, Button, ErrorMessage, Field, Input, Select } from "@bitmagnet/ui";
import {
  COLOR_LABELS,
  COLOR_OPTIONS,
  colorPickerValue,
  DEFAULT_APPEARANCE,
  FONT_LABELS,
  FONT_OPTIONS,
  normalizeAppearance,
  THEME_NAMES,
} from "@bitmagnet/ui/theme";

type SecretName =
  | "prowlarrApiKey"
  | "qbittorrentPassword"
  | "slskdApiKey"
  | "jellyfinApiKey"
  | "annasArchiveApiKey"
  | "annasArchiveCookie";

type FormState = {
  bitmagnetUrl: string;
  prowlarrUrl: string;
  prowlarrApiKey: string;
  qbittorrentUrl: string;
  qbittorrentUsername: string;
  qbittorrentPassword: string;
  slskdUrl: string;
  slskdApiKey: string;
  jellyfinUrl: string;
  jellyfinApiKey: string;
  jellyfinUserId: string;
  jellyfinUserName: string;
  annasArchiveUrl: string;
  annasArchiveApiKey: string;
  annasArchiveCookie: string;
  libgenUrl: string;
  libgenSearchPath: string;
  booksDir: string;
  bookSourcePriority: string;
};

const emptyClears: Record<SecretName, boolean> = {
  prowlarrApiKey: false,
  qbittorrentPassword: false,
  slskdApiKey: false,
  jellyfinApiKey: false,
  annasArchiveApiKey: false,
  annasArchiveCookie: false,
};

function formFromView(view: SettingsData): FormState {
  return {
    bitmagnetUrl: view.bitmagnetUrl,
    prowlarrUrl: view.prowlarrUrl,
    prowlarrApiKey: "",
    qbittorrentUrl: view.qbittorrentUrl,
    qbittorrentUsername: view.qbittorrentUsername,
    qbittorrentPassword: "",
    slskdUrl: view.slskdUrl,
    slskdApiKey: "",
    jellyfinUrl: view.jellyfinUrl,
    jellyfinApiKey: "",
    jellyfinUserId: view.jellyfinUserId,
    jellyfinUserName: view.jellyfinUserName,
    annasArchiveUrl: view.annasArchiveUrl,
    annasArchiveApiKey: "",
    annasArchiveCookie: "",
    libgenUrl: view.libgenUrl,
    libgenSearchPath: view.libgenSearchPath,
    booksDir: view.booksDir,
    bookSourcePriority: view.bookSourcePriority,
  };
}

function buildPatch(initial: FormState, form: FormState, clears: Record<SecretName, boolean>): SettingsPatch {
  const patch: SettingsPatch = {};
  const textFields: (keyof FormState)[] = [
    "bitmagnetUrl",
    "prowlarrUrl",
    "qbittorrentUrl",
    "qbittorrentUsername",
    "slskdUrl",
    "jellyfinUrl",
    "jellyfinUserId",
    "jellyfinUserName",
    "annasArchiveUrl",
    "libgenUrl",
    "libgenSearchPath",
    "booksDir",
    "bookSourcePriority",
  ];
  for (const key of textFields) {
    if (form[key] !== initial[key]) {
      (patch as Record<string, unknown>)[key] = form[key];
    }
  }
  const secrets: SecretName[] = [
    "prowlarrApiKey",
    "qbittorrentPassword",
    "slskdApiKey",
    "jellyfinApiKey",
    "annasArchiveApiKey",
    "annasArchiveCookie",
  ];
  const clearSecrets: string[] = [];
  for (const key of secrets) {
    if (clears[key]) clearSecrets.push(key);
    else if (form[key]) (patch as Record<string, unknown>)[key] = form[key];
  }
  if (clearSecrets.length) patch.clearSecrets = clearSecrets;
  return patch;
}

export function SettingsView({
  client,
  onUpdated,
}: {
  client: Client;
  onUpdated?: (view?: SettingsData) => void;
}) {
  const [view, setView] = useState<SettingsData | null>(null);
  const [initial, setInitial] = useState<FormState | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [appearance, setAppearance] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);
  const [initialAppearance, setInitialAppearance] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);
  const [clears, setClears] = useState<Record<SecretName, boolean>>({ ...emptyClears });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void client.fetchSettings().then((res) => {
      if (!active) return;
      if (res.ok) {
        const next = formFromView(res.data);
        const nextAppearance = normalizeAppearance(res.data.appearance);
        setView(res.data);
        setInitial(next);
        setForm(next);
        setAppearance(nextAppearance);
        setInitialAppearance(nextAppearance);
        setClears({ ...emptyClears });
      } else {
        setError(res.error.message);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [client, refresh]);

  function field(key: keyof FormState) {
    return form?.[key] ?? "";
  }

  function update(key: keyof FormState, value: string) {
    setForm((current) => (current ? { ...current, [key]: value } : current));
  }

  function updateSecret(key: SecretName, value: string) {
    setForm((current) => (current ? { ...current, [key]: value } : current));
    if (value) setClears((current) => ({ ...current, [key]: false }));
  }

  function toggleClear(key: SecretName, checked: boolean) {
    setClears((current) => ({ ...current, [key]: checked }));
    if (checked) {
      setForm((current) => (current ? { ...current, [key]: "" } : current));
    }
  }

  function updateColor(token: string, value: string) {
    setAppearance((current) => {
      const colors = { ...current.colors };
      if (value.trim()) colors[token] = value.trim();
      else delete colors[token];
      return { ...current, colors };
    });
  }

  function updateFont(key: string, value: string) {
    setAppearance((current) => {
      const fonts = { ...current.fonts };
      if (value.trim()) fonts[key] = value.trim();
      else delete fonts[key];
      return { ...current, fonts };
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!initial || !form || !view) return;
    const patch = buildPatch(initial, form, clears);
    if (JSON.stringify(appearance) !== JSON.stringify(initialAppearance)) {
      patch.appearance = appearance;
    }
    if (Object.keys(patch).length === 0) {
      setNotice("No changes to save.");
      setActionError(null);
      return;
    }
    setSaving(true);
    setActionError(null);
    setNotice(null);
    const res = await client.updateSettings(patch);
    setSaving(false);
    if (!res.ok) {
      setActionError(res.error.message);
      return;
    }
    const next = formFromView(res.data);
    const nextAppearance = normalizeAppearance(res.data.appearance);
    setView(res.data);
    setInitial(next);
    setForm(next);
    setAppearance(nextAppearance);
    setInitialAppearance(nextAppearance);
    setClears({ ...emptyClears });
    setNotice("Settings saved. Changes applied live.");
    onUpdated?.(res.data);
  }

  async function reset() {
    setResetting(true);
    setActionError(null);
    setNotice(null);
    const res = await client.resetSettings();
    setResetting(false);
    setConfirmReset(false);
    if (!res.ok) {
      setActionError(res.error.message);
      return;
    }
    const next = formFromView(res.data);
    const nextAppearance = normalizeAppearance(res.data.appearance);
    setView(res.data);
    setInitial(next);
    setForm(next);
    setAppearance(nextAppearance);
    setInitialAppearance(nextAppearance);
    setClears({ ...emptyClears });
    setNotice("Settings reset to environment defaults.");
    onUpdated?.(res.data);
  }

  if (error && !view) {
    return (
      <div className="notice" role="alert">
        <ErrorMessage>{error}</ErrorMessage>
        <button type="button" className="inline-btn" onClick={() => setRefresh((value) => value + 1)}>
          Retry
        </button>
      </div>
    );
  }
  if (!view || !form || loading) {
    return <Busy />;
  }

  const secretField = (
    label: string,
    id: string,
    key: SecretName,
    isSet: boolean,
    placeholder = "Leave blank to keep current",
  ) => (
    <div className="settings-secret">
      <Field htmlFor={id}>{label}</Field>
      <Input
        id={id}
        type="password"
        autoComplete="new-password"
        value={field(key)}
        disabled={clears[key]}
        placeholder={isSet ? "•••••••• saved" : placeholder}
        onChange={(event) => updateSecret(key, event.target.value)}
      />
      <label className="settings-clear">
        <input
          type="checkbox"
          checked={clears[key]}
          onChange={(event) => toggleClear(key, event.target.checked)}
        />
        <span>{isSet ? "Set" : "Not set"} · clear</span>
      </label>
    </div>
  );

  return (
    <form className="settings-form" onSubmit={save}>
      {actionError ? (
        <div className="notice" role="alert">
          <ErrorMessage>{actionError}</ErrorMessage>
        </div>
      ) : null}
      {notice ? (
        <div className="notice" role="status">
          <span>{notice}</span>
        </div>
      ) : null}

      <section className="settings-section">
        <div className="section-head">
          <h2 className="dash-head">Instance</h2>
          <span className="chip">
            {view.storedOverrides ? "Saved overrides active" : "Environment defaults"}
          </span>
        </div>
        <div className="settings-grid">
          <div className="settings-field span-all">
            <Field htmlFor="setting-bitmagnet-url">Bitmagnet URL</Field>
            <Input
              id="setting-bitmagnet-url"
              value={form.bitmagnetUrl}
              onChange={(event) => update("bitmagnetUrl", event.target.value)}
              placeholder="http://127.0.0.1:3333"
            />
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="section-head">
          <h2 className="dash-head">Appearance</h2>
          <Button
            variant="quiet"
            onClick={() =>
              setAppearance({ ...DEFAULT_APPEARANCE, colors: {}, fonts: {} })
            }
          >
            Reset appearance
          </Button>
        </div>
        <div className="settings-grid">
          <div className="settings-field">
            <Field htmlFor="setting-theme">Theme</Field>
            <Select
              id="setting-theme"
              value={appearance.theme}
              onChange={(event) =>
                setAppearance((current) => ({ ...current, theme: event.target.value }))
              }
            >
              {THEME_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
          {FONT_OPTIONS.map((key) => (
            <div className="settings-field" key={key}>
              <Field htmlFor={`setting-font-${key}`}>{FONT_LABELS[key]}</Field>
              <Input
                id={`setting-font-${key}`}
                value={appearance.fonts[key] ?? ""}
                placeholder={key === "size" ? "16px" : "Theme default"}
                onChange={(event) => updateFont(key, event.target.value)}
              />
            </div>
          ))}
          <div className="settings-field span-all">
            <details className="settings-details">
              <summary>Custom colors ({COLOR_OPTIONS.length} overrides)</summary>
              <div className="settings-grid settings-colors">
                {COLOR_OPTIONS.map((token) => (
                  <div className="settings-field" key={token}>
                    <Field htmlFor={`setting-color-${token}`}>{COLOR_LABELS[token]}</Field>
                    <div className="settings-color-row">
                      <input
                        type="color"
                        aria-label={`${COLOR_LABELS[token]} color picker`}
                        value={colorPickerValue(appearance, token)}
                        onChange={(event) => updateColor(token, event.target.value)}
                      />
                      <Input
                        id={`setting-color-${token}`}
                        value={appearance.colors[token] ?? ""}
                        placeholder={`Theme default (--${token})`}
                        onChange={(event) => updateColor(token, event.target.value)}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="muted settings-note">
                Leave blank to inherit the selected theme. Colors accept CSS color values such as #1a1b26 or
                rgb(20, 20, 20).
              </p>
            </details>
          </div>
        </div>
      </section>

      <section className="settings-section">
        <h2 className="dash-head">Prowlarr</h2>
        <div className="settings-grid">
          <div className="settings-field">
            <Field htmlFor="setting-prowlarr-url">Prowlarr URL</Field>
            <Input
              id="setting-prowlarr-url"
              value={form.prowlarrUrl}
              onChange={(event) => update("prowlarrUrl", event.target.value)}
              placeholder="http://127.0.0.1:9696"
            />
          </div>
          {secretField("Prowlarr API key", "setting-prowlarr-key", "prowlarrApiKey", view.prowlarrApiKeySet)}
        </div>
      </section>

      <section className="settings-section">
        <h2 className="dash-head">qBittorrent</h2>
        <div className="settings-grid">
          <div className="settings-field">
            <Field htmlFor="setting-qbit-url">qBittorrent URL</Field>
            <Input
              id="setting-qbit-url"
              value={form.qbittorrentUrl}
              onChange={(event) => update("qbittorrentUrl", event.target.value)}
              placeholder="http://127.0.0.1:8080"
            />
          </div>
          <div className="settings-field">
            <Field htmlFor="setting-qbit-user">qBittorrent username</Field>
            <Input
              id="setting-qbit-user"
              value={form.qbittorrentUsername}
              onChange={(event) => update("qbittorrentUsername", event.target.value)}
              autoComplete="username"
            />
          </div>
          {secretField(
            "qBittorrent password",
            "setting-qbit-password",
            "qbittorrentPassword",
            view.qbittorrentPasswordSet,
          )}
        </div>
      </section>

      <section className="settings-section">
        <h2 className="dash-head">Soulseek (slskd)</h2>
        <div className="settings-grid">
          <div className="settings-field">
            <Field htmlFor="setting-slskd-url">slskd URL</Field>
            <Input
              id="setting-slskd-url"
              value={form.slskdUrl}
              onChange={(event) => update("slskdUrl", event.target.value)}
              placeholder="http://127.0.0.1:5030"
            />
          </div>
          {secretField("slskd API key", "setting-slskd-key", "slskdApiKey", view.slskdApiKeySet)}
        </div>
      </section>

      <section className="settings-section">
        <h2 className="dash-head">Jellyfin</h2>
        <div className="settings-grid">
          <div className="settings-field">
            <Field htmlFor="setting-jellyfin-url">Jellyfin URL</Field>
            <Input
              id="setting-jellyfin-url"
              value={form.jellyfinUrl}
              onChange={(event) => update("jellyfinUrl", event.target.value)}
              placeholder="http://127.0.0.1:8096"
            />
          </div>
          {secretField("Jellyfin API key", "setting-jellyfin-key", "jellyfinApiKey", view.jellyfinApiKeySet)}
          <div className="settings-field">
            <Field htmlFor="setting-jellyfin-user-id">Jellyfin user ID</Field>
            <Input
              id="setting-jellyfin-user-id"
              value={form.jellyfinUserId}
              onChange={(event) => update("jellyfinUserId", event.target.value)}
            />
          </div>
          <div className="settings-field">
            <Field htmlFor="setting-jellyfin-user-name">Jellyfin user name</Field>
            <Input
              id="setting-jellyfin-user-name"
              value={form.jellyfinUserName}
              onChange={(event) => update("jellyfinUserName", event.target.value)}
            />
          </div>
        </div>
      </section>

      <section className="settings-section">
        <h2 className="dash-head">Books</h2>
        <div className="settings-grid">
          <div className="settings-field">
            <Field htmlFor="setting-annas-url">Anna’s Archive URL</Field>
            <Input
              id="setting-annas-url"
              value={form.annasArchiveUrl}
              onChange={(event) => update("annasArchiveUrl", event.target.value)}
            />
          </div>
          {secretField(
            "Anna’s Archive API key",
            "setting-annas-key",
            "annasArchiveApiKey",
            view.annasArchiveApiKeySet,
          )}
          {secretField(
            "Anna’s Archive cookie",
            "setting-annas-cookie",
            "annasArchiveCookie",
            view.annasArchiveCookieSet,
          )}
          <div className="settings-field">
            <Field htmlFor="setting-libgen-url">LibGen URL</Field>
            <Input
              id="setting-libgen-url"
              value={form.libgenUrl}
              onChange={(event) => update("libgenUrl", event.target.value)}
            />
          </div>
          <div className="settings-field">
            <Field htmlFor="setting-libgen-path">LibGen search path</Field>
            <Input
              id="setting-libgen-path"
              value={form.libgenSearchPath}
              onChange={(event) => update("libgenSearchPath", event.target.value)}
              placeholder="/index.php"
            />
          </div>
          <div className="settings-field">
            <Field htmlFor="setting-books-dir">Books directory</Field>
            <Input
              id="setting-books-dir"
              value={form.booksDir}
              onChange={(event) => update("booksDir", event.target.value)}
              placeholder="/data/books"
            />
          </div>
          <div className="settings-field">
            <Field htmlFor="setting-book-priority">Book source priority</Field>
            <Select
              id="setting-book-priority"
              value={form.bookSourcePriority}
              onChange={(event) => update("bookSourcePriority", event.target.value)}
            >
              <option value="annas,libgen">Anna’s Archive, then LibGen</option>
              <option value="libgen,annas">LibGen, then Anna’s Archive</option>
            </Select>
          </div>
        </div>
      </section>

      <div className="settings-actions">
        <Button type="submit" variant="primary" disabled={saving || resetting}>
          {saving ? "Saving…" : "Save settings"}
        </Button>
        {confirmReset ? (
          <>
            <Button variant="destructive" disabled={resetting || saving} onClick={() => void reset()}>
              {resetting ? "Resetting…" : "Confirm reset"}
            </Button>
            <Button variant="quiet" disabled={resetting} onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button
            variant="quiet"
            disabled={saving || resetting}
            onClick={() => setConfirmReset(true)}
          >
            Reset to environment defaults
          </Button>
        )}
      </div>
      <p className="muted settings-note">
        Changes apply live without restarting. Saved values override environment variables; reset removes the
        saved settings file and returns to environment configuration. Leave secret fields blank to keep current
        values.
      </p>
    </form>
  );
}
