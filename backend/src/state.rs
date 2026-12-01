use sqlx::PgPool;

/// Shared application state: DB pool + JWT settings.
#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub jwt_secret: String,
    /// Token lifetime in days.
    pub jwt_expiry_days: i64,
}
