//! Groups: list / create / view / join / leave / group feed.
//! Contract (frontend builds against this — field names are exact):
//!   GroupView { id, slug, name, description, tag, cover_url, visibility,
//!               owner_id, owner_username, members_count, posts_count,
//!               is_member, created_at }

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
    auth::{AuthUser, OptionalAuthUser},
    error::{ApiError, ApiResult},
    models::ProfileView,
    routes::posts::{FeedResponse, PostQueryRow, POST_SELECT},
    routes::profiles::{fetch_counts, to_profile_view, ProfileQueryRow},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/groups", get(list_groups).post(create_group))
        .route("/groups/{slug}", get(get_group))
        .route(
            "/groups/{slug}/join",
            post(join_group).delete(leave_group),
        )
        .route("/groups/{slug}/members", get(list_group_members))
        .route("/groups/{slug}/feed", get(list_group_feed))
}

#[derive(Debug, Serialize)]
pub(crate) struct GroupView {
    pub(crate) id: Uuid,
    pub(crate) slug: String,
    pub(crate) name: String,
    pub(crate) description: Option<String>,
    pub(crate) tag: Option<String>,
    pub(crate) cover_url: Option<String>,
    pub(crate) visibility: String,
    pub(crate) owner_id: Uuid,
    pub(crate) owner_username: String,
    pub(crate) members_count: i64,
    pub(crate) posts_count: i64,
    pub(crate) is_member: bool,
    pub(crate) created_at: DateTime<Utc>,
}

#[derive(Debug, FromRow)]
pub(crate) struct GroupRow {
    pub(crate) id: Uuid,
    pub(crate) slug: String,
    pub(crate) name: String,
    pub(crate) description: Option<String>,
    pub(crate) tag: Option<String>,
    pub(crate) cover_url: Option<String>,
    pub(crate) visibility: String,
    pub(crate) owner_id: Uuid,
    pub(crate) created_at: DateTime<Utc>,
    pub(crate) owner_username: String,
}

const GROUP_SELECT: &str = "SELECT g.id, g.slug, g.name, g.description, g.tag,
       g.cover_url, g.visibility, g.owner_id, g.created_at,
       u.username AS owner_username
FROM groups g
JOIN users u ON u.id = g.owner_id";

pub(crate) async fn fetch_group_row(
    pool: &sqlx::PgPool,
    slug: &str,
) -> ApiResult<Option<GroupRow>> {
    let row = sqlx::query_as::<_, GroupRow>(&format!("{GROUP_SELECT} WHERE g.slug = $1"))
        .bind(slug)
        .fetch_optional(pool)
        .await?;
    Ok(row)
}

async fn fetch_group_row_by_id(
    pool: &sqlx::PgPool,
    id: Uuid,
) -> ApiResult<Option<GroupRow>> {
    let row = sqlx::query_as::<_, GroupRow>(&format!("{GROUP_SELECT} WHERE g.id = $1"))
        .bind(id)
        .fetch_optional(pool)
        .await?;
    Ok(row)
}

pub(crate) async fn group_to_view(
    pool: &sqlx::PgPool,
    row: GroupRow,
    viewer: Option<Uuid>,
) -> ApiResult<GroupView> {
    let members_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM group_memberships WHERE group_id = $1",
    )
    .bind(row.id)
    .fetch_one(pool)
    .await?;
    let posts_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM posts WHERE group_id = $1 AND deleted_at IS NULL",
    )
    .bind(row.id)
    .fetch_one(pool)
    .await?;
    let is_member = match viewer {
        Some(viewer_id) => {
            sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM group_memberships
                 WHERE group_id = $1 AND user_id = $2)",
            )
            .bind(row.id)
            .bind(viewer_id)
            .fetch_one(pool)
            .await?
        }
        None => false,
    };
    Ok(GroupView {
        id: row.id,
        slug: row.slug,
        name: row.name,
        description: row.description,
        tag: row.tag,
        cover_url: row.cover_url,
        visibility: row.visibility,
        owner_id: row.owner_id,
        owner_username: row.owner_username,
        members_count,
        posts_count,
        is_member,
        created_at: row.created_at,
    })
}

async fn require_group(pool: &sqlx::PgPool, slug: &str) -> ApiResult<GroupRow> {
    fetch_group_row(pool, slug)
        .await?
        .ok_or_else(|| ApiError::NotFound("group not found".to_string()))
}

/// Groups matching an ILIKE pattern on name/tag/description, newest first.
/// Used by /search (capped at 5).
pub(crate) async fn search_group_rows(
    pool: &sqlx::PgPool,
    pattern: &str,
    limit: i64,
) -> ApiResult<Vec<GroupRow>> {
    let rows = sqlx::query_as::<_, GroupRow>(&format!(
        "{GROUP_SELECT}
         WHERE g.name ILIKE $1 OR g.tag ILIKE $1 OR g.description ILIKE $1
         ORDER BY g.created_at DESC LIMIT $2"
    ))
    .bind(pattern)
    .bind(limit)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

fn slugify(name: &str) -> String {
    let mut slug = String::new();
    let mut last_hyphen = true; // trims leading hyphens
    for ch in name.to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            last_hyphen = false;
        } else if !last_hyphen {
            slug.push('-');
            last_hyphen = true;
        }
    }
    while slug.ends_with('-') {
        slug.pop();
    }
    if slug.is_empty() {
        slug.push_str("group");
    }
    slug
}

async fn unique_slug(pool: &sqlx::PgPool, base: &str) -> ApiResult<String> {
    let mut candidate = base.to_string();
    let mut n = 2;
    loop {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM groups WHERE slug = $1)",
        )
        .bind(&candidate)
        .fetch_one(pool)
        .await?;
        if !exists {
            return Ok(candidate);
        }
        candidate = format!("{base}-{n}");
        n += 1;
        if n > 1000 {
            return Err(ApiError::Internal(
                "could not generate a unique group slug".to_string(),
            ));
        }
    }
}

#[derive(Debug, Deserialize)]
struct GroupsQuery {
    q: Option<String>,
    /// new (default) | members | az
    sort: Option<String>,
}

/// GET /groups?q=&sort=new|members|az — q matches name/tag/description.
/// sort=members orders by members_count desc; sort=az by name asc.
async fn list_groups(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Query(query): Query<GroupsQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let pattern = query
        .q
        .as_deref()
        .map(str::trim)
        .filter(|q| !q.is_empty())
        .map(|q| format!("%{q}%"));
    let order = match query.sort.as_deref() {
        Some("members") => {
            "ORDER BY (SELECT COUNT(*) FROM group_memberships gm \
             WHERE gm.group_id = g.id) DESC, g.created_at DESC"
        }
        Some("az") => "ORDER BY LOWER(g.name) ASC, g.created_at DESC",
        _ => "ORDER BY g.created_at DESC",
    };
    let rows = match pattern {
        Some(pattern) => {
            sqlx::query_as::<_, GroupRow>(&format!(
                "{GROUP_SELECT}
                 WHERE g.name ILIKE $1 OR g.tag ILIKE $1 OR g.description ILIKE $1
                 {order}"
            ))
            .bind(pattern)
            .fetch_all(&state.pool)
            .await?
        }
        None => {
            sqlx::query_as::<_, GroupRow>(&format!("{GROUP_SELECT} {order}"))
                .fetch_all(&state.pool)
                .await?
        }
    };
    let mut groups = Vec::with_capacity(rows.len());
    for row in rows {
        groups.push(group_to_view(&state.pool, row, viewer).await?);
    }
    Ok(Json(serde_json::json!({ "groups": groups })))
}

#[derive(Debug, Deserialize)]
struct CreateGroupBody {
    name: String,
    description: Option<String>,
    tag: Option<String>,
    visibility: Option<String>,
}

/// POST /groups — creator becomes owner + admin member. Name 3-80 chars.
async fn create_group(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Json(body): Json<CreateGroupBody>,
) -> ApiResult<(StatusCode, Json<GroupView>)> {
    let name = body.name.trim();
    let name_len = name.chars().count();
    if !(3..=80).contains(&name_len) {
        return Err(ApiError::BadRequest(
            "group name must be 3-80 characters".to_string(),
        ));
    }
    let description = body
        .description
        .as_deref()
        .map(str::trim)
        .filter(|d| !d.is_empty());
    let tag = body
        .tag
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty());
    let visibility = body.visibility.as_deref().unwrap_or("public");
    if visibility != "public" && visibility != "private" {
        return Err(ApiError::BadRequest(
            "visibility must be public or private".to_string(),
        ));
    }

    let slug = unique_slug(&state.pool, &slugify(name)).await?;
    let mut tx = state.pool.begin().await?;
    let group_id: Uuid = sqlx::query_scalar(
        "INSERT INTO groups (slug, name, description, tag, visibility, owner_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(&slug)
    .bind(name)
    .bind(description)
    .bind(tag)
    .bind(visibility)
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query(
        "INSERT INTO group_memberships (group_id, user_id, role)
         VALUES ($1, $2, 'admin')",
    )
    .bind(group_id)
    .bind(user_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    let row = fetch_group_row_by_id(&state.pool, group_id)
        .await?
        .ok_or_else(|| ApiError::Internal("group vanished after insert".to_string()))?;
    let view = group_to_view(&state.pool, row, Some(user_id)).await?;
    Ok((StatusCode::CREATED, Json(view)))
}

/// GET /groups/{slug}
async fn get_group(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Path(slug): Path<String>,
) -> ApiResult<Json<GroupView>> {
    let row = require_group(&state.pool, &slug).await?;
    let view = group_to_view(&state.pool, row, viewer).await?;
    Ok(Json(view))
}

#[derive(Debug, Serialize)]
struct JoinResponse {
    is_member: bool,
    members_count: i64,
}

async fn members_count(pool: &sqlx::PgPool, group_id: Uuid) -> ApiResult<i64> {
    let n: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM group_memberships WHERE group_id = $1",
    )
    .bind(group_id)
    .fetch_one(pool)
    .await?;
    Ok(n)
}

/// POST /groups/{slug}/join — idempotent (ON CONFLICT DO NOTHING).
async fn join_group(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(slug): Path<String>,
) -> ApiResult<Json<JoinResponse>> {
    let row = require_group(&state.pool, &slug).await?;
    sqlx::query(
        "INSERT INTO group_memberships (group_id, user_id, role)
         VALUES ($1, $2, 'member')
         ON CONFLICT (group_id, user_id) DO NOTHING",
    )
    .bind(row.id)
    .bind(user_id)
    .execute(&state.pool)
    .await?;
    Ok(Json(JoinResponse {
        is_member: true,
        members_count: members_count(&state.pool, row.id).await?,
    }))
}

/// DELETE /groups/{slug}/join
async fn leave_group(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Path(slug): Path<String>,
) -> ApiResult<Json<JoinResponse>> {
    let row = require_group(&state.pool, &slug).await?;
    sqlx::query(
        "DELETE FROM group_memberships WHERE group_id = $1 AND user_id = $2",
    )
    .bind(row.id)
    .bind(user_id)
    .execute(&state.pool)
    .await?;
    Ok(Json(JoinResponse {
        is_member: false,
        members_count: members_count(&state.pool, row.id).await?,
    }))
}

#[derive(Debug, Serialize)]
struct GroupMemberView {
    profile: ProfileView,
    role: String,
}

#[derive(Debug, FromRow)]
struct MemberRow {
    #[sqlx(flatten)]
    profile: ProfileQueryRow,
    role: String,
}

/// GET /groups/{slug}/members — member list with roles, oldest first.
async fn list_group_members(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<serde_json::Value>> {
    let row = require_group(&state.pool, &slug).await?;
    let rows = sqlx::query_as::<_, MemberRow>(
        "SELECT u.id, u.username, u.email, u.created_at,
                p.display_name, p.bio, p.avatar_url, p.cover_url, p.location, p.website,
                gm.role
         FROM group_memberships gm
         JOIN users u ON u.id = gm.user_id
         LEFT JOIN profiles p ON p.user_id = u.id
         WHERE gm.group_id = $1
         ORDER BY gm.joined_at ASC",
    )
    .bind(row.id)
    .fetch_all(&state.pool)
    .await?;
    let mut members = Vec::with_capacity(rows.len());
    for r in rows {
        let counts = fetch_counts(&state.pool, r.profile.id).await?;
        members.push(GroupMemberView {
            profile: to_profile_view(r.profile, counts),
            role: r.role,
        });
    }
    Ok(Json(serde_json::json!({ "members": members })))
}

#[derive(Debug, Deserialize)]
struct GroupFeedQuery {
    limit: Option<i64>,
    before: Option<DateTime<Utc>>,
    before_id: Option<Uuid>,
}

/// GET /groups/{slug}/feed?limit=20 — same FeedResponse shape as /feed
/// ({posts, next_before, next_before_id}), newest first (keyset pagination).
async fn list_group_feed(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Path(slug): Path<String>,
    Query(query): Query<GroupFeedQuery>,
) -> ApiResult<Json<FeedResponse>> {
    let row = require_group(&state.pool, &slug).await?;
    // Private groups: only members may read the feed.
    if row.visibility == "private" {
        let allowed = match viewer {
            Some(viewer_id) => {
                sqlx::query_scalar(
                    "SELECT EXISTS(SELECT 1 FROM group_memberships
                     WHERE group_id = $1 AND user_id = $2)",
                )
                .bind(row.id)
                .bind(viewer_id)
                .fetch_one(&state.pool)
                .await?
            }
            None => false,
        };
        if !allowed {
            return Err(ApiError::Forbidden);
        }
    }
    let limit = query.limit.unwrap_or(20).clamp(1, 50);
    // POST_SELECT uses $2 for the viewer (my_reaction), so the binds are:
    // $1 = before, $2 = viewer, $3 = before_id, $4 = group_id, $5 = limit.
    let rows = sqlx::query_as::<_, PostQueryRow>(&format!(
        "{POST_SELECT}
         WHERE p.group_id = $4 AND p.deleted_at IS NULL
           AND ($1::timestamptz IS NULL OR (p.created_at, p.id) < ($1::timestamptz, $3::uuid))
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $5"
    ))
    .bind(query.before)
    .bind(viewer)
    .bind(query.before_id)
    .bind(row.id)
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
    let posts = rows.into_iter().map(crate::routes::posts::row_to_view).collect();
    Ok(Json(FeedResponse {
        posts,
        next_before,
        next_before_id,
    }))
}
