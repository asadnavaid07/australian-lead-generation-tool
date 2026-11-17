import sys
import os
from pathlib import Path
from datetime import datetime

# Ensure root is in sys.path and UTF-8 output on Windows
root_dir = Path(__file__).resolve().parent.parent
if str(root_dir) not in sys.path:
    sys.path.insert(0, str(root_dir))

if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from dotenv import load_dotenv
load_dotenv()

import logging
import argparse
import time
from app.db import get_db_session, init_db, load_config
from app.models import Business, Evidence
from app.collectors.facebook_lead_collector import FacebookLeadCollector
from app.collectors.abr_discovery import ABRDiscoveryCollector
from app.resolve.entity_match import resolve_and_deduplicate
from app.verify.phone_verify import verify_phone_number, is_au_mobile
from app.scoring import calculate_lead_score
from app.export import export_leads

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("mass_lead_gen.log", encoding="utf-8"),
    ]
)
logger = logging.getLogger("MassLeadGen")

# Comprehensive Australian Small Business Categories across industries
ALL_SMALL_BUSINESS_CATEGORIES = [
    # ☕ Food, Beverage & Hospitality
    {"trade": "cafe", "label": "Cafe"},
    {"trade": "restaurant", "label": "Restaurant"},
    {"trade": "bakery", "label": "Bakery & Patisserie"},
    {"trade": "coffee shop", "label": "Coffee Shop"},
    {"trade": "catering", "label": "Catering Service"},

    # ✂️ Personal Care, Beauty & Wellness
    {"trade": "barber", "label": "Barber Shop"},
    {"trade": "hair salon", "label": "Hairdressing Salon"},
    {"trade": "beauty salon", "label": "Beauty & Skin Clinic"},
    {"trade": "nail salon", "label": "Nail Salon"},
    {"trade": "day spa", "label": "Massage & Day Spa"},

    # 🏋️ Fitness & Recreation
    {"trade": "gym", "label": "Gym & Fitness Centre"},
    {"trade": "personal trainer", "label": "Personal Training Studio"},
    {"trade": "yoga studio", "label": "Yoga & Pilates Studio"},

    # 🩺 Health & Allied Care
    {"trade": "dentist", "label": "Dental Clinic"},
    {"trade": "physiotherapist", "label": "Physiotherapy Clinic"},
    {"trade": "chiropractor", "label": "Chiropractic Clinic"},

    # 💼 Professional & Business Services
    {"trade": "accountant", "label": "Accounting & Tax Services"},
    {"trade": "bookkeeper", "label": "Bookkeeping Service"},
    {"trade": "real estate", "label": "Real Estate Agency"},
    {"trade": "mortgage broker", "label": "Mortgage Broker"},

    # 🧹 Cleaning, Home & Commercial Maintenance
    {"trade": "cleaning", "label": "Commercial & Home Cleaning"},
    {"trade": "carpet cleaning", "label": "Carpet & Upholstery Cleaning"},
    {"trade": "pest control", "label": "Pest Control Services"},
    {"trade": "removalist", "label": "Removalist & Moving Services"},
    {"trade": "locksmith", "label": "Locksmith Services"},

    # 🐾 Pet Care & Veterinary
    {"trade": "dog groomer", "label": "Dog Grooming & Pet Care"},
    {"trade": "vet clinic", "label": "Veterinary Clinic"},

    # 🚗 Automotive & Mechanical
    {"trade": "mechanic", "label": "Auto Mechanic & Service"},
    {"trade": "auto electrician", "label": "Auto Electrician"},
    {"trade": "panel beater", "label": "Smash Repairs & Panel Beating"},
    {"trade": "car detailing", "label": "Car Detailing & Wash"},
    {"trade": "tyre shop", "label": "Tyre & Wheel Service"},

    # 🔨 Trades & Construction
    {"trade": "electrician", "label": "Electrical Contractor"},
    {"trade": "plumber", "label": "Plumbing & Gas Fitting"},
    {"trade": "painter", "label": "Painting & Decorating"},
    {"trade": "builder", "label": "Builder & Renovations"},
    {"trade": "landscaper", "label": "Landscaping & Gardening"},
    {"trade": "roofer", "label": "Roofing & Guttering"},
]

AU_STATES = ["NSW", "VIC", "QLD", "WA", "SA"]


def persist_leads_to_db(golden_records: list) -> int:
    """Inserts or updates golden records into SQLite database."""
    saved_count = 0
    with get_db_session() as session:
        for lead in golden_records:
            try:
                # Check existing by phone or business_name + state
                existing = None
                if lead.get("phone"):
                    existing = session.query(Business).filter(Business.phone == lead["phone"]).first()
                if not existing and lead.get("business_name") and lead.get("state"):
                    existing = session.query(Business).filter(
                        Business.business_name == lead["business_name"],
                        Business.state == lead["state"],
                    ).first()

                if existing:
                    # Update existing record
                    existing.score = lead.get("score", existing.score)
                    existing.tier = lead.get("tier", existing.tier)
                    existing.last_verified = datetime.utcnow()
                    if lead.get("phone") and not existing.phone:
                        existing.phone = lead["phone"]
                    if lead.get("website") and not existing.website:
                        existing.website = lead["website"]
                    if lead.get("abn") and not existing.abn:
                        existing.abn = lead["abn"]
                        existing.abn_status = lead.get("abn_status")
                    if lead.get("founder_name") and not existing.founder_name:
                        existing.founder_name = lead["founder_name"]
                        existing.founder_role = lead.get("founder_role")
                else:
                    # Create new business record
                    biz = Business(
                        business_name=lead["business_name"],
                        trading_name=lead.get("trading_name"),
                        abn=lead.get("abn"),
                        abn_status=lead.get("abn_status"),
                        entity_type=lead.get("entity_type"),
                        trade=lead.get("trade", "small business"),
                        state=lead.get("state", "NSW"),
                        suburb=lead.get("suburb"),
                        postcode=lead.get("postcode"),
                        address=lead.get("address"),
                        phone=lead.get("phone"),
                        phone_valid=lead.get("phone_valid", False),
                        website=lead.get("website"),
                        website_live=bool(lead.get("website")),
                        email_published=lead.get("email"),
                        email_status="verified" if lead.get("email") else "none",
                        founder_name=lead.get("founder_name"),
                        founder_role=lead.get("founder_role"),
                        score=lead.get("score", 0),
                        tier=lead.get("tier", "Low"),
                        last_verified=datetime.utcnow(),
                    )
                    session.add(biz)
                    saved_count += 1
            except Exception as e:
                logger.debug(f"Error saving lead '{lead.get('business_name')}': {e}")
        session.commit()
    return saved_count


def run_mass_generation(
    target_leads: int = 1500,
    per_category_limit: int = 25,
    states: list = None
):
    states = states or AU_STATES
    print("\n" + "=" * 75)
    print("🚀 AUSTRALIAN SMALL BUSINESS LEAD GENERATION ENGINE (MASS HARVEST)")
    print(f"Target Leads: {target_leads} | States: {', '.join(states)}")
    print(f"Categories: {len(ALL_SMALL_BUSINESS_CATEGORIES)} diverse industries")
    print("=" * 75 + "\n")

    init_db()
    fb_collector = FacebookLeadCollector(timeout_sec=8)
    abr_collector = ABRDiscoveryCollector(timeout_sec=6, max_workers=5)

    total_added = 0
    total_golden = 0
    start_time = time.time()

    # Get starting count in DB
    with get_db_session() as s:
        db_start_count = s.query(Business).count()
    print(f"📊 Current Leads in Database: {db_start_count}\n")

    for idx, cat in enumerate(ALL_SMALL_BUSINESS_CATEGORIES, 1):
        trade = cat["trade"]
        label = cat["label"]

        for state in states:
            if total_golden >= target_leads:
                print(f"\n🎯 Reached target of {target_leads} leads! Concluding run.")
                break

            print(f"[{idx}/{len(ALL_SMALL_BUSINESS_CATEGORIES)}] Gathering '{label}' ({trade}) in {state}...", flush=True)

            raw_batch = []
            # 1. Google Places & Facebook Discovery via Serper
            try:
                fb_leads = fb_collector.search_leads(trade=trade, state=state, max_results=per_category_limit)
                raw_batch.extend(fb_leads)
            except Exception as e:
                logger.debug(f"FB collector error for {trade} {state}: {e}")

            # 2. Official Australian Business Register (ABR)
            try:
                abr_leads = abr_collector.collect(trade=trade, state=state, max_results=per_category_limit)
                raw_batch.extend(abr_leads)
            except Exception as e:
                logger.debug(f"ABR collector error for {trade} {state}: {e}")

            if not raw_batch:
                continue

            # 3. Resolve & Deduplicate
            golden_batch = resolve_and_deduplicate(raw_batch)

            # 4. Verify & Score
            for lead in golden_batch:
                phone_raw = lead.get("phone", "")
                if phone_raw:
                    is_valid, p_type, _ = verify_phone_number(phone_raw)
                    lead["phone_valid"] = is_valid
                    lead["phone_type"] = p_type
                    lead["is_personal_mobile"] = is_au_mobile(phone_raw)
                else:
                    lead["phone_valid"] = False
                    lead["phone_type"] = "unknown"
                    lead["is_personal_mobile"] = False

                score, tier, _ = calculate_lead_score(lead)
                lead["score"] = score
                lead["tier"] = tier

            # 5. Persist to DB
            newly_saved = persist_leads_to_db(golden_batch)
            total_added += newly_saved
            total_golden += len(golden_batch)

            mobiles_in_batch = sum(1 for g in golden_batch if g.get("is_personal_mobile"))
            print(
                f"   ✓ {len(golden_batch)} leads processed | {newly_saved} new saved to DB | "
                f"{mobiles_in_batch} 📱 AU Mobile Numbers (+614)",
                flush=True
            )

        if total_golden >= target_leads:
            break

    elapsed = round(time.time() - start_time, 1)

    # Get final count in DB
    with get_db_session() as s:
        db_end_count = s.query(Business).count()
        premium_count = s.query(Business).filter(Business.tier == "Premium").count()

    print("\n" + "=" * 75)
    print("🎉 MASS LEAD GENERATION COMPLETED SUCCESSFULLY!")
    print(f"⏱️ Time Elapsed:           {elapsed} seconds")
    print(f"📥 New Unique Leads Added: {total_added}")
    print(f"💾 Total Leads in Database: {db_end_count}")
    print(f"⭐ Total Premium Leads:    {premium_count}")
    print("=" * 75 + "\n")

    # Export CSV & JSON for downstream use and dashboard
    with get_db_session() as s:
        all_biz = s.query(Business).all()
        leads_data = [
            {
                "id": b.id,
                "business_name": b.business_name,
                "trading_name": b.trading_name,
                "abn": b.abn,
                "abn_status": b.abn_status,
                "entity_type": b.entity_type,
                "trade": b.trade,
                "state": b.state,
                "suburb": b.suburb,
                "postcode": b.postcode,
                "address": b.address,
                "phone": b.phone,
                "phone_valid": b.phone_valid,
                "website": b.website,
                "website_live": b.website_live,
                "email_published": b.email_published,
                "email_status": b.email_status,
                "founder_name": b.founder_name,
                "founder_role": b.founder_role,
                "founder_source_url": b.founder_source_url,
                "licence_number": b.licence_number,
                "licence_status": b.licence_status,
                "score": b.score,
                "tier": b.tier,
                "last_verified": b.last_verified,
            }
            for b in all_biz
        ]
        if leads_data:
            res = export_leads(leads_data, output_dir="exports", tiers=("Premium", "Standard", "Low"))
            print(f"📁 Successfully exported {res['exported_count']} leads to: {res['csv_path']}")



if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run Mass Small Business Lead Generator across Australia")
    parser.add_argument("--target", type=int, default=1500, help="Target total leads to gather (default: 1500)")
    parser.add_argument("--per-cat", type=int, default=20, help="Per category limit per state (default: 20)")
    args = parser.parse_args()

    run_mass_generation(target_leads=args.target, per_category_limit=args.per_cat)
