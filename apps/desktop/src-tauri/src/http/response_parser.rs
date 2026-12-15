use crate::models::error::HttpEngineError;
use crate::models::request::KeyValuePair;
use crate::models::response::{CookieData, ResponseData};

/// Maximum response body size we'll load into memory: 10MB.
const MAX_BODY_SIZE: u64 = 10 * 1024 * 1024;

/// Truncation threshold: bodies above this are truncated in the UI.
const TRUNCATE_THRESHOLD: usize = 1024 * 1024; // 1MB

/// Parse a reqwest::Response into our ResponseData struct.
pub async fn parse_response(
    response: reqwest::Response,
    elapsed_ms: u64,
) -> Result<ResponseData, HttpEngineError> {
    let status = response.status().as_u16();
    let status_text = response
        .status()
        .canonical_reason()
        .unwrap_or("Unknown")
        .to_string();

    // Collect headers
    let headers: Vec<KeyValuePair> = response
        .headers()
        .iter()
        .map(|(name, value)| {
            KeyValuePair::new(
                name.to_string(),
                value.to_str().unwrap_or("<binary>").to_string(),
                true,
            )
        })
        .collect();

    // Collect cookies from response.cookies() (parsed Set-Cookie headers)
    let mut cookies: Vec<CookieData> = response
        .cookies()
        .map(|c| CookieData {
            name: c.name().to_string(),
            value: c.value().to_string(),
            domain: c.domain().map(|d| d.to_string()),
            path: c.path().map(|p| p.to_string()),
            expires: None,
            http_only: c.http_only(),
            secure: c.secure(),
        })
        .collect();

    // Also parse Set-Cookie headers directly as a fallback
    // (reqwest's .cookies() may miss cookies from redirect responses)
    if cookies.is_empty() {
        for value in response.headers().get_all("set-cookie").iter() {
            if let Ok(val) = value.to_str() {
                if let Some(cookie) = parse_set_cookie_header(val, response.url()) {
                    if !cookies.iter().any(|c| c.name == cookie.name) {
                        cookies.push(cookie);
                    }
                }
            }
        }
    }

    let response_url = response.url().clone();
    let content_type = extract_content_type(&headers);
    let (disposition_file_name, is_attachment) = extract_content_disposition(&headers);
    let fallback_file_name = disposition_file_name
        .or_else(|| infer_filename_from_url_and_mime(&response_url, content_type.as_deref()));

    // Check content-length before downloading
    if let Some(len) = response.content_length() {
        if len > MAX_BODY_SIZE {
            return Err(HttpEngineError::ResponseTooLarge(MAX_BODY_SIZE));
        }
    }

    // Read body with size limit
    let bytes = response
        .bytes()
        .await
        .map_err(|e| HttpEngineError::BodyDecodeError(e.to_string()))?;

    if bytes.len() as u64 > MAX_BODY_SIZE {
        return Err(HttpEngineError::ResponseTooLarge(MAX_BODY_SIZE));
    }

    let size_bytes = bytes.len() as u64;
    let is_truncated = bytes.len() > TRUNCATE_THRESHOLD;
    let preview_slice = if is_truncated {
        &bytes[..TRUNCATE_THRESHOLD]
    } else {
        &bytes[..]
    };

    let utf8_body = std::str::from_utf8(preview_slice).ok().map(str::to_string);
    let is_binary = utf8_body.is_none() || is_binary_mime(content_type.as_deref());

    // Persist exact raw bytes to temp file for binary responses, attachments, or >1MB bodies
    let temp_path = if is_binary || is_attachment || is_truncated {
        write_response_temp_file(&bytes)
    } else {
        None
    };

    let body = if is_binary {
        format!("<binary data: {} bytes>", size_bytes)
    } else {
        utf8_body.unwrap_or_else(|| format!("<binary data: {} bytes>", size_bytes))
    };

    let file_name = if is_binary || is_attachment {
        fallback_file_name
    } else {
        None
    };

    Ok(ResponseData {
        status,
        status_text,
        headers,
        cookies,
        body,
        time_ms: elapsed_ms,
        size_bytes,
        is_binary: if is_binary { Some(true) } else { None },
        content_type,
        file_name,
        truncated: if is_truncated { Some(true) } else { None },
        full_size: if is_truncated { Some(size_bytes) } else { None },
        temp_path,
    })
}

fn write_response_temp_file(bytes: &[u8]) -> Option<String> {
    let temp_path = std::env::temp_dir().join(format!("apiark-response-{}", uuid::Uuid::new_v4()));
    match std::fs::write(&temp_path, bytes) {
        Ok(()) => Some(temp_path.to_string_lossy().to_string()),
        Err(e) => {
            tracing::warn!("Failed to write response temp file: {e}");
            None
        }
    }
}

fn extract_content_type(headers: &[KeyValuePair]) -> Option<String> {
    headers
        .iter()
        .find(|h| h.key.eq_ignore_ascii_case("content-type"))
        .and_then(|h| h.value.split(';').next())
        .map(|v| v.trim().to_ascii_lowercase())
        .filter(|v| !v.is_empty())
}

fn is_binary_mime(content_type: Option<&str>) -> bool {
    let Some(mime) = content_type else {
        return false;
    };
    if mime == "image/svg+xml" {
        return false;
    }
    if mime.starts_with("image/")
        || mime.starts_with("audio/")
        || mime.starts_with("video/")
        || mime.starts_with("font/")
        || mime.starts_with("application/vnd.openxmlformats-officedocument.")
    {
        return true;
    }
    matches!(
        mime,
        "application/octet-stream"
            | "application/pdf"
            | "application/zip"
            | "application/gzip"
            | "application/x-tar"
            | "application/x-7z-compressed"
            | "application/x-rar-compressed"
            | "application/msword"
            | "application/vnd.ms-excel"
            | "application/vnd.ms-powerpoint"
            | "application/wasm"
    )
}

fn sanitize_filename(raw: &str) -> Option<String> {
    let base = raw
        .trim()
        .trim_matches('"')
        .trim_matches('\'')
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        .collect::<String>();
    let trimmed = base.trim().trim_matches('.');
    if trimmed.is_empty() {
        None
    } else {
        Some(base.trim().to_string())
    }
}

fn extract_content_disposition(headers: &[KeyValuePair]) -> (Option<String>, bool) {
    let Some(header) = headers
        .iter()
        .find(|h| h.key.eq_ignore_ascii_case("content-disposition"))
    else {
        return (None, false);
    };

    let mut is_attachment = false;
    let mut plain_name: Option<String> = None;
    let mut ext_name: Option<String> = None;

    for (idx, part) in header.value.split(';').enumerate() {
        let trimmed = part.trim();
        if idx == 0 {
            if trimmed.eq_ignore_ascii_case("attachment") {
                is_attachment = true;
            }
            if !trimmed.contains('=') {
                continue;
            }
        }

        let Some((raw_key, raw_val)) = trimmed.split_once('=') else {
            continue;
        };
        let key = raw_key.trim().to_ascii_lowercase();
        let val = raw_val.trim();

        if key == "filename*" {
            let unquoted = val.trim_matches('"').trim_matches('\'');
            let encoded = unquoted.splitn(3, '\'').nth(2).unwrap_or(unquoted);
            if let Ok(decoded) = urlencoding::decode(encoded) {
                if let Some(clean) = sanitize_filename(&decoded) {
                    ext_name = Some(clean);
                }
            }
        } else if key == "filename" {
            if let Some(clean) = sanitize_filename(val) {
                plain_name = Some(clean);
            }
        }
    }

    let resolved = ext_name.or(plain_name);
    (resolved.clone(), is_attachment || resolved.is_some())
}

fn infer_filename_from_url_and_mime(url: &url::Url, content_type: Option<&str>) -> Option<String> {
    if let Some(segments) = url.path_segments() {
        if let Some(last) = segments.filter(|s| !s.is_empty()).last() {
            if let Some((_, ext)) = last.rsplit_once('.') {
                if !ext.is_empty()
                    && ext.len() <= 8
                    && ext.chars().all(|c| c.is_ascii_alphanumeric())
                {
                    if let Some(clean) = sanitize_filename(last) {
                        return Some(clean);
                    }
                }
            }
        }
    }

    let ext = match content_type {
        Some("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") => "xlsx",
        Some("application/vnd.ms-excel") => "xls",
        Some("application/vnd.openxmlformats-officedocument.wordprocessingml.document") => "docx",
        Some("application/msword") => "doc",
        Some("application/vnd.openxmlformats-officedocument.presentationml.presentation") => "pptx",
        Some("application/vnd.ms-powerpoint") => "ppt",
        Some("application/pdf") => "pdf",
        Some("application/zip") => "zip",
        Some("application/gzip") => "gz",
        Some("text/csv") => "csv",
        Some("image/png") => "png",
        Some("image/jpeg") => "jpg",
        Some("image/gif") => "gif",
        Some("image/webp") => "webp",
        Some("image/svg+xml") => "svg",
        Some("application/json") => "json",
        Some("application/xml") | Some("text/xml") => "xml",
        Some("application/octet-stream") => "bin",
        _ => return None,
    };

    Some(format!("response.{ext}"))
}

/// Parse a raw Set-Cookie header string into a CookieData.
pub fn parse_set_cookie_header(header: &str, url: &url::Url) -> Option<CookieData> {
    let parts: Vec<&str> = header.splitn(2, ';').collect();
    let name_value = parts.first()?;
    let (name, value) = name_value.split_once('=')?;
    let name = name.trim().to_string();
    if name.is_empty() {
        return None;
    }
    let value = value.trim().to_string();

    let attrs = parts.get(1).unwrap_or(&"").to_lowercase();
    let domain =
        extract_cookie_attr(&attrs, "domain").or_else(|| url.host_str().map(|h| h.to_string()));
    let path = extract_cookie_attr(&attrs, "path").or_else(|| Some("/".to_string()));
    let http_only = attrs.contains("httponly");
    let secure = attrs.contains("secure");

    Some(CookieData {
        name,
        value,
        domain,
        path,
        expires: extract_cookie_attr(&attrs, "expires"),
        http_only,
        secure,
    })
}

fn extract_cookie_attr(attrs: &str, key: &str) -> Option<String> {
    for part in attrs.split(';') {
        let part = part.trim();
        if let Some((k, v)) = part.split_once('=') {
            if k.trim() == key {
                return Some(v.trim().to_string());
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_rfc5987_excel_filename_from_content_disposition() {
        let headers = vec![KeyValuePair::new(
            "Content-Disposition".to_string(),
            "attachment; filename=\"fallback.xlsx\"; filename*=UTF-8''Template%20Harga%20Produk%20Merchant%20%2011.12.2026%2009.02.xlsx".to_string(),
            true,
        )];
        let (name, is_attachment) = extract_content_disposition(&headers);
        assert!(is_attachment);
        assert_eq!(
            name.as_deref(),
            Some("Template Harga Produk Merchant  11.12.2026 09.02.xlsx")
        );
    }

    #[test]
    fn sanitizes_traversal_from_content_disposition_filename() {
        let headers = vec![KeyValuePair::new(
            "content-disposition".to_string(),
            "attachment; filename=\"../../evil/report.pdf\"".to_string(),
            true,
        )];
        let (name, is_attachment) = extract_content_disposition(&headers);
        assert!(is_attachment);
        assert_eq!(name.as_deref(), Some("report.pdf"));
    }

    #[test]
    fn detects_xlsx_and_text_mime_types() {
        assert!(is_binary_mime(Some(
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        )));
        assert!(is_binary_mime(Some("application/pdf")));
        assert!(is_binary_mime(Some("image/png")));
        assert!(!is_binary_mime(Some("image/svg+xml")));
        assert!(!is_binary_mime(Some("application/json")));
        assert!(!is_binary_mime(Some("text/csv")));
    }

    #[test]
    fn infers_filename_from_mime_when_url_has_no_extension() {
        let url =
            url::Url::parse("https://api.example.com/merchant/Product/GetTemplateExportProduct")
                .unwrap();
        let name = infer_filename_from_url_and_mime(
            &url,
            Some("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        );
        assert_eq!(name.as_deref(), Some("response.xlsx"));
    }
}
