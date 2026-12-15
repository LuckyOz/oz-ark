use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use crate::models::collection::{
    CollectionConfig, CollectionNode, FolderConfig, RequestFile, RequestMeta,
};

/// Load a collection tree from a directory containing `.apiark/apiark.yaml`.
pub fn load_collection_tree(collection_path: &Path) -> Result<CollectionNode, String> {
    let config_path = collection_path.join(".apiark").join("apiark.yaml");
    if !config_path.exists() {
        return Err(format!(
            "Not a valid collection: {} (missing .apiark/apiark.yaml)",
            collection_path.display()
        ));
    }

    let config_content = fs::read_to_string(&config_path)
        .map_err(|e| format!("Failed to read collection config: {e}"))?;
    let config: CollectionConfig = serde_yaml::from_str(&config_content)
        .map_err(|e| format!("Invalid collection config YAML: {e}"))?;

    let children = scan_directory(collection_path)?;

    Ok(CollectionNode::Collection {
        name: config.name,
        path: collection_path.to_string_lossy().to_string(),
        children,
    })
}

/// Recursively scan a directory for request YAML files and subfolders.
fn scan_directory(dir: &Path) -> Result<Vec<CollectionNode>, String> {
    let mut folders = Vec::new();
    let mut requests = Vec::new();

    let entries = fs::read_dir(dir)
        .map_err(|e| format!("Failed to read directory {}: {e}", dir.display()))?;

    // Check for folder ordering
    let folder_config = load_folder_config(dir);
    let order_map: HashMap<String, usize> = folder_config
        .as_ref()
        .map(|fc| {
            fc.order
                .iter()
                .enumerate()
                .map(|(i, name)| (name.clone(), i))
                .collect()
        })
        .unwrap_or_default();

    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read dir entry: {e}"))?;
        let path = entry.path();
        let file_name = entry.file_name().to_string_lossy().to_string();

        // Skip hidden dirs/files and special files
        if file_name.starts_with('.') || file_name == "_folder.yaml" {
            continue;
        }

        if path.is_dir() {
            let folder_name = file_name.clone();

            let children = scan_directory(&path)?;
            folders.push((
                order_map.get(&file_name).copied().unwrap_or(usize::MAX),
                CollectionNode::Folder {
                    name: folder_name,
                    path: path.to_string_lossy().to_string(),
                    children,
                },
            ));
        } else if file_name.ends_with(".yaml") || file_name.ends_with(".yml") {
            match read_request_meta(&path) {
                Ok(meta) => {
                    let stem = path
                        .file_stem()
                        .map(|s| s.to_string_lossy().to_string())
                        .unwrap_or_default();
                    let detected = meta.detect_protocol();
                    let is_gql = detected == Some("graphql");
                    let protocol = detected.map(|s| s.to_string());
                    requests.push((
                        order_map.get(&stem).copied().unwrap_or(usize::MAX),
                        CollectionNode::Request {
                            name: meta.name,
                            is_graphql: is_gql,
                            method: meta.method,
                            path: path.to_string_lossy().to_string(),
                            protocol,
                        },
                    ));
                }
                Err(e) => {
                    tracing::warn!("Skipping invalid request file {}: {e}", path.display());
                }
            }
        }
    }

    // Sort: folders first (by order then alpha), then requests (by order then alpha)
    folders.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| node_name(&a.1).cmp(node_name(&b.1)))
    });
    requests.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| node_name(&a.1).cmp(node_name(&b.1)))
    });

    let mut result: Vec<CollectionNode> = folders.into_iter().map(|(_, n)| n).collect();
    result.extend(requests.into_iter().map(|(_, n)| n));
    Ok(result)
}

fn node_name(node: &CollectionNode) -> &str {
    match node {
        CollectionNode::Collection { name, .. }
        | CollectionNode::Folder { name, .. }
        | CollectionNode::Request { name, .. } => name,
    }
}

fn load_folder_config(dir: &Path) -> Option<FolderConfig> {
    let path = dir.join("_folder.yaml");
    if !path.exists() {
        return None;
    }
    let content = fs::read_to_string(&path).ok()?;
    serde_yaml::from_str(&content).ok()
}

/// Read only name + method from a request YAML (lightweight).
fn read_request_meta(path: &Path) -> Result<RequestMeta, String> {
    let content =
        fs::read_to_string(path).map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    serde_yaml::from_str::<RequestMeta>(&content)
        .map_err(|e| format!("Invalid request YAML {}: {e}", path.display()))
}

/// Check if a file contains Git merge conflict markers.
fn has_merge_conflicts(content: &str) -> bool {
    content.contains("<<<<<<<") && content.contains(">>>>>>>")
}

/// Read the full request file.
pub fn read_request(path: &Path) -> Result<RequestFile, String> {
    let content =
        fs::read_to_string(path).map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    if has_merge_conflicts(&content) {
        return Err(format!("MERGE_CONFLICT:{}", path.display()));
    }
    serde_yaml::from_str::<RequestFile>(&content)
        .map_err(|e| format!("Invalid request YAML {}: {e}", path.display()))
}

/// Write a request file atomically (write to .tmp, then rename).
pub fn write_request(path: &Path, request: &RequestFile) -> Result<(), String> {
    let yaml =
        serde_yaml::to_string(request).map_err(|e| format!("Failed to serialize request: {e}"))?;
    atomic_write(path, &yaml)
}

/// Create a new request YAML file.
pub fn create_request_file(
    dir: &Path,
    filename: &str,
    request: &RequestFile,
) -> Result<PathBuf, String> {
    let file_path = dir.join(format!("{filename}.yaml"));
    if file_path.exists() {
        return Err(format!("File already exists: {}", file_path.display()));
    }
    write_request(&file_path, request)?;
    Ok(file_path)
}

/// Create a folder in a collection.
pub fn create_folder(parent: &Path, name: &str) -> Result<PathBuf, String> {
    let folder_path = parent.join(name);
    if folder_path.exists() {
        return Err(format!("Folder already exists: {}", folder_path.display()));
    }
    fs::create_dir_all(&folder_path).map_err(|e| format!("Failed to create folder: {e}"))?;
    Ok(folder_path)
}

/// Delete an item (file or folder) by moving it to trash.
/// Moves an item to trash. Returns the trash directory path for undo support.
pub fn delete_item(path: &Path, collection_name: &str) -> Result<String, String> {
    let trash_base = dirs::home_dir()
        .ok_or("Could not determine home directory")?
        .join(".apiark")
        .join("trash")
        .join(collection_name);

    let timestamp = chrono::Utc::now().format("%Y%m%d_%H%M%S").to_string();
    let item_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "unknown".to_string());
    let trash_dir = trash_base.join(format!("{timestamp}_{item_name}"));

    fs::create_dir_all(&trash_dir).map_err(|e| format!("Failed to create trash dir: {e}"))?;

    let dest = trash_dir.join(&item_name);
    if path.is_dir() {
        copy_dir_all(path, &dest)?;
        fs::remove_dir_all(path).map_err(|e| format!("Failed to remove original dir: {e}"))?;
    } else {
        fs::copy(path, &dest).map_err(|e| format!("Failed to copy to trash: {e}"))?;
        fs::remove_file(path).map_err(|e| format!("Failed to remove original file: {e}"))?;
    }

    Ok(trash_dir.to_string_lossy().to_string())
}

fn copy_dir_all(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("Failed to create dir: {e}"))?;
    for entry in fs::read_dir(src).map_err(|e| format!("Failed to read dir: {e}"))? {
        let entry = entry.map_err(|e| format!("Dir entry error: {e}"))?;
        let dest_path = dst.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir_all(&entry.path(), &dest_path)?;
        } else {
            fs::copy(entry.path(), &dest_path).map_err(|e| format!("Failed to copy file: {e}"))?;
        }
    }
    Ok(())
}

fn order_key(path: &Path, is_dir: bool) -> Option<String> {
    if is_dir {
        path.file_name().map(|n| n.to_string_lossy().to_string())
    } else {
        path.file_stem().map(|s| s.to_string_lossy().to_string())
    }
}

/// Rename a file or folder.
pub fn rename_item(path: &Path, new_name: &str) -> Result<PathBuf, String> {
    let parent = path.parent().ok_or("Cannot get parent directory")?;
    let is_dir = path.is_dir();
    let old_key = order_key(path, is_dir);

    // Sanitize the name for use as a filename:
    // replace characters illegal on Windows and problematic on other OSes
    let safe_name: String = new_name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            c if c.is_control() => '-',
            c => c,
        })
        .collect::<String>()
        .trim()
        .to_string();

    if safe_name.is_empty() {
        return Err("Name cannot be empty".to_string());
    }

    let new_path = if path.is_dir() {
        parent.join(&safe_name)
    } else {
        // Preserve .yaml extension for request files
        let ext = path.extension().map(|e| e.to_string_lossy().to_string());
        if let Some(ext) = ext {
            parent.join(format!("{safe_name}.{ext}"))
        } else {
            parent.join(&safe_name)
        }
    };

    if new_path.exists() {
        return Err("A file or folder with that name already exists".to_string());
    }

    fs::rename(path, &new_path).map_err(|e| format!("Failed to rename: {e}"))?;

    // Preserve custom order in _folder.yaml when renaming an ordered item
    if let (Some(old_key), Some(new_key)) = (old_key, order_key(&new_path, is_dir)) {
        if let Some(mut folder_cfg) = load_folder_config(parent) {
            if let Some(pos) = folder_cfg.order.iter().position(|k| k == &old_key) {
                folder_cfg.order[pos] = new_key;
                let _ = save_folder_order(parent, &folder_cfg.order);
            }
        }
    }

    // If it's a request YAML, also update the name field inside
    if new_path.is_file() {
        if let Ok(mut request) = read_request(&new_path) {
            request.name = new_name.to_string();
            let _ = write_request(&new_path, &request);
        }
    }

    // If it's a collection directory, update the name in .apiark/apiark.yaml
    if new_path.is_dir() {
        let config_path = new_path.join(".apiark").join("apiark.yaml");
        if config_path.exists() {
            if let Ok(content) = fs::read_to_string(&config_path) {
                if let Ok(mut config) = serde_yaml::from_str::<CollectionConfig>(&content) {
                    config.name = new_name.to_string();
                    if let Ok(yaml) = serde_yaml::to_string(&config) {
                        let _ = fs::write(&config_path, yaml);
                    }
                }
            }
        }
    }

    Ok(new_path)
}

fn unique_dest_path(target_dir: &Path, source_path: &Path) -> Result<PathBuf, String> {
    let file_name = source_path
        .file_name()
        .ok_or_else(|| format!("Invalid source path: {}", source_path.display()))?;
    let candidate = target_dir.join(file_name);
    if !candidate.exists() {
        return Ok(candidate);
    }

    if source_path.is_dir() {
        let base = file_name.to_string_lossy();
        let mut i = 1usize;
        loop {
            let next = target_dir.join(format!("{base}-{i}"));
            if !next.exists() {
                return Ok(next);
            }
            i += 1;
        }
    }

    let stem = source_path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "request".to_string());
    let ext = source_path
        .extension()
        .map(|e| e.to_string_lossy().to_string());

    let mut i = 1usize;
    loop {
        let next_name = match &ext {
            Some(ext) => format!("{stem}-{i}.{ext}"),
            None => format!("{stem}-{i}"),
        };
        let next = target_dir.join(next_name);
        if !next.exists() {
            return Ok(next);
        }
        i += 1;
    }
}

/// Move a request file or folder into `target_dir` (same or different collection).
/// Generates a unique filename on collision and falls back to copy+remove across filesystems.
pub fn move_item(source_path: &Path, target_dir: &Path) -> Result<PathBuf, String> {
    if !source_path.exists() {
        return Err(format!("Source does not exist: {}", source_path.display()));
    }
    if !target_dir.exists() || !target_dir.is_dir() {
        return Err(format!(
            "Target directory is invalid: {}",
            target_dir.display()
        ));
    }
    if source_path.parent() == Some(target_dir) {
        return Ok(source_path.to_path_buf());
    }
    if source_path.is_dir() && target_dir.starts_with(source_path) {
        return Err("Cannot move a folder into itself or its subfolder".to_string());
    }

    let is_dir = source_path.is_dir();
    let old_key = order_key(source_path, is_dir);
    let old_parent = source_path.parent().map(|p| p.to_path_buf());

    let dest_path = unique_dest_path(target_dir, source_path)?;
    if let Err(rename_err) = fs::rename(source_path, &dest_path) {
        // Cross-device fallback (e.g. moving between different drives on Windows)
        if source_path.is_dir() {
            copy_dir_all(source_path, &dest_path)
                .map_err(|e| format!("Failed to move folder ({rename_err}): {e}"))?;
            fs::remove_dir_all(source_path)
                .map_err(|e| format!("Failed to remove source folder after copy: {e}"))?;
        } else {
            fs::copy(source_path, &dest_path)
                .map_err(|e| format!("Failed to move file ({rename_err}): {e}"))?;
            fs::remove_file(source_path)
                .map_err(|e| format!("Failed to remove source file after copy: {e}"))?;
        }
    }

    // Keep source and target _folder.yaml order lists consistent
    if let (Some(old_parent), Some(old_key)) = (old_parent, old_key) {
        if let Some(mut src_cfg) = load_folder_config(&old_parent) {
            let prev_len = src_cfg.order.len();
            src_cfg.order.retain(|k| k != &old_key);
            if src_cfg.order.len() != prev_len {
                let _ = save_folder_order(&old_parent, &src_cfg.order);
            }
        }
    }
    if let Some(new_key) = order_key(&dest_path, is_dir) {
        if let Some(mut dst_cfg) = load_folder_config(target_dir) {
            if !dst_cfg.order.iter().any(|k| k == &new_key) {
                dst_cfg.order.push(new_key);
                let _ = save_folder_order(target_dir, &dst_cfg.order);
            }
        }
    }

    Ok(dest_path)
}

/// Copy a request file or folder into `target_dir` (same or different collection).
/// Preserves the original name when there is no collision; otherwise appends `-copy` / `(Copy)`.
pub fn copy_item(source_path: &Path, target_dir: &Path) -> Result<PathBuf, String> {
    if !source_path.exists() {
        return Err(format!("Source does not exist: {}", source_path.display()));
    }
    if !target_dir.exists() || !target_dir.is_dir() {
        return Err(format!(
            "Target directory is invalid: {}",
            target_dir.display()
        ));
    }

    let is_dir = source_path.is_dir();
    if is_dir
        && (target_dir.starts_with(source_path) || is_same_or_descendant(source_path, target_dir))
    {
        return Err("Cannot paste a folder into itself or its subfolder".to_string());
    }

    let orig_key = order_key(source_path, is_dir).ok_or("Invalid item name")?;
    let source_parent = source_path.parent();

    let (new_key, dest_path) = if is_dir {
        let candidate = target_dir.join(&orig_key);
        let (folder_key, dest) = if !candidate.exists() {
            (orig_key.clone(), candidate)
        } else {
            let mut index = 1usize;
            loop {
                let candidate_name = if index == 1 {
                    format!("{orig_key}-copy")
                } else {
                    format!("{orig_key}-copy-{index}")
                };
                let candidate_path = target_dir.join(&candidate_name);
                if !candidate_path.exists() {
                    break (candidate_name, candidate_path);
                }
                index += 1;
            }
        };
        copy_dir_all(source_path, &dest)?;
        (folder_key, dest)
    } else {
        let mut request = read_request(source_path)?;
        let ext = source_path
            .extension()
            .map(|e| e.to_string_lossy().to_string())
            .unwrap_or_else(|| "yaml".to_string());
        let direct = target_dir.join(format!("{orig_key}.{ext}"));
        let (file_key, dest) = if !direct.exists() {
            (orig_key.clone(), direct)
        } else {
            let mut index = 1usize;
            loop {
                let (candidate_stem, candidate_name) = if index == 1 {
                    (
                        format!("{orig_key}-copy"),
                        format!("{} (Copy)", request.name),
                    )
                } else {
                    (
                        format!("{orig_key}-copy-{index}"),
                        format!("{} (Copy {index})", request.name),
                    )
                };
                let candidate_path = target_dir.join(format!("{candidate_stem}.{ext}"));
                if !candidate_path.exists() {
                    request.name = candidate_name;
                    break (candidate_stem, candidate_path);
                }
                index += 1;
            }
        };
        write_request(&dest, &request)?;
        (file_key, dest)
    };

    if let Some(mut dst_cfg) = load_folder_config(target_dir) {
        if source_parent == Some(target_dir) {
            if let Some(pos) = dst_cfg.order.iter().position(|k| k == &orig_key) {
                dst_cfg.order.insert(pos + 1, new_key);
                let _ = save_folder_order(target_dir, &dst_cfg.order);
            } else if !dst_cfg.order.iter().any(|k| k == &new_key) {
                dst_cfg.order.push(new_key);
                let _ = save_folder_order(target_dir, &dst_cfg.order);
            }
        } else if !dst_cfg.order.iter().any(|k| k == &new_key) {
            dst_cfg.order.push(new_key);
            let _ = save_folder_order(target_dir, &dst_cfg.order);
        }
    }

    Ok(dest_path)
}

fn is_same_or_descendant(parent: &Path, candidate: &Path) -> bool {
    let p = parent
        .to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_lowercase();
    let c = candidate
        .to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_lowercase();
    c == p || c.starts_with(&format!("{p}/"))
}

/// Duplicate a request YAML file in the same directory with an incremented "(Copy)" suffix.
pub fn duplicate_request(path: &Path) -> Result<PathBuf, String> {
    if !path.is_file() {
        return Err(format!("Not a request file: {}", path.display()));
    }
    let parent = path.parent().ok_or("Cannot determine parent directory")?;
    copy_item(path, parent)
}

/// Save the ordering of items within a folder by writing/updating `_folder.yaml`.
pub fn save_folder_order(dir: &Path, order: &[String]) -> Result<(), String> {
    let config_path = dir.join("_folder.yaml");

    // Load existing config or create new
    let mut config = load_folder_config(dir).unwrap_or(FolderConfig {
        name: None,
        auth: None,
        order: Vec::new(),
    });
    config.order = order.to_vec();

    let yaml = serde_yaml::to_string(&config)
        .map_err(|e| format!("Failed to serialize folder config: {e}"))?;
    atomic_write(&config_path, &yaml)
}

/// Load the collection config from .apiark/apiark.yaml.
pub fn load_collection_config(collection_path: &Path) -> Result<CollectionConfig, String> {
    let config_path = collection_path.join(".apiark").join("apiark.yaml");
    let content = fs::read_to_string(&config_path)
        .map_err(|e| format!("Failed to read collection config: {e}"))?;
    serde_yaml::from_str(&content).map_err(|e| format!("Invalid collection config YAML: {e}"))
}

/// Save the collection config to .apiark/apiark.yaml (atomic write).
pub fn save_collection_config(
    collection_path: &Path,
    config: &CollectionConfig,
) -> Result<(), String> {
    let config_path = collection_path.join(".apiark").join("apiark.yaml");
    let yaml = serde_yaml::to_string(config)
        .map_err(|e| format!("Failed to serialize collection config: {e}"))?;
    atomic_write(&config_path, &yaml)
}

/// Write content atomically: write to .tmp file, then rename.
fn atomic_write(path: &Path, content: &str) -> Result<(), String> {
    let tmp_path = path.with_extension("apiark.tmp");
    fs::write(&tmp_path, content).map_err(|e| format!("Failed to write temp file: {e}"))?;
    fs::rename(&tmp_path, path).map_err(|e| {
        // Clean up tmp file on rename failure
        let _ = fs::remove_file(&tmp_path);
        format!("Failed to rename temp file: {e}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::request::HttpMethod;
    use tempfile::tempdir;

    fn sample_request(name: &str) -> RequestFile {
        RequestFile {
            name: name.to_string(),
            method: HttpMethod::POST,
            url: "https://example.com/users".to_string(),
            protocol: None,
            description: Some("Sample description".to_string()),
            headers: HashMap::from([("X-Test".to_string(), "1".to_string())]),
            disabled_headers: HashMap::new(),
            auth: None,
            body: None,
            params: None,
            assert: None,
            tests: Some("ark.test('ok', () => {});".to_string()),
            pre_request_script: None,
            post_response_script: None,
            cookies: None,
            saved_responses: Vec::new(),
        }
    }

    #[test]
    fn test_move_item_across_collections() {
        let dir = tempdir().unwrap();
        let col_a = dir.path().join("col-a");
        let col_b = dir.path().join("col-b");
        fs::create_dir_all(&col_a).unwrap();
        fs::create_dir_all(&col_b).unwrap();

        let src = create_request_file(&col_a, "users", &sample_request("Users")).unwrap();
        // Pre-create collision in col_b
        create_request_file(&col_b, "users", &sample_request("Existing Users")).unwrap();

        let moved = move_item(&src, &col_b).unwrap();
        assert!(!src.exists(), "source file should be removed");
        assert!(moved.exists(), "moved file should exist in target");
        assert_eq!(moved.file_name().unwrap().to_string_lossy(), "users-1.yaml");
    }

    #[test]
    fn test_move_folder_rejects_self_or_descendant() {
        let dir = tempdir().unwrap();
        let folder = create_folder(dir.path(), "auth").unwrap();
        let sub = create_folder(&folder, "v1").unwrap();

        assert!(move_item(&folder, &folder).is_err());
        assert!(move_item(&folder, &sub).is_err());
    }

    #[test]
    fn test_duplicate_request_increments_copy_and_preserves_fields_and_order() {
        let dir = tempdir().unwrap();
        let folder = create_folder(dir.path(), "users").unwrap();
        let orig = create_request_file(&folder, "get-user", &sample_request("Get User")).unwrap();
        save_folder_order(&folder, &["get-user".to_string(), "other".to_string()]).unwrap();

        let copy1 = duplicate_request(&orig).unwrap();
        assert_eq!(
            copy1.file_name().unwrap().to_string_lossy(),
            "get-user-copy.yaml"
        );
        let req1 = read_request(&copy1).unwrap();
        assert_eq!(req1.name, "Get User (Copy)");
        assert_eq!(req1.url, "https://example.com/users");
        assert_eq!(req1.headers.get("X-Test").map(String::as_str), Some("1"));
        assert_eq!(req1.tests.as_deref(), Some("ark.test('ok', () => {});"));

        let copy2 = duplicate_request(&orig).unwrap();
        assert_eq!(
            copy2.file_name().unwrap().to_string_lossy(),
            "get-user-copy-2.yaml"
        );
        let req2 = read_request(&copy2).unwrap();
        assert_eq!(req2.name, "Get User (Copy 2)");

        let cfg = load_folder_config(&folder).unwrap();
        assert_eq!(
            cfg.order,
            vec!["get-user", "get-user-copy-2", "get-user-copy", "other"]
        );
    }

    #[test]
    fn test_rename_and_move_preserve_folder_order() {
        let dir = tempdir().unwrap();
        let src_dir = create_folder(dir.path(), "src").unwrap();
        let dst_dir = create_folder(dir.path(), "dst").unwrap();

        let req_a = create_request_file(&src_dir, "alpha", &sample_request("Alpha")).unwrap();
        let _req_b = create_request_file(&src_dir, "beta", &sample_request("Beta")).unwrap();
        let _req_c = create_request_file(&dst_dir, "gamma", &sample_request("Gamma")).unwrap();

        save_folder_order(&src_dir, &["beta".to_string(), "alpha".to_string()]).unwrap();
        save_folder_order(&dst_dir, &["gamma".to_string()]).unwrap();

        let renamed = rename_item(&req_a, "Apex").unwrap();
        let src_cfg = load_folder_config(&src_dir).unwrap();
        assert_eq!(src_cfg.order, vec!["beta", "Apex"]);

        let moved = move_item(&renamed, &dst_dir).unwrap();
        assert_eq!(moved.file_name().unwrap().to_string_lossy(), "Apex.yaml");
        let src_cfg_after = load_folder_config(&src_dir).unwrap();
        let dst_cfg_after = load_folder_config(&dst_dir).unwrap();
        assert_eq!(src_cfg_after.order, vec!["beta"]);
        assert_eq!(dst_cfg_after.order, vec!["gamma", "Apex"]);
    }

    #[test]
    fn test_copy_item_request_and_folder_across_dirs_and_collisions() {
        let dir = tempdir().unwrap();
        let src_dir = create_folder(dir.path(), "src").unwrap();
        let dst_dir = create_folder(dir.path(), "dst").unwrap();

        let sub = create_folder(&src_dir, "auth").unwrap();
        let req = create_request_file(&sub, "login", &sample_request("Login")).unwrap();

        // Copy request to dst_dir (no collision keeps original filename and name)
        let copied_req = copy_item(&req, &dst_dir).unwrap();
        assert_eq!(
            copied_req.file_name().unwrap().to_string_lossy(),
            "login.yaml"
        );
        assert_eq!(read_request(&copied_req).unwrap().name, "Login");
        assert!(req.exists(), "original request should remain");

        // Paste again into dst_dir (collision creates -copy and (Copy))
        let copied_req2 = copy_item(&req, &dst_dir).unwrap();
        assert_eq!(
            copied_req2.file_name().unwrap().to_string_lossy(),
            "login-copy.yaml"
        );
        assert_eq!(read_request(&copied_req2).unwrap().name, "Login (Copy)");

        // Copy folder to dst_dir and again for collision
        let copied_folder = copy_item(&sub, &dst_dir).unwrap();
        assert_eq!(copied_folder.file_name().unwrap().to_string_lossy(), "auth");
        assert!(copied_folder.join("login.yaml").exists());

        let copied_folder2 = copy_item(&sub, &dst_dir).unwrap();
        assert_eq!(
            copied_folder2.file_name().unwrap().to_string_lossy(),
            "auth-copy"
        );
        assert!(copied_folder2.join("login.yaml").exists());

        // Reject copying a folder into itself or its descendant
        assert!(copy_item(&src_dir, &src_dir).is_err());
        assert!(copy_item(&src_dir, &sub).is_err());
    }
}
