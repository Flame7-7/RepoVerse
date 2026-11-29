from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"), env_ignore_empty=True, extra="ignore"
    )

    github_token: SecretStr | None = None
    redis_url: SecretStr | None = None
    max_files: int = Field(3500, ge=1, le=10000)
    max_tree_depth: int = Field(25, ge=1, le=50)
    max_source_bytes: int = Field(160_000, ge=1024, le=256_000)
    max_analysis_bytes: int = Field(8_000_000, ge=1024, le=32_000_000)
    anonymous_analysis_files: int = Field(24, ge=0, le=45)
    authenticated_analysis_files: int = Field(160, ge=0, le=500)
    cache_seconds: int = Field(900, ge=30, le=86_400)
    request_seconds: float = Field(9, ge=1, le=30)
    analysis_seconds: float = Field(30, ge=1, le=90)
