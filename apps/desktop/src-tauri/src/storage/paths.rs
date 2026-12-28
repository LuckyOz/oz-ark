use std::path::PathBuf;

/// Base directory for ApiArk app data (settings, history DB, cookies, trash, uploads).
/// Reads `APIARK_DATA_DIR` when non-empty; otherwise defaults to `~/.apiark`.
pub fn apiark_data_dir() -> Result<PathBuf, String> {
    if let Ok(val) = std::env::var("APIARK_DATA_DIR") {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    Ok(dirs::home_dir()
        .ok_or("Could not determine home directory")?
        .join(".apiark"))
}

/// Default root directory for ApiArk collections.
/// Reads `APIARK_COLLECTIONS_DIR` when non-empty; otherwise defaults to `~/ApiArk`.
pub fn default_collections_dir() -> Result<PathBuf, String> {
    if let Ok(val) = std::env::var("APIARK_COLLECTIONS_DIR") {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    Ok(dirs::home_dir()
        .ok_or("Could not determine home directory")?
        .join("ApiArk"))
}

/// Directory for uploaded temporary files (used by web mode imports, .proto, form-data, backups).
#[allow(dead_code)]
pub fn uploads_dir() -> Result<PathBuf, String> {
    Ok(apiark_data_dir()?.join("uploads"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    static ENV_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn data_dir_respects_env_and_fallback() {
        let _guard = ENV_LOCK.lock().unwrap();
        let prev = std::env::var_os("APIARK_DATA_DIR");

        std::env::set_var("APIARK_DATA_DIR", "/tmp/apiark-test-data");
        assert_eq!(
            apiark_data_dir().unwrap(),
            PathBuf::from("/tmp/apiark-test-data")
        );
        assert_eq!(
            uploads_dir().unwrap(),
            PathBuf::from("/tmp/apiark-test-data/uploads")
        );

        std::env::set_var("APIARK_DATA_DIR", "   ");
        let fallback = apiark_data_dir().unwrap();
        assert!(fallback.ends_with(".apiark"));

        match prev {
            Some(v) => std::env::set_var("APIARK_DATA_DIR", v),
            None => std::env::remove_var("APIARK_DATA_DIR"),
        }
    }

    #[test]
    fn collections_dir_respects_env_and_fallback() {
        let _guard = ENV_LOCK.lock().unwrap();
        let prev = std::env::var_os("APIARK_COLLECTIONS_DIR");

        std::env::set_var("APIARK_COLLECTIONS_DIR", "/tmp/apiark-test-cols");
        assert_eq!(
            default_collections_dir().unwrap(),
            PathBuf::from("/tmp/apiark-test-cols")
        );

        std::env::remove_var("APIARK_COLLECTIONS_DIR");
        let fallback = default_collections_dir().unwrap();
        assert!(fallback.ends_with("ApiArk"));

        match prev {
            Some(v) => std::env::set_var("APIARK_COLLECTIONS_DIR", v),
            None => std::env::remove_var("APIARK_COLLECTIONS_DIR"),
        }
    }
}
