import os, sys, json, urllib.parse, pg8000.native
sys.path.insert(0, ".")
from dotenv import load_dotenv
from app.scoring import calculate_lead_score
from app.verify.phone_verify import is_au_mobile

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

rows = conn.run("""
    SELECT id, business_name, phone_e164, email_published, website, abn, abn_status, owner_verified, has_mobile, entity_type, owner_display_name
    FROM businesses
    WHERE score = 0;
""")

print(f"Recalculating scores for {len(rows)} leads...")
for r in rows:
    biz_id = r[0]
    phone = r[2]
    email = r[3]
    web = r[4]
    abn = r[5]
    abn_status = r[6]
    owner_v = r[7]
    has_mob = r[8] or (phone and is_au_mobile(phone))
    entity_t = r[9]
    owner_disp = r[10]

    biz_obj = {
        "has_mobile": has_mob,
        "personal_mobile": has_mob,
        "owner_verified": owner_v,
        "founder_name": owner_disp,
        "entity_type": entity_t,
        "email_valid": bool(email),
        "email_status": "valid" if email else None,
        "email_published": email,
        "phone_e164": phone,
        "phone_valid": bool(phone),
        "website": web,
        "website_live": bool(web),
        "abn_status": abn_status,
        "abn": abn,
        "evidence": ([{"source_name": "google_maps", "field": "phone_e164"}] if phone else []) +
                    ([{"source_name": "abr_register", "field": "phone_e164"}] if abn else []),
    }
    score, tier, _ = calculate_lead_score(biz_obj)
    tier_esc = f"'{tier}'"
    conn.run(f"UPDATE businesses SET score = {score}, tier = {tier_esc}, has_mobile = {'TRUE' if has_mob else 'FALSE'} WHERE id = {biz_id};")

print("Recalculation complete!")
