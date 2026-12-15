use std::collections::HashMap;
use std::fs;
use std::path::Path;

use crate::models::environment::{EnvironmentFile, EnvironmentScope};

/// Load all environments from both shared and personal directories.
pub fn load_environments(collection_path: &Path) -> Result<Vec<EnvironmentFile>, String> {
    let mut envs = Vec::new();

    // Load shared environments (.apiark/environments/)
    let shared_dir = collection_path.join(".apiark").join("environments");
    load_envs_from_dir(&shared_dir, EnvironmentScope::Shared, &mut envs)?;

    // Load personal environments (.apiark/environments.local/)
    let personal_dir = collection_path.join(".apiark").join("environments.local");
    load_envs_from_dir(&personal_dir, EnvironmentScope::Personal, &mut envs)?;

    envs.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(envs)
}

fn load_envs_from_dir(
    dir: &Path,
    scope: EnvironmentScope,
    envs: &mut Vec<EnvironmentFile>,
) -> Result<(), String> {
    if !dir.exists() {
        return Ok(());
    }

    let entries = fs::read_dir(dir).map_err(|e| format!("Failed to read environments dir: {e}"))?;

    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read dir entry: {e}"))?;
        let path = entry.path();
        if path.extension().is_some_and(|e| e == "yaml" || e == "yml") {
            let content = fs::read_to_string(&path)
                .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
            let mut env: EnvironmentFile = serde_yaml::from_str(&content)
                .map_err(|e| format!("Invalid environment YAML {}: {e}", path.display()))?;
            env.scope = scope.clone();
            envs.push(env);
        }
    }
    Ok(())
}

/// Parse a .env file into a HashMap.
fn parse_dotenv(path: &Path) -> HashMap<String, String> {
    let content = match fs::read_to_string(path) {
        Ok(c) => c,
        Err(_) => return HashMap::new(),
    };

    let mut vars = HashMap::new();
    for line in content.lines() {
        let line = line.trim();
        // Skip comments and blank lines
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((key, value)) = line.split_once('=') {
            let key = key.trim().to_string();
            let value = value.trim().to_string();
            // Strip surrounding quotes if present
            let value = if (value.starts_with('"') && value.ends_with('"'))
                || (value.starts_with('\'') && value.ends_with('\''))
            {
                value[1..value.len() - 1].to_string()
            } else {
                value
            };
            vars.insert(key, value);
        }
    }

    vars
}

/// Load variables from the collection root .env file.
pub fn load_root_dotenv(collection_path: &Path) -> HashMap<String, String> {
    let env_path = collection_path.join(".env");
    if !env_path.exists() {
        return HashMap::new();
    }
    parse_dotenv(&env_path)
}

/// Load secrets from the .apiark/.env file.
pub fn load_dotenv_secrets(collection_path: &Path) -> HashMap<String, String> {
    let env_path = collection_path.join(".apiark").join(".env");
    if !env_path.exists() {
        return HashMap::new();
    }
    parse_dotenv(&env_path)
}

/// Resolve all variables for a given environment, merging:
/// 1. Root .env variables (lowest priority)
/// 2. Environment YAML variables
/// 3. .apiark/.env secrets (declared in environment's secrets list) (highest priority)
pub fn get_resolved_variables(
    collection_path: &Path,
    environment_name: &str,
) -> Result<HashMap<String, String>, String> {
    let envs = load_environments(collection_path)?;
    let env = envs
        .iter()
        .find(|e| e.name == environment_name)
        .ok_or_else(|| format!("Environment '{}' not found", environment_name))?;

    // Start with root .env (lowest priority)
    let mut variables = load_root_dotenv(collection_path);

    // Override with environment YAML variables
    variables.extend(env.variables.clone());

    // Override with .apiark/.env secrets (highest priority)
    let secrets = load_dotenv_secrets(collection_path);
    for secret_key in &env.secrets {
        if let Some(value) = secrets.get(secret_key) {
            variables.insert(secret_key.clone(), value.clone());
        }
    }
    Ok(variables)
}

/// Save an environment file to disk. Saves to shared or personal directory based on scope.
pub fn save_environment(collection_path: &Path, env: &EnvironmentFile) -> Result<(), String> {
    let subdir = scope_subdir(&env.scope);
    let env_dir = collection_path.join(".apiark").join(subdir);
    fs::create_dir_all(&env_dir).map_err(|e| format!("Failed to create environments dir: {e}"))?;

    // Ensure .gitignore exists in personal dir
    if matches!(env.scope, EnvironmentScope::Personal) {
        let gitignore = env_dir.join(".gitignore");
        if !gitignore.exists() {
            let _ = fs::write(&gitignore, "*\n!.gitignore\n");
        }
    }

    let filename = env.name.to_lowercase().replace(' ', "-");
    let file_path = env_dir.join(format!("{filename}.yaml"));

    let yaml =
        serde_yaml::to_string(env).map_err(|e| format!("Failed to serialize environment: {e}"))?;

    // Atomic write
    let tmp_path = file_path.with_extension("apiark.tmp");
    fs::write(&tmp_path, &yaml).map_err(|e| format!("Failed to write temp file: {e}"))?;
    fs::rename(&tmp_path, &file_path).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("Failed to rename temp file: {e}")
    })
}

fn scope_subdir(scope: &EnvironmentScope) -> &'static str {
    match scope {
        EnvironmentScope::Personal => "environments.local",
        EnvironmentScope::Shared => "environments",
    }
}

/// Delete an environment file from disk for the given scope (or search shared then personal if scope is None).
pub fn delete_environment(
    collection_path: &Path,
    name: &str,
    scope: Option<&EnvironmentScope>,
) -> Result<(), String> {
    let scopes: Vec<EnvironmentScope> = match scope {
        Some(s) => vec![s.clone()],
        None => vec![EnvironmentScope::Shared, EnvironmentScope::Personal],
    };

    let slug = name.to_lowercase().replace(' ', "-");

    for s in scopes {
        let dir = collection_path.join(".apiark").join(scope_subdir(&s));
        if !dir.exists() {
            continue;
        }

        // First match by parsed environment name in any .yaml/.yml file inside the scope dir
        let entries =
            fs::read_dir(&dir).map_err(|e| format!("Failed to read environments dir: {e}"))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("Failed to read dir entry: {e}"))?;
            let path = entry.path();
            if path.extension().is_some_and(|e| e == "yaml" || e == "yml") {
                if let Ok(content) = fs::read_to_string(&path) {
                    if let Ok(env) = serde_yaml::from_str::<EnvironmentFile>(&content) {
                        if env.name == name {
                            fs::remove_file(&path).map_err(|e| {
                                format!("Failed to remove environment {}: {e}", path.display())
                            })?;
                            return Ok(());
                        }
                    }
                }
            }
        }

        // Fallback to slug filename if YAML name differs or couldn't be parsed
        for ext in ["yaml", "yml"] {
            let candidate = dir.join(format!("{slug}.{ext}"));
            if candidate.exists() {
                fs::remove_file(&candidate).map_err(|e| {
                    format!("Failed to remove environment {}: {e}", candidate.display())
                })?;
                return Ok(());
            }
        }
    }

    Err(format!("Environment '{name}' not found"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_collection_dir(label: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("apiark-env-test-{label}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn save_and_delete_environment_by_name_and_scope() {
        let dir = temp_collection_dir("delete");
        let default_env = EnvironmentFile {
            name: "default".to_string(),
            variables: HashMap::from([("baseUrl".to_string(), "http://localhost".to_string())]),
            secrets: vec![],
            scope: EnvironmentScope::Shared,
        };
        let personal_env = EnvironmentFile {
            name: "my-local".to_string(),
            variables: HashMap::new(),
            secrets: vec![],
            scope: EnvironmentScope::Personal,
        };

        save_environment(&dir, &default_env).unwrap();
        save_environment(&dir, &personal_env).unwrap();
        assert_eq!(load_environments(&dir).unwrap().len(), 2);

        delete_environment(&dir, "default", Some(&EnvironmentScope::Shared)).unwrap();
        let remaining = load_environments(&dir).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].name, "my-local");

        delete_environment(&dir, "my-local", None).unwrap();
        assert!(load_environments(&dir).unwrap().is_empty());

        let err = delete_environment(&dir, "missing", None);
        assert!(err.is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
