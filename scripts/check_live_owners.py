import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()
db_url = os.getenv('DATABASE_URL')
p = urllib.parse.urlparse(db_url)
pg = pg8000.native.Connection(user=p.username, password=p.password, host=p.hostname, port=p.port or 5432, database=p.path[1:], ssl_context=True)

owners = pg.run("SELECT id, business_id, display_name, role, source, evidence_quote FROM owners ORDER BY id DESC LIMIT 10;")
print(f"Total verified owners in owners table: {len(owners)}")
for o in owners:
    print(f"  #{o[0]} Biz {o[1]}: {o[2]} ({o[3]}) via {o[4]}")
    print(f"     Quote: {o[5][:90] if o[5] else 'N/A'}")

total_v = pg.run("SELECT COUNT(*) FROM businesses WHERE owner_verified = TRUE;")[0][0]
total_biz = pg.run("SELECT COUNT(*) FROM businesses;")[0][0]
print(f"\nTotal businesses: {total_biz:,} | Owner Verified: {total_v:,} ({total_v/total_biz*100:.2f}%)")

pg.close()
