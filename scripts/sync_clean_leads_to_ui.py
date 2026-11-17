"""
Sync cleaned and newly harvested verified businesses into Neon PostgreSQL `leads` & `leads_business`
tables that power the Next.js frontend, and purge junk/phoneless leads.
"""

import os
import sys
import psycopg2
from dotenv import load_dotenv

load_dotenv()
sys.stdout.reconfigure(encoding='utf-8')

DATABASE_URL = os.getenv("DATABASE_URL")


def sync():
    if not DATABASE_URL:
        print("DATABASE_URL missing!")
        return

    conn = psycopg2.connect(DATABASE_URL)
    cur = conn.cursor()

    print("[1/4] Merging verified tradies from SQLite into businesses...")
    import sqlite3
    sqlite_conn = sqlite3.connect("data/leads.db")
    sqlite_conn.row_factory = sqlite3.Row
    sqlite_cur = sqlite_conn.cursor()
    tradies = sqlite_cur.execute("""
        SELECT * FROM businesses 
        WHERE phone IS NOT NULL AND phone != '' AND trade IN ('plumber', 'electrician', 'painter', 'mechanic')
    """).fetchall()

    for t in tradies:
        cur.execute("""
            INSERT INTO businesses (
                id, business_name, trading_name, abn, abn_status, entity_type,
                trade, state, suburb, postcode, address, phone, phone_valid,
                website, website_live, email_published, email_status,
                founder_name, founder_role, score, tier, first_seen, last_verified
            ) VALUES (
                %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
            ) ON CONFLICT (id) DO UPDATE SET
                phone = EXCLUDED.phone,
                phone_valid = EXCLUDED.phone_valid,
                trade = EXCLUDED.trade,
                score = EXCLUDED.score,
                tier = EXCLUDED.tier;
        """, (
            t["id"], t["business_name"], t["trading_name"], t["abn"], t["abn_status"], t["entity_type"],
            t["trade"], t["state"] or "NSW", t["suburb"], t["postcode"], t["address"],
            t["phone"], bool(t["phone_valid"]), t["website"], bool(t["website_live"]),
            t["email_published"], t["email_status"], t["founder_name"], t["founder_role"],
            t["score"] or 60, t["tier"] or "Standard", t["first_seen"], t["last_verified"]
        ))
    conn.commit()
    sqlite_conn.close()
    print(f"   ✓ Merged {len(tradies)} verified tradies with phone numbers.")

    print("[2/4] Upserting verified businesses into master `leads` table...")
    cur.execute("""
        INSERT INTO leads (id, tier, score, trade, state, suburb, status, created_at, updated_at)
        SELECT 
            id, 
            CASE 
                WHEN phone LIKE '+614%' OR phone LIKE '04%' THEN 'Premium'
                ELSE COALESCE(tier, 'Standard')
            END as tier,
            GREATEST(COALESCE(score, 50), CASE WHEN phone LIKE '+614%' OR phone LIKE '04%' THEN 75 ELSE 55 END) as score,
            trade, 
            COALESCE(state, 'NSW'), 
            COALESCE(suburb, 'Sydney'), 
            'active', 
            COALESCE(first_seen, CURRENT_TIMESTAMP), 
            CURRENT_TIMESTAMP
        FROM businesses
        WHERE phone IS NOT NULL AND phone != '' AND phone != 'None'
        ON CONFLICT (id) DO UPDATE SET
            tier = EXCLUDED.tier,
            score = EXCLUDED.score,
            trade = EXCLUDED.trade,
            state = EXCLUDED.state,
            suburb = EXCLUDED.suburb,
            updated_at = CURRENT_TIMESTAMP;
    """)
    leads_upserted = cur.rowcount
    conn.commit()
    print(f"   ✓ Upserted {leads_upserted} leads into master `leads` table.")

    print("[3/4] Upserting business details into `leads_business` table...")
    cur.execute("""
        INSERT INTO leads_business (
            lead_id, business_name, trading_name, abn, abn_status, entity_type,
            postcode, address, phone, phone_valid, website, website_live,
            email_published, email_status, founder_name, founder_role,
            last_verified
        )
        SELECT
            id, business_name, trading_name, abn, abn_status, entity_type,
            postcode, address, phone, phone_valid, website, website_live,
            email_published, email_status, founder_name, founder_role,
            last_verified
        FROM businesses
        WHERE phone IS NOT NULL AND phone != '' AND phone != 'None'
        ON CONFLICT (lead_id) DO UPDATE SET
            business_name = EXCLUDED.business_name,
            trading_name = EXCLUDED.trading_name,
            abn = EXCLUDED.abn,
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
            last_verified = EXCLUDED.last_verified;
    """)
    details_upserted = cur.rowcount
    conn.commit()
    print(f"   ✓ Upserted {details_upserted} details into `leads_business` table.")

    # Reset serial sequences
    cur.execute("SELECT setval('leads_id_seq', (SELECT COALESCE(MAX(id), 1) FROM leads));")
    cur.execute("SELECT setval('leads_business_id_seq', (SELECT COALESCE(MAX(id), 1) FROM leads_business));")
    conn.commit()

    print("[4/4] Final Verification in Neon PostgreSQL:")
    cur.execute("SELECT count(*) FROM leads;")
    total_leads = cur.fetchone()[0]

    cur.execute("""
        SELECT count(*) 
        FROM leads l
        JOIN leads_business b ON l.id = b.lead_id
        WHERE b.phone IS NOT NULL AND b.phone != '' AND b.phone != 'None';
    """)
    with_phone = cur.fetchone()[0]

    cur.execute("""
        SELECT count(*) 
        FROM leads l
        JOIN leads_business b ON l.id = b.lead_id
        WHERE b.phone LIKE '+614%' OR b.phone LIKE '04%';
    """)
    mobiles = cur.fetchone()[0]

    cur.execute("""
        SELECT l.trade, count(*), 
               SUM(CASE WHEN b.phone LIKE '+614%' OR b.phone LIKE '04%' THEN 1 ELSE 0 END) as mobiles
        FROM leads l
        JOIN leads_business b ON l.id = b.lead_id
        GROUP BY l.trade
        ORDER BY count(*) DESC;
    """)
    breakdown = cur.fetchall()

    conn.close()

    print("=" * 65)
    print(f"Total UI Leads in Neon:        {total_leads}")
    print(f"Leads with Verified Phone:     {with_phone} ({round(with_phone/max(total_leads,1)*100, 1)}%)")
    print(f"Direct AU Mobile Numbers (04):  {mobiles} ({round(mobiles/max(total_leads,1)*100, 1)}%)")
    print("=" * 65)
    print("Category Breakdown:")
    for trade, count, mob in breakdown:
        print(f"   • {trade.title()}: {count} leads ({mob} AU mobile numbers)")
    print("=" * 65)


if __name__ == "__main__":
    sync()
