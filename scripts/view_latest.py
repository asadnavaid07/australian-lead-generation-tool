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
rows = conn.run(
    "SELECT id, business_name, trade, state, phone_e164, email_published, website, tier, score FROM businesses ORDER BY id DESC LIMIT 10;"
)
print("--- LATEST 10 LEADS IN NEON SERVERLESS POSTGRES ---")
for r in rows:
    print(f"#{r[0]} | {r[1]} | {r[2]} ({r[3]}) | Phone: {r[4]} | Email: {r[5]} | Tier: {r[7]} | Score: {r[8]}")
