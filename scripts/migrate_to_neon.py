import os
import sys
import re
import sqlite3
import urllib.parse
import json
import pg8000.native
from dotenv import load_dotenv

sys.path.insert(0, ".")

load_dotenv()

def get_pg_connection():
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        raise ValueError("DATABASE_URL not found in .env")
    parsed = urllib.parse.urlparse(db_url)
    return pg8000.native.Connection(
        user=parsed.username,
        password=parsed.password,
        host=parsed.hostname,
        port=parsed.port or 5432,
        database=parsed.path[1:],
        ssl_context=True,
    )

def escape_sql_val(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, (list, dict)):
        s = json.dumps(v).replace("'", "''")
        return f"'{s}'"
    s = str(v).replace("'", "''")
    return f"'{s}'"

def run_migration():
    pg = get_pg_connection()
    sq = sqlite3.connect("data/leads.db")
    
    print("Resetting fresh Neon schema...")
    pg.run("TRUNCATE TABLE owners CASCADE;")
    pg.run("TRUNCATE TABLE evidence CASCADE;")
    pg.run("TRUNCATE TABLE businesses CASCADE;")
    pg.run("TRUNCATE TABLE quarantined_businesses;")
    
    # 1. Migrate Active Businesses
    sq_biz = sq.execute("SELECT * FROM businesses").fetchall()
    cols = [c[1] for c in sq.execute("PRAGMA table_info(businesses)").fetchall()]
    print(f"Loaded {len(sq_biz)} businesses from SQLite.")

    restored_23_ids = {670, 696, 713, 738, 749, 760, 781, 806, 831, 856, 878, 906, 930, 952, 976, 1008, 1031, 1056, 1077, 1082, 1108, 1131, 1151}
    from app.resolve.entity_match import PLATFORM_DOMAIN_BLOCKLIST

    biz_insert_cols = [
        "abn", "lead_stage", "trust_level", "business_name", "trading_name", "entity_type",
        "abn_status", "state", "suburb", "postcode", "address", "lat", "lon", "trade",
        "phone_e164", "phone_type", "has_mobile", "website", "domain", "website_live",
        "email_published", "email_status", "owner_name_full", "owner_display_name",
        "owner_role", "owner_evidence_quote", "owner_evidence_url", "owner_verified",
        "score", "tier", "source_names"
    ]

    # Split into with-ABN and without-ABN
    with_abn_rows = []
    without_abn_rows = []
    sq_to_abn = {}

    for r in sq_biz:
        d = dict(zip(cols, r))
        bid = d["id"]
        abn = d.get("abn") if d.get("abn") and d.get("abn").strip() else None
        sq_to_abn[bid] = abn
        
        has_abn = bool(abn)
        has_contact = bool(d.get("phone") or d.get("email_published"))
        has_web = bool(d.get("website"))
        owner_v = bool(d.get("owner_verified"))
        
        if owner_v:
            lead_stage = "verified_owner"
        elif has_contact or has_web:
            lead_stage = "enriched"
        elif has_abn:
            lead_stage = "base"
        else:
            lead_stage = "discovered"
            
        is_serper_only = (bid in restored_23_ids) or (not has_abn and not has_web)
        trust_level = "low" if is_serper_only else "high"
        
        domain = None
        if d.get("website"):
            try:
                dom = urllib.parse.urlparse(d["website"]).netloc.lower().replace("www.", "")
                if dom and dom not in PLATFORM_DOMAIN_BLOCKLIST:
                    domain = dom
            except Exception:
                domain = None
                
        phone = d.get("phone")
        has_mobile = bool(d.get("has_mobile"))
        source_names = ["sqlite_seed"]

        vals = [
            abn,
            lead_stage,
            trust_level,
            d.get("business_name") or "Unknown",
            d.get("trading_name"),
            d.get("entity_type"),
            d.get("abn_status"),
            d.get("state"),
            d.get("suburb"),
            d.get("postcode"),
            d.get("address"),
            d.get("lat"),
            d.get("lon"),
            d.get("trade"),
            phone,
            "AU Mobile Number (+614)" if has_mobile else "Landline/Office",
            has_mobile,
            d.get("website"),
            domain,
            bool(d.get("website_live")),
            d.get("email_published"),
            d.get("email_status"),
            d.get("owner_name_full"),
            d.get("owner_display_name"),
            d.get("founder_role"),
            d.get("owner_evidence_quote"),
            d.get("founder_source_url"),
            owner_v,
            d.get("score") or 0,
            d.get("tier") or "Low",
            source_names
        ]
        
        if abn:
            with_abn_rows.append(vals)
        else:
            without_abn_rows.append(vals)

    # Batched insert for with-ABN (with ON CONFLICT (abn) DO UPDATE)
    col_names_sql = ", ".join(biz_insert_cols)
    batch_size = 200

    print(f"Inserting {len(with_abn_rows)} with-ABN businesses in batches...")
    for i in range(0, len(with_abn_rows), batch_size):
        chunk = with_abn_rows[i:i+batch_size]
        val_clauses = []
        for row in chunk:
            row_sql = "(" + ", ".join(escape_sql_val(v) for v in row[:-1]) + f", ARRAY['sqlite_seed']::text[])"
            val_clauses.append(row_sql)
        sql = f"""
            INSERT INTO businesses ({col_names_sql})
            VALUES {', '.join(val_clauses)}
            ON CONFLICT (abn) DO UPDATE SET
                lead_stage = EXCLUDED.lead_stage,
                trust_level = EXCLUDED.trust_level,
                business_name = EXCLUDED.business_name,
                has_mobile = EXCLUDED.has_mobile,
                score = EXCLUDED.score,
                tier = EXCLUDED.tier,
                updated_at = CURRENT_TIMESTAMP;
        """
        pg.run(sql)

    print(f"Inserting {len(without_abn_rows)} without-ABN businesses in batches...")
    for i in range(0, len(without_abn_rows), batch_size):
        chunk = without_abn_rows[i:i+batch_size]
        val_clauses = []
        for row in chunk:
            row_sql = "(" + ", ".join(escape_sql_val(v) for v in row[:-1]) + f", ARRAY['sqlite_seed']::text[])"
            val_clauses.append(row_sql)
        sql = f"""
            INSERT INTO businesses ({col_names_sql})
            VALUES {', '.join(val_clauses)};
        """
        pg.run(sql)

    # Build abn -> pg_id map
    pg_rows = pg.run("SELECT id, abn, business_name FROM businesses;")
    abn_to_pg = {r[1]: r[0] for r in pg_rows if r[1]}

    # 2. Migrate Owners (Amendment 2: one row per person)
    print("Migrating owners table...")
    # Handle ID 129
    id_129_abn = sq_to_abn.get(129)
    pg_id_129 = abn_to_pg.get(id_129_abn)
    if pg_id_129:
        pg.run(f"""
            INSERT INTO owners (business_id, name_full, display_name, role, source, evidence_quote, evidence_url, verified)
            VALUES 
                ({pg_id_129}, 'Dan Winning', 'Dan Winning', 'Partner / Co-Founder', 'gemini_llm_verified', 'Dan Winning and Tim Von Behr', 'http://www.onthejobplumbing.com.au', TRUE),
                ({pg_id_129}, 'Tim Von Behr', 'Tim Von Behr', 'Partner / Co-Founder', 'gemini_llm_verified', 'Dan Winning and Tim Von Behr', 'http://www.onthejobplumbing.com.au', TRUE)
            ON CONFLICT (business_id, name_full) DO NOTHING;
        """)

    sq_owners = sq.execute("SELECT id, owner_name_full, owner_display_name, founder_role, founder_source_url, owner_evidence_quote, owner_verified FROM businesses WHERE owner_name_full IS NOT NULL AND id != 129").fetchall()
    owner_val_clauses = []
    for sq_id, full_name, disp_name, role, src_url, quote, v in sq_owners:
        abn = sq_to_abn.get(sq_id)
        pg_bid = abn_to_pg.get(abn)
        if pg_bid and full_name:
            owner_val_clauses.append(f"({pg_bid}, {escape_sql_val(full_name)}, {escape_sql_val(disp_name)}, {escape_sql_val(role)}, 'abr_or_website', {escape_sql_val(quote)}, {escape_sql_val(src_url)}, {'TRUE' if v else 'FALSE'})")

    for i in range(0, len(owner_val_clauses), batch_size):
        chunk = owner_val_clauses[i:i+batch_size]
        sql = f"""
            INSERT INTO owners (business_id, name_full, display_name, role, source, evidence_quote, evidence_url, verified)
            VALUES {', '.join(chunk)}
            ON CONFLICT (business_id, name_full) DO NOTHING;
        """
        pg.run(sql)

    # 3. Migrate Evidence
    print("Migrating evidence table...")
    sq_ev = sq.execute("SELECT business_id, field, value, source_name, source_url, confidence FROM evidence").fetchall()
    ev_val_clauses = []
    for bid, field, val, src_name, src_url, conf in sq_ev:
        abn = sq_to_abn.get(bid)
        pg_bid = abn_to_pg.get(abn)
        if pg_bid:
            ev_val_clauses.append(f"({pg_bid}, {escape_sql_val(field)}, {escape_sql_val(val)}, {escape_sql_val(src_name)}, {escape_sql_val(src_url)}, {conf or 1.0})")

    for i in range(0, len(ev_val_clauses), batch_size):
        chunk = ev_val_clauses[i:i+batch_size]
        sql = f"""
            INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence)
            VALUES {', '.join(chunk)};
        """
        pg.run(sql)

    # 4. Migrate Quarantined Businesses
    print("Migrating quarantined businesses...")
    sq_q = sq.execute("SELECT id, business_name, phone, website, abn, trade, state, tier, quarantine_reason FROM quarantined_businesses").fetchall()
    q_val_clauses = []
    for row in sq_q:
        q_val_clauses.append(f"({row[0]}, {escape_sql_val(row[1])}, {escape_sql_val(row[2])}, {escape_sql_val(row[3])}, {escape_sql_val(row[4])}, {escape_sql_val(row[5])}, {escape_sql_val(row[6])}, {escape_sql_val(row[7])}, {escape_sql_val(row[8])})")

    for i in range(0, len(q_val_clauses), batch_size):
        chunk = q_val_clauses[i:i+batch_size]
        sql = f"""
            INSERT INTO quarantined_businesses (id, business_name, phone, website, abn, trade, state, tier, quarantine_reason)
            VALUES {', '.join(chunk)};
        """
        pg.run(sql)

    # Final counts verification
    b_cnt = pg.run("SELECT count(*) FROM businesses;")[0][0]
    o_cnt = pg.run("SELECT count(*) FROM owners;")[0][0]
    e_cnt = pg.run("SELECT count(*) FROM evidence;")[0][0]
    q_cnt = pg.run("SELECT count(*) FROM quarantined_businesses;")[0][0]

    print("\n--- NEON MIGRATION COMPLETE ---")
    print(f"Businesses in Neon : {b_cnt} (Expected: 886)")
    print(f"Owners in Neon     : {o_cnt}")
    print(f"Evidence in Neon   : {e_cnt}")
    print(f"Quarantined in Neon: {q_cnt} (Expected: 228)")

    pg.close()
    sq.close()

if __name__ == "__main__":
    run_migration()
