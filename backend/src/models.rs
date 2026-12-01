//! Row + API response shapes.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

// ---------------------------------------------------------------------
// Users / profiles
// ---------------------------------------------------------------------

#[derive(Debug, FromRow)]
pub struct UserRow {
    pub id: Uuid,
    pub username: String,
    pub email: String,
    pub password_hash: String,
    pub is_active: bool,
}

/// Public profile view (no email, no password hash).
#[derive(Debug, Serialize)]
pub struct ProfileView {
    pub id: Uuid,
    pub username: String,
    pub display_name: Option<String>,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub cover_url: Option<String>,
    pub location: Option<String>,
    pub website: Option<String>,
    pub points: i64,
    pub followers_count: i64,
    pub following_count: i64,
    pub posts_count: i64,
    pub created_at: DateTime<Utc>,
}

/// `/me` view: ProfileView plus the private email field.
#[derive(Debug, Serialize)]
pub struct MeView {
    #[serde(flatten)]
    pub profile: ProfileView,
    pub email: String,
}

// ---------------------------------------------------------------------
// Posts / reactions / comments
// ---------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct AuthorView {
    pub id: Uuid,
    pub username: String,
    pub display_name: Option<String>,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PostView {
    pub id: Uuid,
    pub author: AuthorView,
    pub group_id: Option<Uuid>,
    pub body: String,
    /// First image URL from media_urls, if the post has one.
    pub image_url: Option<String>,
    pub visibility: String,
    pub reaction_counts: std::collections::BTreeMap<String, i64>,
    pub my_reaction: Option<String>,
    pub comments_count: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, FromRow)]
pub struct CommentRow {
    pub id: Uuid,
    pub post_id: Uuid,
    pub author_id: Uuid,
    pub parent_id: Option<Uuid>,
    pub body: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
pub struct CommentView {
    pub id: Uuid,
    pub post_id: Uuid,
    pub parent_id: Option<Uuid>,
    pub author: AuthorView,
    pub body: String,
    pub created_at: DateTime<Utc>,
}

// ---------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct RegisterBody {
    pub username: String,
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct LoginBody {
    /// Email address or username.
    pub login: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProfileBody {
    pub display_name: Option<String>,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub cover_url: Option<String>,
    pub location: Option<String>,
    pub website: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordBody {
    pub current_password: String,
    pub new_password: String,
}

#[derive(Debug, Deserialize)]
pub struct CreatePostBody {
    pub body: String,
    pub image_url: Option<String>,
    /// Post into a group (visibility becomes 'group'). None = public post.
    pub group_id: Option<Uuid>,
}

#[derive(Debug, Deserialize)]
pub struct ReactionBody {
    pub reaction: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateCommentBody {
    pub body: String,
    pub parent_id: Option<Uuid>,
}
