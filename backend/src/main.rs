mod auth;
mod error;
mod models;
mod routes;
mod state;
mod validation;

use std::net::SocketAddr;

use sqlx::postgres::PgPoolOptions;
use tower_http::cors::CorsLayer;

use state::AppState;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();
    dotenvy::dotenv().ok();

    let database_url =
        std::env::var("DATABASE_URL").expect("DATABASE_URL must be set (see .env)");
    let jwt_secret = std::env::var("JWT_SECRET").expect("JWT_SECRET must be set (see .env)");
    let jwt_expiry_days: i64 = std::env::var("JWT_EXPIRY_DAYS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(7);

    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(&database_url)
        .await
        .expect("failed to connect to Postgres — is it running? (see README)");

    // Apply pending migrations from backend/migrations/ at startup.
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .expect("database migrations failed");

    let state = AppState {
        pool,
        jwt_secret,
        jwt_expiry_days,
    };

    let app = routes::router()
        // Local dev only: the Next.js frontend (localhost:3000) calls this API.
        // Restrict origins before any public deployment.
        .layer(CorsLayer::permissive())
        .with_state(state);

    let addr = SocketAddr::from(([127, 0, 0, 1], 3001));
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    tracing::info!("Dixlen API listening on http://{addr}");
    axum::serve(listener, app).await.unwrap();
}
