use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

use zip::ZipArchive;

use super::ImportPreview;
use crate::models::collection::CollectionConfig;

/// Check whether `path` is a valid ApiArk `.zip` archive containing `.apiark/apiark.yaml`.
pub fn is_apiark_zip(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    let Ok(file) = File::open(path) else {
        return false;
    };
    let Ok(mut archive) = ZipArchive::new(file) else {
        return false;
    };
    detect_archive_prefix(&mut archive).is_some()
}

/// Detect optional single root folder prefix in an ApiArk ZIP archive.
/// Returns `Some("")` if `.apiark/apiark.yaml` is at root, or `Some("folder/")` if wrapped in a single folder.
fn detect_archive_prefix(archive: &mut ZipArchive<File>) -> Option<String> {
    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        let norm = entry.name().replace('\\', "/");
        if norm == ".apiark/apiark.yaml" {
            return Some(String::new());
        }
        if let Some(prefix) = norm.strip_suffix(".apiark/apiark.yaml") {
            if prefix.ends_with('/') && prefix.matches('/').count() == 1 {
                return Some(prefix.to_string());
            }
        }
    }
    None
}

/// Preview an ApiArk `.apiark.zip` archive without writing to disk.
pub fn preview_apiark_zip(path: &Path) -> Result<ImportPreview, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open archive: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("Invalid ZIP archive: {e}"))?;
    let prefix = detect_archive_prefix(&mut archive)
        .ok_or("Not a valid ApiArk archive: missing .apiark/apiark.yaml")?;

    let mut collection_name = path
        .file_stem()
        .map(|s| s.to_string_lossy().trim_end_matches(".apiark").to_string())
        .unwrap_or_else(|| "Imported Collection".to_string());
    let mut request_count = 0usize;
    let mut folder_count = 0usize;
    let mut environment_count = 0usize;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Failed to read ZIP entry: {e}"))?;
        let Some(enclosed) = entry.enclosed_name() else {
            continue;
        };
        let norm = enclosed.to_string_lossy().replace('\\', "/");
        let rel = if prefix.is_empty() {
            norm.as_str()
        } else {
            match norm.strip_prefix(&prefix) {
                Some(r) => r,
                None => continue,
            }
        };
        if rel.is_empty() {
            continue;
        }

        if rel == ".apiark/apiark.yaml" {
            let mut content = String::new();
            if entry.read_to_string(&mut content).is_ok() {
                if let Ok(cfg) = serde_yaml::from_str::<CollectionConfig>(&content) {
                    collection_name = cfg.name;
                }
            }
            continue;
        }

        if rel.starts_with(".apiark/environments/")
            && (rel.ends_with(".yaml") || rel.ends_with(".yml"))
        {
            environment_count += 1;
            continue;
        }

        if rel.starts_with(".apiark/") || rel == ".apiark" {
            continue;
        }

        if entry.is_dir() {
            if !rel.trim_end_matches('/').starts_with('.') {
                folder_count += 1;
            }
        } else if (rel.ends_with(".yaml") || rel.ends_with(".yml"))
            && !rel.ends_with("/_folder.yaml")
            && rel != "_folder.yaml"
        {
            request_count += 1;
        }
    }

    Ok(ImportPreview {
        collection_name,
        request_count,
        folder_count,
        environment_count,
        warnings: Vec::new(),
    })
}

/// Extract an ApiArk `.apiark.zip` archive into a unique folder inside `target_dir`.
/// Rejects path-traversal entries and skips `.env` / `.env.local` files.
pub fn import_apiark_zip(path: &Path, target_dir: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open archive: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("Invalid ZIP archive: {e}"))?;
    let prefix = detect_archive_prefix(&mut archive)
        .ok_or("Not a valid ApiArk archive: missing .apiark/apiark.yaml")?;

    let preview = preview_apiark_zip(path)?;
    let base_name = sanitize_dir_name(&preview.collection_name);
    let dest_dir = unique_collection_dir(target_dir, &base_name);

    fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("Failed to create destination directory: {e}"))?;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Failed to read ZIP entry: {e}"))?;
        let Some(enclosed) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            tracing::warn!("Skipping unsafe ZIP entry: {}", entry.name());
            continue;
        };

        let norm = enclosed.to_string_lossy().replace('\\', "/");
        let rel = if prefix.is_empty() {
            norm.as_str()
        } else {
            match norm.strip_prefix(&prefix) {
                Some(r) => r,
                None => continue,
            }
        };
        let rel = rel.trim_start_matches('/');
        if rel.is_empty() {
            continue;
        }

        // Skip hidden root files except .apiark/ and skip .env secrets
        let first_segment = rel.split('/').next().unwrap_or("");
        if first_segment.starts_with('.') && first_segment != ".apiark" {
            continue;
        }
        let file_name = rel.rsplit('/').next().unwrap_or("");
        if file_name == ".env" || file_name == ".env.local" {
            continue;
        }

        let mut target_path = dest_dir.clone();
        for component in rel.split('/').filter(|c| !c.is_empty()) {
            target_path.push(component);
        }

        if entry.is_dir() {
            fs::create_dir_all(&target_path).map_err(|e| {
                format!("Failed to create directory {}: {e}", target_path.display())
            })?;
        } else {
            if let Some(parent) = target_path.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create parent dir: {e}"))?;
            }
            let mut out = File::create(&target_path)
                .map_err(|e| format!("Failed to create file {}: {e}", target_path.display()))?;
            std::io::copy(&mut entry, &mut out)
                .map_err(|e| format!("Failed to extract file {}: {e}", target_path.display()))?;
        }
    }

    Ok(dest_dir.to_string_lossy().to_string())
}

fn sanitize_dir_name(name: &str) -> String {
    let sanitized: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else if c == ' ' {
                '-'
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = sanitized.trim_matches(|c: char| c == '-' || c == '_' || c == '.');
    if trimmed.is_empty() {
        "imported-collection".to_string()
    } else {
        trimmed.to_lowercase()
    }
}

fn unique_collection_dir(target_dir: &Path, base_name: &str) -> PathBuf {
    let candidate = target_dir.join(base_name);
    if !candidate.exists() {
        return candidate;
    }
    let mut i = 1usize;
    loop {
        let next = target_dir.join(format!("{base_name}-{i}"));
        if !next.exists() {
            return next;
        }
        i += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::exporter::apiark::export_to_apiark_zip_at;
    use crate::storage::collection::load_collection_tree;
    use std::io::Write;
    use tempfile::tempdir;

    #[test]
    fn test_apiark_zip_roundtrip_and_zip_slip_protection() {
        let dir = tempdir().unwrap();
        let src = dir.path().join("my-api");
        fs::create_dir_all(src.join(".apiark/environments")).unwrap();
        fs::create_dir_all(src.join("users")).unwrap();
        fs::write(
            src.join(".apiark/apiark.yaml"),
            "name: My API\nversion: 1\n",
        )
        .unwrap();
        fs::write(
            src.join(".apiark/environments/dev.yaml"),
            "name: Dev\nvariables:\n  baseUrl: https://example.com\n",
        )
        .unwrap();
        fs::write(
            src.join("users/list.yaml"),
            "name: List Users\nmethod: GET\nurl: https://example.com/users\n",
        )
        .unwrap();

        let zip_path = dir.path().join("my-api.apiark.zip");
        export_to_apiark_zip_at(&src, &zip_path).unwrap();

        assert!(is_apiark_zip(&zip_path));
        let preview = preview_apiark_zip(&zip_path).unwrap();
        assert_eq!(preview.collection_name, "My API");
        assert_eq!(preview.request_count, 1);
        assert_eq!(preview.folder_count, 1);
        assert_eq!(preview.environment_count, 1);

        let restore_root = dir.path().join("restored");
        let imported_path = import_apiark_zip(&zip_path, &restore_root).unwrap();
        let tree = load_collection_tree(Path::new(&imported_path)).unwrap();
        match tree {
            crate::models::collection::CollectionNode::Collection { name, children, .. } => {
                assert_eq!(name, "My API");
                assert_eq!(children.len(), 1);
            }
            _ => panic!("expected collection"),
        }

        // Also test zip-slip entry is skipped safely
        let evil_zip = dir.path().join("evil.apiark.zip");
        {
            let f = File::create(&evil_zip).unwrap();
            let mut zw = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zw.start_file(".apiark/apiark.yaml", opts).unwrap();
            zw.write_all(b"name: Evil Test\nversion: 1\n").unwrap();
            zw.start_file("../escape.txt", opts).unwrap();
            zw.write_all(b"pwned").unwrap();
            zw.finish().unwrap();
        }
        let evil_target = dir.path().join("safe-root");
        fs::create_dir_all(&evil_target).unwrap();
        let _ = import_apiark_zip(&evil_zip, &evil_target).unwrap();
        assert!(!dir.path().join("escape.txt").exists());
    }
}
