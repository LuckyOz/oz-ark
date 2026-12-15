use std::collections::HashMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedCurlRequest {
    pub method: String,
    pub url: String,
    pub headers: HashMap<String, String>,
    pub body: Option<String>,
    pub body_type: Option<String>,
    #[serde(default)]
    pub form_data: Vec<(String, String)>,
    pub auth_basic: Option<(String, String)>,
    pub verify_ssl: bool,
    pub follow_redirects: bool,
}

fn looks_like_url(token: &str) -> bool {
    let lower = token.to_ascii_lowercase();
    lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("ws://")
        || lower.starts_with("wss://")
        || token.starts_with("{{")
        || lower.starts_with("localhost")
}

/// Split attached short flag (e.g. `-XPOST`, `-H"a: b"`, `-d'{}'`) or `--flag=value`.
fn split_flag_token(token: &str) -> (&str, Option<&str>) {
    if token.starts_with("--") {
        if let Some((flag, val)) = token.split_once('=') {
            return (flag, Some(val));
        }
        return (token, None);
    }
    if token.starts_with('-') && token.len() > 2 {
        let short = &token[..2];
        if matches!(
            short,
            "-X" | "-H"
                | "-d"
                | "-u"
                | "-b"
                | "-A"
                | "-e"
                | "-F"
                | "-o"
                | "-m"
                | "-x"
                | "-U"
                | "-w"
                | "-T"
        ) {
            return (short, Some(&token[2..]));
        }
    }
    (token, None)
}

fn next_flag_value(
    tokens: &[String],
    index: &mut usize,
    inline_val: Option<&str>,
) -> Option<String> {
    if let Some(val) = inline_val {
        return Some(val.to_string());
    }
    *index += 1;
    tokens.get(*index).cloned()
}

/// Parse a cURL command string into structured request data.
pub fn parse_curl(input: &str) -> Result<ParsedCurlRequest, String> {
    let tokens = tokenize(input)?;

    let mut method = None;
    let mut url: Option<String> = None;
    let mut fallback_url: Option<String> = None;
    let mut headers: HashMap<String, String> = HashMap::new();
    let mut data_parts: Vec<String> = Vec::new();
    let mut is_urlencoded = false;
    let mut force_get = false;
    let mut form_data: Vec<(String, String)> = Vec::new();
    let mut auth_basic: Option<(String, String)> = None;
    let mut verify_ssl = true;
    let mut follow_redirects = false;

    let mut i = 0;
    while i < tokens.len() {
        let raw = &tokens[i];
        let (flag, inline_val) = split_flag_token(raw);
        match flag {
            "curl" => {}
            "-X" | "--request" => {
                if let Some(val) = next_flag_value(&tokens, &mut i, inline_val) {
                    method = Some(val);
                }
            }
            "--url" => {
                if let Some(val) = next_flag_value(&tokens, &mut i, inline_val) {
                    url = Some(val);
                }
            }
            "-H" | "--header" => {
                if let Some(header) = next_flag_value(&tokens, &mut i, inline_val) {
                    if let Some((key, value)) = header.split_once(':') {
                        headers.insert(key.trim().to_string(), value.trim().to_string());
                    }
                }
            }
            "-b" | "--cookie" => {
                if let Some(cookie) = next_flag_value(&tokens, &mut i, inline_val) {
                    match headers.get("Cookie").cloned() {
                        Some(existing) if !existing.is_empty() => {
                            headers.insert("Cookie".to_string(), format!("{existing}; {cookie}"));
                        }
                        _ => {
                            headers.insert("Cookie".to_string(), cookie);
                        }
                    }
                }
            }
            "-A" | "--user-agent" => {
                if let Some(ua) = next_flag_value(&tokens, &mut i, inline_val) {
                    headers.insert("User-Agent".to_string(), ua);
                }
            }
            "-e" | "--referer" => {
                if let Some(referer) = next_flag_value(&tokens, &mut i, inline_val) {
                    headers.insert("Referer".to_string(), referer);
                }
            }
            "--oauth2-bearer" => {
                if let Some(token) = next_flag_value(&tokens, &mut i, inline_val) {
                    headers.insert("Authorization".to_string(), format!("Bearer {token}"));
                }
            }
            "-d" | "--data" | "--data-raw" | "--data-binary" | "--data-ascii" => {
                if let Some(val) = next_flag_value(&tokens, &mut i, inline_val) {
                    data_parts.push(val);
                }
            }
            "--data-urlencode" => {
                if let Some(val) = next_flag_value(&tokens, &mut i, inline_val) {
                    is_urlencoded = true;
                    data_parts.push(val);
                }
            }
            "-F" | "--form" | "--form-string" => {
                if let Some(field) = next_flag_value(&tokens, &mut i, inline_val) {
                    if let Some((k, v)) = field.split_once('=') {
                        form_data.push((k.trim().to_string(), v.to_string()));
                    }
                }
            }
            "-G" | "--get" => {
                force_get = true;
            }
            "-u" | "--user" => {
                if let Some(creds) = next_flag_value(&tokens, &mut i, inline_val) {
                    let parts: Vec<&str> = creds.splitn(2, ':').collect();
                    auth_basic = Some((
                        parts[0].to_string(),
                        parts.get(1).unwrap_or(&"").to_string(),
                    ));
                }
            }
            "-k" | "--insecure" => {
                verify_ssl = false;
            }
            "-L" | "--location" | "--location-trusted" => {
                follow_redirects = true;
            }
            // Value-taking flags whose argument should not be treated as URL
            "-o" | "--output" | "-m" | "--max-time" | "--connect-timeout" | "-x" | "--proxy"
            | "-U" | "--proxy-user" | "--resolve" | "--cacert" | "--capath" | "--cert"
            | "--key" | "--pass" | "-w" | "--write-out" | "-T" | "--upload-file"
            | "--interface" | "--ciphers" | "--retry" | "--retry-delay" | "--max-redirs"
            | "--limit-rate" | "--unix-socket" => {
                let _ = next_flag_value(&tokens, &mut i, inline_val);
            }
            "--compressed" | "-s" | "--silent" | "-S" | "--show-error" | "-v" | "--verbose"
            | "-i" | "--include" | "-I" | "--head" | "--http1.1" | "--http2" | "-f" | "--fail" => {
                if flag == "-I" || flag == "--head" {
                    method.get_or_insert_with(|| "HEAD".to_string());
                }
            }
            _ => {
                if raw.starts_with('-') {
                    // Unknown flag, ignore
                } else if url.is_none() && looks_like_url(raw) {
                    url = Some(raw.clone());
                } else if fallback_url.is_none() {
                    fallback_url = Some(raw.clone());
                }
            }
        }
        i += 1;
    }

    let mut url = url.or(fallback_url).ok_or("No URL found in cURL command")?;

    let mut data = if data_parts.is_empty() {
        None
    } else {
        Some(data_parts.join("&"))
    };

    if force_get {
        method = Some("GET".to_string());
        if let Some(qs) = data.take() {
            let sep = if url.contains('?') { '&' } else { '?' };
            url = format!("{url}{sep}{qs}");
        }
    }

    // Infer method from data/form presence
    let method = method.unwrap_or_else(|| {
        if data.is_some() || !form_data.is_empty() {
            "POST".to_string()
        } else {
            "GET".to_string()
        }
    });

    // Infer body type from content-type header, form fields, or payload syntax
    let content_type = headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
        .map(|(_, v)| v.to_ascii_lowercase());

    let body_type = if let Some(ct) = content_type.as_deref() {
        if ct.contains("application/json") || ct.contains("+json") {
            Some("json".to_string())
        } else if ct.contains("application/xml") || ct.contains("text/xml") || ct.contains("+xml") {
            Some("xml".to_string())
        } else if ct.contains("application/x-www-form-urlencoded") {
            Some("urlencoded".to_string())
        } else if ct.contains("multipart/form-data") {
            Some("form-data".to_string())
        } else {
            Some("raw".to_string())
        }
    } else if !form_data.is_empty() {
        Some("form-data".to_string())
    } else if is_urlencoded {
        Some("urlencoded".to_string())
    } else if let Some(ref body) = data {
        let trimmed = body.trim();
        if (trimmed.starts_with('{') || trimmed.starts_with('['))
            && serde_json::from_str::<serde_json::Value>(trimmed).is_ok()
        {
            Some("json".to_string())
        } else if trimmed.starts_with('<') {
            Some("xml".to_string())
        } else {
            None
        }
    } else {
        None
    };

    Ok(ParsedCurlRequest {
        method: method.to_uppercase(),
        url,
        headers,
        body: data,
        body_type,
        form_data,
        auth_basic,
        verify_ssl,
        follow_redirects,
    })
}

/// Export request parameters to a cURL command string.
pub fn export_curl(
    method: &str,
    url: &str,
    headers: &HashMap<String, String>,
    body: Option<&str>,
    auth_basic: Option<(&str, &str)>,
) -> String {
    let mut parts = vec![format!("curl -X {method}")];

    parts.push(format!("'{url}'"));

    for (key, value) in headers {
        parts.push(format!("-H '{key}: {value}'"));
    }

    if let Some(body) = body {
        let escaped = body.replace('\'', "'\\''");
        parts.push(format!("-d '{escaped}'"));
    }

    if let Some((user, pass)) = auth_basic {
        parts.push(format!("-u '{user}:{pass}'"));
    }

    parts.join(" \\\n  ")
}

/// Tokenize a cURL command supporting bash (`$'...'`, `\` line continuations),
/// Windows cmd (`^` line continuations/escapes), PowerShell (`` ` `` continuations),
/// and single/double quoted arguments.
fn tokenize(input: &str) -> Result<Vec<String>, String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let chars: Vec<char> = input.chars().collect();
    let len = chars.len();
    let mut idx = 0;
    let mut in_single_quote = false;
    let mut in_double_quote = false;
    let mut in_ansi_c_quote = false;

    while idx < len {
        let ch = chars[idx];

        if in_ansi_c_quote {
            if ch == '\\' && idx + 1 < len {
                let next = chars[idx + 1];
                match next {
                    'n' => current.push('\n'),
                    'r' => current.push('\r'),
                    't' => current.push('\t'),
                    '\\' => current.push('\\'),
                    '\'' => current.push('\''),
                    '"' => current.push('"'),
                    'x' if idx + 3 < len => {
                        let hex: String = chars[idx + 2..idx + 4].iter().collect();
                        if let Ok(byte) = u8::from_str_radix(&hex, 16) {
                            current.push(byte as char);
                            idx += 4;
                            continue;
                        }
                        current.push('x');
                    }
                    other => current.push(other),
                }
                idx += 2;
                continue;
            }
            if ch == '\'' {
                in_ansi_c_quote = false;
                idx += 1;
                continue;
            }
            current.push(ch);
            idx += 1;
            continue;
        }

        if in_single_quote {
            if ch == '\'' {
                in_single_quote = false;
            } else {
                current.push(ch);
            }
            idx += 1;
            continue;
        }

        if in_double_quote {
            if ch == '\\' && idx + 1 < len {
                let next = chars[idx + 1];
                if next == '\n' {
                    idx += 2;
                    continue;
                }
                if next == '\r' && idx + 2 < len && chars[idx + 2] == '\n' {
                    idx += 3;
                    continue;
                }
                if matches!(next, '"' | '\\' | '$' | '`') {
                    current.push(next);
                    idx += 2;
                    continue;
                }
                current.push(ch);
                idx += 1;
                continue;
            }
            // Windows cmd escaped quotes inside double-quoted arg: ^"
            if ch == '^'
                && idx + 1 < len
                && matches!(chars[idx + 1], '"' | '^' | '&' | '%' | '<' | '>' | '|')
            {
                current.push(chars[idx + 1]);
                idx += 2;
                continue;
            }
            if ch == '"' {
                in_double_quote = false;
            } else {
                current.push(ch);
            }
            idx += 1;
            continue;
        }

        // Unquoted context
        if (ch == '\\' || ch == '^' || ch == '`') && idx + 1 < len {
            let next = chars[idx + 1];
            if next == '\n' {
                idx += 2;
                continue;
            }
            if next == '\r' && idx + 2 < len && chars[idx + 2] == '\n' {
                idx += 3;
                continue;
            }
            if ch == '\\' {
                if next == '\r' {
                    idx += 2;
                    continue;
                }
                current.push(next);
                idx += 2;
                continue;
            }
            if ch == '^' && matches!(next, '^' | '"' | '&' | '|' | '<' | '>' | '%') {
                current.push(next);
                idx += 2;
                continue;
            }
        }

        if ch == '$' && idx + 1 < len && chars[idx + 1] == '\'' {
            in_ansi_c_quote = true;
            idx += 2;
            continue;
        }

        match ch {
            '\'' => {
                in_single_quote = true;
            }
            '"' => {
                in_double_quote = true;
            }
            ' ' | '\t' | '\n' | '\r' => {
                if !current.is_empty() {
                    tokens.push(current.clone());
                    current.clear();
                }
            }
            _ => {
                current.push(ch);
            }
        }
        idx += 1;
    }

    if !current.is_empty() {
        tokens.push(current);
    }

    if in_single_quote || in_double_quote || in_ansi_c_quote {
        return Err("Unterminated quote in cURL command".to_string());
    }

    Ok(tokens)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_simple_get() {
        let result = parse_curl("curl https://api.example.com/users").unwrap();
        assert_eq!(result.method, "GET");
        assert_eq!(result.url, "https://api.example.com/users");
    }

    #[test]
    fn test_post_with_data() {
        let result = parse_curl(
            r#"curl -X POST https://api.example.com/users -H 'Content-Type: application/json' -d '{"name": "test"}'"#,
        )
        .unwrap();
        assert_eq!(result.method, "POST");
        assert_eq!(result.body.as_deref(), Some(r#"{"name": "test"}"#));
        assert_eq!(result.body_type.as_deref(), Some("json"));
    }

    #[test]
    fn test_basic_auth() {
        let result = parse_curl("curl -u user:pass https://example.com").unwrap();
        assert_eq!(
            result.auth_basic,
            Some(("user".to_string(), "pass".to_string()))
        );
    }

    #[test]
    fn test_insecure_flag() {
        let result = parse_curl("curl -k https://example.com").unwrap();
        assert!(!result.verify_ssl);
    }

    #[test]
    fn test_multiline_chrome_bash_and_cookies() {
        let cmd = "curl 'https://api.example.com/v1/items?page=1' \\\r\n  -H 'Accept: application/json' \\\r\n  -b 'session=xyz' \\\r\n  --data-raw $'{\\n  \"id\": 1\\n}' \\\r\n  --compressed";
        let result = parse_curl(cmd).unwrap();
        assert_eq!(result.method, "POST");
        assert_eq!(result.url, "https://api.example.com/v1/items?page=1");
        assert_eq!(
            result.headers.get("Accept").map(String::as_str),
            Some("application/json")
        );
        assert_eq!(
            result.headers.get("Cookie").map(String::as_str),
            Some("session=xyz")
        );
        assert_eq!(result.body_type.as_deref(), Some("json"));
    }

    #[test]
    fn test_windows_cmd_continuation_and_url_flag() {
        let cmd = "curl --url https://api.example.com/login ^\r\n  -XPOST ^\r\n  -H \"Content-Type: application/json\" ^\r\n  -d \"{\\\"user\\\":\\\"a\\\"}\"";
        let result = parse_curl(cmd).unwrap();
        assert_eq!(result.method, "POST");
        assert_eq!(result.url, "https://api.example.com/login");
        assert_eq!(result.body.as_deref(), Some(r#"{"user":"a"}"#));
        assert_eq!(result.body_type.as_deref(), Some("json"));
    }

    #[test]
    fn test_form_data_and_get_query_data() {
        let form =
            parse_curl("curl -F 'name=alice' -F 'role=admin' https://example.com/upload").unwrap();
        assert_eq!(form.method, "POST");
        assert_eq!(form.body_type.as_deref(), Some("form-data"));
        assert_eq!(form.form_data.len(), 2);

        let get_q =
            parse_curl("curl -G -d 'q=test' -d 'limit=10' https://example.com/search").unwrap();
        assert_eq!(get_q.method, "GET");
        assert_eq!(get_q.url, "https://example.com/search?q=test&limit=10");
        assert!(get_q.body.is_none());
    }

    #[test]
    fn test_data_urlencode_preserves_urlencoded_body_type() {
        let cmd = concat!(
            "curl --location 'https://api.example.com/rest/merchant/updateexpire' \\\n",
            "--header 'Content-Type: application/x-www-form-urlencoded' \\\n",
            "--header 'Cookie: session=dummy-session-token' \\\n",
            "--data-urlencode 'uuid=MV{{billNo}}' \\\n",
            "--data-urlencode 'rq_datetime=2026-12-07 11:10:51' \\\n",
            "--data-urlencode 'comm_code=TESTMERCHANT' \\\n",
            "--data-urlencode 'order_id={{vano}}' \\\n",
            "--data-urlencode 'tx_remark=CANCELED' \\\n",
            "--data-urlencode 'signature=0123456789abcdef0123456789abcdef'"
        );
        let result = parse_curl(cmd).unwrap();
        assert_eq!(result.method, "POST");
        assert_eq!(
            result.url,
            "https://api.example.com/rest/merchant/updateexpire"
        );
        assert_eq!(result.body_type.as_deref(), Some("urlencoded"));
        assert!(result.form_data.is_empty());
        assert_eq!(
            result.body.as_deref(),
            Some("uuid=MV{{billNo}}&rq_datetime=2026-12-07 11:10:51&comm_code=TESTMERCHANT&order_id={{vano}}&tx_remark=CANCELED&signature=0123456789abcdef0123456789abcdef")
        );
    }
}
