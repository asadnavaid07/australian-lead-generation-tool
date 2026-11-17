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

print("=== CHECKING FOR DUPLICATES IN NEON DATABASE ===")

# 1. Duplicate phone_e164
dup_phones = conn.run("""
    SELECT phone_e164, COUNT(*) 
    FROM businesses 
    WHERE phone_e164 IS NOT NULL 
    GROUP BY phone_e164 
    HAVING COUNT(*) > 1 
    ORDER BY COUNT(*) DESC 
    LIMIT 5;
""")
print(f"Duplicate phone numbers found: {len(dup_phones)}")
for p in dup_phones:
    print(f"  Phone {p[0]}: {p[1]} occurrences")

# 2. Duplicate clean domains
dup_domains = conn.run("""
    SELECT domain, COUNT(*) 
    FROM businesses 
    WHERE domain IS NOT NULL 
    GROUP BY domain 
    HAVING COUNT(*) > 1 
    ORDER BY COUNT(*) DESC 
    LIMIT 5;
""")
print(f"Duplicate domains found: {len(dup_domains)}")
for d in dup_domains:
    print(f"  Domain {d[0]}: {d[1]} occurrences")

# 3. Duplicate ABNs
dup_abns = conn.run("""
    SELECT abn, COUNT(*) 
    FROM businesses 
    WHERE abn IS NOT NULL 
    GROUP BY abn 
    HAVING COUNT(*) > 1 
    ORDER BY COUNT(*) DESC 
    LIMIT 5;
""")
print(f"Duplicate ABNs found: {len(dup_abns)}")
for a in dup_abns:
    print(f"  ABN {a[0]}: {a[1]} occurrences")

# 4. Duplicate (business_name, state, suburb)
dup_names = conn.run("""
    SELECT LOWER(business_name), state, COUNT(*) 
    FROM businesses 
    GROUP BY LOWER(business_name), state 
    HAVING COUNT(*) > 1 
    ORDER BY COUNT(*) DESC 
    LIMIT 5;
""")
print(f"Duplicate Business Name + State found: {len(dup_names)}")
for n in dup_names:
    print(f"  Name '{n[0]}' in {n[1]}: {n[2]} occurrences")

rows = conn.run("SELECT id, business_name, phone_e164, website, state, suburb FROM businesses WHERE LOWER(business_name) IN ('syd city glass', 'sydney plumber', 'the local guys');")
print("\n--- Details of Same-Name Businesses ---")
for r in rows:
    print(f"ID #{r[0]}: Name='{r[1]}' | Phone={r[2]} | Website={r[3]} | Loc={r[5]}, {r[4]}")
