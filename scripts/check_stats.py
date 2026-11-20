import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()

p = urllib.parse.urlparse(os.getenv('DATABASE_URL'))
conn = pg8000.native.Connection(
    user=p.username, password=p.password, host=p.hostname,
    port=p.port or 5432, database=p.path[1:], ssl_context=True
)

total      = conn.run("SELECT count(*) FROM businesses")[0][0]
mobiles    = conn.run("SELECT count(*) FROM businesses WHERE has_mobile = TRUE")[0][0]
emails     = conn.run("SELECT count(*) FROM businesses WHERE email_published IS NOT NULL")[0][0]
owners     = conn.run("SELECT count(*) FROM businesses WHERE owner_verified = TRUE")[0][0]
prem_b     = conn.run("SELECT count(*) FROM businesses WHERE lead_stage = 'Premium B'")[0][0]
prem_a     = conn.run("SELECT count(*) FROM businesses WHERE lead_stage = 'Premium A'")[0][0]
last24h    = conn.run("SELECT count(*) FROM businesses WHERE created_at >= NOW() - INTERVAL '24 hours'")[0][0]
states     = conn.run("SELECT state, count(*) FROM businesses GROUP BY state ORDER BY count(*) DESC LIMIT 8")
niches     = conn.run("SELECT trade, count(*) FROM businesses GROUP BY trade ORDER BY count(*) DESC LIMIT 10")
trust_low  = conn.run("SELECT count(*) FROM businesses WHERE trust_level = 'low'")[0][0]
trust_med  = conn.run("SELECT count(*) FROM businesses WHERE trust_level = 'medium'")[0][0]
trust_high = conn.run("SELECT count(*) FROM businesses WHERE trust_level = 'high'")[0][0]

print(f"Total Leads       : {total:,}")
print(f"AU 04 Mobiles     : {mobiles:,}  ({mobiles/total*100:.1f}%)")
print(f"Business Emails   : {emails:,}  ({emails/total*100:.1f}%)")
print(f"Verified Owners   : {owners:,}  ({owners/total*100:.1f}%)")
print(f"Premium A         : {prem_a:,}")
print(f"Premium B         : {prem_b:,}")
print(f"Added last 24h    : {last24h:,}")
print(f"Trust: High={trust_high:,} | Medium={trust_med:,} | Low={trust_low:,}")
print(f"\nTop States:")
for row in states:
    print(f"  {row[0]}: {row[1]:,}")
print(f"\nTop 10 Niches:")
for row in niches:
    print(f"  {row[0]}: {row[1]:,}")
