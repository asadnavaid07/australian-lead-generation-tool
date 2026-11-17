import os
import urllib.parse
import pg8000.native
import dotenv

dotenv.load_dotenv()
p = urllib.parse.urlparse(os.getenv("DATABASE_URL"))
conn = pg8000.native.Connection(
    user=p.username,
    password=p.password,
    host=p.hostname,
    port=p.port or 5432,
    database=p.path[1:],
    ssl_context=True
)

total = conn.run("SELECT COUNT(*) FROM businesses;")[0][0]
base = conn.run("SELECT COUNT(*) FROM businesses WHERE lead_stage = 'base';")[0][0]
enriched = conn.run("SELECT COUNT(*) FROM businesses WHERE lead_stage IN ('enriched', 'verified_owner');")[0][0]
prem_a = conn.run("SELECT COUNT(*) FROM businesses WHERE tier = 'Premium A';")[0][0]
prem_b = conn.run("SELECT COUNT(*) FROM businesses WHERE tier = 'Premium B';")[0][0]
mobiles = conn.run("SELECT COUNT(*) FROM businesses WHERE has_mobile = true;")[0][0]
emails = conn.run("SELECT COUNT(*) FROM businesses WHERE email_published IS NOT NULL;")[0][0]
owners_count = conn.run("SELECT COUNT(*) FROM owners;")[0][0]
jobs_pending = conn.run("SELECT COUNT(*) FROM job_queue WHERE status = 'pending';")[0][0]
jobs_done = conn.run("SELECT COUNT(*) FROM job_queue WHERE status = 'done';")[0][0]

print(f"Neon Live Counts:")
print(f"  Total Leads:      {total}")
print(f"  Base Leads:       {base}")
print(f"  Enriched Leads:   {enriched}")
print(f"  Premium A Leads:  {prem_a}")
print(f"  Premium B Leads:  {prem_b}")
print(f"  AU Mobile Phones: {mobiles}")
print(f"  Published Emails: {emails}")
print(f"  Owners Verified:  {owners_count}")
print(f"  Jobs Pending:     {jobs_pending}")
print(f"  Jobs Completed:   {jobs_done}")

conn.close()
