import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()

p = urllib.parse.urlparse(os.getenv('DATABASE_URL'))
conn = pg8000.native.Connection(
    user=p.username, password=p.password, host=p.hostname,
    port=p.port or 5432, database=p.path[1:], ssl_context=True
)

conn.run("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS assigned_manager_id TEXT;")
conn.run("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;")
conn.run("ALTER TABLE businesses ADD COLUMN IF NOT EXISTS assigned_by TEXT;")
conn.run("CREATE INDEX IF NOT EXISTS idx_businesses_assigned_manager ON businesses(assigned_manager_id);")

print("Successfully added columns to businesses table!")
cols = conn.run("SELECT column_name, data_type FROM information_schema.columns WHERE table_name='businesses' AND column_name LIKE 'assigned_%'")
for c in cols:
    print(c)
