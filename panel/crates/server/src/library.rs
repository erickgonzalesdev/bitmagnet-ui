use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

const INDEX_FILE: &str = "library.json";

static ID_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryBook {
    pub id: String,
    pub title: String,
    pub author: Option<String>,
    pub format: String,
    pub filename: String,
    pub size: u64,
    pub added_at: u64,
    pub source: Option<String>,
    pub md5: Option<String>,
    pub language: Option<String>,
    pub year: Option<String>,
}

#[derive(Debug, Clone)]
pub struct NewLibraryBook {
    pub title: String,
    pub author: Option<String>,
    pub format: String,
    pub source: String,
    pub md5: String,
    pub language: Option<String>,
    pub year: Option<String>,
}

#[derive(Clone)]
pub struct Library {
    dir: PathBuf,
    lock: Arc<Mutex<()>>,
}

fn now_epoch() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or_default()
}

fn new_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let counter = ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("b{nanos:x}{counter:x}")
}

fn valid_filename(filename: &str) -> bool {
    !filename.is_empty()
        && filename
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_'))
        && !filename.starts_with('.')
}

impl Library {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self {
            dir: dir.into(),
            lock: Arc::new(Mutex::new(())),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    async fn load_unlocked(&self) -> Result<Vec<LibraryBook>, String> {
        let path = self.dir.join(INDEX_FILE);
        match tokio::fs::read_to_string(&path).await {
            Ok(text) => serde_json::from_str(&text)
                .map_err(|err| format!("invalid library index {}: {err}", path.display())),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(err) => Err(format!("read library index {}: {err}", path.display())),
        }
    }

    async fn save_unlocked(&self, books: &[LibraryBook]) -> Result<(), String> {
        tokio::fs::create_dir_all(&self.dir)
            .await
            .map_err(|err| format!("create books dir {}: {err}", self.dir.display()))?;
        let index = self.dir.join(INDEX_FILE);
        let temp = self.dir.join(format!("{INDEX_FILE}.tmp"));
        let text = serde_json::to_string_pretty(books)
            .map_err(|err| format!("encode library index: {err}"))?;
        tokio::fs::write(&temp, text)
            .await
            .map_err(|err| format!("write library index {}: {err}", temp.display()))?;
        tokio::fs::rename(&temp, &index)
            .await
            .map_err(|err| format!("replace library index {}: {err}", index.display()))?;
        Ok(())
    }

    pub fn ensure_dir(&self) -> Result<PathBuf, String> {
        std::fs::create_dir_all(&self.dir)
            .map_err(|err| format!("create books dir {}: {err}", self.dir.display()))?;
        Ok(self.dir.clone())
    }

    pub async fn list(&self) -> Result<Vec<LibraryBook>, String> {
        let _guard = self.lock.lock().await;
        self.load_unlocked().await
    }

    pub async fn get(&self, id: &str) -> Result<Option<LibraryBook>, String> {
        let _guard = self.lock.lock().await;
        let books = self.load_unlocked().await?;
        Ok(books.into_iter().find(|book| book.id == id))
    }

    pub async fn find_by_source(
        &self,
        source: &str,
        md5: &str,
    ) -> Result<Option<LibraryBook>, String> {
        let _guard = self.lock.lock().await;
        let books = self.load_unlocked().await?;
        Ok(books.into_iter().find(|book| {
            book.source.as_deref() == Some(source) && book.md5.as_deref() == Some(md5)
        }))
    }

    pub fn file_path_for(&self, book: &LibraryBook) -> Option<PathBuf> {
        if !valid_filename(&book.filename) {
            return None;
        }
        Some(self.dir.join(&book.filename))
    }

    pub async fn add_download(
        &self,
        input: NewLibraryBook,
        temp_path: &Path,
        format: &str,
        size: u64,
    ) -> Result<(LibraryBook, bool), String> {
        let guard = self.lock.lock().await;
        let books = self.load_unlocked().await?;
        if let Some(existing) = books.iter().find(|book| {
            book.source.as_deref() == Some(input.source.as_str())
                && book.md5.as_deref() == Some(input.md5.as_str())
        }) {
            drop(guard);
            let _ = tokio::fs::remove_file(temp_path).await;
            return Ok((existing.clone(), true));
        }
        let id = new_id();
        let filename = format!("{id}.{format}");
        let final_path = self.dir.join(&filename);
        tokio::fs::rename(temp_path, &final_path)
            .await
            .map_err(|err| format!("store book file {}: {err}", final_path.display()))?;
        let book = LibraryBook {
            id,
            title: input.title,
            author: input.author,
            format: format.to_string(),
            filename,
            size,
            added_at: now_epoch(),
            source: Some(input.source),
            md5: Some(input.md5),
            language: input.language,
            year: input.year,
        };
        let mut next = books;
        next.push(book.clone());
        if let Err(err) = self.save_unlocked(&next).await {
            let _ = tokio::fs::remove_file(&final_path).await;
            return Err(err);
        }
        drop(guard);
        Ok((book, false))
    }

    pub async fn remove(&self, id: &str) -> Result<bool, String> {
        let _guard = self.lock.lock().await;
        let books = self.load_unlocked().await?;
        let Some(book) = books.iter().find(|book| book.id == id).cloned() else {
            return Ok(false);
        };
        let next: Vec<LibraryBook> = books.into_iter().filter(|book| book.id != id).collect();
        self.save_unlocked(&next).await?;
        if let Some(path) = self.file_path_for(&book) {
            match tokio::fs::remove_file(&path).await {
                Ok(()) => {}
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                Err(err) => return Err(format!("remove book file {}: {err}", path.display())),
            }
        }
        Ok(true)
    }
}
