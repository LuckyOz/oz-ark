use std::collections::HashMap;
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use walkdir::WalkDir;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RequestFile {
    name: String,
    method: String,
    url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    protocol: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    headers: HashMap<String, String>,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    disabled_headers: HashMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    auth: Option<serde_yaml::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    body: Option<RequestBody>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    params: Option<HashMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    assert: Option<serde_yaml::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tests: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pre_request_script: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    post_response_script: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    cookies: Option<HashMap<String, String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    saved_responses: Vec<serde_yaml::Value>,
}

#[derive(Debug, Serialize, Deserialize)]
struct RequestBody {
    #[serde(rename = "type")]
    body_type: String,
    #[serde(default)]
    content: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct EnvironmentFile {
    name: String,
    #[serde(default)]
    variables: HashMap<String, String>,
    #[serde(default)]
    secrets: Vec<String>,
}

/// List collections found in a directory by looking for .apiark/apiark.yaml
pub fn list_collections(args: &Value) -> Result<String, String> {
    let dir = args
        .get("directory")
        .and_then(|d| d.as_str())
        .ok_or("Missing 'directory' argument")?;

    let path = Path::new(dir);
    if !path.exists() {
        return Err(format!("Directory does not exist: {dir}"));
    }

    let mut collections = Vec::new();

    for entry in WalkDir::new(path).max_depth(3).into_iter().flatten() {
        if entry.file_name() == "apiark.yaml" {
            if let Some(parent) = entry.path().parent() {
                if parent.file_name().map_or(false, |n| n == ".apiark") {
                    if let Some(collection_dir) = parent.parent() {
                        collections.push(collection_dir.to_string_lossy().to_string());
                    }
                }
            }
        }
    }

    Ok(serde_json::to_string_pretty(&collections).unwrap_or_default())
}

/// List all .yaml request files in a collection
pub fn list_requests(args: &Value) -> Result<String, String> {
    let collection_path = args
        .get("collection_path")
        .and_then(|p| p.as_str())
        .ok_or("Missing 'collection_path' argument")?;

    let path = Path::new(collection_path);
    if !path.exists() {
        return Err(format!("Collection not found: {collection_path}"));
    }

    let mut requests = Vec::new();

    for entry in WalkDir::new(path).into_iter().flatten() {
        let file_path = entry.path();
        if file_path.extension().map_or(false, |e| e == "yaml" || e == "yml") {
            // Skip config files
            let name = file_path.file_name().unwrap_or_default().to_string_lossy();
            if name == "apiark.yaml" || name.starts_with('_') || name.starts_with('.') {
                continue;
            }
            // Skip environment files
            if file_path
                .to_string_lossy()
                .replace('\\', "/")
                .contains(".apiark/environments")
            {
                continue;
            }

            // Try to parse as a request
            if let Ok(content) = fs::read_to_string(file_path) {
                if let Ok(req) = serde_yaml::from_str::<RequestFile>(&content) {
                    requests.push(serde_json::json!({
                        "name": req.name,
                        "method": req.method,
                        "url": req.url,
                        "path": file_path.to_string_lossy(),
                        "description": req.description,
                    }));
                }
            }
        }
    }

    Ok(serde_json::to_string_pretty(&requests).unwrap_or_default())
}

/// Read a specific request file
pub fn read_request(args: &Value) -> Result<String, String> {
    let file_path = args
        .get("file_path")
        .and_then(|p| p.as_str())
        .ok_or("Missing 'file_path' argument")?;

    let content = fs::read_to_string(file_path)
        .map_err(|e| format!("Failed to read file: {e}"))?;

    Ok(content)
}

/// Send an HTTP request
pub fn send_http_request(args: &Value) -> Result<String, String> {
    let method = args
        .get("method")
        .and_then(|m| m.as_str())
        .ok_or("Missing 'method' argument")?;
    let url = args
        .get("url")
        .and_then(|u| u.as_str())
        .ok_or("Missing 'url' argument")?;

    let headers: HashMap<String, String> = args
        .get("headers")
        .and_then(|h| serde_json::from_value(h.clone()).ok())
        .unwrap_or_default();

    let body = args.get("body").and_then(|b| b.as_str());

    // Use a runtime to execute the async request
    let rt = tokio::runtime::Runtime::new()
        .map_err(|e| format!("Failed to create runtime: {e}"))?;

    rt.block_on(async {
        let client = reqwest::Client::new();
        let mut builder = client.request(
            method.parse().map_err(|_| format!("Invalid method: {method}"))?,
            url,
        );

        for (k, v) in &headers {
            builder = builder.header(k.as_str(), v.as_str());
        }

        if let Some(body_str) = body {
            builder = builder.body(body_str.to_string());
        }

        let response = builder.send().await
            .map_err(|e| format!("Request failed: {e}"))?;

        let status = response.status().as_u16();
        let status_text = response.status().canonical_reason().unwrap_or("").to_string();
        let resp_headers: HashMap<String, String> = response
            .headers()
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_str().unwrap_or("").to_string()))
            .collect();
        let body_text = response.text().await
            .map_err(|e| format!("Failed to read response: {e}"))?;

        let result = serde_json::json!({
            "status": status,
            "statusText": status_text,
            "headers": resp_headers,
            "body": if body_text.len() > 10000 {
                format!("{}... (truncated, {} bytes total)", &body_text[..10000], body_text.len())
            } else {
                body_text
            }
        });

        Ok(serde_json::to_string_pretty(&result).unwrap_or_default())
    })
}

/// List environments for a collection
pub fn list_environments(args: &Value) -> Result<String, String> {
    let collection_path = args
        .get("collection_path")
        .and_then(|p| p.as_str())
        .ok_or("Missing 'collection_path' argument")?;

    let env_dir = Path::new(collection_path)
        .join(".apiark")
        .join("environments");

    if !env_dir.exists() {
        return Ok("[]".to_string());
    }

    let mut envs = Vec::new();

    let entries = fs::read_dir(&env_dir)
        .map_err(|e| format!("Failed to read environments: {e}"))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().map_or(false, |e| e == "yaml" || e == "yml") {
            if let Ok(content) = fs::read_to_string(&path) {
                if let Ok(env) = serde_yaml::from_str::<EnvironmentFile>(&content) {
                    envs.push(serde_json::json!({
                        "name": env.name,
                        "variableCount": env.variables.len(),
                        "secretCount": env.secrets.len(),
                    }));
                }
            }
        }
    }

    Ok(serde_json::to_string_pretty(&envs).unwrap_or_default())
}

fn parse_optional_script(val: &Value) -> Option<String> {
    match val.as_str() {
        Some(s) if !s.trim().is_empty() => Some(s.to_string()),
        _ => None,
    }
}

fn apply_optional_request_fields(req: &mut RequestFile, args: &Value) -> Result<(), String> {
    if let Some(v) = args.get("description") {
        req.description = if v.is_null() {
            None
        } else {
            Some(
                v.as_str()
                    .ok_or("Invalid 'description': expected string or null")?
                    .to_string(),
            )
        };
    }

    if let Some(v) = args.get("headers") {
        req.headers = if v.is_null() {
            HashMap::new()
        } else {
            serde_json::from_value(v.clone())
                .map_err(|e| format!("Invalid 'headers': {e}"))?
        };
    }

    if let Some(v) = args
        .get("disabledHeaders")
        .or_else(|| args.get("disabled_headers"))
    {
        req.disabled_headers = if v.is_null() {
            HashMap::new()
        } else {
            serde_json::from_value(v.clone())
                .map_err(|e| format!("Invalid 'disabledHeaders': {e}"))?
        };
    }

    if let Some(v) = args.get("params") {
        req.params = if v.is_null() {
            None
        } else {
            let map: HashMap<String, String> = serde_json::from_value(v.clone())
                .map_err(|e| format!("Invalid 'params': {e}"))?;
            if map.is_empty() {
                None
            } else {
                Some(map)
            }
        };
    }

    if let Some(v) = args.get("body") {
        req.body = if v.is_null() {
            None
        } else if let Some(s) = v.as_str() {
            Some(RequestBody {
                body_type: "json".to_string(),
                content: s.to_string(),
            })
        } else if v.is_object() {
            let body_type = v
                .get("type")
                .and_then(|t| t.as_str())
                .unwrap_or("json")
                .to_string();
            let content = v
                .get("content")
                .and_then(|c| c.as_str())
                .unwrap_or("")
                .to_string();
            Some(RequestBody { body_type, content })
        } else {
            return Err("Invalid 'body': expected object {type, content}, string, or null".into());
        };
    }

    if let Some(v) = args
        .get("preRequestScript")
        .or_else(|| args.get("pre_request_script"))
    {
        req.pre_request_script = parse_optional_script(v);
    }

    if let Some(v) = args
        .get("postResponseScript")
        .or_else(|| args.get("post_response_script"))
    {
        req.post_response_script = parse_optional_script(v);
    }

    if let Some(v) = args.get("tests") {
        req.tests = parse_optional_script(v);
    }

    Ok(())
}

/// Create a new request file in a collection
pub fn create_request(args: &Value) -> Result<String, String> {
    let collection_path = args
        .get("collection_path")
        .and_then(|p| p.as_str())
        .ok_or("Missing 'collection_path' argument")?;
    let name = args
        .get("name")
        .and_then(|n| n.as_str())
        .ok_or("Missing 'name' argument")?;
    let method = args
        .get("method")
        .and_then(|m| m.as_str())
        .ok_or("Missing 'method' argument")?;
    let url = args
        .get("url")
        .and_then(|u| u.as_str())
        .ok_or("Missing 'url' argument")?;
    let folder = args.get("folder").and_then(|f| f.as_str());

    let target_dir = if let Some(f) = folder {
        Path::new(collection_path).join(f)
    } else {
        Path::new(collection_path).to_path_buf()
    };

    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to create directory: {e}"))?;

    let filename: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect();
    let filename = filename.trim_matches('-');
    let filename = if filename.is_empty() { "request" } else { filename };
    let file_path = target_dir.join(format!("{filename}.yaml"));

    let mut request = RequestFile {
        name: name.to_string(),
        method: method.to_uppercase(),
        url: url.to_string(),
        protocol: None,
        description: None,
        headers: HashMap::new(),
        disabled_headers: HashMap::new(),
        auth: None,
        body: None,
        params: None,
        assert: None,
        tests: None,
        pre_request_script: None,
        post_response_script: None,
        cookies: None,
        saved_responses: Vec::new(),
    };

    apply_optional_request_fields(&mut request, args)?;

    let yaml = serde_yaml::to_string(&request)
        .map_err(|e| format!("Failed to serialize: {e}"))?;

    fs::write(&file_path, &yaml)
        .map_err(|e| format!("Failed to write file: {e}"))?;

    Ok(format!("Created request at {}", file_path.display()))
}

/// Update an existing request YAML file in place
pub fn update_request(args: &Value) -> Result<String, String> {
    let file_path = args
        .get("file_path")
        .and_then(|p| p.as_str())
        .ok_or("Missing 'file_path' argument")?;

    let content = fs::read_to_string(file_path)
        .map_err(|e| format!("Failed to read file: {e}"))?;
    let mut request: RequestFile = serde_yaml::from_str(&content)
        .map_err(|e| format!("Failed to parse request YAML: {e}"))?;

    if let Some(name) = args.get("name").and_then(|n| n.as_str()) {
        request.name = name.to_string();
    }
    if let Some(method) = args.get("method").and_then(|m| m.as_str()) {
        request.method = method.to_uppercase();
    }
    if let Some(url) = args.get("url").and_then(|u| u.as_str()) {
        request.url = url.to_string();
    }

    apply_optional_request_fields(&mut request, args)?;

    let yaml = serde_yaml::to_string(&request)
        .map_err(|e| format!("Failed to serialize: {e}"))?;

    fs::write(file_path, &yaml)
        .map_err(|e| format!("Failed to write file: {e}"))?;

    Ok(format!("Updated request at {file_path}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn create_and_update_request_with_scripts() {
        let temp_dir = std::env::temp_dir().join(format!("apiark_mcp_test_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).unwrap();

        let create_args = serde_json::json!({
            "collection_path": temp_dir.to_string_lossy(),
            "name": "Login User",
            "method": "post",
            "url": "{{baseUrl}}/auth/login",
            "headers": { "Content-Type": "application/json" },
            "body": { "type": "json", "content": "{\"email\":\"test@example.com\"}" },
            "preRequestScript": "ark.env.set(\"timestamp\", String(Date.now()));",
            "postResponseScript": "const res = ark.response.json();\nif (res?.token) ark.env.set(\"token\", res.token);",
            "tests": "ark.test(\"status 200\", () => ark.expect(ark.response.status).to.equal(200));"
        });

        let msg = create_request(&create_args).unwrap();
        let file_path = temp_dir.join("login-user.yaml");
        assert!(msg.contains("Created request"));
        assert!(file_path.exists());

        let yaml = fs::read_to_string(&file_path).unwrap();
        assert!(yaml.contains("preRequestScript:"));
        assert!(yaml.contains("postResponseScript:"));
        assert!(yaml.contains("ark.env.set"));

        let update_args = serde_json::json!({
            "file_path": file_path.to_string_lossy(),
            "postResponseScript": "ark.env.set(\"token\", \"updated\");"
        });
        update_request(&update_args).unwrap();
        let parsed: RequestFile = serde_yaml::from_str(&fs::read_to_string(&file_path).unwrap()).unwrap();
        assert_eq!(parsed.post_response_script.as_deref(), Some("ark.env.set(\"token\", \"updated\");"));
        assert_eq!(parsed.headers.get("Content-Type").map(String::as_str), Some("application/json"));

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
