import os
import json
import urllib.parse
from pathlib import Path
import pg8000.native
from dotenv import load_dotenv

load_dotenv()

p = urllib.parse.urlparse(os.getenv("DATABASE_URL"))
conn = pg8000.native.Connection(
    user=p.username,
    password=p.password,
    host=p.hostname,
    port=p.port or 5432,
    database=p.path[1:],
    ssl_context=True,
)

# 1. Create table in Neon
conn.run("""
    CREATE TABLE IF NOT EXISTS completed_serper_queries (
        query TEXT PRIMARY KEY,
        completed_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        places_count INT DEFAULT 0
    );
""")
print("Table completed_serper_queries confirmed.")

# 2. Sync local JSON if it exists
local_file = Path("data/completed_serper_queries.json")
if local_file.exists():
    with open(local_file, "r", encoding="utf-8") as f:
        queries = json.load(f)
    print(f"Syncing {len(queries)} local queries to database...")
    if queries:
        escaped = [q.replace("'", "''") for q in queries]
        values = ", ".join(f"('{q}')" for q in escaped)
        conn.run(f"INSERT INTO completed_serper_queries (query) VALUES {values} ON CONFLICT (query) DO NOTHING;")
    print("Sync complete.")

count = conn.run("SELECT count(*) FROM completed_serper_queries;")[0][0]
print(f"Total verified completed queries in Neon database: {count}")
