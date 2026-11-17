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
cols = conn.run(
    "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'businesses' ORDER BY ordinal_position;"
)
for c in cols:
    print(f"{c[0]}: {c[1]}")
