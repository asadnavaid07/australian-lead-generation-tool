import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()

p = urllib.parse.urlparse(os.getenv('DATABASE_URL'))
conn = pg8000.native.Connection(
    user=p.username, password=p.password, host=p.hostname,
    port=p.port or 5432, database=p.path[1:], ssl_context=True
)

tables = conn.run("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")
print("Tables in public schema:")
for t in tables:
    name = t[0]
    cnt = conn.run(f"SELECT count(*) FROM {name}")[0][0]
    print(f"  {name}: {cnt} rows")

print("\nColumns in businesses:")
b_cols = conn.run("SELECT column_name, data_type FROM information_schema.columns WHERE table_name='businesses' ORDER BY ordinal_position")
for c in b_cols:
    print(f"  {c[0]} ({c[1]})")

