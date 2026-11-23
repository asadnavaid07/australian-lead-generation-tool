import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()

p = urllib.parse.urlparse(os.getenv('DATABASE_URL'))
conn = pg8000.native.Connection(
    user=p.username, password=p.password, host=p.hostname,
    port=p.port or 5432, database=p.path[1:], ssl_context=True
)

res = conn.run("SELECT count(*) FROM businesses WHERE 'serper' = ANY(source_names);")
print("Leads with 'serper' in source_names:", res[0][0])

res2 = conn.run("SELECT count(*) FROM businesses WHERE 'google_maps' = ANY(source_names);")
print("Leads with 'google_maps' in source_names:", res2[0][0])

res3 = conn.run("SELECT count(*) FROM businesses WHERE 'google_snippet:facebook' = ANY(source_names);")
print("Leads with 'google_snippet:facebook' in source_names:", res3[0][0])

total = conn.run("SELECT count(*) FROM businesses;")[0][0]
print(f"Total businesses in DB: {total:,}")
