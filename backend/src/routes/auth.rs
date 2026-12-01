use axum::{extract::State, http::StatusCode, routing::post, Json, Router};
use serde::Serialize;
use uuid::Uuid;

use crate::{
    auth::{hash_password, issue_token, verify_password, AuthUser},
    error::{ApiError, ApiResult},
    models::{ChangePasswordBody, LoginBody, RegisterBody, UserRow},
    state::AppState,
    validation::{validate_email, validate_password, validate_username},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/auth/register", post(register))
        .route("/auth/login", post(login))
        .route("/auth/change-password", post(change_password))
}

#[derive(Debug, Serialize)]
struct AuthUserView {
    id: Uuid,
    username: String,
    email: String,
}

#[derive(Debug, Serialize)]
struct RegisterResponse {
    user: AuthUserView,
}

#[derive(Debug, Serialize)]
struct LoginResponse {
    token: String,
    user: AuthUserView,
}

/// POST /auth/register — create a user + empty profile, 201 on success.
/// 409 when the username or email is already taken (case-insensitive).
async fn register(
    State(state): State<AppState>,
    Json(body): Json<RegisterBody>,
) -> ApiResult<(StatusCode, Json<RegisterResponse>)> {
    let username = body.username.trim().to_string();
    let email = body.email.trim().to_lowercase();
    validate_username(&username)?;
    validate_email(&email)?;
    validate_password(&body.password)?;

    let password_hash = hash_password(&body.password)?;

    let mut tx = state.pool.begin().await?;
    let user = sqlx::query_as::<_, UserRow>(
        "INSERT INTO users (username, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id, username, email, password_hash, is_active",
    )
    .bind(&username)
    .bind(&email)
    .bind(&password_hash)
    .fetch_one(&mut *tx)
    .await?;

    // Every user gets a profile row; display_name defaults to the username.
    sqlx::query(
        "INSERT INTO profiles (user_id, display_name) VALUES ($1, $2)",
    )
    .bind(user.id)
    .bind(&username)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok((
        StatusCode::CREATED,
        Json(RegisterResponse {
            user: AuthUserView {
                id: user.id,
                username: user.username,
                email: user.email,
            },
        }),
    ))
}

/// POST /auth/login — `login` is an email address or a username.
/// Returns a JWT (7 days by default, see JWT_EXPIRY_DAYS).
async fn login(
    State(state): State<AppState>,
    Json(body): Json<LoginBody>,
) -> ApiResult<Json<LoginResponse>> {
    let login = body.login.trim();
    if login.is_empty() || body.password.is_empty() {
        return Err(ApiError::BadRequest(
            "login and password are required".to_string(),
        ));
    }

    let user = sqlx::query_as::<_, UserRow>(
        "SELECT id, username, email, password_hash, is_active
         FROM users WHERE email = $1 OR username = $1",
    )
    .bind(login)
    .fetch_optional(&state.pool)
    .await?;

    let user = match user {
        Some(u) if u.is_active => u,
        _ => return Err(ApiError::Unauthorized),
    };

    if !verify_password(&body.password, &user.password_hash)? {
        return Err(ApiError::Unauthorized);
    }

    sqlx::query("UPDATE users SET last_seen_at = now() WHERE id = $1")
        .bind(user.id)
        .execute(&state.pool)
        .await?;

    let token = issue_token(user.id, &state)?;
    Ok(Json(LoginResponse {
        token,
        user: AuthUserView {
            id: user.id,
            username: user.username,
            email: user.email,
        },
    }))
}

/// POST /auth/change-password — verifies the current password, then
/// replaces it with the new one (validated like registration).
async fn change_password(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Json(body): Json<ChangePasswordBody>,
) -> ApiResult<Json<serde_json::Value>> {
    validate_password(&body.new_password)?;
    let user = sqlx::query_as::<_, UserRow>(
        "SELECT id, username, email, password_hash, is_active
         FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| ApiError::NotFound("user not found".to_string()))?;
    if !verify_password(&body.current_password, &user.password_hash)? {
        return Err(ApiError::Unauthorized);
    }
    let new_hash = hash_password(&body.new_password)?;
    sqlx::query("UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2")
        .bind(new_hash)
        .bind(user_id)
        .execute(&state.pool)
        .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}
