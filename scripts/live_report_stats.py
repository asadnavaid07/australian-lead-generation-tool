import os
import sys
import json
import urllib.parse
from datetime import datetime
from pathlib import Path
import pg8000.native
from dotenv import load_dotenv

load_dotenv()

DB_URL = os.getenv("DATABASE_URL")
p = urllib.parse.urlparse(DB_URL)
pg = pg8000.native.Connection(user=p.username, password=p.password, host=p.hostname, port=p.port or 5432, database=p.path[1:], ssl_context=True)

# 1. Total leads & verified owners
total = pg.run("SELECT COUNT(*) FROM businesses;")[0][0]
owners_total = pg.run("SELECT COUNT(*) FROM businesses WHERE owner_verified = TRUE;")[0][0]
owners_abn = pg.run("SELECT COUNT(*) FROM businesses WHERE owner_verified = TRUE AND (owner_source ILIKE '%abr%' OR owner_source ILIKE '%abn%');")[0][0]
owners_web = pg.run("SELECT COUNT(*) FROM businesses WHERE owner_verified = TRUE AND (owner_source ILIKE '%website%' OR owner_source ILIKE '%llm%' OR owner_source ILIKE '%candidate%');")[0][0]
mobiles = pg.run("SELECT COUNT(*) FROM businesses WHERE has_mobile = TRUE;")[0][0]
emails = pg.run("SELECT COUNT(*) FROM businesses WHERE email_published IS NOT NULL;")[0][0]
enriched = pg.run("SELECT COUNT(*) FROM businesses WHERE lead_stage IN ('enriched', 'verified_owner');")[0][0]
prem_a = pg.run("SELECT COUNT(*) FROM businesses WHERE tier = 'Premium A';")[0][0]
prem_b = pg.run("SELECT COUNT(*) FROM businesses WHERE tier = 'Premium B';")[0][0]

# 2. Queue stats
q_done = pg.run("SELECT COUNT(*) FROM job_queue WHERE status = 'done';")[0][0]
q_pending = pg.run("SELECT COUNT(*) FROM job_queue WHERE status = 'pending';")[0][0]
q_leased = pg.run("SELECT COUNT(*) FROM job_queue WHERE status = 'leased';")[0][0]

# 3. Newest owners verified
newest_owners = pg.run("""
    SELECT o.id, b.business_name, o.display_name, o.role, o.source, o.evidence_quote, o.created_at
    FROM owners o
    JOIN businesses b ON b.id = o.business_id
    ORDER BY o.id DESC
    LIMIT 10;
""")

# 4. ABN Cache status
cache_dir = Path("data/abn_cache")
part1_file = cache_dir / "public_split_1_10.zip"
part1_part = cache_dir / "public_split_1_10.part"
part1_mb = (part1_file.stat().st_size / (1024*1024)) if part1_file.exists() else ((part1_part.stat().st_size / (1024*1024)) if part1_part.exists() else 0.0)

print("==================================================================")
print("   AUSTRALIAN LEAD ENRICHMENT & OWNER FINDING LIVE REPORT")
print(f"   Timestamp: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
print("==================================================================")
print(f"Total Leads in Neon:        {total:,}")
print(f"Enriched Leads:             {enriched:,}")
print(f"Authentic 04 AU Mobiles:    {mobiles:,} ({mobiles/total*100:.2f}%)")
print(f"Published Business Emails:  {emails:,} ({emails/total*100:.2f}%)")
print(f"Premium A Leads (Mob+Owner):{prem_a:,}")
print(f"Premium B Leads (Mob only): {prem_b:,}")
print("------------------------------------------------------------------")
print(f"Verified Owners Total:      {owners_total:,} ({owners_total/total*100:.2f}%)")
print(f"  └─ via ABN Register:      {owners_abn:,}")
print(f"  └─ via Website Crawl/LLM: {owners_web:,}")
print("------------------------------------------------------------------")
print(f"Enrichment Queue:           {q_done:,} done | {q_pending:,} pending | {q_leased:,} leased")
print(f"ABN Bulk Download:          {part1_mb:.1f} MB / 501.2 MB ({part1_mb/501.2*100:.1f}%)")
print("==================================================================")
print("10 NEWEST VERIFIED OWNERS FOUND:")
for o in newest_owners:
    q_str = f"\"{o[5][:75]}...\"" if o[5] else "[ABN Official Register Record]"
    print(f"  • {o[2]} ({o[3]}) - {o[1]}")
    print(f"    Source: {o[4]} | Quote: {q_str}")
print("==================================================================")

pg.close()
