//! Shared helpers for the social routes: profile/author views and
//! notification inserts. Kept in one place so groups/members/follows/DMs/search
//! all build the same shapes as profiles.rs / posts.rs.

use chrono::{DateTime, Utc};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::{
    error::ApiResult,
    models::{AuthorView, ProfileView},
};

#[derive(Debug, FromRow)]
pub struct ProfileQueryRow {
    pub id: Uuid,
    pub username: String,
    #[allow(dead_code)] // selected for parity with profiles.rs; not rendered
    pub email: String,
    pub created_at: DateTime<Utc>,
    pub display_name: Option<String>,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub cover_url: Option<String>,
    pub location: Option<String>,
    pub website: Option<String>,
}

#[derive(Debug, FromRow)]
pub struct CountsRow {
    pub points: i64,
    pub followers_count: i64,
    pub following_count: i64,
    pub posts_count: i64,
}

pub async fn fetch_counts(pool: &PgPool, user_id: Uuid) -> ApiResult<CountsRow> {
    let counts = sqlx::query_as::<_, CountsRow>(
        "SELECT
           (SELECT COALESCE(SUM(delta), 0) FROM points_ledger WHERE user_id = $1) AS points,
           (SELECT COUNT(*) FROM follows WHERE followee_id = $1) AS followers_count,
           (SELECT COUNT(*) FROM follows WHERE follower_id = $1) AS following_count,
           (SELECT COUNT(*) FROM posts WHERE author_id = $1 AND deleted_at IS NULL) AS posts_count",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;
    Ok(counts)
}

pub fn to_profile_view(row: ProfileQueryRow, counts: CountsRow) -> ProfileView {
    ProfileView {
        id: row.id,
        username: row.username,
        display_name: row.display_name,
        bio: row.bio,
        avatar_url: row.avatar_url,
        cover_url: row.cover_url,
        location: row.location,
        website: row.website,
        points: counts.points,
        followers_count: counts.followers_count,
        following_count: counts.following_count,
        posts_count: counts.posts_count,
        created_at: row.created_at,
    }
}

const PROFILE_SELECT: &str = "SELECT u.id, u.username, u.email, u.created_at,
       p.display_name, p.bio, p.avatar_url, p.cover_url, p.location, p.website
FROM users u
LEFT JOIN profiles p ON p.user_id = u.id";

/// Full ProfileView for a user id, or None when the user does not exist.
pub async fn fetch_profile_view(
    pool: &PgPool,
    user_id: Uuid,
) -> ApiResult<Option<ProfileView>> {
    let row = sqlx::query_as::<_, ProfileQueryRow>(&format!(
        "{PROFILE_SELECT} WHERE u.id = $1"
    ))
    .bind(user_id)
    .fetch_optional(pool)
    .await?;
    match row {
        Some(row) => {
            let counts = fetch_counts(pool, user_id).await?;
            Ok(Some(to_profile_view(row, counts)))
        }
        None => Ok(None),
    }
}

#[derive(Debug, FromRow)]
struct AuthorRow {
    id: Uuid,
    username: String,
    display_name: Option<String>,
    avatar_url: Option<String>,
}

/// AuthorView for a user id. Errors when the user does not exist.
pub async fn fetch_author(pool: &PgPool, user_id: Uuid) -> ApiResult<AuthorView> {
    let row = sqlx::query_as::<_, AuthorRow>(
        "SELECT u.id, u.username, pr.display_name, pr.avatar_url
         FROM users u LEFT JOIN profiles pr ON pr.user_id = u.id
         WHERE u.id = $1",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;
    Ok(AuthorView {
        id: row.id,
        username: row.username,
        display_name: row.display_name,
        avatar_url: row.avatar_url,
    })
}

/// Look up a user id (and canonical username) by username.
/// `username` matches case-insensitively (users.username is CITEXT).
pub async fn user_id_by_username(
    pool: &PgPool,
    username: &str,
) -> ApiResult<Option<(Uuid, String)>> {
    let row: Option<(Uuid, String)> = sqlx::query_as(
        "SELECT id, username FROM users WHERE username = $1",
    )
    .bind(username)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

/// Insert a notification. Silently skips when the recipient IS the actor —
/// a user is never notified about their own action.
/// When `dedupe` is true, skips when an unread notification with the same
/// user/kind/actor/post already exists (reaction/comment spam guard).
#[allow(clippy::too_many_arguments)]
pub async fn insert_notification(
    pool: &PgPool,
    user_id: Uuid,
    kind: &str,
    actor_id: Option<Uuid>,
    post_id: Option<Uuid>,
    group_id: Option<Uuid>,
    body: &str,
    dedupe: bool,
) -> ApiResult<()> {
    if actor_id == Some(user_id) {
        return Ok(());
    }
    if dedupe {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM notifications
             WHERE user_id = $1 AND kind = $2
               AND actor_id IS NOT DISTINCT FROM $3
               AND post_id IS NOT DISTINCT FROM $4
               AND is_read = FALSE)",
        )
        .bind(user_id)
        .bind(kind)
        .bind(actor_id)
        .bind(post_id)
        .fetch_one(pool)
        .await?;
        if exists {
            return Ok(());
        }
    }
    sqlx::query(
        "INSERT INTO notifications (user_id, kind, actor_id, post_id, group_id, body)
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(user_id)
    .bind(kind)
    .bind(actor_id)
    .bind(post_id)
    .bind(group_id)
    .bind(body)
    .execute(pool)
    .await?;
    Ok(())
}

/// Best-effort notification insert: never fails the caller's request.
/// Logs the error and moves on.
#[allow(clippy::too_many_arguments)]
pub async fn notify_best_effort(
    pool: &PgPool,
    user_id: Uuid,
    kind: &str,
    actor_id: Option<Uuid>,
    post_id: Option<Uuid>,
    group_id: Option<Uuid>,
    body: &str,
    dedupe: bool,
) {
    if let Err(e) =
        insert_notification(pool, user_id, kind, actor_id, post_id, group_id, body, dedupe)
            .await
    {
        tracing::warn!(error = %e, "notification insert failed (best-effort, ignored)");
    }
}

/// A user's canonical username, or None when the user does not exist.
pub async fn username_of(pool: &PgPool, user_id: Uuid) -> ApiResult<Option<String>> {
    let name: Option<String> = sqlx::query_scalar(
        "SELECT username FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;
    Ok(name)
}

/// Short preview text for a notification, capped at 120 chars.
#[allow(dead_code)]
pub fn preview_truncate(text: &str) -> String {
    const MAX: usize = 120;
    if text.chars().count() <= MAX {
        text.to_string()
    } else {
        let mut s: String = text.chars().take(MAX).collect();
        s.push('…');
        s
    }
}
