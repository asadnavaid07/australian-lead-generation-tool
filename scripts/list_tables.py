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
tables = conn.run(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;"
)
for t in tables:
    name = t[0]
    count = conn.run(f"SELECT COUNT(*) FROM {name};")[0][0]
    print(f"{name}: {count} rows")
