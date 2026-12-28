"""应用配置（pydantic-settings）。"""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "student-api"
    database_url: str = (
        "postgresql+asyncpg://agentplatform:agentplatform@localhost:5432/student_db"
    )
    platform_base_url: str = "http://localhost:8000"
    cors_origins: list[str] = ["http://localhost:3100", "http://127.0.0.1:3100"]
    default_daily_ai_limit: int = 30
    auth_cache_ttl_seconds: int = 600
    db_migrate_on_startup: bool = True
    db_seed_on_startup: bool = True
    demo_accounts_json: str = "[]"


settings = Settings()
