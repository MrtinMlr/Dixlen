use axum::{
    extract::{Path, Query, State},
    routing::{get, patch},
    Json, Router,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use sqlx::{FromRow, QueryBuilder};
use uuid::Uuid;

use crate::{
    auth::{AuthUser, OptionalAuthUser},
    error::{ApiError, ApiResult},
    models::{MeView, PostView, ProfileView, UpdateProfileBody},
    routes::posts::{row_to_view, PostQueryRow, POST_SELECT},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/me", get(get_me))
        .route("/me/profile", patch(update_my_profile))
        .route("/profiles/{username}", get(get_profile))
        .route("/profiles/{username}/posts", get(list_profile_posts))
}

#[derive(Debug, FromRow)]
pub(crate) struct ProfileQueryRow {
    pub(crate) id: Uuid,
    pub(crate) username: String,
    pub(crate) email: String,
    pub(crate) created_at: DateTime<Utc>,
    pub(crate) display_name: Option<String>,
    pub(crate) bio: Option<String>,
    pub(crate) avatar_url: Option<String>,
    pub(crate) cover_url: Option<String>,
    pub(crate) location: Option<String>,
    pub(crate) website: Option<String>,
}

#[derive(Debug, FromRow)]
pub(crate) struct CountsRow {
    points: i64,
    followers_count: i64,
    following_count: i64,
    posts_count: i64,
}

pub(crate) async fn fetch_counts(pool: &sqlx::PgPool, user_id: Uuid) -> ApiResult<CountsRow> {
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

pub(crate) fn to_profile_view(row: ProfileQueryRow, counts: CountsRow) -> ProfileView {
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

/// GET /me — the signed-in user's own profile (includes email).
async fn get_me(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
) -> ApiResult<Json<MeView>> {
    let row = sqlx::query_as::<_, ProfileQueryRow>(
        "SELECT u.id, u.username, u.email, u.created_at,
                p.display_name, p.bio, p.avatar_url, p.cover_url, p.location, p.website
         FROM users u
         LEFT JOIN profiles p ON p.user_id = u.id
         WHERE u.id = $1",
    )
    .bind(user_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| ApiError::NotFound("user not found".to_string()))?;

    let counts = fetch_counts(&state.pool, user_id).await?;
    let email = row.email.clone();
    Ok(Json(MeView {
        profile: to_profile_view(row, counts),
        email,
    }))
}

/// GET /profiles/{username} — public profile (no email).
async fn get_profile(
    State(state): State<AppState>,
    Path(username): Path<String>,
) -> ApiResult<Json<ProfileView>> {
    let row = sqlx::query_as::<_, ProfileQueryRow>(
        "SELECT u.id, u.username, u.email, u.created_at,
                p.display_name, p.bio, p.avatar_url, p.cover_url, p.location, p.website
         FROM users u
         LEFT JOIN profiles p ON p.user_id = u.id
         WHERE u.username = $1",
    )
    .bind(&username)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| ApiError::NotFound("profile not found".to_string()))?;

    let counts = fetch_counts(&state.pool, row.id).await?;
    Ok(Json(to_profile_view(row, counts)))
}

#[derive(Debug, Deserialize)]
struct ProfilePostsQuery {
    limit: Option<i64>,
    offset: Option<i64>,
}

#[derive(Debug, serde::Serialize)]
struct ProfilePostsResponse {
    posts: Vec<PostView>,
    total: i64,
}

/// GET /profiles/{username}/posts?limit=20&offset=0 — that user's
/// non-deleted public/group posts, newest first. `my_reaction` is
/// populated when a valid token is present.
async fn list_profile_posts(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Path(username): Path<String>,
    Query(query): Query<ProfilePostsQuery>,
) -> ApiResult<Json<ProfilePostsResponse>> {
    let author_id: Uuid = sqlx::query_scalar(
        "SELECT id FROM users WHERE username = $1",
    )
    .bind(&username)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| ApiError::NotFound("profile not found".to_string()))?;

    let limit = query.limit.unwrap_or(20).clamp(1, 50);
    let offset = query.offset.unwrap_or(0).max(0);

    // POST_SELECT binds $2 = viewer (my_reaction); here $1 = author,
    // $3 = limit, $4 = offset.
    let rows = sqlx::query_as::<_, PostQueryRow>(&format!(
        "{POST_SELECT}
         WHERE p.author_id = $1 AND p.deleted_at IS NULL
           AND p.visibility IN ('public', 'group')
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $3 OFFSET $4"
    ))
    .bind(author_id)
    .bind(viewer)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pool)
    .await?;

    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM posts
         WHERE author_id = $1 AND deleted_at IS NULL
           AND visibility IN ('public', 'group')",
    )
    .bind(author_id)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(ProfilePostsResponse {
        posts: rows.into_iter().map(row_to_view).collect(),
        total,
    }))
}

fn check_len(field: &str, value: &Option<String>, max: usize) -> ApiResult<()> {
    if let Some(v) = value {
        if v.chars().count() > max {
            return Err(ApiError::BadRequest(format!(
                "{field} must be at most {max} characters"
            )));
        }
    }
    Ok(())
}

/// PATCH /me/profile — update any of the profile fields.
/// A field sent as an empty string clears it; omitted fields are untouched.
async fn update_my_profile(
    State(state): State<AppState>,
    AuthUser { user_id }: AuthUser,
    Json(body): Json<UpdateProfileBody>,
) -> ApiResult<Json<ProfileView>> {
    check_len("display_name", &body.display_name, 100)?;
    check_len("bio", &body.bio, 500)?;
    check_len("avatar_url", &body.avatar_url, 2048)?;
    check_len("cover_url", &body.cover_url, 2048)?;
    check_len("location", &body.location, 100)?;
    check_len("website", &body.website, 2048)?;

    let fields: [(&str, &Option<String>); 6] = [
        ("display_name", &body.display_name),
        ("bio", &body.bio),
        ("avatar_url", &body.avatar_url),
        ("cover_url", &body.cover_url),
        ("location", &body.location),
        ("website", &body.website),
    ];
    let provided: Vec<(&str, &str)> = fields
        .iter()
        .filter_map(|(name, v)| v.as_deref().map(|val| (*name, val)))
        .collect();
    if provided.is_empty() {
        return Err(ApiError::BadRequest(
            "at least one field must be provided".to_string(),
        ));
    }

    // Empty string clears the field (sets NULL), otherwise sets the value.
    let mut qb = QueryBuilder::new("UPDATE profiles SET updated_at = now()");
    for (name, val) in &provided {
        qb.push(", ");
        qb.push(name);
        qb.push(" = ");
        if val.is_empty() {
            qb.push("NULL");
        } else {
            qb.push_bind(val);
        }
    }
    qb.push(" WHERE user_id = ");
    qb.push_bind(user_id);
    qb.build().execute(&state.pool).await?;

    // Return the updated profile.
    let row = sqlx::query_as::<_, ProfileQueryRow>(
        "SELECT u.id, u.username, u.email, u.created_at,
                p.display_name, p.bio, p.avatar_url, p.cover_url, p.location, p.website
         FROM users u
         LEFT JOIN profiles p ON p.user_id = u.id
         WHERE u.id = $1",
    )
    .bind(user_id)
    .fetch_one(&state.pool)
    .await?;
    let counts = fetch_counts(&state.pool, user_id).await?;
    Ok(Json(to_profile_view(row, counts)))
}
