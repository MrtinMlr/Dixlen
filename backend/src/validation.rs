//! Input validation for auth + profile inputs.
//! Rules are intentionally simple and explicit.

use crate::error::{ApiError, ApiResult};

/// Username: 3-30 chars, starts with a letter, letters/digits/underscore only.
pub fn validate_username(username: &str) -> ApiResult<()> {
    let len = username.chars().count();
    if !(3..=30).contains(&len) {
        return Err(ApiError::BadRequest(
            "username must be 3-30 characters".to_string(),
        ));
    }
    let mut chars = username.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() => {}
        _ => {
            return Err(ApiError::BadRequest(
                "username must start with a letter".to_string(),
            ))
        }
    }
    if !chars.all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err(ApiError::BadRequest(
            "username may only contain letters, digits and underscore".to_string(),
        ));
    }
    Ok(())
}

/// Minimal email check: local@domain.tld shape, no spaces.
pub fn validate_email(email: &str) -> ApiResult<()> {
    let email = email.trim();
    if email.len() > 254 || email.contains(' ') {
        return Err(ApiError::BadRequest("invalid email address".to_string()));
    }
    let mut parts = email.splitn(2, '@');
    let local = parts.next().unwrap_or("");
    let domain = parts.next().unwrap_or("");
    if local.is_empty()
        || domain.is_empty()
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
    {
        return Err(ApiError::BadRequest("invalid email address".to_string()));
    }
    Ok(())
}

/// Password: at least 8 characters.
pub fn validate_password(password: &str) -> ApiResult<()> {
    if password.chars().count() < 8 {
        return Err(ApiError::BadRequest(
            "password must be at least 8 characters".to_string(),
        ));
    }
    Ok(())
}

pub const REACTIONS: [&str; 6] = ["like", "love", "haha", "wow", "sad", "angry"];

pub fn validate_reaction(reaction: &str) -> ApiResult<()> {
    if REACTIONS.contains(&reaction) {
        Ok(())
    } else {
        Err(ApiError::BadRequest(format!(
            "reaction must be one of: {}",
            REACTIONS.join(", ")
        )))
    }
}
