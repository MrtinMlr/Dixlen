mod auth;
mod common;
mod conversations;
mod follows;
mod friends;
mod groups;
mod health;
mod members;
mod notifications;
mod posts;
mod profiles;
mod search;

use axum::Router;

use crate::state::AppState;

/// All API routes. Each module returns a `Router<AppState>`; state is
/// attached once in `main`.
pub fn router() -> Router<AppState> {
    Router::new()
        .merge(health::router())
        .merge(auth::router())
        .merge(profiles::router())
        .merge(posts::router())
        .merge(groups::router())
        .merge(members::router())
        .merge(follows::router())
        .merge(friends::router())
        .merge(notifications::router())
        .merge(conversations::router())
        .merge(search::router())
}
