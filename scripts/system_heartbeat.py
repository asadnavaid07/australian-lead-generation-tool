import os
import sys
import time
import ctypes
import logging
import urllib.parse
from datetime import datetime, timezone
import pg8000.native
from dotenv import load_dotenv

sys.path.insert(0, ".")
load_dotenv()

if sys.stdout.encoding != 'utf-8':
    try:
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [Heartbeat] %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("supervisor.log", encoding="utf-8", mode="a"),
    ],
)
logger = logging.getLogger("Heartbeat")

# Windows Keep-Awake Flags
ES_CONTINUOUS = 0x80000000
ES_SYSTEM_REQUIRED = 0x00000001
ES_AWAYMODE_REQUIRED = 0x00000040

def set_keep_awake():
    try:
        ctypes.windll.kernel32.SetThreadExecutionState(
            ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_AWAYMODE_REQUIRED
        )
        logger.info("Windows keep-awake state enabled (laptop sleep prevented).")
    except Exception as e:
        logger.warning(f"Could not set keep-awake state: {e}")

def get_pg_connection():
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        raise ValueError("DATABASE_URL missing in .env")
    parsed = urllib.parse.urlparse(db_url)
    return pg8000.native.Connection(
        user=parsed.username,
        password=parsed.password,
        host=parsed.hostname,
        port=parsed.port or 5432,
        database=parsed.path[1:],
        ssl_context=True,
    )

def take_stats_snapshot(pg):
    try:
        total = pg.run("SELECT COUNT(*) FROM businesses;")[0][0]
        base = pg.run("SELECT COUNT(*) FROM businesses WHERE lead_stage = 'base';")[0][0]
        discovered = pg.run("SELECT COUNT(*) FROM businesses WHERE lead_stage = 'discovered';")[0][0]
        enriched = pg.run("SELECT COUNT(*) FROM businesses WHERE lead_stage IN ('enriched', 'verified_owner');")[0][0]
        prem_a = pg.run("SELECT COUNT(*) FROM businesses WHERE tier = 'Premium A';")[0][0]
        prem_b = pg.run("SELECT COUNT(*) FROM businesses WHERE tier = 'Premium B';")[0][0]
        mobiles = pg.run("SELECT COUNT(*) FROM businesses WHERE has_mobile = true;")[0][0]
        emails = pg.run("SELECT COUNT(*) FROM businesses WHERE email_published IS NOT NULL;")[0][0]
        size_bytes = pg.run("SELECT pg_database_size(current_database());")[0][0]
        size_mb = size_bytes / (1024 * 1024)

        pg.run(f"""
            INSERT INTO stats_snapshot (
                total_leads, base_leads, discovered_leads, enriched_leads,
                premium_a, premium_b, with_mobile, with_email, db_size_bytes, snapshot_time
            ) VALUES (
                {total}, {base}, {discovered}, {enriched},
                {prem_a}, {prem_b}, {mobiles}, {emails}, {size_bytes}, CURRENT_TIMESTAMP
            );
        """)

        logger.info(
            f"SNAPSHOT: Total={total} | Base={base} | Enriched={enriched} | "
            f"PremA={prem_a} | PremB={prem_b} | Mobiles={mobiles} | Emails={emails} | "
            f"Neon DB={size_mb:.2f}MB / 512MB"
        )
    except Exception as e:
        logger.error(f"Error recording stats snapshot: {e}")
        raise e

def run_heartbeat():
    set_keep_awake()
    pg = None
    logger.info("Heartbeat loop started. Recording stats snapshot every 30s...")

    while True:
        try:
            if not pg:
                pg = get_pg_connection()
            take_stats_snapshot(pg)
        except Exception as e:
            logger.warning(f"Connection lost, reconnecting heartbeat in 5s: {e}")
            try:
                if pg:
                    pg.close()
            except Exception:
                pass
            pg = None
            time.sleep(5)
        else:
            time.sleep(30)

if __name__ == "__main__":
    run_heartbeat()
