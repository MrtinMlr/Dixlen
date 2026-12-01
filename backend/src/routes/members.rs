//! Members directory: public list of users, newest first.

use axum::{
    extract::{Query, State},
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    error::ApiResult,
    models::ProfileView,
    routes::common,
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new().route("/members", get(list_members))
}

#[derive(Debug, Deserialize)]
struct MembersQuery {
    q: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
}

#[derive(Debug, serde::Serialize)]
struct MembersResponse {
    members: Vec<ProfileView>,
    total: i64,
}

/// GET /members?q=&limit=20&offset=0 — q matches username/display_name.
/// Newest first. Public, no auth.
async fn list_members(
    State(state): State<AppState>,
    Query(query): Query<MembersQuery>,
) -> ApiResult<Json<MembersResponse>> {
    let limit = query.limit.unwrap_or(20).clamp(1, 100);
    let offset = query.offset.unwrap_or(0).max(0);
    let pattern = query
        .q
        .as_deref()
        .map(str::trim)
        .filter(|q| !q.is_empty())
        .map(|q| format!("%{q}%"));

    let (ids, total): (Vec<Uuid>, i64) = match &pattern {
        Some(pattern) => {
            let ids: Vec<Uuid> = sqlx::query_scalar(
                "SELECT u.id FROM users u
                 LEFT JOIN profiles p ON p.user_id = u.id
                 WHERE u.username ILIKE $1 OR p.display_name ILIKE $1
                 ORDER BY u.created_at DESC LIMIT $2 OFFSET $3",
            )
            .bind(pattern)
            .bind(limit)
            .bind(offset)
            .fetch_all(&state.pool)
            .await?;
            let total: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM users u
                 LEFT JOIN profiles p ON p.user_id = u.id
                 WHERE u.username ILIKE $1 OR p.display_name ILIKE $1",
            )
            .bind(pattern)
            .fetch_one(&state.pool)
            .await?;
            (ids, total)
        }
        None => {
            let ids: Vec<Uuid> = sqlx::query_scalar(
                "SELECT id FROM users ORDER BY created_at DESC LIMIT $1 OFFSET $2",
            )
            .bind(limit)
            .bind(offset)
            .fetch_all(&state.pool)
            .await?;
            let total: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
                .fetch_one(&state.pool)
                .await?;
            (ids, total)
        }
    };

    let mut members = Vec::with_capacity(ids.len());
    for id in ids {
        if let Some(view) = common::fetch_profile_view(&state.pool, id).await? {
            members.push(view);
        }
    }
    Ok(Json(MembersResponse { members, total }))
}
