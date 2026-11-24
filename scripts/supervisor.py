import os
import sys
import time
import socket
import logging
import subprocess
from datetime import datetime
from pathlib import Path
import pg8000.native
import urllib.parse
from dotenv import load_dotenv

sys.path.insert(0, ".")
load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [Supervisor] %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("supervisor.log", encoding="utf-8", mode="a"),
    ],
)
logger = logging.getLogger("Supervisor")

MANAGED_WORKERS = {
    "serper_harvester": [sys.executable, "scripts/google_serper_harvester.py"],
    "enrichment_worker": [sys.executable, "scripts/enrichment_worker.py"],
    "system_heartbeat": [sys.executable, "scripts/system_heartbeat.py"],
}

def get_pg_connection():
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        return None
    parsed = urllib.parse.urlparse(db_url)
    return pg8000.native.Connection(
        user=parsed.username,
        password=parsed.password,
        host=parsed.hostname,
        port=parsed.port or 5432,
        database=parsed.path[1:],
        ssl_context=True,
    )

def record_supervisor_heartbeat(pg, active_workers: dict):
    if not pg:
        return
    try:
        det = {
            "supervisor_pid": os.getpid(),
            "hostname": socket.gethostname(),
            "workers": {name: (proc.poll() is None) for name, proc in active_workers.items()},
        }
        import json
        det_str = json.dumps(det).replace("'", "''")
        pg.run(f"""
            INSERT INTO worker_heartbeats (worker_name, worker_id, status, last_heartbeat, details)
            VALUES ('system_supervisor', 'supervisor-{os.getpid()}', 'running', CURRENT_TIMESTAMP, '{det_str}'::jsonb)
            ON CONFLICT (worker_name) DO UPDATE SET
                status = 'running',
                last_heartbeat = CURRENT_TIMESTAMP,
                details = EXCLUDED.details;
        """)
    except Exception as e:
        logger.debug(f"Heartbeat recording error: {e}")

def run_supervisor():
    logger.info("==================================================================")
    logger.info("   AUTONOMOUS WORKER SUPERVISOR (AUTO-RESTART & HEARTBEATS)      ")
    logger.info("==================================================================")
    
    processes = {}
    restart_counts = {name: 0 for name in MANAGED_WORKERS}
    pg = None

    try:
        pg = get_pg_connection()
    except Exception:
        pass

    for name, cmd in MANAGED_WORKERS.items():
        logger.info(f"Starting worker: {name} ({' '.join(cmd)})...")
        processes[name] = subprocess.Popen(cmd)

    while True:
        try:
            if not pg:
                try:
                    pg = get_pg_connection()
                except Exception:
                    pass

            for name, cmd in MANAGED_WORKERS.items():
                proc = processes.get(name)
                if proc is None or proc.poll() is not None:
                    exit_code = proc.poll() if proc else "N/A"
                    restart_counts[name] += 1
                    logger.warning(f"[RESTART] Worker '{name}' exited (code: {exit_code}). Restarting #{restart_counts[name]}...")
                    processes[name] = subprocess.Popen(cmd)

            record_supervisor_heartbeat(pg, processes)
            time.sleep(10)
        except KeyboardInterrupt:
            logger.info("Supervisor interrupted. Shutting down child workers...")
            for proc in processes.values():
                try:
                    proc.terminate()
                except Exception:
                    pass
            break
        except Exception as e:
            logger.error(f"Supervisor loop error: {e}")
            time.sleep(5)

if __name__ == "__main__":
    run_supervisor()
