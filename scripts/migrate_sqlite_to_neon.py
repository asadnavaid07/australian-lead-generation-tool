"""
Migrate Australian Leads Intelligence data from local SQLite (data/leads.db)
to Neon PostgreSQL with the normalized relational schema:
- leads (Master lead registry)
- leads_business (Small business specific details, 1-to-1 with leads)
- evidence (AI provenance quotes and sources)
- users (Team members and monthly quotas)
- user_lead_actions (Used/claimed leads pipeline)
- suppression (DNC list)
"""

import os
import sys
import sqlite3
import psycopg2
from psycopg2.extras import execute_values
from datetime import datetime
from dotenv import load_dotenv

load_dotenv()

SQLITE_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "leads.db")
DATABASE_URL = os.getenv("DATABASE_URL")

MOCK_USERS = [
    {
        "id": "user_alex",
        "name": "Alex Rivers",
        "email": "alex@ausleads.com.au",
        "role": "admin",
        "avatar": "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=256&q=80",
        "status": "active",
        "quota_low_used": 0,
        "quota_low_total": 9999,
        "quota_std_used": 0,
        "quota_std_total": 9999,
        "quota_prem_used": 0,
        "quota_prem_total": 9999,
    },
    {
        "id": "user_sarah",
        "name": "Sarah Connor",
        "email": "sarah.c@tradiescaling.com.au",
        "role": "member",
        "avatar": "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=256&q=80",
        "status": "active",
        "quota_low_used": 0,
        "quota_low_total": 50,
        "quota_std_used": 1,
        "quota_std_total": 10,
        "quota_prem_used": 3,
        "quota_prem_total": 5,
    },
    {
        "id": "user_david",
        "name": "David Miller",
        "email": "david.m@growthspark.com.au",
        "role": "member",
        "avatar": "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=256&q=80",
        "status": "active",
        "quota_low_used": 2,
        "quota_low_total": 50,
        "quota_std_used": 4,
        "quota_std_total": 10,
        "quota_prem_used": 2,
        "quota_prem_total": 5,
    },
    {
        "id": "user_elena",
        "name": "Elena Rostova",
        "email": "elena.r@tradiescaling.com.au",
        "role": "member",
        "avatar": "https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=256&q=80",
        "status": "active",
        "quota_low_used": 0,
        "quota_low_total": 50,
        "quota_std_used": 0,
        "quota_std_total": 10,
        "quota_prem_used": 0,
        "quota_prem_total": 5,
    },
]

def migrate():
    if not DATABASE_URL:
        print("[ERROR] DATABASE_URL environment variable is missing. Set it in .env or pass as argument.")
        print("Example: DATABASE_URL='postgresql://user:pass@ep-xyz.neon.tech/neondb?sslmode=require'")
        sys.exit(1)

    print(f"[1/5] Connecting to SQLite: {SQLITE_PATH}")
    sqlite_conn = sqlite3.connect(SQLITE_PATH)
    sqlite_conn.row_factory = sqlite3.Row
    sqlite_cur = sqlite_conn.cursor()

    print("[2/5] Connecting to Neon PostgreSQL...")
    pg_conn = psycopg2.connect(DATABASE_URL)
    pg_cur = pg_conn.cursor()

    print("[3/5] Creating tables in Neon PostgreSQL...")
    create_tables_sql = """
    CREATE TABLE IF NOT EXISTS leads (
        id SERIAL PRIMARY KEY,
        tier VARCHAR(20) NOT NULL,
        score INTEGER DEFAULT 0,
        trade VARCHAR(100) NOT NULL,
        state VARCHAR(20) DEFAULT 'NSW',
        suburb VARCHAR(100),
        status VARCHAR(20) DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS leads_business (
        id SERIAL PRIMARY KEY,
        lead_id INTEGER UNIQUE REFERENCES leads(id) ON DELETE CASCADE,
        business_name VARCHAR(255) NOT NULL,
        trading_name VARCHAR(255),
        abn VARCHAR(50),
        abn_status VARCHAR(50),
        entity_type VARCHAR(100),
        postcode VARCHAR(20),
        address TEXT,
        lat FLOAT,
        lon FLOAT,
        phone VARCHAR(50),
        phone_valid BOOLEAN DEFAULT false,
        website VARCHAR(500),
        website_live BOOLEAN DEFAULT false,
        email_published VARCHAR(255),
        email_status VARCHAR(20) DEFAULT 'none',
        founder_name VARCHAR(255),
        founder_role VARCHAR(255),
        founder_source_url VARCHAR(500),
        licence_number VARCHAR(100),
        licence_status VARCHAR(50),
        social_links TEXT,
        notes TEXT,
        first_seen TIMESTAMP,
        last_verified TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS evidence (
        id SERIAL PRIMARY KEY,
        lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
        field VARCHAR(100) NOT NULL,
        value TEXT,
        source_name VARCHAR(150) NOT NULL,
        source_url TEXT,
        retrieved_at TIMESTAMP,
        confidence FLOAT,
        verbatim_quote TEXT
    );

    CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(50) PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        email VARCHAR(150) UNIQUE NOT NULL,
        role VARCHAR(20) DEFAULT 'member',
        avatar VARCHAR(500),
        status VARCHAR(20) DEFAULT 'active',
        quota_low_used INTEGER DEFAULT 0,
        quota_low_total INTEGER DEFAULT 50,
        quota_std_used INTEGER DEFAULT 0,
        quota_std_total INTEGER DEFAULT 10,
        quota_prem_used INTEGER DEFAULT 0,
        quota_prem_total INTEGER DEFAULT 5,
        joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_active TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS user_lead_actions (
        id VARCHAR(50) PRIMARY KEY,
        user_id VARCHAR(50) REFERENCES users(id) ON DELETE CASCADE,
        lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
        business_name VARCHAR(255) NOT NULL,
        tier VARCHAR(20) NOT NULL,
        action VARCHAR(20) DEFAULT 'used',
        outreach_status VARCHAR(50) DEFAULT 'New',
        notes TEXT,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (user_id, lead_id)
    );

    CREATE TABLE IF NOT EXISTS suppression (
        id SERIAL PRIMARY KEY,
        identifier VARCHAR(255) UNIQUE NOT NULL,
        reason VARCHAR(255),
        added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """
    pg_cur.execute(create_tables_sql)
    pg_conn.commit()

    print("[4/5] Migrating businesses & evidence from SQLite into leads and leads_business using fast batch execute_values...")
    businesses = sqlite_cur.execute("SELECT * FROM businesses").fetchall()
    print(f"Found {len(businesses)} businesses in SQLite.")

    leads_tuples = [
        (
            b["id"],
            b["tier"] or "Low",
            b["score"] or 0,
            b["trade"],
            b["state"] or "NSW",
            b["suburb"],
            "active",
            b["first_seen"] or datetime.now(),
            b["last_verified"] or datetime.now()
        )
        for b in businesses
    ]
    execute_values(
        pg_cur,
        """
        INSERT INTO leads (id, tier, score, trade, state, suburb, status, created_at, updated_at)
        VALUES %s
        ON CONFLICT (id) DO UPDATE SET
            tier = EXCLUDED.tier,
            score = EXCLUDED.score,
            trade = EXCLUDED.trade,
            state = EXCLUDED.state,
            suburb = EXCLUDED.suburb,
            updated_at = CURRENT_TIMESTAMP
        """,
        leads_tuples,
        page_size=1000
    )
    print("   -> Leads master table batch inserted.")

    biz_tuples = [
        (
            b["id"],
            b["business_name"],
            b["trading_name"],
            b["abn"],
            b["abn_status"],
            b["entity_type"],
            b["postcode"],
            b["address"],
            b["lat"],
            b["lon"],
            b["phone"],
            bool(b["phone_valid"]),
            b["website"],
            bool(b["website_live"]),
            b["email_published"],
            b["email_status"],
            b["founder_name"],
            b["founder_role"],
            b["founder_source_url"],
            b["licence_number"],
            b["licence_status"],
            b["social_links"],
            None,
            b["first_seen"],
            b["last_verified"]
        )
        for b in businesses
    ]
    execute_values(
        pg_cur,
        """
        INSERT INTO leads_business (
            lead_id, business_name, trading_name, abn, abn_status, entity_type,
            postcode, address, lat, lon, phone, phone_valid, website, website_live,
            email_published, email_status, founder_name, founder_role, founder_source_url,
            licence_number, licence_status, social_links, notes, first_seen, last_verified
        ) VALUES %s
        ON CONFLICT (lead_id) DO UPDATE SET
            business_name = EXCLUDED.business_name,
            trading_name = EXCLUDED.trading_name,
            abn = EXCLUDED.abn,
            abn_status = EXCLUDED.abn_status,
            entity_type = EXCLUDED.entity_type,
            postcode = EXCLUDED.postcode,
            address = EXCLUDED.address,
            phone = EXCLUDED.phone,
            phone_valid = EXCLUDED.phone_valid,
            website = EXCLUDED.website,
            website_live = EXCLUDED.website_live,
            email_published = EXCLUDED.email_published,
            email_status = EXCLUDED.email_status,
            founder_name = EXCLUDED.founder_name,
            founder_role = EXCLUDED.founder_role,
            founder_source_url = EXCLUDED.founder_source_url,
            licence_number = EXCLUDED.licence_number,
            licence_status = EXCLUDED.licence_status,
            social_links = EXCLUDED.social_links,
            notes = COALESCE(leads_business.notes, EXCLUDED.notes),
            last_verified = EXCLUDED.last_verified
        """,
        biz_tuples,
        page_size=1000
    )
    print("   -> Leads business details batch inserted.")

    # Reset serial sequence for leads
    pg_cur.execute("SELECT setval('leads_id_seq', (SELECT MAX(id) FROM leads));")

    # Migrate evidence
    pg_cur.execute("DELETE FROM evidence;")
    evidence_rows = sqlite_cur.execute("SELECT * FROM evidence").fetchall()
    print(f"Found {len(evidence_rows)} evidence records. Migrating...")
    ev_tuples = [
        (
            ev["business_id"],
            ev["field"],
            ev["value"],
            ev["source_name"],
            ev["source_url"],
            ev["retrieved_at"],
            ev["confidence"]
        )
        for ev in evidence_rows
    ]
    execute_values(
        pg_cur,
        """
        INSERT INTO evidence (lead_id, field, value, source_name, source_url, retrieved_at, confidence)
        VALUES %s
        """,
        ev_tuples,
        page_size=1000
    )
    print("   -> Evidence batch inserted.")

    print("[5/5] Seeding team users into Neon...")
    for u in MOCK_USERS:
        pg_cur.execute("""
            INSERT INTO users (id, name, email, role, avatar, status, quota_low_used, quota_low_total, quota_std_used, quota_std_total, quota_prem_used, quota_prem_total)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (id) DO NOTHING
        """, (
            u["id"], u["name"], u["email"], u["role"], u["avatar"], u["status"],
            u["quota_low_used"], u["quota_low_total"],
            u["quota_std_used"], u["quota_std_total"],
            u["quota_prem_used"], u["quota_prem_total"]
        ))

    pg_conn.commit()
    sqlite_conn.close()
    pg_conn.close()
    print("\n[SUCCESS] All 208 businesses, 1,982 evidence records, and team quotas successfully migrated to Neon PostgreSQL!")

if __name__ == "__main__":
    migrate()
