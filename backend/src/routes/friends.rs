//! Friends: friend requests, mutual-friend list, unfriend, and the
//! two-way follow-status check.
//!
//! A friend is a mutual follow: both directions of `follows` exist.
//! Accepting a request creates both follows; unfriending removes both
//! follows and any friend_request rows between the pair.
//!
//! NOTE: `notifications.kind` only allows
//! reaction|comment|follow|message|group (DB CHECK), so the
//! "accepted your friend request" notification is stored with kind
//! 'follow' — there is no 'friend' kind.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

use crate::{
    auth::AuthUser,
    error::{ApiError, ApiResult},
    models::{AuthorView, ProfileView},
    routes::common,
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/friends", get(list_friends))
        .route("/friends/requests", get(list_requests).post(create_request))
        .route("/friends/requests/{id}/accept", post(accept_request))
        .route("/friends/requests/{id}/decline", post(decline_request))
        .route("/friends/{username}/unfriend", post(unfriend))
        .route("/follows/{username}/status", get(follow_status))
}

#[derive(Debug, Serialize)]
struct FriendRequestView {
    id: Uuid,
    from_user: AuthorView,
    to_user: AuthorView,
    status: String,
    created_at: DateTime<Utc>,
}

#[derive(Debug, FromRow)]
struct FriendRequestRow {
    id: Uuid,
    from_user_id: Uuid,
    to_user_id: Uuid,
    status: String,
    created_at: DateTime<Utc>,
}

async fn to_request_view(pool: &sqlx::PgPool, row: FriendRequestRow) -> ApiResult<FriendRequestView> {
    let from_user = common::fetch_author(pool, row.from_user_id).await?;
    let to_user = common::fetch_author(pool, row.to_user_id).await?;
    Ok(FriendRequestView {
        id: row.id,
        from_user,
        to_user,
        status: row.status,
        created_at: row.created_at,
    })
}

#[derive(Debug, Deserialize)]
struct CreateRequestBody {
    username: String,
}

#[derive(Debug, Serialize)]
struct RequestResponse {
    request: FriendRequestView,
}

#[derive(Debug, Deserialize)]
struct RequestsQuery {
    /// incoming (default) | outgoing
    direction: Option<String>,
}

#[derive(Debug, Serialize)]
struct RequestsResponse {
    requests: Vec<FriendRequestView>,
}

#[derive(Debug, Serialize)]
struct FriendsResponse {
    friends: Vec<ProfileView>,
}

#[derive(Debug, Serialize)]
struct FollowStatusResponse {
    following: bool,
    followed_by: bool,
}

#[derive(Debug, Serialize)]
struct OkResponse {
    ok: bool,
}

/// Resolve a username to (id, canonical username) or 404.
async fn require_user(pool: &sqlx::PgPool, username: &str) -> ApiResult<(Uuid, String)> {
    common::user_id_by_username(pool, username)
        .await?
        .ok_or_else(|| ApiError::NotFound("user not found".to_string()))
}

async fn fetch_request(pool: &sqlx::PgPool, id: Uuid) -> ApiResult<FriendRequestRow> {
    sqlx::query_as::<_, FriendRequestRow>(
        "SELECT id, from_user_id, to_user_id, status, created_at
         FROM friend_requests WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| ApiError::NotFound("friend request not found".to_string()))
}

/// POST /friends/requests {username} — 201; 409 on self-request, on a
/// pending request between the pair (either direction), or when already
/// friends; 404 on unknown user. A previously declined request in the
/// same direction is re-opened (back to pending) instead of 409.
async fn create_request(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Json(body): Json<CreateRequestBody>,
) -> ApiResult<(StatusCode, Json<RequestResponse>)> {
    let (target_id, _) = require_user(&state.pool, body.username.trim()).await?;
    if target_id == user_id {
        return Err(ApiError::Conflict(
            "you cannot send a friend request to yourself".to_string(),
        ));
    }

    // Pending request between the pair, either direction -> 409.
    let pending_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM friend_requests
         WHERE status = 'pending'
           AND ((from_user_id = $1 AND to_user_id = $2)
             OR (from_user_id = $2 AND to_user_id = $1)))",
    )
    .bind(user_id)
    .bind(target_id)
    .fetch_one(&state.pool)
    .await?;
    if pending_exists {
        return Err(ApiError::Conflict(
            "a pending friend request already exists between you".to_string(),
        ));
    }

    // Already friends (accepted request either direction) -> 409.
    let accepted_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM friend_requests
         WHERE status = 'accepted'
           AND ((from_user_id = $1 AND to_user_id = $2)
             OR (from_user_id = $2 AND to_user_id = $1)))",
    )
    .bind(user_id)
    .bind(target_id)
    .fetch_one(&state.pool)
    .await?;
    if accepted_exists {
        return Err(ApiError::Conflict("you are already friends".to_string()));
    }

    // A declined request I sent before: re-open it instead of hitting the
    // (from_user_id, to_user_id) unique constraint.
    let reopened: Option<FriendRequestRow> = sqlx::query_as::<_, FriendRequestRow>(
        "UPDATE friend_requests SET status = 'pending'
         WHERE from_user_id = $1 AND to_user_id = $2 AND status = 'declined'
         RETURNING id, from_user_id, to_user_id, status, created_at",
    )
    .bind(user_id)
    .bind(target_id)
    .fetch_optional(&state.pool)
    .await?;
    if let Some(row) = reopened {
        let view = to_request_view(&state.pool, row).await?;
        return Ok((StatusCode::CREATED, Json(RequestResponse { request: view })));
    }

    let row = sqlx::query_as::<_, FriendRequestRow>(
        "INSERT INTO friend_requests (from_user_id, to_user_id)
         VALUES ($1, $2)
         RETURNING id, from_user_id, to_user_id, status, created_at",
    )
    .bind(user_id)
    .bind(target_id)
    .fetch_one(&state.pool)
    .await?;
    let view = to_request_view(&state.pool, row).await?;
    Ok((StatusCode::CREATED, Json(RequestResponse { request: view })))
}

/// GET /friends/requests?direction=incoming|outgoing (default incoming)
/// — pending requests only, newest first.
async fn list_requests(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Query(query): Query<RequestsQuery>,
) -> ApiResult<Json<RequestsResponse>> {
    let direction = query.direction.as_deref().unwrap_or("incoming");
    let rows = match direction {
        "incoming" => {
            sqlx::query_as::<_, FriendRequestRow>(
                "SELECT id, from_user_id, to_user_id, status, created_at
                 FROM friend_requests
                 WHERE to_user_id = $1 AND status = 'pending'
                 ORDER BY created_at DESC",
            )
            .bind(user_id)
            .fetch_all(&state.pool)
            .await?
        }
        "outgoing" => {
            sqlx::query_as::<_, FriendRequestRow>(
                "SELECT id, from_user_id, to_user_id, status, created_at
                 FROM friend_requests
                 WHERE from_user_id = $1 AND status = 'pending'
                 ORDER BY created_at DESC",
            )
            .bind(user_id)
            .fetch_all(&state.pool)
            .await?
        }
        other => {
            return Err(ApiError::BadRequest(format!(
                "direction must be 'incoming' or 'outgoing', got '{other}'"
            )));
        }
    };
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        out.push(to_request_view(&state.pool, row).await?);
    }
    Ok(Json(RequestsResponse { requests: out }))
}

/// POST /friends/requests/{id}/accept — only the to_user may accept;
/// creates follows in BOTH directions and notifies the requester.
async fn accept_request(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<RequestResponse>> {
    let req = fetch_request(&state.pool, id).await?;
    if req.to_user_id != user_id {
        return Err(ApiError::Forbidden);
    }
    if req.status != "pending" {
        return Err(ApiError::Conflict(format!(
            "friend request is already {}",
            req.status
        )));
    }

    let mut tx = state.pool.begin().await?;
    sqlx::query(
        "UPDATE friend_requests SET status = 'accepted' WHERE id = $1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    // Mutual follows (ignore conflicts if a follow already exists).
    sqlx::query(
        "INSERT INTO follows (follower_id, followee_id) VALUES ($1, $2), ($2, $1)
         ON CONFLICT (follower_id, followee_id) DO NOTHING",
    )
    .bind(req.from_user_id)
    .bind(req.to_user_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    // Notify the requester (never the actor themselves — they are the
    // recipient here; kind 'follow' is the only fitting allowed kind).
    if let Ok(me) = common::fetch_author(&state.pool, user_id).await {
        common::notify_best_effort(
            &state.pool,
            req.from_user_id,
            "follow",
            Some(user_id),
            None,
            None,
            &format!("{} accepted your friend request", me.username),
            false,
        )
        .await;
    }

    let row = fetch_request(&state.pool, id).await?;
    let view = to_request_view(&state.pool, row).await?;
    Ok(Json(RequestResponse { request: view }))
}

/// POST /friends/requests/{id}/decline — only the to_user may decline.
async fn decline_request(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<RequestResponse>> {
    let req = fetch_request(&state.pool, id).await?;
    if req.to_user_id != user_id {
        return Err(ApiError::Forbidden);
    }
    if req.status != "pending" {
        return Err(ApiError::Conflict(format!(
            "friend request is already {}",
            req.status
        )));
    }
    sqlx::query(
        "UPDATE friend_requests SET status = 'declined' WHERE id = $1",
    )
    .bind(id)
    .execute(&state.pool)
    .await?;
    let row = fetch_request(&state.pool, id).await?;
    let view = to_request_view(&state.pool, row).await?;
    Ok(Json(RequestResponse { request: view }))
}

/// POST /friends/{username}/unfriend — removes follows in both
/// directions and deletes any friend_request rows between the pair.
async fn unfriend(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(username): Path<String>,
) -> ApiResult<Json<OkResponse>> {
    let (target_id, _) = require_user(&state.pool, &username).await?;
    if target_id == user_id {
        return Err(ApiError::BadRequest(
            "you cannot unfriend yourself".to_string(),
        ));
    }
    sqlx::query(
        "DELETE FROM follows
         WHERE (follower_id = $1 AND followee_id = $2)
            OR (follower_id = $2 AND followee_id = $1)",
    )
    .bind(user_id)
    .bind(target_id)
    .execute(&state.pool)
    .await?;
    sqlx::query(
        "DELETE FROM friend_requests
         WHERE (from_user_id = $1 AND to_user_id = $2)
            OR (from_user_id = $2 AND to_user_id = $1)",
    )
    .bind(user_id)
    .bind(target_id)
    .execute(&state.pool)
    .await?;
    Ok(Json(OkResponse { ok: true }))
}

/// GET /friends — users with mutual follows (both directions exist),
/// newest first (by my follow row).
async fn list_friends(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
) -> ApiResult<Json<FriendsResponse>> {
    let rows = sqlx::query_as::<_, common::ProfileQueryRow>(
        "SELECT u.id, u.username, u.email, u.created_at,
                p.display_name, p.bio, p.avatar_url, p.cover_url, p.location, p.website
         FROM follows f1
         JOIN follows f2
           ON f2.follower_id = f1.followee_id AND f2.followee_id = f1.follower_id
         JOIN users u ON u.id = f1.followee_id
         LEFT JOIN profiles p ON p.user_id = u.id
         WHERE f1.follower_id = $1
         ORDER BY f1.created_at DESC",
    )
    .bind(user_id)
    .fetch_all(&state.pool)
    .await?;
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let counts = common::fetch_counts(&state.pool, row.id).await?;
        out.push(common::to_profile_view(row, counts));
    }
    Ok(Json(FriendsResponse { friends: out }))
}

/// GET /follows/{username}/status — both directions of the follow
/// relationship. (Complements the existing /me/following/{username}.)
async fn follow_status(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(username): Path<String>,
) -> ApiResult<Json<FollowStatusResponse>> {
    let (target_id, _) = require_user(&state.pool, &username).await?;
    let following: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM follows
         WHERE follower_id = $1 AND followee_id = $2)",
    )
    .bind(user_id)
    .bind(target_id)
    .fetch_one(&state.pool)
    .await?;
    let followed_by: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM follows
         WHERE follower_id = $1 AND followee_id = $2)",
    )
    .bind(target_id)
    .bind(user_id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(FollowStatusResponse {
        following,
        followed_by,
    }))
}
