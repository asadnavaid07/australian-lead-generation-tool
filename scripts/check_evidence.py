import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()

p = urllib.parse.urlparse(os.getenv('DATABASE_URL'))
conn = pg8000.native.Connection(
    user=p.username, password=p.password, host=p.hostname,
    port=p.port or 5432, database=p.path[1:], ssl_context=True
)

cols = conn.run("SELECT column_name, data_type FROM information_schema.columns WHERE table_name='evidence' ORDER BY ordinal_position")
print("Evidence columns:")
for c in cols:
    print(f"  {c[0]} ({c[1]})")

sample = conn.run("SELECT * FROM evidence LIMIT 2")
print("Evidence sample:", sample)

b_sample = conn.run("SELECT id, business_name, trade, suburb, state, tier, score, phone_e164, email_published, owner_name_full, owner_role, trust_level FROM businesses WHERE owner_name_full IS NOT NULL LIMIT 2")
print("\nBusiness sample with owner:")
for b in b_sample:
    print(b)
