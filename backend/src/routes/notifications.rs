//! Notifications: list / mark one read / mark all read (own only).

use axum::{
    extract::{Path, Query, State},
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
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/notifications", get(list_notifications))
        .route("/notifications/read-all", post(read_all))
        .route("/notifications/{id}/read", post(mark_read))
}

#[derive(Debug, Serialize)]
struct NotificationView {
    id: Uuid,
    kind: String,
    actor_username: Option<String>,
    actor_display_name: Option<String>,
    actor_avatar_url: Option<String>,
    post_id: Option<Uuid>,
    group_slug: Option<String>,
    body: String,
    is_read: bool,
    created_at: DateTime<Utc>,
}

#[derive(Debug, FromRow)]
struct NotificationRow {
    id: Uuid,
    kind: String,
    actor_username: Option<String>,
    actor_display_name: Option<String>,
    actor_avatar_url: Option<String>,
    post_id: Option<Uuid>,
    group_slug: Option<String>,
    body: String,
    is_read: bool,
    created_at: DateTime<Utc>,
}

const NOTIFICATION_SELECT: &str = "SELECT n.id, n.kind, n.post_id, n.body,
       n.is_read, n.created_at,
       u.username AS actor_username,
       pr.display_name AS actor_display_name, pr.avatar_url AS actor_avatar_url,
       g.slug AS group_slug
FROM notifications n
LEFT JOIN users u ON u.id = n.actor_id
LEFT JOIN profiles pr ON pr.user_id = u.id
LEFT JOIN groups g ON g.id = n.group_id";

fn row_to_view(row: NotificationRow) -> NotificationView {
    NotificationView {
        id: row.id,
        kind: row.kind,
        actor_username: row.actor_username,
        actor_display_name: row.actor_display_name,
        actor_avatar_url: row.actor_avatar_url,
        post_id: row.post_id,
        group_slug: row.group_slug,
        body: row.body,
        is_read: row.is_read,
        created_at: row.created_at,
    }
}

#[derive(Debug, Deserialize)]
struct NotificationsQuery {
    limit: Option<i64>,
}

#[derive(Debug, Serialize)]
struct ListResponse {
    notifications: Vec<NotificationView>,
    unread_count: i64,
}

#[derive(Debug, Serialize)]
struct OkResponse {
    ok: bool,
}

/// GET /notifications?limit=20 — newest first, plus unread_count.
async fn list_notifications(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Query(query): Query<NotificationsQuery>,
) -> ApiResult<Json<ListResponse>> {
    let limit = query.limit.unwrap_or(20).clamp(1, 100);
    let rows = sqlx::query_as::<_, NotificationRow>(&format!(
        "{NOTIFICATION_SELECT}
         WHERE n.user_id = $1
         ORDER BY n.created_at DESC LIMIT $2"
    ))
    .bind(user_id)
    .bind(limit)
    .fetch_all(&state.pool)
    .await?;
    let unread_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND is_read = FALSE",
    )
    .bind(user_id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(ListResponse {
        notifications: rows.into_iter().map(row_to_view).collect(),
        unread_count,
    }))
}

/// POST /notifications/{id}/read — own notifications only (others 404).
async fn mark_read(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<OkResponse>> {
    let exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM notifications WHERE id = $1 AND user_id = $2)",
    )
    .bind(id)
    .bind(user_id)
    .fetch_one(&state.pool)
    .await?;
    if !exists {
        return Err(ApiError::NotFound("notification not found".to_string()));
    }
    sqlx::query("UPDATE notifications SET is_read = TRUE WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await?;
    Ok(Json(OkResponse { ok: true }))
}

/// POST /notifications/read-all
async fn read_all(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
) -> ApiResult<Json<OkResponse>> {
    sqlx::query(
        "UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE",
    )
    .bind(user_id)
    .execute(&state.pool)
    .await?;
    Ok(Json(OkResponse { ok: true }))
}
