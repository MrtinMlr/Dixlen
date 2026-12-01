//! Global search: users + groups + public posts, each capped at 5.
//! Empty / missing q returns empty arrays (not an error).

use axum::{
    extract::{Query, State},
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    auth::OptionalAuthUser,
    error::ApiResult,
    models::{PostView, ProfileView},
    routes::{
        common,
        groups::{group_to_view, search_group_rows, GroupView},
        posts::fetch_post_view,
    },
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new().route("/search", get(search))
}

#[derive(Debug, Deserialize)]
struct SearchQuery {
    q: Option<String>,
}

/// GET /search?q= — { users: ProfileView[<=5], groups: GroupView[<=5],
/// posts: PostView[<=5] }. Only public posts are searchable.
async fn search(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Query(query): Query<SearchQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let q = query.q.as_deref().map(str::trim).unwrap_or("");
    let mut users: Vec<ProfileView> = Vec::new();
    let mut groups: Vec<GroupView> = Vec::new();
    let mut posts: Vec<PostView> = Vec::new();

    if !q.is_empty() {
        let pattern = format!("%{q}%");

        let ids: Vec<Uuid> = sqlx::query_scalar(
            "SELECT u.id FROM users u
             LEFT JOIN profiles p ON p.user_id = u.id
             WHERE u.username ILIKE $1 OR p.display_name ILIKE $1
             ORDER BY u.created_at DESC LIMIT 5",
        )
        .bind(&pattern)
        .fetch_all(&state.pool)
        .await?;
        for id in ids {
            if let Some(view) = common::fetch_profile_view(&state.pool, id).await? {
                users.push(view);
            }
        }

        for row in search_group_rows(&state.pool, &pattern, 5).await? {
            groups.push(group_to_view(&state.pool, row, viewer).await?);
        }

        let post_ids: Vec<Uuid> = sqlx::query_scalar(
            "SELECT id FROM posts
             WHERE visibility = 'public' AND deleted_at IS NULL
               AND body ILIKE $1
             ORDER BY created_at DESC LIMIT 5",
        )
        .bind(&pattern)
        .fetch_all(&state.pool)
        .await?;
        for id in post_ids {
            if let Some(view) = fetch_post_view(&state.pool, id, viewer).await? {
                posts.push(view);
            }
        }
    }

    Ok(Json(serde_json::json!({ "users": users, "groups": groups, "posts": posts })))
}
