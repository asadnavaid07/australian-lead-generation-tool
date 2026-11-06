import os
import yaml
import logging
from pathlib import Path
from contextlib import contextmanager
from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, Session
from app.models import Base

logger = logging.getLogger(__name__)

# Load environment variables
load_dotenv()


def load_config(config_path: str = "config.yaml") -> dict:
    p = Path(config_path)
    if not p.is_file():
        # Fallback to current directory or parent
        p = Path(__file__).resolve().parent.parent / "config.yaml"
    with open(p, "r", encoding="utf-8") as f:
        return yaml.safe_load(f)


def get_database_url() -> str:
    env_url = os.getenv("DATABASE_URL")
    if env_url:
        return env_url
    try:
        config = load_config()
        return config.get("database", {}).get("url", "sqlite:///data/leads.db")
    except Exception:
        return "sqlite:///data/leads.db"


def get_engine(database_url: str = None):
    url = database_url or get_database_url()
    try:
        if url.startswith("sqlite"):
            # Make sure directory exists
            db_path = url.replace("sqlite:///", "")
            if db_path and not db_path.startswith(":memory:"):
                Path(db_path).parent.mkdir(parents=True, exist_ok=True)
            return create_engine(url, connect_args={"check_same_thread": False})
        eng = create_engine(url, pool_pre_ping=True)
        # Test connection dialect check
        eng.connect().close()
        return eng
    except Exception as e:
        logger.warning(f"Could not connect to database '{url}': {e}. Falling back to SQLite.")
        Path("data").mkdir(parents=True, exist_ok=True)
        return create_engine("sqlite:///data/leads.db", connect_args={"check_same_thread": False})


engine = get_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def init_db(engine_override=None):
    eng = engine_override or engine
    Base.metadata.create_all(bind=eng)


@contextmanager
def get_db_session():
    session: Session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
