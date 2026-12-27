use std::{
    collections::BTreeMap,
    io::Write,
    path::{Path, PathBuf},
    sync::Arc,
};

#[cfg(unix)]
use std::os::unix::fs::OpenOptionsExt;

use bitmagnet_ui_core::{AnnasArchive, Jellyfin, Libgen, Prowlarr, Qbittorrent, Slskd, Upstream};
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;
use url::Url;

use crate::library::Library;
use crate::{parse_book_priority, Providers, DEFAULT_UPSTREAM};

pub const THEME_NAMES: &[&str] = &[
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
];

pub const COLOR_OPTIONS: &[&str] = &[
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
];

pub const FONT_OPTIONS: &[&str] = &["default", "monospace", "size"];

fn default_theme() -> String {
    "default".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Appearance {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default)]
    pub colors: BTreeMap<String, String>,
    #[serde(default)]
    pub fonts: BTreeMap<String, String>,
}

impl Default for Appearance {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            colors: BTreeMap::new(),
            fonts: BTreeMap::new(),
        }
    }
}

fn normalize_theme(raw: &str) -> Option<String> {
    let cleaned = raw.trim().to_ascii_lowercase();
    if cleaned.is_empty() {
        return Some(default_theme());
    }
    THEME_NAMES.contains(&cleaned.as_str()).then_some(cleaned)
}

fn normalize_color_value(raw: &str) -> Result<String, String> {
    let value = raw.trim();
    if value.is_empty() {
        return Err("must not be empty".to_string());
    }
    if value.chars().count() > 64 {
        return Err("is too long".to_string());
    }
    let safe = value.chars().all(|ch| {
        ch.is_ascii_alphanumeric()
            || matches!(ch, '#' | '%' | '(' | ')' | ',' | '.' | '/' | ' ' | '-' | '+')
    });
    if !safe {
        return Err("contains unsupported characters".to_string());
    }
    Ok(value.to_string())
}

fn normalize_font_value(key: &str, raw: &str) -> Result<String, String> {
    let value = raw.trim();
    if value.is_empty() {
        return Err("must not be empty".to_string());
    }
    if key == "size" {
        if value.len() > 16 {
            return Err("is too long".to_string());
        }
        let valid_unit = ["px", "pt", "%", "rem", "em"]
            .iter()
            .any(|unit| value.ends_with(unit));
        let number = value.trim_end_matches(|ch: char| ch.is_ascii_alphabetic() || ch == '%');
        let parsed = number.parse::<f32>().ok();
        if !valid_unit || number.is_empty() || !matches!(parsed, Some(amount) if amount.is_finite() && amount > 0.0 && amount <= 200.0) {
            return Err("must be a positive length like 14px or 100%".to_string());
        }
        return Ok(value.to_string());
    }
    if value.chars().count() > 200 {
        return Err("is too long".to_string());
    }
    let safe = value.chars().all(|ch| {
        ch.is_ascii_alphanumeric()
            || matches!(ch, ' ' | ',' | '-' | '_' | '.' | '\'' | '"' | '+' | '#')
    });
    if !safe {
        return Err("contains unsupported characters".to_string());
    }
    Ok(value.to_string())
}

fn validate_colors(map: BTreeMap<String, String>) -> Result<BTreeMap<String, String>, String> {
    let mut result = BTreeMap::new();
    for (key, raw) in map {
        if !COLOR_OPTIONS.contains(&key.as_str()) {
            return Err(format!("unknown color option: colors.{key}"));
        }
        let value = normalize_color_value(&raw).map_err(|err| format!("colors.{key}: {err}"))?;
        result.insert(key, value);
    }
    Ok(result)
}

fn validate_fonts(map: BTreeMap<String, String>) -> Result<BTreeMap<String, String>, String> {
    let mut result = BTreeMap::new();
    for (key, raw) in map {
        if !FONT_OPTIONS.contains(&key.as_str()) {
            return Err(format!("unknown font option: fonts.{key}"));
        }
        let value = normalize_font_value(&key, &raw).map_err(|err| format!("fonts.{key}: {err}"))?;
        result.insert(key, value);
    }
    Ok(result)
}

impl Appearance {
    pub fn sanitized(self) -> Self {
        let theme = normalize_theme(&self.theme).unwrap_or_else(default_theme);
        let colors = self
            .colors
            .into_iter()
            .filter(|(key, _)| COLOR_OPTIONS.contains(&key.as_str()))
            .filter_map(|(key, raw)| normalize_color_value(&raw).ok().map(|value| (key, value)))
            .collect();
        let fonts = self
            .fonts
            .into_iter()
            .filter(|(key, _)| FONT_OPTIONS.contains(&key.as_str()))
            .filter_map(|(key, raw)| normalize_font_value(&key, &raw).ok().map(|value| (key, value)))
            .collect();
        Self { theme, colors, fonts }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearancePatch {
    #[serde(default)]
    pub theme: Option<String>,
    #[serde(default)]
    pub colors: Option<BTreeMap<String, String>>,
    #[serde(default)]
    pub fonts: Option<BTreeMap<String, String>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bitmagnet_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prowlarr_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prowlarr_api_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub qbittorrent_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub qbittorrent_username: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub qbittorrent_password: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slskd_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slskd_api_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jellyfin_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jellyfin_api_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jellyfin_user_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jellyfin_user_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub annas_archive_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub annas_archive_api_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub annas_archive_cookie: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub libgen_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub libgen_search_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub books_dir: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub book_source_priority: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub appearance: Option<Appearance>,
}

#[derive(Debug, Clone)]
pub struct Settings {
    pub bitmagnet_url: String,
    pub prowlarr_url: String,
    pub prowlarr_api_key: String,
    pub qbittorrent_url: String,
    pub qbittorrent_username: String,
    pub qbittorrent_password: String,
    pub slskd_url: String,
    pub slskd_api_key: String,
    pub jellyfin_url: String,
    pub jellyfin_api_key: String,
    pub jellyfin_user_id: String,
    pub jellyfin_user_name: String,
    pub annas_archive_url: String,
    pub annas_archive_api_key: String,
    pub annas_archive_cookie: String,
    pub libgen_url: String,
    pub libgen_search_path: String,
    pub books_dir: String,
    pub book_source_priority: String,
    pub appearance: Appearance,
}

fn env_value(name: &str) -> String {
    std::env::var(name)
        .unwrap_or_default()
        .trim()
        .to_string()
}

fn pick(
    stored: Option<&StoredSettings>,
    get: impl Fn(&StoredSettings) -> Option<&String>,
    env_names: &[&str],
    fallback: &str,
) -> String {
    if let Some(stored) = stored {
        if let Some(value) = get(stored) {
            return value.trim().to_string();
        }
    }
    for env_name in env_names {
        let value = env_value(env_name);
        if !value.is_empty() {
            return value;
        }
    }
    fallback.to_string()
}

impl Settings {
    pub fn from_env() -> Self {
        Self::from_env_and_stored(None)
    }

    pub fn from_env_and_stored(stored: Option<&StoredSettings>) -> Self {
        let bitmagnet_url = pick(
            stored,
            |value| value.bitmagnet_url.as_ref(),
            &["BITMAGNET_URL"],
            DEFAULT_UPSTREAM,
        );
        let bitmagnet_url = if bitmagnet_url.is_empty() {
            DEFAULT_UPSTREAM.to_string()
        } else {
            bitmagnet_url
        };
        let priority_raw = pick(
            stored,
            |value| value.book_source_priority.as_ref(),
            &["BOOK_SOURCE_PRIORITY"],
            "",
        );
        let priority = if priority_raw.is_empty() {
            parse_book_priority(None)
        } else {
            let trimmed = priority_raw.trim();
            let parsed = parse_book_priority(Some(trimmed));
            if trimmed.contains("annas") || trimmed.contains("libgen") {
                parsed
            } else {
                parse_book_priority(None)
            }
        };
        Self {
            bitmagnet_url,
            prowlarr_url: pick(
                stored,
                |value| value.prowlarr_url.as_ref(),
                &["PROWLARR_URL"],
                "",
            ),
            prowlarr_api_key: pick(
                stored,
                |value| value.prowlarr_api_key.as_ref(),
                &["PROWLARR_API_KEY"],
                "",
            ),
            qbittorrent_url: pick(
                stored,
                |value| value.qbittorrent_url.as_ref(),
                &["QBITTORRENT_URL"],
                "",
            ),
            qbittorrent_username: pick(
                stored,
                |value| value.qbittorrent_username.as_ref(),
                &["QBITTORRENT_USERNAME"],
                "",
            ),
            qbittorrent_password: pick(
                stored,
                |value| value.qbittorrent_password.as_ref(),
                &["QBITTORRENT_PASSWORD"],
                "",
            ),
            slskd_url: pick(
                stored,
                |value| value.slskd_url.as_ref(),
                &["SLSKD_URL"],
                "",
            ),
            slskd_api_key: pick(
                stored,
                |value| value.slskd_api_key.as_ref(),
                &["SLSKD_API_KEY"],
                "",
            ),
            jellyfin_url: pick(
                stored,
                |value| value.jellyfin_url.as_ref(),
                &["JELLYFIN_URL"],
                "",
            ),
            jellyfin_api_key: pick(
                stored,
                |value| value.jellyfin_api_key.as_ref(),
                &["JELLYFIN_API_KEY"],
                "",
            ),
            jellyfin_user_id: pick(
                stored,
                |value| value.jellyfin_user_id.as_ref(),
                &["JELLYFIN_USER_ID"],
                "",
            ),
            jellyfin_user_name: pick(
                stored,
                |value| value.jellyfin_user_name.as_ref(),
                &["JELLYFIN_USER_NAME"],
                "",
            ),
            annas_archive_url: pick(
                stored,
                |value| value.annas_archive_url.as_ref(),
                &["ANNAS_ARCHIVE_URL"],
                "",
            ),
            annas_archive_api_key: pick(
                stored,
                |value| value.annas_archive_api_key.as_ref(),
                &["ANNAS_ARCHIVE_API_KEY", "ANNAS_SECRET_KEY"],
                "",
            ),
            annas_archive_cookie: pick(
                stored,
                |value| value.annas_archive_cookie.as_ref(),
                &["ANNAS_ARCHIVE_COOKIE"],
                "",
            ),
            libgen_url: pick(
                stored,
                |value| value.libgen_url.as_ref(),
                &["LIBGEN_URL"],
                "",
            ),
            libgen_search_path: pick(
                stored,
                |value| value.libgen_search_path.as_ref(),
                &["LIBGEN_SEARCH_PATH"],
                "",
            ),
            books_dir: pick(
                stored,
                |value| value.books_dir.as_ref(),
                &["BOOKS_DIR"],
                "",
            ),
            book_source_priority: priority.join(","),
            appearance: stored
                .and_then(|value| value.appearance.clone())
                .unwrap_or_default()
                .sanitized(),
        }
    }

    pub fn upstream(&self) -> Upstream {
        let base = if self.bitmagnet_url.trim().is_empty() {
            DEFAULT_UPSTREAM
        } else {
            self.bitmagnet_url.trim()
        };
        Upstream::new(base)
    }

    pub fn providers(&self) -> Providers {
        let prowlarr = if !self.prowlarr_url.is_empty() && !self.prowlarr_api_key.is_empty() {
            Some(Prowlarr::new(&self.prowlarr_url, &self.prowlarr_api_key))
        } else {
            None
        };
        let qbittorrent = if !self.qbittorrent_url.is_empty() {
            Some(Qbittorrent::new(
                &self.qbittorrent_url,
                &self.qbittorrent_username,
                &self.qbittorrent_password,
            ))
        } else {
            None
        };
        let soulseek = if !self.slskd_url.is_empty() {
            Some(Slskd::new(&self.slskd_url, &self.slskd_api_key))
        } else {
            None
        };
        let jellyfin = if !self.jellyfin_url.is_empty() && !self.jellyfin_api_key.is_empty() {
            Some(
                Jellyfin::new(&self.jellyfin_url, &self.jellyfin_api_key).with_user(
                    Some(self.jellyfin_user_id.as_str()).filter(|value| !value.is_empty()),
                    Some(self.jellyfin_user_name.as_str()).filter(|value| !value.is_empty()),
                ),
            )
        } else {
            None
        };
        let annas_archive = if !self.annas_archive_url.is_empty() {
            let key = if self.annas_archive_api_key.is_empty() {
                None
            } else {
                Some(self.annas_archive_api_key.as_str())
            };
            let cookie = if self.annas_archive_cookie.is_empty() {
                None
            } else {
                Some(self.annas_archive_cookie.as_str())
            };
            Some(AnnasArchive::new(&self.annas_archive_url, key, cookie))
        } else {
            None
        };
        let libgen = if !self.libgen_url.is_empty() {
            let path = if self.libgen_search_path.is_empty() {
                None
            } else {
                Some(self.libgen_search_path.as_str())
            };
            Some(Libgen::new(&self.libgen_url, path))
        } else {
            None
        };
        let library = if !self.books_dir.is_empty() {
            Some(Library::new(self.books_dir.clone()))
        } else {
            None
        };
        let book_priority = parse_book_priority(Some(&self.book_source_priority));
        Providers {
            prowlarr,
            qbittorrent,
            soulseek,
            jellyfin,
            annas_archive,
            libgen,
            library,
            book_priority,
        }
    }

    pub fn view(&self, stored_overrides: bool) -> SettingsView {
        SettingsView {
            bitmagnet_url: self.bitmagnet_url.clone(),
            prowlarr_url: self.prowlarr_url.clone(),
            prowlarr_api_key_set: !self.prowlarr_api_key.is_empty(),
            qbittorrent_url: self.qbittorrent_url.clone(),
            qbittorrent_username: self.qbittorrent_username.clone(),
            qbittorrent_password_set: !self.qbittorrent_password.is_empty(),
            slskd_url: self.slskd_url.clone(),
            slskd_api_key_set: !self.slskd_api_key.is_empty(),
            jellyfin_url: self.jellyfin_url.clone(),
            jellyfin_api_key_set: !self.jellyfin_api_key.is_empty(),
            jellyfin_user_id: self.jellyfin_user_id.clone(),
            jellyfin_user_name: self.jellyfin_user_name.clone(),
            annas_archive_url: self.annas_archive_url.clone(),
            annas_archive_api_key_set: !self.annas_archive_api_key.is_empty(),
            annas_archive_cookie_set: !self.annas_archive_cookie.is_empty(),
            libgen_url: self.libgen_url.clone(),
            libgen_search_path: self.libgen_search_path.clone(),
            books_dir: self.books_dir.clone(),
            book_source_priority: self.book_source_priority.clone(),
            appearance: self.appearance.clone(),
            stored_overrides,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    pub bitmagnet_url: String,
    pub prowlarr_url: String,
    pub prowlarr_api_key_set: bool,
    pub qbittorrent_url: String,
    pub qbittorrent_username: String,
    pub qbittorrent_password_set: bool,
    pub slskd_url: String,
    pub slskd_api_key_set: bool,
    pub jellyfin_url: String,
    pub jellyfin_api_key_set: bool,
    pub jellyfin_user_id: String,
    pub jellyfin_user_name: String,
    pub annas_archive_url: String,
    pub annas_archive_api_key_set: bool,
    pub annas_archive_cookie_set: bool,
    pub libgen_url: String,
    pub libgen_search_path: String,
    pub books_dir: String,
    pub book_source_priority: String,
    pub appearance: Appearance,
    pub stored_overrides: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    #[serde(default)]
    pub bitmagnet_url: Option<String>,
    #[serde(default)]
    pub prowlarr_url: Option<String>,
    #[serde(default)]
    pub prowlarr_api_key: Option<String>,
    #[serde(default)]
    pub qbittorrent_url: Option<String>,
    #[serde(default)]
    pub qbittorrent_username: Option<String>,
    #[serde(default)]
    pub qbittorrent_password: Option<String>,
    #[serde(default)]
    pub slskd_url: Option<String>,
    #[serde(default)]
    pub slskd_api_key: Option<String>,
    #[serde(default)]
    pub jellyfin_url: Option<String>,
    #[serde(default)]
    pub jellyfin_api_key: Option<String>,
    #[serde(default)]
    pub jellyfin_user_id: Option<String>,
    #[serde(default)]
    pub jellyfin_user_name: Option<String>,
    #[serde(default)]
    pub annas_archive_url: Option<String>,
    #[serde(default)]
    pub annas_archive_api_key: Option<String>,
    #[serde(default)]
    pub annas_archive_cookie: Option<String>,
    #[serde(default)]
    pub libgen_url: Option<String>,
    #[serde(default)]
    pub libgen_search_path: Option<String>,
    #[serde(default)]
    pub books_dir: Option<String>,
    #[serde(default)]
    pub book_source_priority: Option<String>,
    #[serde(default)]
    pub appearance: Option<AppearancePatch>,
    #[serde(default)]
    pub clear_secrets: Vec<String>,
}

fn validate_url(name: &str, value: &str, required: bool) -> Result<(), String> {
    if value.is_empty() {
        if required {
            return Err(format!("{name} is required"));
        }
        return Ok(());
    }
    if value.chars().count() > 2048 {
        return Err(format!("{name} is too long"));
    }
    if value.chars().any(|ch| ch.is_control()) {
        return Err(format!("{name} contains invalid control characters"));
    }
    let parsed = Url::parse(value).map_err(|_| format!("{name} must be a valid http(s) URL"))?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err(format!("{name} must be a valid http(s) URL"));
    }
    Ok(())
}

fn validate_text(name: &str, value: &str, max_len: usize, allow_newlines: bool) -> Result<(), String> {
    if value.chars().count() > max_len {
        return Err(format!("{name} is too long"));
    }
    let invalid = value
        .chars()
        .any(|ch| ch.is_control() && !(allow_newlines && matches!(ch, '\n' | '\r' | '\t')));
    if invalid {
        return Err(format!("{name} contains invalid control characters"));
    }
    Ok(())
}

fn set_optional(
    target: &mut Option<String>,
    name: &str,
    incoming: Option<String>,
    max_len: usize,
) -> Result<(), String> {
    if let Some(value) = incoming {
        let cleaned = value.trim().to_string();
        validate_text(name, &cleaned, max_len, false)?;
        *target = Some(cleaned);
    }
    Ok(())
}

impl StoredSettings {
    pub fn apply_patch(&mut self, patch: SettingsPatch) -> Result<(), String> {
        let known_secrets = [
            "prowlarrApiKey",
            "qbittorrentPassword",
            "slskdApiKey",
            "jellyfinApiKey",
            "annasArchiveApiKey",
            "annasArchiveCookie",
        ];
        for name in &patch.clear_secrets {
            if !known_secrets.contains(&name.as_str()) {
                return Err(format!("unknown secret field: {name}"));
            }
        }
        if let Some(value) = patch.bitmagnet_url {
            let cleaned = value.trim().to_string();
            validate_url("bitmagnetUrl", &cleaned, true)?;
            self.bitmagnet_url = Some(cleaned);
        }
        if let Some(value) = patch.prowlarr_url {
            let cleaned = value.trim().to_string();
            validate_url("prowlarrUrl", &cleaned, false)?;
            self.prowlarr_url = Some(cleaned);
        }
        if let Some(value) = patch.qbittorrent_url {
            let cleaned = value.trim().to_string();
            validate_url("qbittorrentUrl", &cleaned, false)?;
            self.qbittorrent_url = Some(cleaned);
        }
        if let Some(value) = patch.slskd_url {
            let cleaned = value.trim().to_string();
            validate_url("slskdUrl", &cleaned, false)?;
            self.slskd_url = Some(cleaned);
        }
        if let Some(value) = patch.jellyfin_url {
            let cleaned = value.trim().to_string();
            validate_url("jellyfinUrl", &cleaned, false)?;
            self.jellyfin_url = Some(cleaned);
        }
        if let Some(value) = patch.annas_archive_url {
            let cleaned = value.trim().to_string();
            validate_url("annasArchiveUrl", &cleaned, false)?;
            self.annas_archive_url = Some(cleaned);
        }
        if let Some(value) = patch.libgen_url {
            let cleaned = value.trim().to_string();
            validate_url("libgenUrl", &cleaned, false)?;
            self.libgen_url = Some(cleaned);
        }
        set_optional(&mut self.qbittorrent_username, "qbittorrentUsername", patch.qbittorrent_username, 256)?;
        set_optional(&mut self.jellyfin_user_id, "jellyfinUserId", patch.jellyfin_user_id, 256)?;
        set_optional(&mut self.jellyfin_user_name, "jellyfinUserName", patch.jellyfin_user_name, 256)?;
        set_optional(&mut self.libgen_search_path, "libgenSearchPath", patch.libgen_search_path, 256)?;
        if let Some(value) = patch.books_dir {
            let cleaned = value.trim().to_string();
            validate_text("booksDir", &cleaned, 1024, false)?;
            self.books_dir = Some(cleaned);
        }
        if let Some(value) = patch.book_source_priority {
            let trimmed = value.trim();
            let normalized = parse_book_priority(if trimmed.is_empty() { None } else { Some(trimmed) });
            let tokens: Vec<String> = trimmed
                .split(',')
                .map(str::trim)
                .filter(|token| !token.is_empty())
                .map(|token| token.to_ascii_lowercase().replace(['-', '_'], ""))
                .collect();
            for token in &tokens {
                if !matches!(token.as_str(), "annas" | "annasarchive" | "libgen") {
                    return Err("bookSourcePriority must contain only annas and/or libgen".to_string());
                }
            }
            self.book_source_priority = Some(normalized.join(","));
        }
        if self.book_source_priority.as_deref().map(str::trim).unwrap_or("").is_empty() {
            self.book_source_priority = Some("annas,libgen".to_string());
        }
        if let Some(patch_appearance) = patch.appearance {
            let mut appearance = self.appearance.clone().unwrap_or_default();
            if let Some(theme) = patch_appearance.theme {
                appearance.theme = normalize_theme(&theme)
                    .ok_or_else(|| format!("unknown theme: {}", theme.trim()))?;
            }
            if let Some(colors) = patch_appearance.colors {
                appearance.colors = validate_colors(colors)?;
            }
            if let Some(fonts) = patch_appearance.fonts {
                appearance.fonts = validate_fonts(fonts)?;
            }
            self.appearance = Some(appearance);
        }

        let set_secret = |target: &mut Option<String>, name: &str, incoming: Option<String>, max_len: usize| -> Result<(), String> {
            if patch.clear_secrets.iter().any(|item| item == name) {
                *target = Some(String::new());
                return Ok(());
            }
            if let Some(value) = incoming {
                let cleaned = value.trim().to_string();
                if cleaned.is_empty() {
                    return Ok(());
                }
                validate_text(name, &cleaned, max_len, false)?;
                *target = Some(cleaned);
            }
            Ok(())
        };
        set_secret(&mut self.prowlarr_api_key, "prowlarrApiKey", patch.prowlarr_api_key, 4096)?;
        set_secret(&mut self.qbittorrent_password, "qbittorrentPassword", patch.qbittorrent_password, 4096)?;
        set_secret(&mut self.slskd_api_key, "slskdApiKey", patch.slskd_api_key, 4096)?;
        set_secret(&mut self.jellyfin_api_key, "jellyfinApiKey", patch.jellyfin_api_key, 4096)?;
        set_secret(&mut self.annas_archive_api_key, "annasArchiveApiKey", patch.annas_archive_api_key, 4096)?;
        set_secret(&mut self.annas_archive_cookie, "annasArchiveCookie", patch.annas_archive_cookie, 8192)?;
        Ok(())
    }
}

pub fn default_settings_path() -> PathBuf {
    std::env::var("BITMAGNET_UI_CONFIG")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .map(|value| PathBuf::from(value.trim()))
        .unwrap_or_else(|| PathBuf::from("data/settings.json"))
}

#[derive(Clone)]
pub struct SettingsStore {
    path: PathBuf,
    lock: Arc<Mutex<()>>,
}

impl SettingsStore {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self {
            path: path.into(),
            lock: Arc::new(Mutex::new(())),
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn exists(&self) -> bool {
        self.path.is_file()
    }

    pub async fn lock_owned(&self) -> tokio::sync::OwnedMutexGuard<()> {
        self.lock.clone().lock_owned().await
    }
}

pub fn load_stored(path: &Path) -> Result<Option<StoredSettings>, String> {
    match std::fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text)
            .map(Some)
            .map_err(|err| format!("invalid settings file {}: {err}", path.display())),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("read settings file {}: {err}", path.display())),
    }
}

pub fn save_stored(path: &Path, stored: &StoredSettings) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|err| {
                format!("create settings directory {}: {err}", parent.display())
            })?;
        }
    }
    let text = serde_json::to_string_pretty(stored)
        .map_err(|err| format!("encode settings: {err}"))?;
    let temp = path.with_extension("json.tmp");
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    options.mode(0o600);
    let mut file = options
        .open(&temp)
        .map_err(|err| format!("open settings temp file {}: {err}", temp.display()))?;
    file.write_all(text.as_bytes())
        .map_err(|err| format!("write settings temp file {}: {err}", temp.display()))?;
    file.sync_all()
        .map_err(|err| format!("sync settings temp file {}: {err}", temp.display()))?;
    drop(file);
    std::fs::rename(&temp, path)
        .map_err(|err| format!("replace settings file {}: {err}", path.display()))?;
    Ok(())
}

pub fn delete_stored(path: &Path) -> Result<(), String> {
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("remove settings file {}: {err}", path.display())),
    }
}
