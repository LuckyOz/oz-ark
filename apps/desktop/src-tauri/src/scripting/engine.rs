use std::collections::HashMap;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine as _;
use hmac::{Hmac, Mac};
use md5::Md5;
use rquickjs::{CatchResultExt, Context, Function, Runtime};
use sha2::{Digest, Sha256, Sha512};

use super::{ConsoleEntry, RequestSnapshot, ScriptContext, ScriptPhase, ScriptResult, TestResult};

const ARK_API_JS: &str = include_str!("ark_api.js");

/// Execute a user script in an isolated QuickJS context.
///
/// The ark API is injected before the user script. After execution,
/// mutations (env/globals/variables changes, test results, console output)
/// are extracted from the JS context and returned as a `ScriptResult`.
pub fn execute_script(
    code: &str,
    context: ScriptContext,
    phase: ScriptPhase,
) -> Result<ScriptResult, String> {
    let rt = Runtime::new().map_err(|e| format!("Failed to create JS runtime: {e}"))?;
    // Limit memory to 32MB and max stack size to 1MB
    rt.set_memory_limit(32 * 1024 * 1024);
    rt.set_max_stack_size(1024 * 1024);

    let ctx = Context::full(&rt).map_err(|e| format!("Failed to create JS context: {e}"))?;

    let ctx_json =
        serde_json::to_string(&context).map_err(|e| format!("Failed to serialize context: {e}"))?;

    let phase_str = match phase {
        ScriptPhase::PreRequest => "pre_request",
        ScriptPhase::PostResponse => "post_response",
    };

    ctx.with(|ctx| {
        let globals = ctx.globals();

        // Inject host crypto, uuid, and HTTP bridge helpers
        globals
            .set(
                "__host_digest",
                Function::new(ctx.clone(), host_digest)
                    .map_err(|e| format!("Failed to bind __host_digest: {e}"))?,
            )
            .map_err(|e| format!("Failed to set __host_digest: {e}"))?;
        globals
            .set(
                "__host_hmac",
                Function::new(ctx.clone(), host_hmac)
                    .map_err(|e| format!("Failed to bind __host_hmac: {e}"))?,
            )
            .map_err(|e| format!("Failed to set __host_hmac: {e}"))?;
        globals
            .set(
                "__host_uuid_v4",
                Function::new(ctx.clone(), host_uuid_v4)
                    .map_err(|e| format!("Failed to bind __host_uuid_v4: {e}"))?,
            )
            .map_err(|e| format!("Failed to set __host_uuid_v4: {e}"))?;
        globals
            .set(
                "__host_send_request",
                Function::new(ctx.clone(), host_send_request)
                    .map_err(|e| format!("Failed to bind __host_send_request: {e}"))?,
            )
            .map_err(|e| format!("Failed to set __host_send_request: {e}"))?;

        // Inject context JSON and phase as globals
        globals
            .set("__ctx_json", ctx_json)
            .map_err(|e| format!("Failed to set __ctx_json: {e}"))?;
        globals
            .set("__phase_str", phase_str)
            .map_err(|e| format!("Failed to set __phase_str: {e}"))?;

        // Execute ark API setup
        ctx.eval::<(), _>(ARK_API_JS)
            .catch(&ctx)
            .map_err(|e| format!("Failed to initialize ark API: {e}"))?;

        // Execute user script
        ctx.eval::<(), _>(code)
            .catch(&ctx)
            .map_err(|e| format!("Script error: {e}"))?;

        // Extract mutations by serializing __mutations to JSON
        let result_json: String = ctx
            .eval("JSON.stringify(__mutations)")
            .map_err(|e| format!("Failed to extract results: {e}"))?;

        parse_mutations(&result_json, &context)
    })
}

fn host_digest(alg: String, data_b64: String) -> String {
    let bytes = match BASE64_STANDARD.decode(data_b64.as_bytes()) {
        Ok(b) => b,
        Err(_) => return String::new(),
    };
    let digest: Vec<u8> = match alg.as_str() {
        "sha256" => Sha256::digest(&bytes).to_vec(),
        "sha512" => Sha512::digest(&bytes).to_vec(),
        "md5" => Md5::digest(&bytes).to_vec(),
        _ => return String::new(),
    };
    BASE64_STANDARD.encode(digest)
}

fn host_hmac(alg: String, key_b64: String, data_b64: String) -> String {
    let key = match BASE64_STANDARD.decode(key_b64.as_bytes()) {
        Ok(b) => b,
        Err(_) => return String::new(),
    };
    let data = match BASE64_STANDARD.decode(data_b64.as_bytes()) {
        Ok(b) => b,
        Err(_) => return String::new(),
    };
    let mac_bytes: Vec<u8> = match alg.as_str() {
        "sha256" => {
            let Ok(mut mac) = <Hmac<Sha256> as Mac>::new_from_slice(&key) else {
                return String::new();
            };
            mac.update(&data);
            mac.finalize().into_bytes().to_vec()
        }
        "sha512" => {
            let Ok(mut mac) = <Hmac<Sha512> as Mac>::new_from_slice(&key) else {
                return String::new();
            };
            mac.update(&data);
            mac.finalize().into_bytes().to_vec()
        }
        "md5" => {
            let Ok(mut mac) = <Hmac<Md5> as Mac>::new_from_slice(&key) else {
                return String::new();
            };
            mac.update(&data);
            mac.finalize().into_bytes().to_vec()
        }
        _ => return String::new(),
    };
    BASE64_STANDARD.encode(mac_bytes)
}

fn host_uuid_v4() -> String {
    uuid::Uuid::new_v4().to_string()
}

fn host_send_request(req_json: String) -> String {
    let handle = std::thread::spawn(move || -> serde_json::Value {
        let req_val: serde_json::Value = match serde_json::from_str(&req_json) {
            Ok(v) => v,
            Err(e) => {
                return serde_json::json!({ "error": format!("Invalid request JSON: {e}") });
            }
        };

        let url = req_val
            .get("url")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if url.is_empty() {
            return serde_json::json!({ "error": "Missing request URL" });
        }

        let method_str = req_val
            .get("method")
            .and_then(|v| v.as_str())
            .unwrap_or("GET")
            .to_uppercase();

        let headers_map: HashMap<String, String> = req_val
            .get("headers")
            .and_then(|v| v.as_object())
            .map(|obj| {
                obj.iter()
                    .filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string())))
                    .collect()
            })
            .unwrap_or_default();

        let body_opt = req_val
            .get("body")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        let rt = match tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
        {
            Ok(rt) => rt,
            Err(e) => return serde_json::json!({ "error": format!("Runtime error: {e}") }),
        };

        rt.block_on(async move {
            let client = match reqwest::Client::builder()
                .timeout(Duration::from_secs(30))
                .build()
            {
                Ok(c) => c,
                Err(e) => return serde_json::json!({ "error": format!("Client error: {e}") }),
            };

            let method = match reqwest::Method::from_bytes(method_str.as_bytes()) {
                Ok(m) => m,
                Err(e) => return serde_json::json!({ "error": format!("Invalid method: {e}") }),
            };

            let mut builder = client.request(method, &url);
            for (k, v) in &headers_map {
                builder = builder.header(k.as_str(), v.as_str());
            }
            if let Some(body) = body_opt {
                builder = builder.body(body);
            }

            let start = Instant::now();
            match builder.send().await {
                Ok(resp) => {
                    let status = resp.status().as_u16();
                    let status_text = resp.status().canonical_reason().unwrap_or("").to_string();
                    let resp_headers: HashMap<String, String> = resp
                        .headers()
                        .iter()
                        .map(|(k, v)| (k.to_string(), v.to_str().unwrap_or("").to_string()))
                        .collect();
                    let body_text = resp.text().await.unwrap_or_default();
                    let time_ms = start.elapsed().as_millis() as u64;
                    serde_json::json!({
                        "error": null,
                        "status": status,
                        "statusText": status_text,
                        "headers": resp_headers,
                        "body": body_text,
                        "timeMs": time_ms
                    })
                }
                Err(e) => serde_json::json!({ "error": format!("{e}") }),
            }
        })
    });

    match handle.join() {
        Ok(val) => val.to_string(),
        Err(_) => serde_json::json!({ "error": "Request thread panicked" }).to_string(),
    }
}

/// Parse the __mutations JSON from JS back into a ScriptResult
fn parse_mutations(json: &str, original_ctx: &ScriptContext) -> Result<ScriptResult, String> {
    let raw: serde_json::Value =
        serde_json::from_str(json).map_err(|e| format!("Failed to parse mutations JSON: {e}"))?;

    // Extract env mutations
    let env_mutations = extract_store_mutations(raw.get("env"));
    let global_mutations = extract_store_mutations(raw.get("globals"));
    let variable_mutations = extract_store_mutations(raw.get("variables"));

    // Extract test results
    let test_results = raw
        .get("tests")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|t| {
                    Some(TestResult {
                        name: t.get("name")?.as_str()?.to_string(),
                        passed: t.get("passed")?.as_bool()?,
                        error: t
                            .get("error")
                            .and_then(|e| e.as_str())
                            .map(|s| s.to_string()),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    // Extract console output
    let console_output = raw
        .get("console")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|c| {
                    Some(ConsoleEntry {
                        level: c.get("level")?.as_str()?.to_string(),
                        message: c.get("message")?.as_str()?.to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    // Extract request mutations
    let request = if let Some(req) = raw.get("request") {
        RequestSnapshot {
            method: req
                .get("method")
                .and_then(|v| v.as_str())
                .unwrap_or(&original_ctx.request.method)
                .to_string(),
            url: req
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or(&original_ctx.request.url)
                .to_string(),
            headers: req
                .get("headers")
                .and_then(|v| v.as_object())
                .map(|obj| {
                    obj.iter()
                        .filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string())))
                        .collect()
                })
                .unwrap_or_else(|| original_ctx.request.headers.clone()),
            body: req
                .get("body")
                .map(|v| {
                    if v.is_null() {
                        None
                    } else {
                        v.as_str().map(|s| s.to_string())
                    }
                })
                .unwrap_or_else(|| original_ctx.request.body.clone()),
        }
    } else {
        original_ctx.request.clone()
    };

    Ok(ScriptResult {
        request,
        env_mutations,
        global_mutations,
        variable_mutations,
        test_results,
        console_output,
    })
}

fn extract_store_mutations(value: Option<&serde_json::Value>) -> HashMap<String, Option<String>> {
    value
        .and_then(|v| v.as_object())
        .map(|obj| {
            obj.iter()
                .map(|(k, v)| {
                    let val = if v.is_null() {
                        None
                    } else {
                        Some(v.as_str().unwrap_or("").to_string())
                    };
                    (k.clone(), val)
                })
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn empty_context() -> ScriptContext {
        ScriptContext {
            request: RequestSnapshot {
                method: "GET".to_string(),
                url: "https://example.com".to_string(),
                headers: HashMap::new(),
                body: None,
            },
            response: None,
            env: HashMap::new(),
            globals: HashMap::new(),
            variables: HashMap::new(),
        }
    }

    fn context_with_response() -> ScriptContext {
        let mut ctx = empty_context();
        ctx.response = Some(super::super::ResponseSnapshot {
            status: 200,
            status_text: "OK".to_string(),
            headers: {
                let mut h = HashMap::new();
                h.insert("content-type".to_string(), "application/json".to_string());
                h
            },
            body: r#"{"id": 1, "name": "Test"}"#.to_string(),
            time_ms: 150,
            size_bytes: 1024,
        });
        ctx
    }

    #[test]
    fn test_simple_script() {
        let ctx = empty_context();
        let result = execute_script("var x = 1 + 1;", ctx, ScriptPhase::PreRequest).unwrap();
        assert!(result.test_results.is_empty());
        assert!(result.console_output.is_empty());
    }

    #[test]
    fn test_console_output() {
        let ctx = empty_context();
        let result = execute_script(
            r#"console.log("hello", "world"); console.warn("warning");"#,
            ctx,
            ScriptPhase::PreRequest,
        )
        .unwrap();
        assert_eq!(result.console_output.len(), 2);
        assert_eq!(result.console_output[0].level, "log");
        assert_eq!(result.console_output[0].message, "hello world");
        assert_eq!(result.console_output[1].level, "warn");
    }

    #[test]
    fn test_env_mutations() {
        let ctx = empty_context();
        let result = execute_script(
            r#"ark.env.set("token", "abc123"); ark.env.set("host", "localhost");"#,
            ctx,
            ScriptPhase::PreRequest,
        )
        .unwrap();
        assert_eq!(
            result.env_mutations.get("token"),
            Some(&Some("abc123".to_string()))
        );
        assert_eq!(
            result.env_mutations.get("host"),
            Some(&Some("localhost".to_string()))
        );
    }

    #[test]
    fn test_env_unset() {
        let mut ctx = empty_context();
        ctx.env.insert("existing".to_string(), "value".to_string());
        let result = execute_script(
            r#"ark.env.unset("existing");"#,
            ctx,
            ScriptPhase::PreRequest,
        )
        .unwrap();
        assert_eq!(result.env_mutations.get("existing"), Some(&None));
    }

    #[test]
    fn test_env_get() {
        let mut ctx = empty_context();
        ctx.env
            .insert("baseUrl".to_string(), "https://api.test.com".to_string());
        let result = execute_script(
            r#"
            var url = ark.env.get("baseUrl");
            console.log(url);
            "#,
            ctx,
            ScriptPhase::PreRequest,
        )
        .unwrap();
        assert_eq!(result.console_output[0].message, "https://api.test.com");
    }

    #[test]
    fn test_passing_test() {
        let ctx = context_with_response();
        let result = execute_script(
            r#"
            ark.test("status is 200", function() {
                ark.expect(ark.response.status).to.equal(200);
            });
            "#,
            ctx,
            ScriptPhase::PostResponse,
        )
        .unwrap();
        assert_eq!(result.test_results.len(), 1);
        assert!(result.test_results[0].passed);
        assert_eq!(result.test_results[0].name, "status is 200");
    }

    #[test]
    fn test_failing_test() {
        let ctx = context_with_response();
        let result = execute_script(
            r#"
            ark.test("status is 404", function() {
                ark.expect(ark.response.status).to.equal(404);
            });
            "#,
            ctx,
            ScriptPhase::PostResponse,
        )
        .unwrap();
        assert_eq!(result.test_results.len(), 1);
        assert!(!result.test_results[0].passed);
        assert!(result.test_results[0].error.is_some());
    }

    #[test]
    fn test_response_json() {
        let ctx = context_with_response();
        let result = execute_script(
            r#"
            ark.test("has correct id", function() {
                var body = ark.response.json();
                ark.expect(body.id).to.equal(1);
                ark.expect(body.name).to.equal("Test");
            });
            "#,
            ctx,
            ScriptPhase::PostResponse,
        )
        .unwrap();
        assert!(result.test_results[0].passed);
    }

    #[test]
    fn test_expect_have_property() {
        let ctx = context_with_response();
        let result = execute_script(
            r#"
            ark.test("body has property", function() {
                var body = ark.response.json();
                ark.expect(body).to.have.property("id");
            });
            "#,
            ctx,
            ScriptPhase::PostResponse,
        )
        .unwrap();
        assert!(result.test_results[0].passed);
    }

    #[test]
    fn test_expect_type() {
        let ctx = empty_context();
        let result = execute_script(
            r#"
            ark.test("type checks", function() {
                ark.expect("hello").to.be.a("string");
                ark.expect(42).to.be.a("number");
                ark.expect(true).to.be.a("boolean");
            });
            "#,
            ctx,
            ScriptPhase::PreRequest,
        )
        .unwrap();
        assert!(result.test_results[0].passed);
    }

    #[test]
    fn test_expect_include() {
        let ctx = empty_context();
        let result = execute_script(
            r#"
            ark.test("include checks", function() {
                ark.expect("hello world").to.include("world");
                ark.expect([1, 2, 3]).to.include(2);
            });
            "#,
            ctx,
            ScriptPhase::PreRequest,
        )
        .unwrap();
        assert!(result.test_results[0].passed);
    }

    #[test]
    fn test_expect_negation() {
        let ctx = empty_context();
        let result = execute_script(
            r#"
            ark.test("negation", function() {
                ark.expect(42).to.not.equal(43);
                ark.expect("hello").to.not.include("xyz");
            });
            "#,
            ctx,
            ScriptPhase::PreRequest,
        )
        .unwrap();
        assert!(result.test_results[0].passed);
    }

    #[test]
    fn test_pre_request_modifies_request() {
        let ctx = empty_context();
        let result = execute_script(
            r#"
            ark.request.setUrl("https://modified.com/api");
            ark.request.setHeader("X-Custom", "value");
            "#,
            ctx,
            ScriptPhase::PreRequest,
        )
        .unwrap();
        assert_eq!(result.request.url, "https://modified.com/api");
        assert_eq!(
            result.request.headers.get("X-Custom"),
            Some(&"value".to_string())
        );
    }

    #[test]
    fn test_post_response_cannot_modify_request() {
        let ctx = context_with_response();
        let result = execute_script(
            r#"
            ark.test("cannot modify", function() {
                try {
                    ark.request.setUrl("https://hacked.com");
                    throw new Error("should have thrown");
                } catch(e) {
                    if (e.message === "should have thrown") throw e;
                    // Expected error
                }
            });
            "#,
            ctx,
            ScriptPhase::PostResponse,
        )
        .unwrap();
        assert!(result.test_results[0].passed);
    }

    #[test]
    fn test_script_error_returns_error() {
        let ctx = empty_context();
        let result = execute_script("throw new Error('boom');", ctx, ScriptPhase::PreRequest);
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(
            err.contains("boom") || err.contains("Script error"),
            "Unexpected error: {err}"
        );
    }

    #[test]
    fn test_multiple_tests() {
        let ctx = context_with_response();
        let result = execute_script(
            r#"
            ark.test("first", function() { ark.expect(1).to.equal(1); });
            ark.test("second", function() { ark.expect(2).to.equal(3); });
            ark.test("third", function() { ark.expect(true).to.be.true; });
            "#,
            ctx,
            ScriptPhase::PostResponse,
        )
        .unwrap();
        assert_eq!(result.test_results.len(), 3);
        assert!(result.test_results[0].passed);
        assert!(!result.test_results[1].passed);
        assert!(result.test_results[2].passed);
    }

    #[test]
    fn test_globals_and_variables() {
        let ctx = empty_context();
        let result = execute_script(
            r#"
            ark.globals.set("apiVersion", "v2");
            ark.variables.set("requestId", "req_123");
            "#,
            ctx,
            ScriptPhase::PreRequest,
        )
        .unwrap();
        assert_eq!(
            result.global_mutations.get("apiVersion"),
            Some(&Some("v2".to_string()))
        );
        assert_eq!(
            result.variable_mutations.get("requestId"),
            Some(&Some("req_123".to_string()))
        );
    }

    #[test]
    fn test_response_time_and_size() {
        let ctx = context_with_response();
        let result = execute_script(
            r#"
            ark.test("performance", function() {
                ark.expect(ark.response.time).to.be.below(1000);
                ark.expect(ark.response.size).to.be.above(0);
            });
            "#,
            ctx,
            ScriptPhase::PostResponse,
        )
        .unwrap();
        assert!(result.test_results[0].passed);
    }

    #[test]
    fn test_cryptojs_buffer_uuid_and_pm_shim() {
        let mut ctx = context_with_response();
        ctx.request.method = "post".to_string();
        ctx.request.body = Some("a=1&b=hello%20world".to_string());
        ctx.env
            .insert("secret".to_string(), "my-secret".to_string());

        let result = execute_script(
            r#"
            const { Buffer } = require("buffer");
            const { v4: uuidv4 } = require("uuid");

            const shaHex = CryptoJS.SHA256("abc").toString(CryptoJS.enc.Hex);
            const hmacB64 = CryptoJS.enc.Base64.stringify(CryptoJS.HmacSHA512("msg", "key"));
            const buf = Buffer.concat([Buffer.from("hi "), Buffer.from("there")]);
            const id = uuidv4();
            const replaced = pm.variables.replaceIn("sec={{secret}}");

            let pairs = [];
            pm.request.body.urlencoded.each(function(item) {
                pairs.push(item.key + "=" + item.value);
            });

            pm.environment.set("shaHex", shaHex);
            pm.environment.set("hmacB64", hmacB64);
            pm.environment.set("bufStr", buf.toString("utf8"));
            pm.environment.set("uuidLen", String(id.length));
            pm.environment.set("replaced", replaced);
            pm.environment.set("pairs", pairs.join(","));
            pm.globals.set("globalToken", pm.response.json().name);

            pm.test("status 200", function() {
                pm.response.to.have.status(200);
            });
            "#,
            ctx,
            ScriptPhase::PostResponse,
        )
        .unwrap();

        assert_eq!(
            result
                .env_mutations
                .get("shaHex")
                .and_then(|v| v.as_deref()),
            Some("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        );
        assert!(result
            .env_mutations
            .get("hmacB64")
            .and_then(|v| v.as_deref())
            .map(|s| !s.is_empty())
            .unwrap_or(false));
        assert_eq!(
            result
                .env_mutations
                .get("bufStr")
                .and_then(|v| v.as_deref()),
            Some("hi there")
        );
        assert_eq!(
            result
                .env_mutations
                .get("uuidLen")
                .and_then(|v| v.as_deref()),
            Some("36")
        );
        assert_eq!(
            result
                .env_mutations
                .get("replaced")
                .and_then(|v| v.as_deref()),
            Some("sec=my-secret")
        );
        assert_eq!(
            result.env_mutations.get("pairs").and_then(|v| v.as_deref()),
            Some("a=1,b=hello world")
        );
        assert_eq!(
            result
                .global_mutations
                .get("globalToken")
                .and_then(|v| v.as_deref()),
            Some("Test")
        );
        assert!(result.test_results[0].passed);
    }
}
