use serde::{Deserialize, Serialize};

use super::auth::AuthConfig;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "UPPERCASE")]
#[allow(clippy::upper_case_acronyms)]
pub enum HttpMethod {
    #[default]
    GET,
    POST,
    PUT,
    PATCH,
    DELETE,
    HEAD,
    OPTIONS,
}

impl HttpMethod {
    pub fn to_reqwest(&self) -> reqwest::Method {
        match self {
            HttpMethod::GET => reqwest::Method::GET,
            HttpMethod::POST => reqwest::Method::POST,
            HttpMethod::PUT => reqwest::Method::PUT,
            HttpMethod::PATCH => reqwest::Method::PATCH,
            HttpMethod::DELETE => reqwest::Method::DELETE,
            HttpMethod::HEAD => reqwest::Method::HEAD,
            HttpMethod::OPTIONS => reqwest::Method::OPTIONS,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum BodyType {
    Json,
    Xml,
    FormData,
    #[serde(alias = "form-urlencoded")]
    Urlencoded,
    Raw,
    Binary,
    #[default]
    None,
}

/// Parse `application/x-www-form-urlencoded` body content into key-value pairs.
pub fn parse_urlencoded_content(raw: &str) -> Vec<(String, String)> {
    if raw.trim().is_empty() {
        return Vec::new();
    }
    raw.split('&')
        .filter(|part| !part.is_empty())
        .filter_map(|part| {
            let (k, v) = part.split_once('=').unwrap_or((part, ""));
            let key = decode_form_component(k);
            if key.is_empty() {
                None
            } else {
                Some((key, decode_form_component(v)))
            }
        })
        .collect()
}

fn decode_form_component(s: &str) -> String {
    let plus_as_space = s.replace('+', " ");
    urlencoding::decode(&plus_as_space)
        .map(|cow| cow.into_owned())
        .unwrap_or(plus_as_space)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyValuePair {
    #[serde(default)]
    pub id: String,
    pub key: String,
    pub value: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// For form-data: "file" means value is a file path whose content is embedded
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value_type: Option<String>,
}

impl KeyValuePair {
    pub fn new(key: String, value: String, enabled: bool) -> Self {
        Self {
            id: String::new(),
            key,
            value,
            enabled,
            value_type: None,
        }
    }
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestBody {
    #[serde(rename = "type")]
    pub body_type: BodyType,
    #[serde(default)]
    pub content: String,
    /// Form-data fields (used when body_type is FormData)
    #[serde(default)]
    pub form_data: Vec<KeyValuePair>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendRequestParams {
    pub method: HttpMethod,
    pub url: String,
    #[serde(default)]
    pub headers: Vec<KeyValuePair>,
    #[serde(default)]
    pub params: Vec<KeyValuePair>,
    pub body: Option<RequestBody>,
    pub auth: Option<AuthConfig>,
    /// Request timeout in milliseconds
    pub timeout_ms: Option<u64>,
    /// Whether to follow redirects (default: true)
    #[serde(default = "default_true")]
    pub follow_redirects: bool,
    /// Whether to verify SSL certificates (default: true)
    #[serde(default = "default_true")]
    pub verify_ssl: bool,
    /// Per-request cookie overrides
    #[serde(default)]
    pub cookies: Option<std::collections::HashMap<String, String>>,
}
