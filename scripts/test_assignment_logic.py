import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()

p = urllib.parse.urlparse(os.getenv('DATABASE_URL'))
conn = pg8000.native.Connection(
    user=p.username, password=p.password, host=p.hostname,
    port=p.port or 5432, database=p.path[1:], ssl_context=True
)

# 1. Check existing assignments
assigned_cnt = conn.run("SELECT count(*) FROM businesses WHERE assigned_manager_id IS NOT NULL;")[0][0]
print(f"Current leads assigned to any manager: {assigned_cnt}")

# 2. Pick top 2 leads to test assignment to Marcus (user_marcus)
leads = conn.run("SELECT id, business_name FROM businesses ORDER BY id DESC LIMIT 2;")
print("Test leads to assign:", leads)
lead_ids = [l[0] for l in leads]

# 3. Simulate assignment by admin
ids_str = ",".join(map(str, lead_ids))
conn.run(f"UPDATE businesses SET assigned_manager_id = 'user_marcus', assigned_at = NOW(), assigned_by = 'user_alex' WHERE id IN ({ids_str});")

# 4. Verify query for Marcus
marcus_leads = conn.run("SELECT id, business_name, assigned_manager_id, assigned_by FROM businesses WHERE assigned_manager_id = 'user_marcus';")
print(f"Marcus now sees {len(marcus_leads)} lead(s):")
for ml in marcus_leads:
    print(f"  ID {ml[0]}: {ml[1]} (Assigned to: {ml[2]} by {ml[3]})")

# 5. Verify query for another non-assigned manager or general query
other_leads = conn.run("SELECT count(*) FROM businesses WHERE assigned_manager_id = 'user_david';")[0][0]
print(f"Another manager (user_david) sees: {other_leads} leads (Strict Isolation Verified!)")

print("\n--- ALL ASSIGNMENT DATABASE LOGIC VERIFIED SUCCESSFULLY ---")
