use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::Json;
use hmac::{Hmac, Mac};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::Sha256;

use super::WebState;

pub const SESSION_COOKIE_NAME: &str = "apiark_session";
const SESSION_MAX_AGE_SECS: u64 = 60 * 60 * 24 * 7; // 7 days

type HmacSha256 = Hmac<Sha256>;

/// Single-password authentication configuration for self-hosted web mode.
#[derive(Clone)]
pub struct AuthConfig {
    password: Option<String>,
    session_token: Option<String>,
}

impl AuthConfig {
    pub fn new(password: Option<String>, session_secret: Option<String>) -> Self {
        let normalized_pw = password.and_then(|p| {
            let trimmed = p.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        });

        let session_token = normalized_pw.as_ref().map(|pw| {
            let key_bytes = match session_secret.filter(|s| !s.trim().is_empty()) {
                Some(s) => s.into_bytes(),
                None => {
                    let mut buf = [0u8; 32];
                    rand::rngs::OsRng.fill_bytes(&mut buf);
                    buf.to_vec()
                }
            };
            let mut mac =
                HmacSha256::new_from_slice(&key_bytes).expect("HMAC accepts keys of any length");
            mac.update(pw.as_bytes());
            hex::encode(mac.finalize().into_bytes())
        });

        Self {
            password: normalized_pw,
            session_token,
        }
    }

    pub fn from_env() -> Self {
        let password = std::env::var("APIARK_PASSWORD").ok();
        let secret = std::env::var("APIARK_SESSION_SECRET").ok();
        Self::new(password, secret)
    }

    pub fn is_required(&self) -> bool {
        self.password.is_some()
    }

    pub fn verify_password(&self, candidate: &str) -> bool {
        match self.password.as_deref() {
            Some(expected) => ct_eq(expected.as_bytes(), candidate.as_bytes()),
            None => true,
        }
    }

    pub fn is_authenticated(&self, headers: &HeaderMap) -> bool {
        if !self.is_required() {
            return true;
        }

        if let Some(auth_val) = headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
        {
            if let Some(token) = auth_val.strip_prefix("Bearer ").map(str::trim) {
                if self.verify_password(token) {
                    return true;
                }
            }
        }

        if let (Some(expected_session), Some(cookie_val)) = (
            self.session_token.as_deref(),
            extract_cookie(headers, SESSION_COOKIE_NAME),
        ) {
            if ct_eq(expected_session.as_bytes(), cookie_val.as_bytes()) {
                return true;
            }
        }

        false
    }

    pub fn session_token(&self) -> Option<&str> {
        self.session_token.as_deref()
    }
}

/// Constant-time slice comparison to reduce timing side channels.
fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn extract_cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|s| s.split(';'))
        .find_map(|pair| {
            let (k, v) = pair.trim().split_once('=')?;
            if k.trim() == name {
                Some(v.trim())
            } else {
                None
            }
        })
}

fn is_https(headers: &HeaderMap) -> bool {
    headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.eq_ignore_ascii_case("https"))
}

pub async fn require_auth(
    State(state): State<Arc<WebState>>,
    req: Request,
    next: Next,
) -> Response {
    if state.auth.is_authenticated(req.headers()) {
        return next.run(req).await;
    }
    (
        StatusCode::UNAUTHORIZED,
        Json(serde_json::json!({ "error": "Authentication required" })),
    )
        .into_response()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatusResponse {
    pub auth_required: bool,
    pub authenticated: bool,
}

pub async fn auth_status(
    State(state): State<Arc<WebState>>,
    headers: HeaderMap,
) -> Json<AuthStatusResponse> {
    Json(AuthStatusResponse {
        auth_required: state.auth.is_required(),
        authenticated: state.auth.is_authenticated(&headers),
    })
}

#[derive(Deserialize)]
pub struct LoginRequest {
    pub password: String,
}

pub async fn login(
    State(state): State<Arc<WebState>>,
    headers: HeaderMap,
    Json(body): Json<LoginRequest>,
) -> Response {
    if !state.auth.is_required() {
        return (
            StatusCode::OK,
            Json(serde_json::json!({ "authenticated": true })),
        )
            .into_response();
    }

    if !state.auth.verify_password(&body.password) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Invalid password" })),
        )
            .into_response();
    }

    let token = state.auth.session_token().unwrap_or_default();
    let secure = if is_https(&headers) { "; Secure" } else { "" };
    let cookie = format!(
        "{SESSION_COOKIE_NAME}={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={SESSION_MAX_AGE_SECS}{secure}"
    );

    let mut resp = (
        StatusCode::OK,
        Json(serde_json::json!({ "authenticated": true })),
    )
        .into_response();
    if let Ok(val) = cookie.parse() {
        resp.headers_mut().append(header::SET_COOKIE, val);
    }
    resp
}

pub async fn logout(headers: HeaderMap) -> Response {
    let secure = if is_https(&headers) { "; Secure" } else { "" };
    let cookie =
        format!("{SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0{secure}");
    let mut resp = (
        StatusCode::OK,
        Json(serde_json::json!({ "authenticated": false })),
    )
        .into_response();
    if let Ok(val) = cookie.parse() {
        resp.headers_mut().append(header::SET_COOKIE, val);
    }
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disabled_auth_allows_all() {
        let auth = AuthConfig::new(None, None);
        assert!(!auth.is_required());
        assert!(auth.is_authenticated(&HeaderMap::new()));
    }

    #[test]
    fn bearer_and_session_cookie_work() {
        let auth = AuthConfig::new(Some("s3cr3t".into()), Some("fixed-key".into()));
        assert!(auth.is_required());
        assert!(!auth.is_authenticated(&HeaderMap::new()));

        let mut bearer = HeaderMap::new();
        bearer.insert(header::AUTHORIZATION, "Bearer s3cr3t".parse().unwrap());
        assert!(auth.is_authenticated(&bearer));

        let mut bad_bearer = HeaderMap::new();
        bad_bearer.insert(header::AUTHORIZATION, "Bearer wrong".parse().unwrap());
        assert!(!auth.is_authenticated(&bad_bearer));

        let mut cookie = HeaderMap::new();
        cookie.insert(
            header::COOKIE,
            format!("{SESSION_COOKIE_NAME}={}", auth.session_token().unwrap())
                .parse()
                .unwrap(),
        );
        assert!(auth.is_authenticated(&cookie));
    }
}
