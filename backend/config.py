import os
from datetime import timedelta
from pathlib import Path


class Config:
    BASE_DIR = Path(__file__).resolve().parent
    DATA_DIR = BASE_DIR / "runtime"
    EXPORT_DIR = DATA_DIR / "exports"
    MAIL_OUTPUT_DIR = DATA_DIR / "emails"
    DB_PATH = Path(os.getenv("MEDISYNC_DB_PATH", str(BASE_DIR / "medisync.db"))).resolve()
    SQLALCHEMY_DATABASE_URI = f"sqlite:///{DB_PATH.as_posix()}"
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    JWT_SECRET_KEY = os.getenv("MEDISYNC_JWT_SECRET", "medisync-development-secret")
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(hours=int(os.getenv("MEDISYNC_JWT_HOURS", "12")))
    REDIS_URL = os.getenv("MEDISYNC_REDIS_URL", "redis://localhost:6379/0")
    CACHE_TTL_SECONDS = int(os.getenv("MEDISYNC_CACHE_TTL_SECONDS", "300"))
    CELERY_TIMEZONE = os.getenv("MEDISYNC_TIMEZONE", "Asia/Calcutta")
    REMINDER_HOUR = int(os.getenv("MEDISYNC_REMINDER_HOUR", "8"))
    MAIL_SERVER = os.getenv("MEDISYNC_MAIL_HOST", "localhost")
    MAIL_DEFAULT_SENDER = os.getenv("MEDISYNC_MAIL_FROM", "hospital@medisync.local")
    MAIL_SUPPRESS_SEND = False
    MAIL_USE_SSL = False
    MAIL_HOST = os.getenv("MEDISYNC_MAIL_HOST")
    MAIL_PORT = int(os.getenv("MEDISYNC_MAIL_PORT", "1025"))
    MAIL_USERNAME = os.getenv("MEDISYNC_MAIL_USERNAME")
    MAIL_PASSWORD = os.getenv("MEDISYNC_MAIL_PASSWORD")
    MAIL_USE_TLS = os.getenv("MEDISYNC_MAIL_USE_TLS", "false").lower() == "true"
    MAIL_FROM = os.getenv("MEDISYNC_MAIL_FROM", "noreply@medisync.local")