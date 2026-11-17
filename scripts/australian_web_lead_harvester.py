import os
import sys
import re
import json
import time
import socket
import logging
import urllib.parse
import subprocess
from bs4 import BeautifulSoup
import pg8000.native
import dotenv

sys.path.insert(0, ".")
dotenv.load_dotenv()

if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from app.enrich.website_crawler import WebsiteCrawler
from app.verify.phone_verify import is_au_mobile, verify_phone_number
from app.enrich.founder_extract import validate_person_name
from app.resolve.entity_match import PLATFORM_DOMAIN_BLOCKLIST
from scripts.abn_bulk_stream import query_abn_api, query_abn_details, derive_display_name

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [WebHarvester] %(message)s"
)
logger = logging.getLogger("WebHarvester")

DIRECTORY_BLOCKLIST = PLATFORM_DOMAIN_BLOCKLIST.union({
    "yellowpages.com.au", "localsearch.com.au", "truelocal.com.au", "hipages.com.au",
    "oneflare.com.au", "serviceceeking.com.au", "airtasker.com", "gumtree.com.au",
    "facebook.com", "instagram.com", "linkedin.com", "twitter.com", "youtube.com",
    "whistleout.com.au", "productreview.com.au", "bark.com", "yelp.com.au",
    "finder.com.au", "canstar.com.au", "wix.com", "squarespace.com", "wordpress.com"
})

AU_TRADES = [
    ("electrician", "Electrician"),
    ("plumber", "Plumbing"),
    ("builder", "Building & Construction"),
    ("painter", "Painting Services"),
    ("carpenter", "Carpentry"),
    ("cleaner", "Commercial Cleaning"),
    ("mechanic", "Auto Repair & Mechanic"),
    ("roofer", "Roofing"),
    ("landscaper", "Landscaping"),
    ("tiler", "Tiling"),
    ("hvac", "Air Conditioning & HVAC"),
    ("pest control", "Pest Control"),
    ("locksmith", "Locksmith"),
    ("cafe", "Cafe & Bakery"),
    ("dentist", "Dental Clinic"),
]

AU_LOCATIONS = [
    ("Sydney", "NSW"),
    ("Melbourne", "VIC"),
    ("Brisbane", "QLD"),
    ("Perth", "WA"),
    ("Adelaide", "SA"),
    ("Gold Coast", "QLD"),
    ("Newcastle", "NSW"),
    ("Canberra", "ACT"),
    ("Wollongong", "NSW"),
    ("Geelong", "VIC"),
    ("Sunshine Coast", "QLD"),
    ("Hobart", "TAS"),
]

def get_pg_connection():
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        raise ValueError("DATABASE_URL missing in .env")
    p = urllib.parse.urlparse(db_url)
    return pg8000.native.Connection(
        user=p.username,
        password=p.password,
        host=p.hostname,
        port=p.port or 5432,
        database=p.path[1:],
        ssl_context=True,
    )

def escape_sql(val):
    if val is None:
        return "NULL"
    if isinstance(val, bool):
        return "TRUE" if val else "FALSE"
    if isinstance(val, (int, float)):
        return str(val)
    if isinstance(val, (list, dict)):
        s = json.dumps(val).replace("'", "''")
        return f"'{s}'"
    s = str(val).replace("'", "''")
    return f"'{s}'"

def search_australian_websites(trade: str, city: str, state: str) -> list[dict]:
    """Queries public web search for real Australian business homepages."""
    query = f"{trade} {city} {state} contact site:com.au"
    url = f"https://html.duckduckgo.com/html/?q={urllib.parse.quote(query)}"
    
    cmd = [
        "curl.exe", "-s", "-m", "10",
        "-A", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        url
    ]
    results = []
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=12)
        soup = BeautifulSoup(res.stdout, "html.parser")
        for r in soup.find_all("div", class_="result"):
            title_a = r.find("a", class_="result__a")
            url_a = r.find("a", class_="result__url")
            snip_a = r.find("a", class_="result__snippet")

            if not title_a or not title_a.get("href"):
                continue

            raw_href = title_a["href"]
            # Extract target URL from DuckDuckGo redirect
            target_url = None
            m = re.search(r"uddg=([^&]+)", raw_href)
            if m:
                target_url = urllib.parse.unquote(m.group(1))
            elif raw_href.startswith("http"):
                target_url = raw_href

            if not target_url or "com.au" not in target_url:
                continue

            # Check domain
            try:
                dom = urllib.parse.urlparse(target_url).netloc.lower().replace("www.", "")
            except Exception:
                continue

            if not dom or any(b in dom for b in DIRECTORY_BLOCKLIST):
                continue

            clean_title = title_a.get_text(strip=True)
            # Remove generic SEO suffixes like "| Sydney Electrician"
            biz_name = re.sub(r"\s*[\|\-–—]\s*(?:Sydney|Melbourne|Brisbane|Perth|Adelaide|Gold Coast|Licensed|Best|Top|24/7).*$", "", clean_title, flags=re.I).strip()
            if not biz_name or len(biz_name) < 3:
                biz_name = dom.split(".")[0].replace("-", " ").title()

            results.append({
                "business_name": biz_name,
                "website": target_url,
                "domain": dom,
                "city": city,
                "state": state,
                "trade": trade,
                "snippet": snip_a.get_text(strip=True) if snip_a else "",
            })
    except Exception as e:
        logger.warning(f"Search error for {trade} {city}: {e}")
    return results

def harvest_leads():
    pg = get_pg_connection()
    crawler = WebsiteCrawler(max_pages_per_site=3, timeout_sec=8, rate_limit_per_domain_sec=1.0)
    guid = os.getenv("ABN_GUID")

    logger.info("=== Australian Web Lead Harvester Started ===")
    logger.info("Discovering real Australian businesses across cities and trades...")

    total_leads_added = 0

    for trade, trade_label in AU_TRADES:
        for city, state in AU_LOCATIONS:
            logger.info(f"\n🔍 Searching for '{trade}' in {city}, {state}...")
            discovered_sites = search_australian_websites(trade, city, state)
            time.sleep(2.0)  # Polite search delay

            if not discovered_sites:
                logger.info(f"  No new sites found for {trade} in {city}.")
                continue

            logger.info(f"  Found {len(discovered_sites)} Australian business websites to crawl.")

            for item in discovered_sites:
                dom = item["domain"]
                site_url = item["website"]
                name = item["business_name"]

                # 1. Deduplication check in Neon
                exists = pg.run(f"SELECT id FROM businesses WHERE domain = {escape_sql(dom)};")
                if exists:
                    logger.info(f"  [Skip] Domain {dom} already exists in DB (ID: {exists[0][0]}).")
                    continue

                logger.info(f"  🕷️ Crawling {site_url} ({name})...")
                try:
                    crawl_res = crawler.crawl_site(site_url)
                except Exception as e:
                    logger.warning(f"    Crawl failed for {site_url}: {e}")
                    continue

                if not crawl_res.get("website_live"):
                    logger.info(f"    Website down or blocked robots: {site_url}")
                    continue

                # 2. Extract phones and detect AU mobiles
                best_mobile = None
                mobile_url = None
                best_phone = None
                phone_url = None

                evidence_items = crawl_res.get("evidence", [])
                for ph in crawl_res.get("phones", []):
                    is_valid, norm, ptype = verify_phone_number(ph)
                    if is_valid and norm:
                        src_url = site_url
                        for ev in evidence_items:
                            if ev.get("field") == "phone" and ev.get("value") == ph:
                                src_url = ev.get("source_url") or site_url
                                break
                        if ptype == "mobile" or is_au_mobile(norm):
                            best_mobile = norm
                            mobile_url = src_url
                            break
                        elif not best_phone:
                            best_phone = norm
                            phone_url = src_url

                # 3. Extract published email
                best_email = None
                email_url = None
                for em in crawl_res.get("emails", []):
                    if "@" in em and not any(em.endswith(ext) for ext in [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]):
                        src_url = site_url
                        for ev in evidence_items:
                            if ev.get("field") == "email" and ev.get("value") == em:
                                src_url = ev.get("source_url") or site_url
                                break
                        best_email = em
                        email_url = src_url
                        break

                # 4. Extract owner / founder quote if present in about text
                owner_full = None
                owner_disp = None
                owner_v = False
                about_text = crawl_res.get("about_text", "")
                if about_text:
                    m_founder = re.search(r"(?:founded|started|owned|managed|director|founder|co-founder)\s+by\s+([A-Z][a-zA-Z'\-]+(?:\s+[A-Z][a-zA-Z'\-]+){1,2})", about_text, re.I)
                    if m_founder:
                        cand_name = m_founder.group(1).strip()
                        if validate_person_name(cand_name):
                            owner_full = cand_name
                            owner_disp = derive_display_name(cand_name)
                            owner_v = True

                # 5. Query Government ABN Register to attach official ABN
                abn = None
                abn_entity_type = "Australian Proprietary Company"
                if guid:
                    try:
                        clean_query = re.sub(r"[^\w\s]", " ", name).strip()
                        abn_results = query_abn_api(clean_query, guid, max_results=3)
                        if abn_results:
                            top_abn = abn_results[0]
                            if top_abn.get("IsCurrent"):
                                abn = top_abn.get("Abn")
                                details = query_abn_details(abn, guid)
                                if details.get("EntityTypeName"):
                                    abn_entity_type = details["EntityTypeName"]
                                if not owner_full and details.get("EntityTypeCode") == "IND" and details.get("EntityName"):
                                    owner_full = details["EntityName"]
                                    owner_disp = derive_display_name(owner_full)
                                    owner_v = True
                    except Exception as e:
                        logger.debug(f"ABN match error: {e}")

                # 6. Score & Tier
                has_mob = bool(best_mobile)
                tier = "Low"
                score = 25
                if has_mob and owner_v:
                    tier = "Premium A"
                    score = 90
                elif has_mob:
                    tier = "Premium B"
                    score = 75
                elif best_phone or best_email:
                    tier = "Standard"
                    score = 50

                lead_stage = "verified_owner" if owner_v else ("enriched" if (has_mob or best_phone or best_email) else "discovered")
                phone_final = best_mobile or best_phone
                phone_type_final = "mobile" if best_mobile else ("landline" if best_phone else None)

                # 7. Insert complete lead into Neon Postgres
                insert_sql = f"""
                    INSERT INTO businesses (
                        abn, lead_stage, trust_level, business_name, entity_type,
                        state, suburb, trade, website, domain, website_live,
                        phone_e164, phone_type, has_mobile, email_published, email_status,
                        owner_name_full, owner_display_name, owner_verified,
                        score, tier, source_names, last_enriched_at
                    ) VALUES (
                        {escape_sql(abn)},
                        {escape_sql(lead_stage)},
                        'high',
                        {escape_sql(name)},
                        {escape_sql(abn_entity_type)},
                        {escape_sql(state)},
                        {escape_sql(city)},
                        {escape_sql(trade)},
                        {escape_sql(site_url)},
                        {escape_sql(dom)},
                        TRUE,
                        {escape_sql(phone_final)},
                        {escape_sql(phone_type_final)},
                        {has_mob},
                        {escape_sql(best_email)},
                        {escape_sql('published' if best_email else None)},
                        {escape_sql(owner_full)},
                        {escape_sql(owner_disp)},
                        {owner_v},
                        {score},
                        {escape_sql(tier)},
                        ARRAY['web_search_crawler', 'abr_register']::text[],
                        CURRENT_TIMESTAMP
                    )
                    RETURNING id;
                """
                try:
                    res = pg.run(insert_sql)
                    biz_id = res[0][0]
                    total_leads_added += 1

                    # Save Evidence
                    if best_mobile:
                        pg.run(f"INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence) VALUES ({biz_id}, 'phone', {escape_sql(best_mobile)}, 'website_crawler', {escape_sql(mobile_url)}, 0.95);")
                    elif best_phone:
                        pg.run(f"INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence) VALUES ({biz_id}, 'phone', {escape_sql(best_phone)}, 'website_crawler', {escape_sql(phone_url)}, 0.90);")

                    if best_email:
                        pg.run(f"INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence) VALUES ({biz_id}, 'email', {escape_sql(best_email)}, 'website_crawler', {escape_sql(email_url)}, 0.95);")

                    if owner_disp:
                        pg.run(f"INSERT INTO owners (business_id, name_full, display_name, role, source, verified) VALUES ({biz_id}, {escape_sql(owner_full)}, {escape_sql(owner_disp)}, 'Owner / Founder', 'website_about', {owner_v});")

                    logger.info(f"  ⭐ [ADDED LEAD #{biz_id}] {name} ({city}, {state}) | Tier: {tier} | Mobile: {best_mobile or '—'} | Email: {best_email or '—'} | Owner: {owner_disp or '—'}")
                except Exception as e:
                    logger.warning(f"Error inserting {name}: {e}")

    logger.info(f"=== Harvesting Cycle Complete. Total Leads Added: {total_leads_added} ===")

if __name__ == "__main__":
    harvest_leads()
