import os
import sys
import re
import json
import time
import subprocess
import urllib.parse
from datetime import datetime
import pg8000.native
import yaml
from dotenv import load_dotenv

sys.path.insert(0, ".")
load_dotenv()

if sys.stdout.encoding != 'utf-8':
    try:
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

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

def escape_sql(val):
    if val is None:
        return "NULL"
    if isinstance(val, bool):
        return "TRUE" if val else "FALSE"
    if isinstance(val, (int, float)):
        return str(val)
    s = str(val).replace("'", "''")
    return f"'{s}'"

def derive_display_name(full_name: str) -> str:
    if not full_name:
        return full_name
    # Strip any ATO trailing comma formatting (e.g. "AOUN, ANDREW" -> "Andrew Aoun")
    if "," in full_name:
        parts = [p.strip() for p in full_name.split(",", 1)]
        if len(parts) == 2 and parts[1]:
            full_name = f"{parts[1]} {parts[0]}"
    tokens = [t.title() for t in full_name.strip().split()]
    if len(tokens) <= 2:
        return " ".join(tokens)
    return f"{tokens[0]} {tokens[-1]}"

def check_db_storage(pg, limit_mb: float = 512.0) -> tuple[float, bool]:
    """Returns (used_mb, is_under_70_percent)"""
    size_bytes = pg.run("SELECT pg_database_size(current_database());")[0][0]
    used_mb = size_bytes / (1024 * 1024)
    threshold_mb = limit_mb * 0.70
    return used_mb, (used_mb < threshold_mb)

TRADE_KEYWORDS = [
    ("plumber", ["plumber", "plumbing", "gasfitting", "drainage", "hot water services"]),
    ("electrician", ["electrician", "electrical", "sparky", "electrical services", "lighting"]),
    ("builder", ["builder", "building", "carpenter", "construction", "home renovations"]),
    ("mechanic", ["mechanic", "auto repair", "mobile mechanic", "motor repairs", "car service"]),
    ("painter", ["painter", "painting services", "commercial painting", "interior painter"]),
    ("cleaner", ["cleaner", "cleaning services", "commercial cleaning", "carpet cleaning"]),
    ("roofer", ["roofing", "roof repairs", "guttering", "metal roofing"]),
    ("landscaper", ["landscaping", "gardener", "lawn care", "garden design"]),
    ("tiler", ["tiling", "tiler", "floor tiling", "bathroom tiling"]),
    ("hvac", ["air conditioning", "hvac", "refrigeration services"]),
    ("dentist", ["dentist", "dental surgery", "dental clinic"]),
    ("cafe", ["cafe", "coffee", "bakery", "restaurant"]),
]

GENERIC_STOP_NAMES = {
    "cleaner", "plumber", "builder", "construction", "tiler", "mechanic", 
    "electrician", "painter", "cafe", "hvac", "dentist", "contractor", 
    "services", "trade", "cleaning", "plumbing", "painting", "building",
    "electrical", "roofing", "tiling", "landscaping", "carpenter", "roof repairs"
}

AU_STATES = ["NSW", "VIC", "QLD", "WA", "SA", "TAS", "ACT"]

def query_abn_api(query: str, guid: str, max_results: int = 50) -> list:
    url = f"https://abr.business.gov.au/json/MatchingNames.aspx?name={urllib.parse.quote(query)}&guid={guid}&maxResults={max_results}"
    cmd = ["curl.exe", "-A", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessLeadBot/1.0", "-s", "-m", "6", url]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=8)
        out = res.stdout.strip()
        if out.startswith("callback(") and out.endswith(")"):
            json_str = out[9:-1]
            data = json.loads(json_str)
            return data.get("Names", [])
    except Exception as e:
        print(f"  [ABN API Error] {e}", flush=True)
    return []

def query_abn_details(abn: str, guid: str) -> dict:
    url = f"https://abr.business.gov.au/json/AbnDetails.aspx?abn={abn}&guid={guid}"
    cmd = ["curl.exe", "-A", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessLeadBot/1.0", "-s", "-m", "6", url]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=8)
        out = res.stdout.strip()
        if out.startswith("callback(") and out.endswith(")"):
            json_str = out[9:-1]
            return json.loads(json_str)
    except Exception:
        pass
    return {}

def stream_abn_leads():
    guid = os.getenv("ABN_GUID")
    if not guid:
        print("ERROR: ABN_GUID missing from .env!", flush=True)
        return

    # Load config limit
    limit_mb = 512.0
    try:
        with open("config.yaml", "r", encoding="utf-8") as f:
            cfg = yaml.safe_load(f)
            limit_mb = float(cfg.get("app", {}).get("neon_storage_limit_mb", 512.0))
    except Exception:
        pass

    pg = get_pg_connection()
    used_mb, is_ok = check_db_storage(pg, limit_mb)
    print(f"=== ABN Bulk Stream Started ===", flush=True)
    print(f"Storage: {used_mb:.2f} MB / {limit_mb:.1f} MB (Safety limit: {limit_mb*0.70:.1f} MB)", flush=True)
    
    total_added = 0
    cycle = 0

    while True:
        cycle += 1
        print(f"\n--- Cycle {cycle} Discovery Stream ---", flush=True)
        
        for trade, search_terms in TRADE_KEYWORDS:
            for term in search_terms:
                # Check storage before each query
                used_mb, is_ok = check_db_storage(pg, limit_mb)
                if not is_ok:
                    print(f"⚠ STOPPING: Neon storage reached 70% threshold ({used_mb:.2f} MB / {limit_mb*0.70:.1f} MB safety limit).", flush=True)
                    pg.close()
                    return

                print(f"Querying ABN register for '{term}'...", flush=True)
                results = query_abn_api(term, guid, max_results=50)
                time.sleep(1.0) # Polite 1 req/sec

                if not results:
                    continue

                batch_by_abn = {}

                for item in results:
                    abn = item.get("Abn")
                    is_current = item.get("IsCurrent", False)
                    if not abn or not is_current:
                        continue
                    if abn in batch_by_abn:
                        continue

                    name = item.get("Name", "").strip()
                    state = item.get("State", "")
                    postcode = item.get("Postcode", "")
                    score = item.get("Score", 0)

                    # Filter out single-word generic keyword matches (e.g. 'cleaner', 'plumber')
                    if name.lower() in GENERIC_STOP_NAMES or len(name) <= 3:
                        details = query_abn_details(abn, guid)
                        if details.get("AbnStatus") != "Active":
                            continue
                        biz_names = details.get("BusinessName", [])
                        if biz_names and biz_names[0].strip().lower() not in GENERIC_STOP_NAMES:
                            name = biz_names[0].strip()
                        elif details.get("EntityName"):
                            disp = derive_display_name(details["EntityName"])
                            name = f"{disp} ({trade.title()})"
                        else:
                            continue

                    if name.lower() in GENERIC_STOP_NAMES:
                        continue

                    batch_by_abn[abn] = {
                        "abn": abn,
                        "business_name": name,
                        "entity_type": "Australian Business",
                        "state": state,
                        "postcode": postcode,
                        "trade": trade,
                        "owner_name_full": None,
                        "owner_display_name": None,
                        "owner_verified": False,
                        "lead_stage": "base",
                        "trust_level": "high",
                        "tier": "Low",
                        "score": 25 if is_current else 10,
                        "priority": 10,
                    }

                batch_rows = list(batch_by_abn.values())

                if batch_rows:
                    # Multi-row UPSERT into businesses (slim rows, no per-field evidence table bloat)
                    val_clauses = []
                    for b in batch_rows:
                        row_sql = f"""(
                            {escape_sql(b['abn'])},
                            'base',
                            'high',
                            {escape_sql(b['business_name'])},
                            {escape_sql(b['entity_type'])},
                            {escape_sql(b['state'])},
                            {escape_sql(b['postcode'])},
                            {escape_sql(b['trade'])},
                            {escape_sql(b['owner_name_full'])},
                            {escape_sql(b['owner_display_name'])},
                            {b['owner_verified']},
                            {b['score']},
                            'Low',
                            ARRAY['abr_bulk_stream']::text[]
                        )"""
                        val_clauses.append(row_sql)

                    upsert_sql = f"""
                        INSERT INTO businesses (
                            abn, lead_stage, trust_level, business_name, entity_type,
                            state, postcode, trade, owner_name_full, owner_display_name,
                            owner_verified, score, tier, source_names
                        )
                        VALUES {', '.join(val_clauses)}
                        ON CONFLICT (abn) DO UPDATE SET
                            business_name = EXCLUDED.business_name,
                            entity_type = COALESCE(EXCLUDED.entity_type, businesses.entity_type),
                            owner_name_full = COALESCE(EXCLUDED.owner_name_full, businesses.owner_name_full),
                            owner_display_name = COALESCE(EXCLUDED.owner_display_name, businesses.owner_display_name),
                            updated_at = CURRENT_TIMESTAMP
                        RETURNING id, abn, trade, business_name;
                    """
                    inserted = pg.run(upsert_sql)
                    total_added += len(inserted)
                    print(f"  [+] Upserted {len(inserted)} base leads to Neon (Total added this session: {total_added}).", flush=True)

                    # Enqueue enrichment jobs for web/contact discovery
                    job_vals = []
                    for row in inserted:
                        biz_id, b_abn, b_trade, b_name = row[0], row[1], row[2], row[3]
                        payload = json.dumps({"business_id": biz_id, "abn": b_abn, "trade": b_trade, "name": b_name})
                        job_vals.append(f"('enrich_business', {escape_sql(payload)}::jsonb, 'pending', 10)")

                    if job_vals:
                        pg.run(f"INSERT INTO job_queue (job_type, payload, status, priority) VALUES {', '.join(job_vals)};")

        print(f"Cycle {cycle} complete. Sleeping 10s before next pass...", flush=True)
        time.sleep(10)

if __name__ == "__main__":
    stream_abn_leads()
