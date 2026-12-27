use std::time::Duration;

use reqwest::Client;
use serde::Serialize;
use serde_json::Value;
use url::Url;

use crate::providers::{http_error, ServiceError};

const USER_AGENT: &str = "Mozilla/5.0 (compatible; bitmagnet-ui/0.1; +https://github.com/erickgonzalesdev/bitmagnet-ui)";
const BOOK_FORMATS: &[&str] = &[
    "pdf", "epub", "mobi", "azw3", "azw", "djvu", "fb2", "cbz", "cbr", "txt", "rtf", "doc", "docx",
];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BookResult {
    pub id: String,
    pub source: String,
    pub md5: String,
    pub title: String,
    pub author: Option<String>,
    pub publisher: Option<String>,
    pub year: Option<String>,
    pub language: Option<String>,
    pub format: Option<String>,
    pub size: Option<String>,
    pub url: Option<String>,
}

fn browser_client() -> Client {
    Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent(USER_AGENT)
        .build()
        .unwrap_or_else(|_| Client::new())
}

fn unreachable(service: &str, base: &str, err: impl std::fmt::Display) -> ServiceError {
    ServiceError::new(format!("{service} unreachable at {base}: {err}"))
}

fn validate_md5(value: &str) -> Result<String, ServiceError> {
    let value = value.trim().to_ascii_lowercase();
    if value.len() == 32 && value.chars().all(|ch| ch.is_ascii_hexdigit()) {
        Ok(value)
    } else {
        Err(ServiceError::new("invalid md5 digest"))
    }
}

fn find_ci(haystack: &str, needle: &str, from: usize) -> Option<usize> {
    if needle.is_empty() {
        return Some(from.min(haystack.len()));
    }
    if from >= haystack.len() {
        return None;
    }
    let hay = haystack.as_bytes();
    let needle = needle.as_bytes();
    if needle.len() > hay.len() - from {
        return None;
    }
    (from..=hay.len() - needle.len()).find(|&index| {
        hay[index..index + needle.len()]
            .iter()
            .zip(needle)
            .all(|(a, b)| a.eq_ignore_ascii_case(b))
    })
}

fn decode_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut index = 0;
    while index < input.len() {
        let byte = input.as_bytes()[index];
        if byte == b'&' {
            if let Some(rel) = input[index..].find(';') {
                if rel <= 12 {
                    let entity = &input[index + 1..index + rel];
                    let decoded = match entity {
                        "amp" => Some('&'),
                        "lt" => Some('<'),
                        "gt" => Some('>'),
                        "quot" => Some('"'),
                        "apos" => Some('\''),
                        "nbsp" => Some(' '),
                        _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                            u32::from_str_radix(&entity[2..], 16)
                                .ok()
                                .and_then(char::from_u32)
                        }
                        _ if entity.starts_with('#') => entity[1..]
                            .parse::<u32>()
                            .ok()
                            .and_then(char::from_u32),
                        _ => None,
                    };
                    if let Some(ch) = decoded {
                        out.push(ch);
                        index += rel + 1;
                        continue;
                    }
                }
            }
        }
        let ch = input[index..].chars().next().unwrap_or('\u{fffd}');
        out.push(ch);
        index += ch.len_utf8();
    }
    out
}

fn html_to_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let bytes = html.as_bytes();
    let mut index = 0;
    while index < html.len() {
        if bytes[index] == b'<' {
            if find_ci(html, "<script", index) == Some(index)
                || find_ci(html, "<style", index) == Some(index)
            {
                let tag_end = html[index..]
                    .find('>')
                    .map(|rel| index + rel + 1)
                    .unwrap_or(html.len());
                let tag_name = if find_ci(html, "<script", index) == Some(index) {
                    "</script>"
                } else {
                    "</style>"
                };
                if let Some(close) = find_ci(html, tag_name, tag_end) {
                    index = close + tag_name.len();
                } else {
                    break;
                }
                continue;
            }
            if let Some(rel) = html[index..].find('>') {
                out.push(' ');
                index += rel + 1;
                continue;
            }
            out.push(' ');
            index += 1;
            continue;
        }
        let ch = html[index..].chars().next().unwrap_or('\u{fffd}');
        out.push(ch);
        index += ch.len_utf8();
    }
    let decoded = decode_entities(&out);
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[derive(Debug, Clone)]
struct Anchor {
    href: String,
    text: String,
    start: usize,
}

fn extract_attr(tag: &str, name: &str) -> Option<String> {
    let bytes = tag.as_bytes();
    let mut pos = 0;
    while let Some(rel) = find_ci(tag, name, pos) {
        let before = if rel == 0 { b' ' } else { bytes[rel - 1] };
        let after_index = rel + name.len();
        let after = bytes.get(after_index).copied().unwrap_or(b' ');
        let boundary = |ch: u8| ch.is_ascii_whitespace() || matches!(ch, b'=' | b'>' | b'/' | b'<');
        if !boundary(before) || !boundary(after) {
            pos = after_index;
            continue;
        }
        let mut cursor = after_index;
        while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
            cursor += 1;
        }
        if bytes.get(cursor) != Some(&b'=') {
            pos = after_index;
            continue;
        }
        cursor += 1;
        while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
            cursor += 1;
        }
        if cursor >= bytes.len() {
            return None;
        }
        let quote = bytes[cursor];
        if quote == b'"' || quote == b'\'' {
            let start = cursor + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end] != quote {
                end += 1;
            }
            return Some(tag[start..end.min(bytes.len())].to_string());
        }
        let start = cursor;
        let mut end = start;
        while end < bytes.len() && !bytes[end].is_ascii_whitespace() && bytes[end] != b'>' {
            end += 1;
        }
        return Some(tag[start..end].to_string());
    }
    None
}

fn parse_anchors(html: &str) -> Vec<Anchor> {
    let bytes = html.as_bytes();
    let mut anchors = Vec::new();
    let mut pos = 0;
    while let Some(open) = find_ci(html, "<a", pos) {
        let next = bytes.get(open + 2).copied().unwrap_or(b' ');
        if !(next.is_ascii_whitespace() || next == b'>') {
            pos = open + 2;
            continue;
        }
        let Some(tag_rel) = html[open..].find('>') else {
            break;
        };
        let tag_end = open + tag_rel + 1;
        let tag = &html[open..tag_end];
        let href = extract_attr(tag, "href").unwrap_or_default();
        let close = find_ci(html, "</a>", tag_end);
        let text = match close {
            Some(close) => html_to_text(&html[tag_end..close]),
            None => html_to_text(&html[tag_end..]),
        };
        anchors.push(Anchor {
            href: decode_entities(&href),
            text,
            start: open,
        });
        pos = close.map(|close| close + 2).unwrap_or(tag_end).max(tag_end);
    }
    anchors
}

fn parse_cells(row: &str) -> Vec<String> {
    let mut cells = Vec::new();
    let mut pos = 0;
    while let Some(open) = find_ci(row, "<td", pos) {
        let Some(tag_rel) = row[open..].find('>') else {
            break;
        };
        let tag_end = open + tag_rel + 1;
        let Some(close) = find_ci(row, "</td>", tag_end) else {
            break;
        };
        cells.push(row[tag_end..close].to_string());
        pos = close + 5;
    }
    cells
}

fn md5_from_text(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let chars: Vec<char> = lower.chars().collect();
    for index in 0..chars.len().saturating_sub(31) {
        let slice = &chars[index..index + 32];
        if slice.iter().all(|ch| ch.is_ascii_hexdigit()) {
            let prev_hex = index > 0 && chars[index - 1].is_ascii_hexdigit();
            let next_hex = chars
                .get(index + 32)
                .map(|ch| ch.is_ascii_hexdigit())
                .unwrap_or(false);
            if !prev_hex && !next_hex {
                return Some(slice.iter().collect());
            }
        }
    }
    None
}

fn join_url(base: &str, href: &str) -> Option<String> {
    let trimmed = href.trim();
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return None;
    }
    Url::parse(base).ok()?.join(trimmed).ok().map(|url| url.to_string())
}

fn detect_format(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let mut token = String::new();
    let mut tokens = Vec::new();
    for ch in lower.chars() {
        if ch.is_ascii_alphanumeric() {
            token.push(ch);
        } else if !token.is_empty() {
            tokens.push(std::mem::take(&mut token));
        }
    }
    if !token.is_empty() {
        tokens.push(token);
    }
    for token in tokens {
        if let Some(found) = BOOK_FORMATS.iter().find(|format| **format == token) {
            return Some((*found).to_string());
        }
    }
    None
}

fn is_book_format_cell(cell: &str) -> Option<String> {
    let compact: String = cell
        .trim()
        .to_ascii_lowercase()
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric())
        .collect();
    BOOK_FORMATS
        .iter()
        .find(|format| **format == compact)
        .map(|format| (*format).to_string())
}

fn find_size(text: &str) -> Option<String> {
    let chars: Vec<char> = text.chars().collect();
    let len = chars.len();
    let mut index = 0;
    while index < len {
        if chars[index].is_ascii_digit() {
            let start = index;
            let mut cursor = index;
            while cursor < len && chars[cursor].is_ascii_digit() {
                cursor += 1;
            }
            if cursor < len && matches!(chars[cursor], '.' | ',') {
                let mut frac = cursor + 1;
                if frac < len && chars[frac].is_ascii_digit() {
                    while frac < len && chars[frac].is_ascii_digit() {
                        frac += 1;
                    }
                    cursor = frac;
                }
            }
            let mut after = cursor;
            while after < len && chars[after] == ' ' {
                after += 1;
            }
            let unit: String = chars[after..(after + 2).min(len)]
                .iter()
                .collect::<String>()
                .to_ascii_lowercase();
            let unit_end = if matches!(unit.as_str(), "kb" | "mb" | "gb" | "tb") {
                after + 2
            } else if chars.get(after).map(|ch| ch.eq_ignore_ascii_case(&'b')).unwrap_or(false) {
                after + 1
            } else {
                0
            };
            if unit_end > 0
                && unit_end <= len
                && (unit_end == len || !chars[unit_end].is_ascii_alphanumeric())
            {
                return Some(chars[start..unit_end].iter().collect::<String>().trim().to_string());
            }
            index = cursor.max(index + 1);
        } else {
            index += 1;
        }
    }
    None
}

fn find_year(text: &str) -> Option<String> {
    let chars: Vec<char> = text.chars().collect();
    let len = chars.len();
    let mut index = 0;
    while index < len {
        if chars[index].is_ascii_digit() {
            let start = index;
            while index < len && chars[index].is_ascii_digit() {
                index += 1;
            }
            let token: String = chars[start..index].iter().collect();
            if token.len() == 4 {
                if let Ok(year) = token.parse::<u32>() {
                    if (1400..=2100).contains(&year) {
                        return Some(token);
                    }
                }
            }
        } else {
            index += 1;
        }
    }
    None
}

fn find_language(text: &str) -> Option<String> {
    let chars: Vec<char> = text.chars().collect();
    for index in 0..chars.len().saturating_sub(3) {
        if chars[index] == '['
            && chars[index + 1].is_ascii_lowercase()
            && chars[index + 2].is_ascii_lowercase()
            && chars[index + 3] == ']'
        {
            return Some(chars[index + 1..index + 3].iter().collect());
        }
    }
    let lower = text.to_ascii_lowercase();
    for (name, code) in [
        ("english", "en"),
        ("german", "de"),
        ("french", "fr"),
        ("spanish", "es"),
        ("italian", "it"),
        ("russian", "ru"),
        ("chinese", "zh"),
        ("japanese", "ja"),
        ("portuguese", "pt"),
        ("dutch", "nl"),
    ] {
        if lower.contains(name) {
            return Some(code.to_string());
        }
    }
    None
}

fn has_file_extension(href: &str) -> bool {
    let lower = href.to_ascii_lowercase();
    let without_query = lower.split(['?', '#']).next().unwrap_or("");
    BOOK_FORMATS
        .iter()
        .any(|format| without_query.ends_with(&format!(".{format}")))
}

pub fn find_file_link(html: &str, base: &str) -> Option<String> {
    for anchor in parse_anchors(html) {
        let lower = anchor.href.to_ascii_lowercase();
        if lower.starts_with("javascript:") || lower.starts_with(' ') {
            continue;
        }
        if has_file_extension(&anchor.href)
            || lower.contains("get.php")
            || (lower.contains("download") && !lower.ends_with(".html"))
        {
            if let Some(url) = join_url(base, &anchor.href) {
                return Some(url);
            }
        }
    }
    let mut pos = 0;
    while let Some(meta) = find_ci(html, "<meta", pos) {
        let Some(tag_rel) = html[meta..].find('>') else {
            break;
        };
        let tag_end = meta + tag_rel + 1;
        let tag = &html[meta..tag_end];
        if find_ci(tag, "refresh", 0).is_some() {
            if let Some(url_pos) = find_ci(tag, "url=", 0) {
                let rest = tag[url_pos + 4..].trim().trim_matches(['"', '\'']);
                let href = rest.split(['"', '\'', '>']).next().unwrap_or("").trim();
                if let Some(url) = join_url(base, href) {
                    return Some(url);
                }
            }
        }
        pos = tag_end;
    }
    None
}

fn parse_libgen_html(html: &str, base: &str, limit: usize) -> Vec<BookResult> {
    let mut results = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let bytes = html.as_bytes();
    let mut pos = 0;
    while let Some(open) = find_ci(html, "<tr", pos) {
        let next = bytes.get(open + 3).copied().unwrap_or(b' ');
        if !(next.is_ascii_whitespace() || next == b'>') {
            pos = open + 3;
            continue;
        }
        let Some(tag_rel) = html[open..].find('>') else {
            break;
        };
        let tag_end = open + tag_rel + 1;
        let close = find_ci(html, "</tr>", tag_end).unwrap_or(html.len());
        let row = &html[tag_end..close];
        pos = close + 5;
        let cells = parse_cells(row);
        if cells.is_empty() {
            continue;
        }
        let anchors = parse_anchors(row);
        let md5 = anchors
            .iter()
            .find_map(|anchor| md5_from_text(&anchor.href))
            .or_else(|| md5_from_text(row));
        let Some(md5) = md5 else {
            continue;
        };
        if !seen.insert(md5.clone()) {
            continue;
        }
        let detail_anchor = anchors
            .iter()
            .find(|anchor| md5_from_text(&anchor.href).as_deref() == Some(md5.as_str()));
        let title = detail_anchor
            .map(|anchor| anchor.text.trim().to_string())
            .filter(|text| !text.is_empty())
            .or_else(|| {
                cells
                    .iter()
                    .map(|cell| html_to_text(cell))
                    .find(|text| !text.is_empty() && md5_from_text(text).is_none() && !text.chars().all(|c| c.is_ascii_digit()))
            })
            .unwrap_or_else(|| "Untitled".to_string());
        let title_index = cells
            .iter()
            .position(|cell| find_ci(cell, &md5, 0).is_some())
            .or_else(|| {
                cells.iter().position(|cell| {
                    let text = html_to_text(cell);
                    !title.is_empty() && text == title
                })
            })
            .unwrap_or(0);
        let after: Vec<String> = cells
            .iter()
            .skip(title_index + 1)
            .map(|cell| html_to_text(cell))
            .collect();
        let author = after
            .first()
            .filter(|value| !value.is_empty())
            .cloned();
        let publisher = after.get(1).filter(|value| !value.is_empty()).cloned();
        let year = after
            .get(2)
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .or_else(|| find_year(&html_to_text(row)));
        let language = after.get(3).filter(|value| !value.is_empty()).cloned();
        let size = after
            .iter()
            .skip(4)
            .find_map(|value| find_size(value))
            .or_else(|| find_size(&html_to_text(row)));
        let format = after
            .iter()
            .rev()
            .find_map(|value| is_book_format_cell(value))
            .or_else(|| detect_format(&html_to_text(row)));
        let url = detail_anchor
            .and_then(|anchor| join_url(base, &anchor.href))
            .or_else(|| Some(format!("{base}/book/index.php?md5={md5}")));
        results.push(BookResult {
            id: format!("libgen:{md5}"),
            source: "libgen".to_string(),
            md5,
            title,
            author,
            publisher,
            year,
            language,
            format,
            size,
            url,
        });
        if results.len() >= limit {
            break;
        }
    }
    results
}

fn parse_annas_html(html: &str, base: &str, limit: usize) -> Vec<BookResult> {
    let anchors = parse_anchors(html);
    let md5_anchors: Vec<(&Anchor, String)> = anchors
        .iter()
        .filter_map(|anchor| {
            let lower = anchor.href.to_ascii_lowercase();
            if !lower.contains("/md5/") {
                return None;
            }
            md5_from_text(&anchor.href).map(|md5| (anchor, md5))
        })
        .collect();
    if md5_anchors.is_empty() {
        return Vec::new();
    }
    let mut order: Vec<String> = Vec::new();
    for (_, md5) in &md5_anchors {
        if !order.contains(md5) {
            order.push(md5.clone());
        }
    }
    let positions: Vec<(usize, String)> = {
        let mut seen = std::collections::HashSet::new();
        let mut list = Vec::new();
        for (anchor, md5) in &md5_anchors {
            if seen.insert(anchor.start) {
                list.push((anchor.start, md5.clone()));
            }
        }
        list.sort_by_key(|(start, _)| *start);
        list
    };
    let mut results = Vec::new();
    for md5 in order {
        let Some(start) = positions
            .iter()
            .find(|(_, other)| other == &md5)
            .map(|(start, _)| *start)
        else {
            continue;
        };
        let end = positions
            .iter()
            .find(|(pos, other)| *pos > start && other != &md5)
            .map(|(pos, _)| *pos)
            .unwrap_or(html.len());
        let block = &html[start..end];
        let block_anchors = parse_anchors(block);
        let title = block_anchors
            .iter()
            .filter(|anchor| md5_from_text(&anchor.href).as_deref() == Some(md5.as_str()))
            .map(|anchor| anchor.text.trim().to_string())
            .find(|text| !text.is_empty())
            .unwrap_or_else(|| "Untitled".to_string());
        let mut names: Vec<String> = Vec::new();
        for anchor in &block_anchors {
            let lower = anchor.href.to_ascii_lowercase();
            if lower.contains("/search?q=") || lower.contains("&q=") {
                let text = anchor.text.trim().to_string();
                if !text.is_empty() && text != title && !names.contains(&text) {
                    names.push(text);
                }
            }
        }
        let author = names.first().cloned();
        let publisher = names.get(1).cloned();
        let plain = html_to_text(block);
        let metadata = plain.replacen(&title, " ", 1);
        let format = detect_format(&metadata);
        let size = find_size(&metadata);
        let year = find_year(&metadata);
        let language = find_language(&metadata);
        results.push(BookResult {
            id: format!("annas:{md5}"),
            source: "annas".to_string(),
            md5: md5.clone(),
            title,
            author,
            publisher,
            year,
            language,
            format,
            size,
            url: Some(format!("{base}/md5/{md5}")),
        });
        if results.len() >= limit {
            break;
        }
    }
    results
}

#[derive(Debug, Clone)]
pub struct AnnasArchive {
    base: String,
    api_key: Option<String>,
    cookie: Option<String>,
    client: Client,
}

impl AnnasArchive {
    pub fn new(base: &str, api_key: Option<&str>, cookie: Option<&str>) -> Self {
        Self {
            base: base.trim_end_matches('/').to_string(),
            api_key: api_key
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string),
            cookie: cookie
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string),
            client: browser_client(),
        }
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    async fn get_text(&self, url: &str) -> Result<String, ServiceError> {
        let mut request = self
            .client
            .get(url)
            .header("Accept", "text/html,application/xhtml+xml,application/json")
            .header("Accept-Language", "en-US,en;q=0.8");
        if let Some(cookie) = &self.cookie {
            request = request.header("Cookie", cookie);
        }
        let res = request
            .send()
            .await
            .map_err(|err| unreachable("annas archive", &self.base, err))?;
        let status = res.status();
        let text = res
            .text()
            .await
            .map_err(|err| unreachable("annas archive", &self.base, err))?;
        if !status.is_success() {
            return Err(http_error("annas archive", status, &text));
        }
        Ok(text)
    }

    pub async fn search(
        &self,
        query: &str,
        format: Option<&str>,
        language: Option<&str>,
        limit: u32,
    ) -> Result<Vec<BookResult>, ServiceError> {
        let mut url = Url::parse(&format!("{}/search", self.base))
            .map_err(|err| ServiceError::new(format!("invalid annas archive url: {err}")))?;
        {
            let mut pairs = url.query_pairs_mut();
            pairs.append_pair("q", query);
            if let Some(format) = format.map(str::trim).filter(|value| !value.is_empty()) {
                pairs.append_pair("ext", format);
            }
            if let Some(language) = language.map(str::trim).filter(|value| !value.is_empty()) {
                pairs.append_pair("lang", language);
            }
        }
        let html = self.get_text(url.as_str()).await?;
        let lower = html.to_ascii_lowercase();
        if !lower.contains("/md5/")
            && (lower.contains("ddos-guard") || lower.contains("cf-chl") || lower.contains("challenge-platform"))
        {
            return Err(ServiceError::new(
                "annas archive blocked the search request (configure ANNAS_ARCHIVE_COOKIE or a reachable mirror)",
            ));
        }
        Ok(parse_annas_html(&html, &self.base, limit.clamp(1, 50) as usize))
    }

    pub async fn resolve_download(&self, md5: &str) -> Result<String, ServiceError> {
        let md5 = validate_md5(md5)?;
        if let Some(key) = &self.api_key {
            let url = format!("{}/dyn/api/fast_download.json", self.base);
            let res = self
                .client
                .get(url)
                .query(&[("md5", md5.as_str()), ("key", key.as_str())])
                .send()
                .await
                .map_err(|err| unreachable("annas archive", &self.base, err))?;
            let status = res.status();
            let text = res
                .text()
                .await
                .map_err(|err| unreachable("annas archive", &self.base, err))?;
            if !status.is_success() {
                return Err(http_error("annas archive fast download", status, &text));
            }
            let value: Value = serde_json::from_str(&text)
                .map_err(|err| ServiceError::new(format!("annas archive returned invalid JSON: {err}")))?;
            if let Some(download) = value
                .get("download_url")
                .or_else(|| value.get("url"))
                .and_then(Value::as_str)
                .filter(|value| !value.trim().is_empty())
            {
                return Ok(download.to_string());
            }
            return Err(ServiceError::new(
                "annas archive fast download response did not include a download URL",
            ));
        }
        let detail = self
            .get_text(&format!("{}/md5/{}", self.base, md5))
            .await?;
        for anchor in parse_anchors(&detail) {
            let lower = anchor.href.to_ascii_lowercase();
            if lower.contains("slow_download") || lower.contains("fast_download") {
                if let Some(url) = join_url(&self.base, &anchor.href) {
                    return Ok(url);
                }
            }
        }
        Err(ServiceError::new(
            "no download link found on the annas archive item page (configure ANNAS_ARCHIVE_API_KEY for direct downloads)",
        ))
    }
}

#[derive(Debug, Clone)]
pub struct Libgen {
    base: String,
    search_path: Option<String>,
    client: Client,
}

impl Libgen {
    pub fn new(base: &str, search_path: Option<&str>) -> Self {
        Self {
            base: base.trim_end_matches('/').to_string(),
            search_path: search_path
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(|value| value.trim_start_matches('/').to_string()),
            client: browser_client(),
        }
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    async fn fetch_html(&self, url: &str) -> Result<String, ServiceError> {
        let res = self
            .client
            .get(url)
            .header("Accept", "text/html,application/xhtml+xml")
            .header("Accept-Language", "en-US,en;q=0.8")
            .send()
            .await
            .map_err(|err| unreachable("libgen", &self.base, err))?;
        let status = res.status();
        let text = res
            .text()
            .await
            .map_err(|err| unreachable("libgen", &self.base, err))?;
        if !status.is_success() {
            return Err(http_error("libgen", status, &text));
        }
        Ok(text)
    }

    async fn search_attempt(
        &self,
        path: &str,
        params: &[(&str, String)],
        query: &str,
        limit: u32,
    ) -> Result<Vec<BookResult>, ServiceError> {
        let url = format!("{}/{}", self.base, path.trim_start_matches('/'));
        let res = self
            .client
            .get(url)
            .query(params)
            .header("Accept", "text/html,application/xhtml+xml")
            .header("Accept-Language", "en-US,en;q=0.8")
            .send()
            .await
            .map_err(|err| unreachable("libgen", &self.base, err))?;
        let status = res.status();
        let text = res
            .text()
            .await
            .map_err(|err| unreachable("libgen", &self.base, err))?;
        if !status.is_success() {
            return Err(http_error("libgen", status, &text));
        }
        let _ = query;
        Ok(parse_libgen_html(&text, &self.base, limit.clamp(1, 50) as usize))
    }

    pub async fn search(
        &self,
        query: &str,
        format: Option<&str>,
        language: Option<&str>,
        limit: u32,
    ) -> Result<Vec<BookResult>, ServiceError> {
        let _ = (format, language);
        let limit = limit.clamp(1, 50);
        let res_limit = limit.to_string();
        let canonical: Vec<(&str, String)> = vec![
            ("req", query.to_string()),
            ("res", res_limit.clone()),
            ("filesuns", "all".to_string()),
        ];
        let detailed: Vec<(&str, String)> = vec![
            ("req", query.to_string()),
            ("open", "0".to_string()),
            ("res", res_limit),
            ("view", "detailed".to_string()),
            ("phrase", "1".to_string()),
            ("column", "def".to_string()),
        ];
        if let Some(path) = &self.search_path {
            let params = if path.contains("search.php") {
                &detailed
            } else {
                &canonical
            };
            return self.search_attempt(path, params, query, limit).await;
        }
        let mut last_error = None;
        for (path, params) in [("index.php", &canonical), ("search.php", &detailed)] {
            match self.search_attempt(path, params, query, limit).await {
                Ok(results) if !results.is_empty() => return Ok(results),
                Ok(_) => continue,
                Err(err) => {
                    last_error = Some(err);
                    continue;
                }
            }
        }
        if let Some(err) = last_error {
            return Err(err);
        }
        Ok(Vec::new())
    }

    pub async fn resolve_download(&self, md5: &str) -> Result<String, ServiceError> {
        let md5 = validate_md5(md5)?;
        let detail_url = format!("{}/book/index.php?md5={}", self.base, md5);
        let detail = match self.fetch_html(&detail_url).await {
            Ok(html) => Some(html),
            Err(err) if err.status.is_some() => None,
            Err(err) => return Err(err),
        };
        if let Some(html) = detail {
            for anchor in parse_anchors(&html) {
                let lower = anchor.href.to_ascii_lowercase();
                if lower.contains("get.php") && lower.contains("md5=") {
                    if let Some(url) = join_url(&self.base, &anchor.href) {
                        return Ok(url);
                    }
                }
            }
        }
        Ok(format!("{}/get.php?md5={}", self.base, md5))
    }
}
