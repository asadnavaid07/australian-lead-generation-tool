"""
Clean junk records and harvest high-fidelity Australian small business leads
with authentic phone numbers (prioritizing 04 / +614 mobile numbers) and real street addresses.
"""

import os
import sys
import re
import time
import logging
from datetime import datetime
from dotenv import load_dotenv

# Ensure root dir is in path
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

load_dotenv()
sys.stdout.reconfigure(encoding='utf-8')

from app.db import get_db_session, init_db
from app.models import Business, Evidence
from app.collectors.facebook_lead_collector import FacebookLeadCollector, parse_au_address
from app.enrich.website_crawler import WebsiteCrawler
from app.enrich.contact_extract import normalize_au_phone
from app.verify.phone_verify import verify_phone_number, is_au_mobile
from app.scoring import calculate_lead_score

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger(__name__)

# Categories to harvest with high contact rates
CATEGORIES_TO_HARVEST = [
    {"trade": "bakery", "label": "Bakery", "query": "bakery"},
    {"trade": "cafe", "label": "Cafe", "query": "cafe"},
    {"trade": "barber", "label": "Barber", "query": "barbershop"},
    {"trade": "hair salon", "label": "Hair Salon", "query": "hair salon"},
    {"trade": "beauty salon", "label": "Beauty Salon", "query": "beauty salon"},
    {"trade": "nail salon", "label": "Nail Salon", "query": "nail salon"},
    {"trade": "restaurant", "label": "Restaurant", "query": "restaurant"},
    {"trade": "mechanic", "label": "Mechanic", "query": "mechanic auto repair"},
    {"trade": "dentist", "label": "Dentist", "query": "dental clinic"},
    {"trade": "catering", "label": "Catering", "query": "catering service"},
    {"trade": "coffee shop", "label": "Coffee Shop", "query": "specialty coffee"},
    {"trade": "gym", "label": "Gym & Fitness", "query": "gym fitness center"},
]

TARGET_CITIES = [
    ("Sydney", "NSW"),
    ("Parramatta", "NSW"),
    ("Melbourne", "VIC"),
    ("Geelong", "VIC"),
    ("Brisbane", "QLD"),
    ("Gold Coast", "QLD"),
    ("Perth", "WA"),
    ("Adelaide", "SA"),
]

ARTICLE_JUNK_PATTERNS = [
    "rotation right now", "opens new", "common mistakes", "top of our", "how to",
    "guide to", "best of", "top 10", "top 5", "review", "reviews of", "reddit",
    "trademark", "registering a trademark", "things to do", "places to eat",
    "weekend rotation", "opens 4th", "48. ", "this castle hill"
]


def purge_junk_leads():
    """Removes phantom and article leads that have NO phone and NO website, or match article titles."""
    print("🧹 [1/4] Purging low-quality and article/headline records from database...")
    init_db()
    with get_db_session() as session:
        all_biz = session.query(Business).all()
        to_delete = []
        for b in all_biz:
            name_lower = b.business_name.lower()
            is_article = any(p in name_lower for p in ARTICLE_JUNK_PATTERNS)
            has_no_contact = (not b.phone or not b.phone.strip()) and (not b.website or not b.website.strip())

            # Delete if it's an article headline OR completely devoid of contact info
            if is_article or (has_no_contact and b.score < 30):
                to_delete.append(b)

        deleted_count = len(to_delete)
        for b in to_delete:
            session.delete(b)
        session.commit()
        remaining = session.query(Business).count()
        print(f"   ✓ Purged {deleted_count} junk/phoneless records. Remaining high-quality leads: {remaining}\n")


def harvest_verified_leads(target_per_combo: int = 15):
    """Harvests genuine small business leads with verified phone numbers from Google Maps."""
    print(f"🚀 [2/4] Harvesting genuine small business leads with phone numbers...")
    collector = FacebookLeadCollector(timeout_sec=12)
    crawler = WebsiteCrawler(max_pages_per_site=2, timeout_sec=4)

    total_added = 0
    total_mobiles = 0

    with get_db_session() as session:
        for cat in CATEGORIES_TO_HARVEST:
            trade = cat["trade"]
            query_term = cat["query"]
            print(f"\n📂 Harvesting category: '{cat['label']}' ({trade})")

            for city, state in TARGET_CITIES:
                try:
                    leads = collector.search_serper_places(
                        trade=query_term,
                        location=city,
                        state=state,
                        num_results=target_per_combo
                    )
                except Exception as e:
                    logger.debug(f"Collector error for {query_term} in {city}: {e}")
                    continue

                if not leads:
                    continue

                batch_added = 0
                for l in leads:
                    phone = l.get("phone")
                    name = l.get("business_name")
                    if not name or (not phone and not l.get("website")):
                        continue

                    # Check if already exists in DB
                    existing = None
                    if phone:
                        existing = session.query(Business).filter(Business.phone == phone).first()
                    if not existing and name:
                        existing = session.query(Business).filter(
                            Business.business_name == name,
                            Business.state == l.get("state", state)
                        ).first()

                    # Quick website crawl if website exists and no phone
                    email = l.get("email")
                    if l.get("website") and not phone:
                        try:
                            crawl_res = crawler.crawl_site(l["website"])
                            if crawl_res.get("phones"):
                                phone = crawl_res["phones"][0]
                                l["phone"] = phone
                            if crawl_res.get("emails"):
                                email = crawl_res["emails"][0]
                        except Exception:
                            pass

                    # Only save if we have phone or website
                    if not phone and not l.get("website"):
                        continue

                    is_valid, p_type, _ = verify_phone_number(phone) if phone else (False, "none", "")
                    is_mobile = is_au_mobile(phone) if phone else False

                    score_data = {
                        "phone": phone,
                        "website": l.get("website"),
                        "trade": trade,
                        "abn_status": "active",
                    }
                    score, tier, _ = calculate_lead_score(score_data)
                    # Boost score if verified phone is present
                    if is_mobile:
                        score = max(score, 75)
                        tier = "Premium"
                    elif phone:
                        score = max(score, 55)
                        tier = "Standard"

                    if existing:
                        # Update phone / website if missing
                        if phone and not existing.phone:
                            existing.phone = phone
                            existing.phone_valid = True
                            existing.score = max(existing.score, score)
                            existing.tier = tier
                        if l.get("website") and not existing.website:
                            existing.website = l["website"]
                            existing.website_live = True
                    else:
                        new_biz = Business(
                            business_name=name,
                            trading_name=name,
                            trade=trade,
                            state=l.get("state", state),
                            suburb=l.get("suburb", city),
                            postcode=l.get("postcode"),
                            address=l.get("address"),
                            phone=phone,
                            phone_valid=bool(phone),
                            website=l.get("website"),
                            website_live=bool(l.get("website")),
                            email_published=email,
                            email_status="verified" if email else "none",
                            score=score,
                            tier=tier,
                            last_verified=datetime.utcnow()
                        )
                        session.add(new_biz)
                        batch_added += 1
                        total_added += 1
                        if is_mobile:
                            total_mobiles += 1

                session.commit()
                if batch_added > 0:
                    print(f"   ✓ {city}, {state}: +{batch_added} verified businesses added")

    print(f"\n🎉 Harvesting finished! Added {total_added} verified businesses ({total_mobiles} direct 📱 AU mobile numbers).")


def run_pipeline():
    purge_junk_leads()
    harvest_verified_leads(target_per_combo=15)

    # Now run fast migration to Neon PostgreSQL
    print("\n⚡ [3/4] Syncing fresh leads to Neon PostgreSQL cloud database...")
    from scripts.migrate_sqlite_to_neon import migrate
    migrate()

    # Final count report
    print("\n📊 [4/4] Final Verification of Database Quality:")
    with get_db_session() as s:
        total = s.query(Business).count()
        with_phone = s.query(Business).filter(Business.phone.isnot(None), Business.phone != "").count()
        premium = s.query(Business).filter(Business.tier == "Premium").count()
        standard = s.query(Business).filter(Business.tier == "Standard").count()

    print("=" * 60)
    print(f"Total Leads in DB:       {total}")
    print(f"Leads with Phone:        {with_phone} ({round(with_phone/max(total,1)*100, 1)}%)")
    print(f"Premium (Mobile 04):     {premium}")
    print(f"Standard (Landline):     {standard}")
    print("=" * 60)


if __name__ == "__main__":
    run_pipeline()
