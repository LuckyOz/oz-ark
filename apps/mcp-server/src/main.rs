//! ApiArk MCP Server
//!
//! Implements the Model Context Protocol (MCP) over stdio for AI editor integration.
//! Exposes ApiArk collections as resources and provides tools for API operations.

use std::io::{self, BufRead, Write};

use serde_json::{json, Value};

mod collection;

fn main() {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut stdout = stdout.lock();

    for line in stdin.lock().lines() {
        let line = match line {
            Ok(l) => l,
            Err(_) => break,
        };

        if line.trim().is_empty() {
            continue;
        }

        let request: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(e) => {
                let error_response = json!({
                    "jsonrpc": "2.0",
                    "error": { "code": -32700, "message": format!("Parse error: {e}") },
                    "id": null
                });
                let _ = writeln!(stdout, "{}", error_response);
                let _ = stdout.flush();
                continue;
            }
        };

        if let Some(response) = handle_request(&request) {
            let _ = writeln!(stdout, "{}", response);
            let _ = stdout.flush();
        }
    }
}

fn handle_request(request: &Value) -> Option<Value> {
    let method = request
        .get("method")
        .and_then(|m| m.as_str())
        .unwrap_or("");

    // JSON-RPC 2.0 notifications omit "id" and MUST NOT receive a response.
    let id = match request.get("id") {
        Some(id) if !method.starts_with("notifications/") => id.clone(),
        _ => return None,
    };

    let response = match method {
        "initialize" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": {
                    "tools": {},
                    "resources": {}
                },
                "serverInfo": {
                    "name": "apiark-mcp",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }
        }),

        "initialized" | "ping" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {}
        }),

        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "tools": [
                    {
                        "name": "list_collections",
                        "description": "List ApiArk collections found in a directory",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "directory": { "type": "string", "description": "Directory to scan for collections" }
                            },
                            "required": ["directory"]
                        }
                    },
                    {
                        "name": "list_requests",
                        "description": "List all requests in an ApiArk collection",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "collection_path": { "type": "string", "description": "Path to the collection directory" }
                            },
                            "required": ["collection_path"]
                        }
                    },
                    {
                        "name": "read_request",
                        "description": "Read a specific API request file from a collection",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "file_path": { "type": "string", "description": "Path to the .yaml request file" }
                            },
                            "required": ["file_path"]
                        }
                    },
                    {
                        "name": "send_request",
                        "description": "Send an HTTP request and return the response",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "method": { "type": "string", "description": "HTTP method (GET, POST, PUT, etc.)" },
                                "url": { "type": "string", "description": "Request URL" },
                                "headers": {
                                    "type": "object",
                                    "description": "Request headers as key-value pairs",
                                    "additionalProperties": { "type": "string" }
                                },
                                "body": { "type": "string", "description": "Request body" }
                            },
                            "required": ["method", "url"]
                        }
                    },
                    {
                        "name": "list_environments",
                        "description": "List environments for a collection",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "collection_path": { "type": "string", "description": "Path to the collection directory" }
                            },
                            "required": ["collection_path"]
                        }
                    },
                    {
                        "name": "create_request",
                        "description": "Create a new API request YAML file in a collection (supports headers, body, preRequestScript, postResponseScript, tests, and ark.env.set)",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "collection_path": { "type": "string", "description": "Path to the collection directory" },
                                "name": { "type": "string", "description": "Request name" },
                                "method": { "type": "string", "description": "HTTP method" },
                                "url": { "type": "string", "description": "Request URL" },
                                "folder": { "type": "string", "description": "Optional subfolder within collection" },
                                "description": { "type": "string", "description": "Optional request description" },
                                "headers": {
                                    "type": "object",
                                    "description": "Optional request headers as key-value pairs",
                                    "additionalProperties": { "type": "string" }
                                },
                                "disabledHeaders": {
                                    "type": "object",
                                    "description": "Optional disabled (unchecked) request headers as key-value pairs",
                                    "additionalProperties": { "type": "string" }
                                },
                                "params": {
                                    "type": "object",
                                    "description": "Optional query/path parameters as key-value pairs",
                                    "additionalProperties": { "type": "string" }
                                },
                                "body": {
                                    "type": "object",
                                    "description": "Optional request body ({ type: 'json'|'text'|'xml'|'yaml'|'form-urlencoded'|'none', content: string })",
                                    "properties": {
                                        "type": { "type": "string" },
                                        "content": { "type": "string" }
                                    }
                                },
                                "preRequestScript": {
                                    "type": "string",
                                    "description": "Optional JS/TS script executed before sending (e.g. ark.env.set('key', value))"
                                },
                                "postResponseScript": {
                                    "type": "string",
                                    "description": "Optional JS/TS script executed after response (e.g. ark.env.set('token', ark.response.json().token))"
                                },
                                "tests": {
                                    "type": "string",
                                    "description": "Optional JS/TS test script (e.g. ark.test(...))"
                                }
                            },
                            "required": ["collection_path", "name", "method", "url"]
                        }
                    },
                    {
                        "name": "update_request",
                        "description": "Update an existing API request YAML file (method, url, headers, body, preRequestScript, postResponseScript, tests)",
                        "inputSchema": {
                            "type": "object",
                            "properties": {
                                "file_path": { "type": "string", "description": "Path to the existing .yaml request file" },
                                "name": { "type": "string", "description": "Optional updated request name" },
                                "method": { "type": "string", "description": "Optional updated HTTP method" },
                                "url": { "type": "string", "description": "Optional updated URL" },
                                "description": { "type": ["string", "null"], "description": "Optional description" },
                                "headers": {
                                    "type": ["object", "null"],
                                    "description": "Optional replacement headers map",
                                    "additionalProperties": { "type": "string" }
                                },
                                "disabledHeaders": {
                                    "type": ["object", "null"],
                                    "description": "Optional replacement disabled (unchecked) headers map",
                                    "additionalProperties": { "type": "string" }
                                },
                                "params": {
                                    "type": ["object", "null"],
                                    "description": "Optional replacement params map",
                                    "additionalProperties": { "type": "string" }
                                },
                                "body": {
                                    "type": ["object", "null"],
                                    "description": "Optional replacement body ({ type, content }) or null to clear",
                                    "properties": {
                                        "type": { "type": "string" },
                                        "content": { "type": "string" }
                                    }
                                },
                                "preRequestScript": {
                                    "type": ["string", "null"],
                                    "description": "Optional pre-request JS/TS script (empty or null clears it)"
                                },
                                "postResponseScript": {
                                    "type": ["string", "null"],
                                    "description": "Optional post-response JS/TS script (empty or null clears it)"
                                },
                                "tests": {
                                    "type": ["string", "null"],
                                    "description": "Optional test script (empty or null clears it)"
                                }
                            },
                            "required": ["file_path"]
                        }
                    }
                ]
            }
        }),

        "tools/call" => {
            let params = request.get("params").cloned().unwrap_or(json!({}));
            let tool_name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
            let arguments = params.get("arguments").cloned().unwrap_or(json!({}));

            let result = match tool_name {
                "list_collections" => collection::list_collections(&arguments),
                "list_requests" => collection::list_requests(&arguments),
                "read_request" => collection::read_request(&arguments),
                "send_request" => collection::send_http_request(&arguments),
                "list_environments" => collection::list_environments(&arguments),
                "create_request" => collection::create_request(&arguments),
                "update_request" => collection::update_request(&arguments),
                _ => Err(format!("Unknown tool: {tool_name}")),
            };

            match result {
                Ok(content) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "content": [{ "type": "text", "text": content }]
                    }
                }),
                Err(e) => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "content": [{ "type": "text", "text": format!("Error: {e}") }],
                        "isError": true
                    }
                }),
            }
        }

        "resources/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": { "resources": [] }
        }),

        "resources/templates/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": { "resourceTemplates": [] }
        }),

        "prompts/list" => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": { "prompts": [] }
        }),

        _ => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": -32601, "message": format!("Method not found: {method}") }
        }),
    };

    Some(response)
}
