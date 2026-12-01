//! Follows: check / follow / unfollow a user by username.
//! Follow notifications are best-effort (never fail the request).

use axum::{
    extract::{Path, State},
    routing::{get, post},
    Json, Router,
};
use serde::Serialize;
use uuid::Uuid;

use crate::{
    auth::AuthUser,
    error::{ApiError, ApiResult},
    routes::common,
    routes::profiles::{fetch_counts, to_profile_view, ProfileQueryRow},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/me/following", get(list_following))
        .route("/me/followers", get(list_followers))
        .route("/me/following/{username}", get(is_following))
        .route("/follows/{username}", post(follow).delete(unfollow))
}

#[derive(Debug, Serialize)]
struct FollowingResponse {
    following: bool,
}

#[derive(Debug, Serialize)]
struct FollowResponse {
    following: bool,
    followers_count: i64,
}

async fn followers_count(pool: &sqlx::PgPool, user_id: Uuid) -> ApiResult<i64> {
    let n: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM follows WHERE followee_id = $1",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;
    Ok(n)
}

/// Resolve a username to (id, canonical username) or 404.
async fn require_user(
    pool: &sqlx::PgPool,
    username: &str,
) -> ApiResult<(Uuid, String)> {
    common::user_id_by_username(pool, username)
        .await?
        .ok_or_else(|| ApiError::NotFound("user not found".to_string()))
}

/// GET /me/following — people I follow, most recent first.
async fn list_following(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    list_follow_list(&state.pool, user_id, true).await
}

/// GET /me/followers — people following me, most recent first.
async fn list_followers(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    list_follow_list(&state.pool, user_id, false).await
}

async fn list_follow_list(
    pool: &sqlx::PgPool,
    user_id: Uuid,
    following: bool,
) -> ApiResult<Json<serde_json::Value>> {
    // following=true: the followee side (people I follow).
    // following=false: the follower side (people following me).
    let rows = if following {
        sqlx::query_as::<_, ProfileQueryRow>(
            "SELECT u.id, u.username, u.email, u.created_at,
                    p.display_name, p.bio, p.avatar_url, p.cover_url, p.location, p.website
             FROM follows f
             JOIN users u ON u.id = f.followee_id
             LEFT JOIN profiles p ON p.user_id = u.id
             WHERE f.follower_id = $1
             ORDER BY f.created_at DESC",
        )
        .bind(user_id)
        .fetch_all(pool)
        .await?
    } else {
        sqlx::query_as::<_, ProfileQueryRow>(
            "SELECT u.id, u.username, u.email, u.created_at,
                    p.display_name, p.bio, p.avatar_url, p.cover_url, p.location, p.website
             FROM follows f
             JOIN users u ON u.id = f.follower_id
             LEFT JOIN profiles p ON p.user_id = u.id
             WHERE f.followee_id = $1
             ORDER BY f.created_at DESC",
        )
        .bind(user_id)
        .fetch_all(pool)
        .await?
    };
    let mut out = Vec::with_capacity(rows.len());
    for r in rows {
        let counts = fetch_counts(pool, r.id).await?;
        out.push(to_profile_view(r, counts));
    }
    let key = if following { "following" } else { "followers" };
    Ok(Json(serde_json::json!({ key: out })))
}

/// GET /me/following/:username
async fn is_following(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(username): Path<String>,
) -> ApiResult<Json<FollowingResponse>> {
    let (target_id, _) = require_user(&state.pool, &username).await?;
    let following: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM follows
         WHERE follower_id = $1 AND followee_id = $2)",
    )
    .bind(user_id)
    .bind(target_id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(FollowingResponse { following }))
}

/// POST /follows/:username — idempotent; self-follow 400; unknown user 404.
async fn follow(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(username): Path<String>,
) -> ApiResult<Json<FollowResponse>> {
    let (target_id, _) = require_user(&state.pool, &username).await?;
    if target_id == user_id {
        return Err(ApiError::BadRequest(
            "you cannot follow yourself".to_string(),
        ));
    }
    sqlx::query(
        "INSERT INTO follows (follower_id, followee_id)
         VALUES ($1, $2)
         ON CONFLICT (follower_id, followee_id) DO NOTHING",
    )
    .bind(user_id)
    .bind(target_id)
    .execute(&state.pool)
    .await?;

    if let Some(actor) = common::username_of(&state.pool, user_id)
        .await
        .ok()
        .flatten()
    {
        common::notify_best_effort(
            &state.pool,
            target_id,
            "follow",
            Some(user_id),
            None,
            None,
            &format!("{actor} started following you"),
            true,
        )
        .await;
    }

    Ok(Json(FollowResponse {
        following: true,
        followers_count: followers_count(&state.pool, target_id).await?,
    }))
}

/// DELETE /follows/:username — idempotent; self 400; unknown user 404.
async fn unfollow(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(username): Path<String>,
) -> ApiResult<Json<FollowResponse>> {
    let (target_id, _) = require_user(&state.pool, &username).await?;
    if target_id == user_id {
        return Err(ApiError::BadRequest(
            "you cannot follow yourself".to_string(),
        ));
    }
    sqlx::query(
        "DELETE FROM follows WHERE follower_id = $1 AND followee_id = $2",
    )
    .bind(user_id)
    .bind(target_id)
    .execute(&state.pool)
    .await?;
    Ok(Json(FollowResponse {
        following: false,
        followers_count: followers_count(&state.pool, target_id).await?,
    }))
}
