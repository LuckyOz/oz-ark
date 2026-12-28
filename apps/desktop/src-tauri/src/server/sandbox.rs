use std::path::{Component, Path, PathBuf};

use crate::models::request::{BodyType, SendRequestParams};

/// Restricts filesystem paths supplied by web clients to allowed server directories.
#[derive(Debug, Clone)]
pub struct PathSandbox {
    pub collections_dir: PathBuf,
    pub uploads_dir: PathBuf,
    pub trash_dir: PathBuf,
    pub plugins_dir: PathBuf,
    pub temp_dir: PathBuf,
}

impl PathSandbox {
    pub fn new(
        collections_dir: PathBuf,
        uploads_dir: PathBuf,
        trash_dir: PathBuf,
        plugins_dir: PathBuf,
    ) -> Result<Self, String> {
        let temp_dir = std::env::temp_dir()
            .canonicalize()
            .map_err(|e| format!("Failed to canonicalize temp dir: {e}"))?;
        Ok(Self {
            collections_dir,
            uploads_dir,
            trash_dir,
            plugins_dir,
            temp_dir,
        })
    }

    pub fn ensure_dirs(&self) -> Result<(), String> {
        for dir in [
            &self.collections_dir,
            &self.uploads_dir,
            &self.trash_dir,
            &self.plugins_dir,
        ] {
            std::fs::create_dir_all(dir)
                .map_err(|e| format!("Failed to create directory {}: {e}", dir.display()))?;
        }
        Ok(())
    }

    pub fn canonical_collections_dir(&self) -> Result<PathBuf, String> {
        self.collections_dir
            .canonicalize()
            .map_err(|e| format!("Failed to resolve collections directory: {e}"))
    }

    pub fn validate_collection_path(&self, input: &str) -> Result<PathBuf, String> {
        resolve_in(&self.collections_dir, input)
    }

    pub fn validate_import_source(&self, input: &str) -> Result<PathBuf, String> {
        resolve_in_any(&[&self.uploads_dir, &self.collections_dir], input)
    }

    pub fn validate_trash_path(&self, input: &str) -> Result<PathBuf, String> {
        resolve_in(&self.trash_dir, input)
    }

    pub fn validate_plugin_path(&self, input: &str) -> Result<PathBuf, String> {
        resolve_in_any(
            &[&self.uploads_dir, &self.collections_dir, &self.plugins_dir],
            input,
        )
    }

    pub fn validate_temp_response_path(&self, input: &str) -> Result<PathBuf, String> {
        let resolved = resolve_in(&self.temp_dir, input)?;
        let is_valid_name = resolved
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.starts_with("apiark-response-"));
        if !is_valid_name {
            return Err("Invalid temporary response file path".to_string());
        }
        Ok(resolved)
    }

    pub fn validate_request_files(&self, params: &SendRequestParams) -> Result<(), String> {
        if let Some(ref body) = params.body {
            if matches!(body.body_type, BodyType::FormData) {
                for kv in &body.form_data {
                    if kv.enabled
                        && kv.value_type.as_deref() == Some("file")
                        && !kv.value.is_empty()
                    {
                        self.validate_import_source(&kv.value)?;
                    }
                }
            }
        }
        Ok(())
    }
}

/// Validate a single file or folder name (no separators, no traversal).
pub fn validate_single_name(name: &str) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Err("Invalid name".to_string());
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains('\0') {
        return Err("Name must not contain path separators".to_string());
    }
    Ok(())
}

/// Remove unsafe characters from a client-supplied filename for uploads/downloads.
pub fn sanitize_filename(raw: &str) -> String {
    let base = Path::new(raw)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('.').trim();
    if trimmed.is_empty() {
        "file".to_string()
    } else {
        trimmed.chars().take(128).collect()
    }
}

fn resolve_in_any(roots: &[&Path], input: &str) -> Result<PathBuf, String> {
    for root in roots {
        if let Ok(resolved) = resolve_in(root, input) {
            return Ok(resolved);
        }
    }
    Err("Path is outside allowed directories".to_string())
}

/// Resolves `input` and verifies that its canonical location (or deepest existing
/// ancestor for paths that do not exist yet) resides strictly inside `root`.
pub fn resolve_in(root: &Path, input: &str) -> Result<PathBuf, String> {
    if input.is_empty() || input.contains('\0') {
        return Err("Invalid path".to_string());
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("Failed to resolve sandbox root {}: {e}", root.display()))?;

    let candidate = {
        let p = Path::new(input);
        if p.is_absolute() {
            p.to_path_buf()
        } else {
            canonical_root.join(p)
        }
    };

    if candidate.exists() || candidate.symlink_metadata().is_ok() {
        let canonical = candidate
            .canonicalize()
            .map_err(|e| format!("Failed to resolve path: {e}"))?;
        if canonical.starts_with(&canonical_root) {
            return Ok(canonical);
        }
        return Err("Path is outside allowed directory".to_string());
    }

    // Walk up until we find the deepest existing ancestor so non-existent targets
    // (like new folders/files) are still protected against symlink & `..` escapes.
    let mut existing = candidate.as_path();
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    while !existing.exists() {
        let name = existing
            .file_name()
            .ok_or_else(|| "Path is outside allowed directory".to_string())?;
        tail.push(name.to_os_string());
        existing = existing
            .parent()
            .ok_or_else(|| "Path is outside allowed directory".to_string())?;
    }

    let mut resolved = existing
        .canonicalize()
        .map_err(|e| format!("Failed to resolve ancestor path: {e}"))?;

    for segment in tail.iter().rev() {
        let seg_path = Path::new(segment);
        for comp in seg_path.components() {
            match comp {
                Component::Normal(c) => resolved.push(c),
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err("Path traversal is not allowed".to_string());
                }
                Component::CurDir => {}
            }
        }
    }

    if !resolved.starts_with(&canonical_root) {
        return Err("Path is outside allowed directory".to_string());
    }
    Ok(resolved)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_sandbox() -> (tempfile::TempDir, PathSandbox) {
        let tmp = tempfile::tempdir().unwrap();
        let cols = tmp.path().join("collections");
        let uploads = tmp.path().join("uploads");
        let trash = tmp.path().join("trash");
        let plugins = tmp.path().join("plugins");
        let sandbox = PathSandbox::new(cols, uploads, trash, plugins).unwrap();
        sandbox.ensure_dirs().unwrap();
        (tmp, sandbox)
    }

    #[test]
    fn allows_valid_existing_and_new_paths() {
        let (_tmp, sb) = make_sandbox();
        let existing = sb.collections_dir.join("my-api");
        std::fs::create_dir_all(&existing).unwrap();

        assert!(sb
            .validate_collection_path(&existing.to_string_lossy())
            .is_ok());
        assert!(sb.validate_collection_path("new-api/users.yaml").is_ok());
        assert!(sb
            .validate_collection_path(&sb.collections_dir.join("fresh-col").to_string_lossy())
            .is_ok());
    }

    #[test]
    fn rejects_traversal_and_outside_absolute_paths() {
        let (_tmp, sb) = make_sandbox();
        assert!(sb.validate_collection_path("/etc/passwd").is_err());
        assert!(sb.validate_collection_path("../outside").is_err());
        assert!(sb.validate_collection_path("a/../../outside").is_err());
        assert!(sb.validate_collection_path("").is_err());
        assert!(sb.validate_collection_path("bad\0name").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_escape() {
        let (tmp, sb) = make_sandbox();
        let outside = tmp.path().join("outside-secret");
        std::fs::create_dir_all(&outside).unwrap();
        let link = sb.collections_dir.join("escape");
        std::os::unix::fs::symlink(&outside, &link).unwrap();

        assert!(sb
            .validate_collection_path(&link.to_string_lossy())
            .is_err());
        assert!(sb
            .validate_collection_path(&link.join("nested.yaml").to_string_lossy())
            .is_err());
    }

    #[test]
    fn validates_single_names_and_sanitizes_filenames() {
        assert!(validate_single_name("my-folder").is_ok());
        assert!(validate_single_name("../evil").is_err());
        assert!(validate_single_name("a/b").is_err());
        assert!(validate_single_name(".").is_err());
        assert_eq!(
            sanitize_filename("../../my file (1).json"),
            "my_file__1_.json"
        );
    }
}
