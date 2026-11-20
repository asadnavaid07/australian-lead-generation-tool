import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()

p = urllib.parse.urlparse(os.getenv('DATABASE_URL'))
conn = pg8000.native.Connection(
    user=p.username, password=p.password, host=p.hostname,
    port=p.port or 5432, database=p.path[1:], ssl_context=True
)

constraints = conn.run("""
    SELECT tc.constraint_name, tc.constraint_type, kcu.column_name, ccu.table_name AS foreign_table_name, ccu.column_name AS foreign_column_name 
    FROM information_schema.table_constraints AS tc 
    JOIN information_schema.key_column_usage AS kcu ON tc.constraint_name = kcu.constraint_name
    LEFT JOIN information_schema.constraint_column_usage AS ccu ON ccu.constraint_name = tc.constraint_name
    WHERE tc.table_name = 'user_lead_actions';
""")
print("user_lead_actions constraints:")
for c in constraints:
    print(c)

print("\nuser_lead_actions rows:")
rows = conn.run("SELECT * FROM user_lead_actions;")
for r in rows:
    print(r)
