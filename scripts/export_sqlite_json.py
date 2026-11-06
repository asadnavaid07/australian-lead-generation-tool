import os
import json
import sqlite3

SQLITE_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "leads.db")
OUTPUT_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "export_for_neon.json")

conn = sqlite3.connect(SQLITE_PATH)
conn.row_factory = sqlite3.Row
cur = conn.cursor()

businesses = [dict(row) for row in cur.execute("SELECT * FROM businesses ORDER BY id ASC").fetchall()]
evidence = [dict(row) for row in cur.execute("SELECT * FROM evidence ORDER BY id ASC").fetchall()]

data = {
    "businesses": businesses,
    "evidence": evidence
}

with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, default=str)

print(f"[SUCCESS] Exported {len(businesses)} businesses and {len(evidence)} evidence records to {OUTPUT_PATH}")
