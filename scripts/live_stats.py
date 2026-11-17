import os, urllib.parse, pg8000.native
from dotenv import load_dotenv

load_dotenv()
db_url = os.getenv("DATABASE_URL")
parsed = urllib.parse.urlparse(db_url)
conn = pg8000.native.Connection(
    user=parsed.username,
    password=parsed.password,
    host=parsed.hostname,
    port=parsed.port or 5432,
    database=parsed.path[1:],
    ssl_context=True,
)
total = conn.run("SELECT COUNT(*) FROM businesses;")[0][0]
phones = conn.run("SELECT COUNT(*) FROM businesses WHERE phone_e164 IS NOT NULL;")[0][0]
mobiles = conn.run("SELECT COUNT(*) FROM businesses WHERE has_mobile = TRUE;")[0][0]
emails = conn.run("SELECT COUNT(*) FROM businesses WHERE email_published IS NOT NULL;")[0][0]
prem_a = conn.run("SELECT COUNT(*) FROM businesses WHERE tier = 'Premium A';")[0][0]
prem_b = conn.run("SELECT COUNT(*) FROM businesses WHERE tier = 'Premium B';")[0][0]
standard = conn.run("SELECT COUNT(*) FROM businesses WHERE tier = 'Standard';")[0][0]

print("======================================================")
print("     AUSLEADS LIVE DATABASE SNAPSHOT (NEON POSTGRES)  ")
print("======================================================")
print(f" Total Real Leads : {total}")
print(f" Verified Phones  : {phones}")
print(f" AU Mobiles (04xx): {mobiles}")
print(f" Published Emails : {emails}")
print(f" Premium A Tier   : {prem_a}")
print(f" Premium B Tier   : {prem_b}")
print(f" Standard Tier    : {standard}")
print("======================================================")
