//! Direct messages: 1:1 conversations + messages.
//! Contract (frontend builds against this — field names are exact):
//!   ConversationView { id, other_user: {id, username, display_name,
//!     avatar_url}, last_body, last_at, unread_count, created_at }
//!   MessageView { id, conversation_id, author: {id, username,
//!     display_name, avatar_url}, body, created_at }
//! Non-participants get 403. Self-conversation is 400.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    routing::get,
    Json, Router,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

use crate::{
    auth::AuthUser,
    error::{ApiError, ApiResult},
    models::AuthorView,
    routes::common,
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/conversations", get(list_conversations).post(create_conversation))
        .route(
            "/conversations/{id}/messages",
            get(list_messages).post(send_message),
        )
}

#[derive(Debug, Serialize)]
struct ConversationView {
    id: Uuid,
    other_user: AuthorView,
    last_body: Option<String>,
    last_at: Option<DateTime<Utc>>,
    unread_count: i64,
    created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
struct MessageView {
    id: Uuid,
    conversation_id: Uuid,
    author: AuthorView,
    body: String,
    created_at: DateTime<Utc>,
}

#[derive(Debug, FromRow)]
struct ConversationRow {
    id: Uuid,
    created_at: DateTime<Utc>,
    other_id: Option<Uuid>,
    last_body: Option<String>,
    last_at: Option<DateTime<Utc>>,
    unread_count: i64,
}

#[derive(Debug, FromRow)]
struct MessageRow {
    id: Uuid,
    conversation_id: Uuid,
    author_id: Uuid,
    body: String,
    created_at: DateTime<Utc>,
    author_username: String,
    author_display_name: Option<String>,
    author_avatar_url: Option<String>,
}

const MESSAGE_SELECT: &str = "SELECT m.id, m.conversation_id, m.author_id, m.body,
       m.created_at,
       u.username AS author_username, pr.display_name AS author_display_name,
       pr.avatar_url AS author_avatar_url
FROM messages m
JOIN users u ON u.id = m.author_id
LEFT JOIN profiles pr ON pr.user_id = u.id";

fn message_to_view(row: MessageRow) -> MessageView {
    MessageView {
        id: row.id,
        conversation_id: row.conversation_id,
        author: AuthorView {
            id: row.author_id,
            username: row.author_username,
            display_name: row.author_display_name,
            avatar_url: row.author_avatar_url,
        },
        body: row.body,
        created_at: row.created_at,
    }
}

async fn conversation_to_view(
    pool: &sqlx::PgPool,
    row: ConversationRow,
) -> ApiResult<ConversationView> {
    let other_id = row.other_id.ok_or_else(|| {
        ApiError::Internal("conversation has no other participant".to_string())
    })?;
    let other_user = common::fetch_author(pool, other_id).await?;
    Ok(ConversationView {
        id: row.id,
        other_user,
        last_body: row.last_body,
        last_at: row.last_at,
        unread_count: row.unread_count,
        created_at: row.created_at,
    })
}

/// 403 unless the user participates in the conversation.
async fn require_participant(
    pool: &sqlx::PgPool,
    conversation_id: Uuid,
    user_id: Uuid,
) -> ApiResult<()> {
    let exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM conversation_participants
         WHERE conversation_id = $1 AND user_id = $2)",
    )
    .bind(conversation_id)
    .bind(user_id)
    .fetch_one(pool)
    .await?;
    if !exists {
        return Err(ApiError::Forbidden);
    }
    Ok(())
}

/// GET /conversations — mine, ordered by last message desc (nulls last),
/// then created_at desc.
async fn list_conversations(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    let rows = sqlx::query_as::<_, ConversationRow>(
        "SELECT c.id, c.created_at,
           (SELECT user_id FROM conversation_participants cp
            WHERE cp.conversation_id = c.id AND cp.user_id <> $1 LIMIT 1) AS other_id,
           (SELECT m.body FROM messages m
            WHERE m.conversation_id = c.id
            ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_body,
           (SELECT m.created_at FROM messages m
            WHERE m.conversation_id = c.id
            ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_at,
           (SELECT COUNT(*) FROM messages m
            WHERE m.conversation_id = c.id AND m.author_id <> $1
              AND m.read_at IS NULL) AS unread_count
         FROM conversations c
         JOIN conversation_participants cp
           ON cp.conversation_id = c.id AND cp.user_id = $1
         ORDER BY last_at DESC NULLS LAST, c.created_at DESC",
    )
    .bind(user_id)
    .fetch_all(&state.pool)
    .await?;
    let mut conversations = Vec::with_capacity(rows.len());
    for row in rows {
        conversations.push(
            conversation_to_view(&state.pool, row).await?,
        );
    }
    Ok(Json(serde_json::json!({ "conversations": conversations })))
}

#[derive(Debug, Deserialize)]
struct CreateConversationBody {
    username: String,
}

/// POST /conversations — returns the existing 2-party thread when one
/// exists (200), otherwise creates one in a single tx (201).
/// Self 400, unknown user 404.
async fn create_conversation(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Json(body): Json<CreateConversationBody>,
) -> ApiResult<(StatusCode, Json<ConversationView>)> {
    let username = body.username.trim();
    let (target_id, _) = common::user_id_by_username(&state.pool, username)
        .await?
        .ok_or_else(|| ApiError::NotFound("user not found".to_string()))?;
    if target_id == user_id {
        return Err(ApiError::BadRequest(
            "you cannot start a conversation with yourself".to_string(),
        ));
    }

    let existing: Option<Uuid> = sqlx::query_scalar(
        "SELECT c.id FROM conversations c
         JOIN conversation_participants a
           ON a.conversation_id = c.id AND a.user_id = $1
         JOIN conversation_participants b
           ON b.conversation_id = c.id AND b.user_id = $2
         WHERE (SELECT COUNT(*) FROM conversation_participants
                WHERE conversation_id = c.id) = 2",
    )
    .bind(user_id)
    .bind(target_id)
    .fetch_optional(&state.pool)
    .await?;
    if let Some(id) = existing {
        let row = fetch_conversation_row(&state.pool, id, user_id).await?;
        let view = conversation_to_view(&state.pool, row).await?;
        return Ok((StatusCode::OK, Json(view)));
    }

    let mut tx = state.pool.begin().await?;
    let conversation_id: Uuid = sqlx::query_scalar(
        "INSERT INTO conversations DEFAULT VALUES RETURNING id",
    )
    .fetch_one(&mut *tx)
    .await?;
    for participant in [user_id, target_id] {
        sqlx::query(
            "INSERT INTO conversation_participants (conversation_id, user_id)
             VALUES ($1, $2)",
        )
        .bind(conversation_id)
        .bind(participant)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;

    let row = fetch_conversation_row(&state.pool, conversation_id, user_id).await?;
    let view = conversation_to_view(&state.pool, row).await?;
    Ok((StatusCode::CREATED, Json(view)))
}

async fn fetch_conversation_row(
    pool: &sqlx::PgPool,
    conversation_id: Uuid,
    me: Uuid,
) -> ApiResult<ConversationRow> {
    sqlx::query_as::<_, ConversationRow>(
        "SELECT c.id, c.created_at,
           (SELECT user_id FROM conversation_participants cp
            WHERE cp.conversation_id = c.id AND cp.user_id <> $1 LIMIT 1) AS other_id,
           (SELECT m.body FROM messages m
            WHERE m.conversation_id = c.id
            ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_body,
           (SELECT m.created_at FROM messages m
            WHERE m.conversation_id = c.id
            ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_at,
           (SELECT COUNT(*) FROM messages m
            WHERE m.conversation_id = c.id AND m.author_id <> $1
              AND m.read_at IS NULL) AS unread_count
         FROM conversations c WHERE c.id = $2",
    )
    .bind(me)
    .bind(conversation_id)
    .fetch_one(pool)
    .await
    .map_err(ApiError::from)
}

#[derive(Debug, Deserialize)]
struct MessagesQuery {
    limit: Option<i64>,
}

/// GET /conversations/{id}/messages?limit=50 — oldest first.
/// Reading marks the other side's unread messages read.
async fn list_messages(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(conversation_id): Path<Uuid>,
    Query(query): Query<MessagesQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    require_participant(&state.pool, conversation_id, user_id).await?;
    let limit = query.limit.unwrap_or(50).clamp(1, 100);
    let rows = sqlx::query_as::<_, MessageRow>(&format!(
        "{MESSAGE_SELECT}
         WHERE m.conversation_id = $1
         ORDER BY m.created_at ASC, m.id ASC LIMIT $2"
    ))
    .bind(conversation_id)
    .bind(limit)
    .fetch_all(&state.pool)
    .await?;

    sqlx::query(
        "UPDATE messages SET read_at = now()
         WHERE conversation_id = $1 AND author_id <> $2 AND read_at IS NULL",
    )
    .bind(conversation_id)
    .bind(user_id)
    .execute(&state.pool)
    .await?;

    let messages: Vec<MessageView> = rows.into_iter().map(message_to_view).collect();
    Ok(Json(serde_json::json!({ "messages": messages })))
}

#[derive(Debug, Deserialize)]
struct SendMessageBody {
    body: String,
}

/// POST /conversations/{id}/messages — body 1-2000 chars.
/// Notifies the other participant (kind=message, best-effort).
async fn send_message(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(conversation_id): Path<Uuid>,
    Json(body): Json<SendMessageBody>,
) -> ApiResult<(StatusCode, Json<MessageView>)> {
    require_participant(&state.pool, conversation_id, user_id).await?;
    let text = body.body.trim();
    if text.is_empty() {
        return Err(ApiError::BadRequest("message body is required".to_string()));
    }
    if text.chars().count() > 2000 {
        return Err(ApiError::BadRequest(
            "message body must be at most 2000 characters".to_string(),
        ));
    }

    let mut tx = state.pool.begin().await?;
    let message_id: Uuid = sqlx::query_scalar(
        "INSERT INTO messages (conversation_id, author_id, body)
         VALUES ($1, $2, $3) RETURNING id",
    )
    .bind(conversation_id)
    .bind(user_id)
    .bind(text)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("UPDATE conversations SET updated_at = now() WHERE id = $1")
        .bind(conversation_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    let row = sqlx::query_as::<_, MessageRow>(&format!(
        "{MESSAGE_SELECT} WHERE m.id = $1"
    ))
    .bind(message_id)
    .fetch_one(&state.pool)
    .await?;
    let view = message_to_view(row);

    // Notify the other participant (never the sender).
    let other_id: Option<Uuid> = sqlx::query_scalar(
        "SELECT user_id FROM conversation_participants
         WHERE conversation_id = $1 AND user_id <> $2 LIMIT 1",
    )
    .bind(conversation_id)
    .bind(user_id)
    .fetch_optional(&state.pool)
    .await?;
    if let Some(other_id) = other_id {
        if let Some(me) = common::username_of(&state.pool, user_id)
            .await
            .ok()
            .flatten()
        {
            common::notify_best_effort(
                &state.pool,
                other_id,
                "message",
                Some(user_id),
                None,
                None,
                &format!("{me} sent you a message"),
                false,
            )
            .await;
        }
    }

    Ok((StatusCode::CREATED, Json(view)))
}
