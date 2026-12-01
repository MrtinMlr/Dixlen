use std::collections::BTreeMap;

use axum::{
    extract::{Path, Query, State},
    routing::{get, post},
    Json, Router,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::{
    auth::{AuthUser, OptionalAuthUser},
    error::{ApiError, ApiResult},
    models::{
        AuthorView, CommentRow, CommentView, CreateCommentBody, CreatePostBody,
        PostView, ReactionBody,
    },
    routes::common,
    state::AppState,
    validation::validate_reaction,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/posts", post(create_post))
        .route("/feed", get(list_feed))
        .route("/posts/{id}", get(get_post))
        .route("/posts/{id}/reactions", post(set_reaction))
        .route("/posts/{id}/comments", post(create_comment))
}

pub(crate) const POST_POINTS: i32 = 10;
#[allow(dead_code)]
pub(crate) const COMMENT_POINTS: i32 = 2;

pub(crate) async fn award_points(
    tx: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    delta: i32,
    reason: &str,
    ref_type: &str,
    ref_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO points_ledger (user_id, delta, reason, ref_type, ref_id)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(user_id)
    .bind(delta)
    .bind(reason)
    .bind(ref_type)
    .bind(ref_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

fn counts_from_json(value: serde_json::Value) -> BTreeMap<String, i64> {
    value
        .as_object()
        .map(|obj| {
            obj.iter()
                .filter_map(|(k, v)| v.as_i64().map(|n| (k.clone(), n)))
                .collect()
        })
        .unwrap_or_default()
}

fn image_url_from_media(media: &serde_json::Value) -> Option<String> {
    media.as_array().and_then(|arr| {
        arr.iter().find_map(|item| {
            if item.get("kind").and_then(|k| k.as_str()) == Some("image") {
                item.get("url").and_then(|u| u.as_str()).map(str::to_string)
            } else {
                None
            }
        })
    })
}

#[derive(Debug, FromRow)]
pub(crate) struct PostQueryRow {
    pub(crate) id: Uuid,
    pub(crate) author_id: Uuid,
    pub(crate) group_id: Option<Uuid>,
    pub(crate) body: String,
    pub(crate) media_urls: serde_json::Value,
    pub(crate) visibility: String,
    pub(crate) created_at: DateTime<Utc>,
    pub(crate) username: String,
    pub(crate) display_name: Option<String>,
    pub(crate) avatar_url: Option<String>,
    pub(crate) reaction_counts: serde_json::Value,
    pub(crate) comments_count: i64,
    pub(crate) my_reaction: Option<String>,
}

pub(crate) const POST_SELECT: &str = "SELECT p.id, p.author_id, p.group_id, p.body, p.media_urls,
       p.visibility, p.created_at,
       u.username, pr.display_name, pr.avatar_url,
       COALESCE(
         (SELECT jsonb_object_agg(reaction, cnt)
          FROM (SELECT reaction, COUNT(*)::bigint AS cnt
                FROM post_reactions WHERE post_id = p.id GROUP BY reaction) r),
         '{}'::jsonb) AS reaction_counts,
       (SELECT COUNT(*) FROM comments c
        WHERE c.post_id = p.id AND c.deleted_at IS NULL) AS comments_count,
       (SELECT reaction FROM post_reactions
        WHERE post_id = p.id AND user_id = $2) AS my_reaction
FROM posts p
JOIN users u ON u.id = p.author_id
LEFT JOIN profiles pr ON pr.user_id = u.id";

pub(crate) fn row_to_view(row: PostQueryRow) -> PostView {
    let image_url = image_url_from_media(&row.media_urls);
    PostView {
        id: row.id,
        author: AuthorView {
            id: row.author_id,
            username: row.username,
            display_name: row.display_name,
            avatar_url: row.avatar_url,
        },
        group_id: row.group_id,
        body: row.body,
        image_url,
        visibility: row.visibility,
        reaction_counts: counts_from_json(row.reaction_counts),
        my_reaction: row.my_reaction,
        comments_count: row.comments_count,
        created_at: row.created_at,
    }
}

pub(crate) async fn fetch_post_view(
    pool: &PgPool,
    post_id: Uuid,
    viewer: Option<Uuid>,
) -> ApiResult<Option<PostView>> {
    let row = sqlx::query_as::<_, PostQueryRow>(&format!(
        "{POST_SELECT} WHERE p.id = $1 AND p.deleted_at IS NULL"
    ))
    .bind(post_id)
    .bind(viewer)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(row_to_view))
}

async fn fetch_reaction_counts(pool: &PgPool, post_id: Uuid) -> ApiResult<BTreeMap<String, i64>> {
    let value: Option<serde_json::Value> = sqlx::query_scalar(
        "SELECT COALESCE(
           jsonb_object_agg(reaction, cnt),
           '{}'::jsonb)
         FROM (SELECT reaction, COUNT(*)::bigint AS cnt
               FROM post_reactions WHERE post_id = $1 GROUP BY reaction) r",
    )
    .bind(post_id)
    .fetch_one(pool)
    .await?;
    Ok(value.map(counts_from_json).unwrap_or_default())
}

/// POST /posts — create a post. Awards 10 points. Body 1-5000 chars.
async fn create_post(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Json(body): Json<CreatePostBody>,
) -> ApiResult<(axum::http::StatusCode, Json<PostView>)> {
    let text = body.body.trim();
    if text.is_empty() {
        return Err(ApiError::BadRequest("post body is required".to_string()));
    }
    if text.chars().count() > 5000 {
        return Err(ApiError::BadRequest(
            "post body must be at most 5000 characters".to_string(),
        ));
    }

    let media_urls = match &body.image_url {
        Some(url) if !url.trim().is_empty() => {
            serde_json::json!([{ "url": url.trim(), "kind": "image" }])
        }
        _ => serde_json::json!([]),
    };

    // Posting into a group: the group must exist; visibility becomes 'group'.
    let (group_id, visibility) = match body.group_id {
        Some(gid) => {
            let exists: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM groups WHERE id = $1)",
            )
            .bind(gid)
            .fetch_one(&state.pool)
            .await?;
            if !exists {
                return Err(ApiError::NotFound("group not found".to_string()));
            }
            (Some(gid), "group")
        }
        None => (None, "public"),
    };

    let mut tx = state.pool.begin().await?;
    let post_id: Uuid = sqlx::query_scalar(
        "INSERT INTO posts (author_id, group_id, body, media_urls, visibility)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id",
    )
    .bind(user_id)
    .bind(group_id)
    .bind(text)
    .bind(&media_urls)
    .bind(visibility)
    .fetch_one(&mut *tx)
    .await?;
    award_points(
        &mut tx,
        user_id,
        POST_POINTS,
        "post_created",
        "post",
        post_id,
    )
    .await?;
    tx.commit().await?;

    let view = fetch_post_view(&state.pool, post_id, Some(user_id))
        .await?
        .ok_or_else(|| ApiError::Internal("post vanished after insert".to_string()))?;
    Ok((axum::http::StatusCode::CREATED, Json(view)))
}

#[derive(Debug, Deserialize)]
struct FeedQuery {
    /// Page size, default 20, max 50.
    limit: Option<i64>,
    /// Keyset cursor: return posts older than this timestamp (RFC 3339).
    before: Option<DateTime<Utc>>,
    /// Tie-breaker for the cursor: id of the last post seen.
    before_id: Option<Uuid>,
}

#[derive(Debug, Serialize)]
pub(crate) struct FeedResponse {
    pub(crate) posts: Vec<PostView>,
    pub(crate) next_before: Option<DateTime<Utc>>,
    pub(crate) next_before_id: Option<Uuid>,
}

/// GET /feed — latest public posts, newest first (keyset pagination).
/// `?limit=20&before=<rfc3339>&before_id=<uuid>`
async fn list_feed(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Query(query): Query<FeedQuery>,
) -> ApiResult<Json<FeedResponse>> {
    let limit = query.limit.unwrap_or(20).clamp(1, 50);
    // NOTE: POST_SELECT uses $2 for the viewer (my_reaction), so the
    // feed binds are: $1 = before, $2 = viewer, $3 = before_id, $4 = limit.
    let rows = sqlx::query_as::<_, PostQueryRow>(&format!(
        "{POST_SELECT}
         WHERE p.visibility = 'public' AND p.deleted_at IS NULL
           AND ($1::timestamptz IS NULL OR (p.created_at, p.id) < ($1::timestamptz, $3::uuid))
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $4"
    ))
    .bind(query.before)
    .bind(viewer)
    .bind(query.before_id)
    .bind(limit + 1) // fetch one extra to know if there is a next page
    .fetch_all(&state.pool)
    .await?;

    let has_next = rows.len() as i64 > limit;
    let rows: Vec<PostQueryRow> = rows.into_iter().take(limit as usize).collect();
    let (next_before, next_before_id) = if has_next {
        rows.last()
            .map(|r| (Some(r.created_at), Some(r.id)))
            .unwrap_or((None, None))
    } else {
        (None, None)
    };
    let posts = rows.into_iter().map(row_to_view).collect();
    Ok(Json(FeedResponse {
        posts,
        next_before,
        next_before_id,
    }))
}

#[derive(Debug, Serialize)]
struct PostDetailResponse {
    post: PostView,
    comments: Vec<CommentView>,
}

/// GET /posts/{id} — a post with its comments (flat, oldest first).
async fn get_post(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Path(post_id): Path<Uuid>,
) -> ApiResult<Json<PostDetailResponse>> {
    let post = fetch_post_view(&state.pool, post_id, viewer)
        .await?
        .ok_or_else(|| ApiError::NotFound("post not found".to_string()))?;

    let comment_rows = sqlx::query_as::<_, CommentRow>(
        "SELECT id, post_id, author_id, parent_id, body, created_at
         FROM comments
         WHERE post_id = $1 AND deleted_at IS NULL
         ORDER BY created_at ASC
         LIMIT 100",
    )
    .bind(post_id)
    .fetch_all(&state.pool)
    .await?;

    let mut comments = Vec::with_capacity(comment_rows.len());
    for row in comment_rows {
        let author = sqlx::query_as::<_, AuthorRow>(
            "SELECT u.id, u.username, pr.display_name, pr.avatar_url
             FROM users u LEFT JOIN profiles pr ON pr.user_id = u.id
             WHERE u.id = $1",
        )
        .bind(row.author_id)
        .fetch_one(&state.pool)
        .await?;
        comments.push(CommentView {
            id: row.id,
            post_id: row.post_id,
            parent_id: row.parent_id,
            author: AuthorView {
                id: author.id,
                username: author.username,
                display_name: author.display_name,
                avatar_url: author.avatar_url,
            },
            body: row.body,
            created_at: row.created_at,
        });
    }

    Ok(Json(PostDetailResponse { post, comments }))
}

#[derive(Debug, FromRow)]
struct AuthorRow {
    id: Uuid,
    username: String,
    display_name: Option<String>,
    avatar_url: Option<String>,
}

#[derive(Debug, Serialize)]
struct ReactionResponse {
    post_id: Uuid,
    my_reaction: String,
    reaction_counts: BTreeMap<String, i64>,
}

/// POST /posts/{id}/reactions — set (or change) my reaction on a post.
/// One reaction per user per post; sending a new one replaces the old.
async fn set_reaction(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(post_id): Path<Uuid>,
    Json(body): Json<ReactionBody>,
) -> ApiResult<Json<ReactionResponse>> {
    validate_reaction(&body.reaction)?;

    let exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM posts WHERE id = $1 AND deleted_at IS NULL)",
    )
    .bind(post_id)
    .fetch_one(&state.pool)
    .await?;
    if !exists {
        return Err(ApiError::NotFound("post not found".to_string()));
    }

    sqlx::query(
        "INSERT INTO post_reactions (post_id, user_id, reaction)
         VALUES ($1, $2, $3)
         ON CONFLICT (post_id, user_id)
         DO UPDATE SET reaction = EXCLUDED.reaction",
    )
    .bind(post_id)
    .bind(user_id)
    .bind(&body.reaction)
    .execute(&state.pool)
    .await?;

    // Notify the post author (never the reactor themselves).
    let author_id: Option<Uuid> =
        sqlx::query_scalar("SELECT author_id FROM posts WHERE id = $1")
            .bind(post_id)
            .fetch_optional(&state.pool)
            .await?;
    if let Some(author_id) = author_id {
        if let Ok(me) = common::fetch_author(&state.pool, user_id).await {
            common::notify_best_effort(
                &state.pool,
                author_id,
                "reaction",
                Some(user_id),
                Some(post_id),
                None,
                &format!("{} reacted to your post", me.username),
                true,
            )
            .await;
        }
    }

    let counts = fetch_reaction_counts(&state.pool, post_id).await?;
    Ok(Json(ReactionResponse {
        post_id,
        my_reaction: body.reaction,
        reaction_counts: counts,
    }))
}

/// POST /posts/{id}/comments — comment on a post (or reply, one level).
/// Awards 2 points.
async fn create_comment(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(post_id): Path<Uuid>,
    Json(body): Json<CreateCommentBody>,
) -> ApiResult<(axum::http::StatusCode, Json<CommentView>)> {
    let text = body.body.trim();
    if text.is_empty() {
        return Err(ApiError::BadRequest("comment body is required".to_string()));
    }
    if text.chars().count() > 2000 {
        return Err(ApiError::BadRequest(
            "comment body must be at most 2000 characters".to_string(),
        ));
    }

    let post_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM posts WHERE id = $1 AND deleted_at IS NULL)",
    )
    .bind(post_id)
    .fetch_one(&state.pool)
    .await?;
    if !post_exists {
        return Err(ApiError::NotFound("post not found".to_string()));
    }
    let post_author_id: Option<Uuid> =
        sqlx::query_scalar("SELECT author_id FROM posts WHERE id = $1")
            .bind(post_id)
            .fetch_optional(&state.pool)
            .await?;

    // Replies are one level only: a parent must exist, belong to this post,
    // and itself be a top-level comment.
    if let Some(parent_id) = body.parent_id {
        let parent_ok: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM comments
             WHERE id = $1 AND post_id = $2 AND parent_id IS NULL
               AND deleted_at IS NULL)",
        )
        .bind(parent_id)
        .bind(post_id)
        .fetch_one(&state.pool)
        .await?;
        if !parent_ok {
            return Err(ApiError::BadRequest(
                "parent comment not found or not a top-level comment".to_string(),
            ));
        }
    }

    let mut tx = state.pool.begin().await?;
    let comment = sqlx::query_as::<_, CommentRow>(
        "INSERT INTO comments (post_id, author_id, parent_id, body)
         VALUES ($1, $2, $3, $4)
         RETURNING id, post_id, author_id, parent_id, body, created_at",
    )
    .bind(post_id)
    .bind(user_id)
    .bind(body.parent_id)
    .bind(text)
    .fetch_one(&mut *tx)
    .await?;
    award_points(
        &mut tx,
        user_id,
        COMMENT_POINTS,
        "comment_created",
        "comment",
        comment.id,
    )
    .await?;
    tx.commit().await?;

    let author = sqlx::query_as::<_, AuthorRow>(
        "SELECT u.id, u.username, pr.display_name, pr.avatar_url
         FROM users u LEFT JOIN profiles pr ON pr.user_id = u.id
         WHERE u.id = $1",
    )
    .bind(user_id)
    .fetch_one(&state.pool)
    .await?;

    // Notify the post author (never the commenter themselves).
    if let Some(post_author_id) = post_author_id {
        common::notify_best_effort(
            &state.pool,
            post_author_id,
            "comment",
            Some(user_id),
            Some(post_id),
            None,
            &format!("{} commented on your post", author.username),
            true,
        )
        .await;
    }

    Ok((
        axum::http::StatusCode::CREATED,
        Json(CommentView {
            id: comment.id,
            post_id: comment.post_id,
            parent_id: comment.parent_id,
            author: AuthorView {
                id: author.id,
                username: author.username,
                display_name: author.display_name,
                avatar_url: author.avatar_url,
            },
            body: comment.body,
            created_at: comment.created_at,
        }),
    ))
}
