#[cfg(feature = "desktop")]
use tauri::State;

use crate::http::cookies::{CookieEntry, CookieJarManager};

pub fn get_cookie_jar_core(
    collection_path: &str,
    cookie_jar: &CookieJarManager,
) -> Result<Vec<CookieEntry>, String> {
    cookie_jar.get_cookies(collection_path)
}

pub fn delete_cookie_core(
    collection_path: &str,
    name: &str,
    domain: &str,
    cookie_jar: &CookieJarManager,
) -> Result<(), String> {
    cookie_jar.delete_cookie(collection_path, name, domain)
}

pub fn clear_cookie_jar_core(
    collection_path: &str,
    cookie_jar: &CookieJarManager,
) -> Result<(), String> {
    cookie_jar.clear_jar(collection_path)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn get_cookie_jar(
    collection_path: String,
    cookie_jar: State<'_, CookieJarManager>,
) -> Result<Vec<CookieEntry>, String> {
    get_cookie_jar_core(&collection_path, &cookie_jar)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn delete_cookie(
    collection_path: String,
    name: String,
    domain: String,
    cookie_jar: State<'_, CookieJarManager>,
) -> Result<(), String> {
    delete_cookie_core(&collection_path, &name, &domain, &cookie_jar)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn clear_cookie_jar(
    collection_path: String,
    cookie_jar: State<'_, CookieJarManager>,
) -> Result<(), String> {
    clear_cookie_jar_core(&collection_path, &cookie_jar)
}
