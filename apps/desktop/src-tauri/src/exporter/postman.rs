use std::path::Path;

use serde_json::{json, Value};

use crate::models::auth::AuthConfig;
use crate::models::collection::{CollectionNode, RequestFile};
use crate::storage::collection::{load_collection_tree, read_request};

/// Export an ApiArk collection to Postman v2.1 JSON format.
pub fn export_to_postman(collection_path: &Path) -> Result<String, String> {
    let tree = load_collection_tree(collection_path)?;

    let (name, children) = match &tree {
        CollectionNode::Collection { name, children, .. } => (name.clone(), children),
        _ => return Err("Expected a collection node at root".to_string()),
    };

    let items = export_nodes(children)?;

    let postman = json!({
        "info": {
            "name": name,
            "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
        },
        "item": items
    });

    serde_json::to_string_pretty(&postman)
        .map_err(|e| format!("Failed to serialize Postman JSON: {e}"))
}

fn export_nodes(nodes: &[CollectionNode]) -> Result<Vec<Value>, String> {
    let mut items = Vec::new();

    for node in nodes {
        match node {
            CollectionNode::Folder { name, children, .. } => {
                let sub_items = export_nodes(children)?;
                items.push(json!({
                    "name": name,
                    "item": sub_items
                }));
            }
            CollectionNode::Request { name, path, .. } => {
                let request_path = Path::new(path);
                match read_request(request_path) {
                    Ok(req) => {
                        items.push(export_request(name, &req));
                    }
                    Err(e) => {
                        tracing::warn!("Skipping request {name}: {e}");
                    }
                }
            }
            CollectionNode::Collection { name, children, .. } => {
                // Nested collections become folders
                let sub_items = export_nodes(children)?;
                items.push(json!({
                    "name": name,
                    "item": sub_items
                }));
            }
        }
    }

    Ok(items)
}

fn export_request(name: &str, req: &RequestFile) -> Value {
    let method = format!("{:?}", req.method);

    let mut headers: Vec<Value> = req
        .headers
        .iter()
        .map(|(k, v)| {
            json!({
                "key": k,
                "value": v,
                "type": "text"
            })
        })
        .collect();
    for (k, v) in &req.disabled_headers {
        headers.push(json!({
            "key": k,
            "value": v,
            "type": "text",
            "disabled": true
        }));
    }

    let mut url_obj = serde_json::Map::new();
    url_obj.insert("raw".to_string(), json!(req.url));
    if let Some(params) = &req.params {
        let mut path_vars = Vec::new();
        let mut query_vars = Vec::new();
        for (k, v) in params {
            if req.url.contains(&format!(":{k}")) {
                path_vars.push(json!({ "key": k, "value": v }));
            } else {
                query_vars.push(json!({ "key": k, "value": v }));
            }
        }
        if !path_vars.is_empty() {
            url_obj.insert("variable".to_string(), json!(path_vars));
        }
        if !query_vars.is_empty() {
            url_obj.insert("query".to_string(), json!(query_vars));
        }
    }

    let mut request = json!({
        "method": method,
        "header": headers,
        "url": Value::Object(url_obj),
    });

    // Body
    if let Some(body) = &req.body {
        let postman_body = match body.body_type.as_str() {
            "json" => json!({
                "mode": "raw",
                "raw": body.content,
                "options": {
                    "raw": {
                        "language": "json"
                    }
                }
            }),
            "xml" => json!({
                "mode": "raw",
                "raw": body.content,
                "options": {
                    "raw": {
                        "language": "xml"
                    }
                }
            }),
            "urlencoded" => {
                let pairs: Vec<Value> = body
                    .content
                    .split('&')
                    .filter(|s| !s.is_empty())
                    .filter_map(|pair| {
                        let mut parts = pair.splitn(2, '=');
                        let key = parts.next()?;
                        let value = parts.next().unwrap_or("");
                        Some(json!({"key": key, "value": value, "type": "text"}))
                    })
                    .collect();
                json!({
                    "mode": "urlencoded",
                    "urlencoded": pairs
                })
            }
            "form-data" | "formdata" => {
                let pairs: Vec<Value> = serde_json::from_str::<Vec<Value>>(&body.content)
                    .map(|arr| {
                        arr.into_iter()
                            .filter_map(|item| {
                                let key = item.get("key")?.as_str()?.to_string();
                                let value = item
                                    .get("value")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("")
                                    .to_string();
                                Some(json!({"key": key, "value": value, "type": "text"}))
                            })
                            .collect()
                    })
                    .unwrap_or_else(|_| {
                        body.content
                            .lines()
                            .filter_map(|line| {
                                let (k, v) = line.split_once('=')?;
                                Some(json!({"key": k.trim(), "value": v.trim(), "type": "text"}))
                            })
                            .collect()
                    });
                json!({
                    "mode": "formdata",
                    "formdata": pairs
                })
            }
            _ => json!({
                "mode": "raw",
                "raw": body.content
            }),
        };
        request
            .as_object_mut()
            .unwrap()
            .insert("body".to_string(), postman_body);
    }

    // Auth
    if let Some(auth) = &req.auth {
        if let Some(postman_auth) = export_auth(auth) {
            request
                .as_object_mut()
                .unwrap()
                .insert("auth".to_string(), postman_auth);
        }
    }

    // Description
    if let Some(desc) = &req.description {
        request
            .as_object_mut()
            .unwrap()
            .insert("description".to_string(), json!(desc));
    }

    let mut item = json!({
        "name": name,
        "request": request
    });

    // Scripts
    let mut events = Vec::new();
    if let Some(script) = &req.pre_request_script {
        events.push(json!({
            "listen": "prerequest",
            "script": {
                "exec": script.lines().collect::<Vec<_>>(),
                "type": "text/javascript"
            }
        }));
    }
    let test_exec: Vec<&str> = match (&req.post_response_script, &req.tests) {
        (Some(post), Some(tests)) => post.lines().chain(tests.lines()).collect(),
        (Some(post), None) => post.lines().collect(),
        (None, Some(tests)) => tests.lines().collect(),
        (None, None) => Vec::new(),
    };
    if !test_exec.is_empty() {
        events.push(json!({
            "listen": "test",
            "script": {
                "exec": test_exec,
                "type": "text/javascript"
            }
        }));
    }
    if !events.is_empty() {
        item.as_object_mut()
            .unwrap()
            .insert("event".to_string(), json!(events));
    }

    item
}

fn export_auth(auth: &AuthConfig) -> Option<Value> {
    match auth {
        AuthConfig::None => None,
        AuthConfig::Bearer { token } => Some(json!({
            "type": "bearer",
            "bearer": [
                {"key": "token", "value": token, "type": "string"}
            ]
        })),
        AuthConfig::Basic { username, password } => Some(json!({
            "type": "basic",
            "basic": [
                {"key": "username", "value": username, "type": "string"},
                {"key": "password", "value": password, "type": "string"}
            ]
        })),
        AuthConfig::ApiKey { key, value, add_to } => {
            let in_val = match add_to {
                crate::models::auth::ApiKeyLocation::Header => "header",
                crate::models::auth::ApiKeyLocation::Query => "query",
            };
            Some(json!({
                "type": "apikey",
                "apikey": [
                    {"key": "key", "value": key, "type": "string"},
                    {"key": "value", "value": value, "type": "string"},
                    {"key": "in", "value": in_val, "type": "string"}
                ]
            }))
        }
        AuthConfig::Oauth2 { .. } => {
            // OAuth2 export is complex and Postman has its own format — skip
            None
        }
        AuthConfig::Digest { username, password } => Some(json!({
            "type": "digest",
            "digest": [
                {"key": "username", "value": username, "type": "string"},
                {"key": "password", "value": password, "type": "string"}
            ]
        })),
        AuthConfig::AwsV4 {
            access_key,
            secret_key,
            region,
            service,
            session_token,
        } => Some(json!({
            "type": "awsv4",
            "awsv4": [
                {"key": "accessKey", "value": access_key, "type": "string"},
                {"key": "secretKey", "value": secret_key, "type": "string"},
                {"key": "region", "value": region, "type": "string"},
                {"key": "service", "value": service, "type": "string"},
                {"key": "sessionToken", "value": session_token, "type": "string"}
            ]
        })),
        AuthConfig::JwtBearer { .. } => {
            // JWT Bearer has no direct Postman equivalent
            None
        }
        AuthConfig::Ntlm {
            username, password, ..
        } => Some(json!({
            "type": "ntlm",
            "ntlm": [
                {"key": "username", "value": username, "type": "string"},
                {"key": "password", "value": password, "type": "string"}
            ]
        })),
        AuthConfig::Saml { .. } => {
            // SAML has no direct Postman equivalent
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::importer::postman::parse_postman;
    use crate::models::collection::RequestBodyFile;
    use crate::models::request::HttpMethod;
    use std::collections::HashMap;
    use tempfile::tempdir;

    #[test]
    fn test_export_postman_roundtrip() {
        let dir = tempdir().unwrap();
        let col = dir.path().join("demo");
        std::fs::create_dir_all(col.join(".apiark")).unwrap();
        std::fs::create_dir_all(col.join("users")).unwrap();
        std::fs::write(
            col.join(".apiark/apiark.yaml"),
            "name: Demo API\nversion: 1\n",
        )
        .unwrap();

        let req = RequestFile {
            name: "Create User".to_string(),
            method: HttpMethod::POST,
            url: "{{baseUrl}}/users/:orgId".to_string(),
            protocol: None,
            description: Some("Creates a user".to_string()),
            headers: HashMap::from([("Content-Type".to_string(), "application/json".to_string())]),
            disabled_headers: HashMap::from([("X-Debug".to_string(), "1".to_string())]),
            auth: Some(AuthConfig::Bearer {
                token: "tok123".to_string(),
            }),
            body: Some(RequestBodyFile {
                body_type: "form-data".to_string(),
                content: r#"[{"key":"avatar","value":"pic.png"}]"#.to_string(),
            }),
            params: Some(HashMap::from([
                ("orgId".to_string(), "42".to_string()),
                ("role".to_string(), "admin".to_string()),
            ])),
            assert: None,
            tests: Some("ark.test('201', () => {});".to_string()),
            pre_request_script: Some("console.log('pre');".to_string()),
            post_response_script: Some("console.log('post');".to_string()),
            cookies: None,
            saved_responses: Vec::new(),
        };
        crate::storage::collection::write_request(&col.join("users/create-user.yaml"), &req)
            .unwrap();

        let json_str = export_to_postman(&col).unwrap();
        let parsed = parse_postman(&json_str).unwrap();
        assert_eq!(parsed.collection_name, "Demo API");
        assert_eq!(parsed.items.len(), 1);
        match &parsed.items[0] {
            crate::importer::ImportItem::Folder { name, items } => {
                assert_eq!(name, "users");
                assert_eq!(items.len(), 1);
                match &items[0] {
                    crate::importer::ImportItem::Request {
                        name,
                        headers,
                        disabled_headers,
                        params,
                        body,
                        auth,
                        pre_request_script,
                        tests,
                        ..
                    } => {
                        assert_eq!(name, "Create User");
                        assert_eq!(
                            headers.get("Content-Type").map(String::as_str),
                            Some("application/json")
                        );
                        assert_eq!(
                            disabled_headers.get("X-Debug").map(String::as_str),
                            Some("1")
                        );
                        assert_eq!(
                            params
                                .as_ref()
                                .and_then(|p| p.get("orgId"))
                                .map(String::as_str),
                            Some("42")
                        );
                        assert!(body
                            .as_ref()
                            .as_ref()
                            .is_some_and(|b| b.body_type == "form-data"));
                        assert!(
                            matches!(auth.as_ref(), Some(AuthConfig::Bearer { token }) if token == "tok123")
                        );
                        assert!(pre_request_script.is_some());
                        assert!(tests
                            .as_ref()
                            .is_some_and(|t| t.contains("post") && t.contains("201")));
                    }
                    _ => panic!("expected request"),
                }
            }
            _ => panic!("expected folder"),
        }
    }
}
