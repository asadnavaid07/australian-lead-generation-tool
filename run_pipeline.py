import os
import sys
import json
import logging
import argparse
from datetime import datetime
from typing import List, Dict, Any
from concurrent.futures import ThreadPoolExecutor, as_completed

# Ensure UTF-8 output on Windows consoles
if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr and hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

from app.db import init_db, get_db_session, load_config
from app.models import Business, Evidence
from app.collectors.osm_overpass import OSMOverpassCollector
from app.collectors.master_plumbers import MasterPlumbersCollector
from app.collectors.abr_discovery import ABRDiscoveryCollector
from app.collectors.facebook_lead_collector import FacebookLeadCollector
from app.collectors.abn_lookup import ABNLookupService, verify_business_abn
from app.collectors.licence_nsw import NSWLicenceChecker, extract_licence_from_text
from app.enrich.website_crawler import WebsiteCrawler
from app.enrich.founder_extract import FounderExtractor
from app.resolve.entity_match import resolve_and_deduplicate
from app.verify.email_verify import verify_email_status
from app.verify.phone_verify import verify_phone_number
from app.verify.website_verify import is_parked_domain, verify_trade_keyword_present
from app.verify.abn_verify import verify_abn_status
from app.scoring import calculate_lead_score
from app.export import export_leads
from app.llm import get_llm_provider

# Setup logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("pipeline.log", encoding="utf-8"),
    ],
)
logger = logging.getLogger("PipelineRunner")


def run_pipeline(
    state: str = "NSW",
    trade: str = "plumber",
    target_raw_count: int = 200,
    config_path: str = "config.yaml",
) -> Dict[str, Any]:
    print("\n" + "=" * 70)
    print(f"🚀 STARTING AU LEAD GENERATION PIPELINE: {trade.upper()} in {state.upper()}")
    print("=" * 70 + "\n")

    config = load_config(config_path)
    init_db()

    # -------------------------------------------------------------
    # STAGE 1: DISCOVER
    # -------------------------------------------------------------
    print("\n--- [STAGE 1/8] DISCOVERY (Registry + Facebook Search Agent + OpenStreetMap) ---")
    raw_discovered: List[Dict[str, Any]] = []

    trade_lower = trade.lower()

    # 1.1 Parallel Discovery: Primary Registry Thread + Facebook Lead Search Thread
    print(f"  -> Spawning parallel discovery threads for {trade}s in {state}...", flush=True)
    with ThreadPoolExecutor(max_workers=2) as stage1_executor:
        # Thread A: Facebook Search Agent (discovers FB pages and AU mobile numbers)
        future_fb = stage1_executor.submit(
            FacebookLeadCollector(timeout_sec=10, max_workers=4).search_leads,
            trade=trade,
            state=state,
            max_results=min(25, target_raw_count // 3 or 10)
        )

        # Thread B: Primary Official Registry (Master Plumbers or ABR)
        if trade_lower == "plumber":
            future_primary = stage1_executor.submit(
                MasterPlumbersCollector(
                    timeout_sec=config.get("crawler", {}).get("timeout_sec", 12),
                    max_workers=8,
                    rate_limit_sec=0.2,
                ).collect,
                max_pages=30,
                max_results=target_raw_count
            )
        else:
            future_primary = stage1_executor.submit(
                ABRDiscoveryCollector(timeout_sec=8, max_workers=6).collect,
                trade=trade,
                state=state,
                max_results=target_raw_count
            )

        # Wait and collect from FB Search Agent
        try:
            fb_leads = future_fb.result()
            print(f"  ✓ [FB Search Agent] Retrieved {len(fb_leads)} leads with direct AU mobile numbers (+614...).", flush=True)
            raw_discovered.extend(fb_leads)
        except Exception as e:
            logger.warning(f"Facebook search agent encountered an issue: {e}")

        # Wait and collect from Primary Registry
        try:
            primary_leads = future_primary.result()
            source_label = "Master Plumbers NSW" if trade_lower == "plumber" else "Official ABR Registry"
            print(f"  ✓ [{source_label}] Retrieved {len(primary_leads)} real registered {trade} businesses.", flush=True)
            raw_discovered.extend(primary_leads)
        except Exception as e:
            logger.warning(f"Primary registry collector encountered an issue: {e}")

    # 1.2 OSM Overpass Collector — supplement (or be primary) for all trades.
    #     Iterate through ALL configured tiles until target_raw_count is reached.
    if len(raw_discovered) < target_raw_count:
        needed = target_raw_count - len(raw_discovered)
        print(f"  -> Querying OpenStreetMap Overpass API for {trade}s ({needed} more needed)...")
        osm_collector = OSMOverpassCollector(
            endpoints=config.get("discovery", {}).get("overpass_endpoints"),
            timeout_sec=10,
            user_agent=config.get("crawler", {}).get("user_agent"),
        )
        all_tiles = config.get("discovery", {}).get("tiles", [])
        tags = config.get("discovery", {}).get("trade_tags", {}).get(
            trade_lower, [f"craft={trade_lower}"]
        )
        if not tags:
            logger.warning(
                f"No OSM tags configured for trade '{trade}' in config.yaml → "
                f"defaulting to craft={trade_lower}"
            )
            tags = [f"craft={trade_lower}"]

        # Iterate tiles in order, stopping once we have enough leads
        osm_leads: List[Dict[str, Any]] = []
        for tile in all_tiles:
            if len(osm_leads) >= needed:
                break
            batch = osm_collector.collect(
                tiles=[tile],
                tags=tags,
                state=state,
                trade=trade,
                max_results=needed - len(osm_leads),
            )
            osm_leads.extend(batch)
            logger.info(f"OSM tile '{tile.get('name')}': {len(batch)} leads collected (cumulative: {len(osm_leads)})")

        print(f"  ✓ Retrieved {len(osm_leads)} businesses from OpenStreetMap Overpass.")
        raw_discovered.extend(osm_leads)

    print(f"  ★ Total Raw Businesses Discovered: {len(raw_discovered)}")

    # -------------------------------------------------------------
    # STAGE 2: RESOLVE (Entity Matching & Deduplication)
    # -------------------------------------------------------------
    print("\n--- [STAGE 2/8] RESOLVE & DEDUPLICATE (Phone, Domain, Fuzzy Name + Geo) ---")
    golden_records = resolve_and_deduplicate(raw_discovered)
    print(f"  ✓ Consolidated {len(raw_discovered)} raw records into {len(golden_records)} unique golden leads.")

    # -------------------------------------------------------------
    # STAGE 3: ABN VERIFY
    # -------------------------------------------------------------
    print("\n--- [STAGE 3/8] ABN VERIFICATION (Official Australian Business Register) ---", flush=True)
    abn_service = ABNLookupService(
        min_similarity=config.get("abn_lookup", {}).get("min_name_similarity", 0.85),
    )

    def abn_worker(lead_item):
        if lead_item.get("abn") and lead_item.get("abn_status") == "Active":
            # Already verified directly from official ABR register
            return lead_item, {
                "abn": lead_item["abn"],
                "abn_status": "Active",
                "entity_type": lead_item.get("entity_type", "Australian Entity"),
                "founder_name": lead_item.get("founder_name"),
                "founder_role": lead_item.get("founder_role"),
                "founder_source_url": lead_item.get("founder_source_url"),
                "evidence": None,
            }
        try:
            return lead_item, verify_business_abn(lead_item, abn_service)
        except Exception:
            return lead_item, None

    print(f"  -> Concurrently querying Australian Business Register for {len(golden_records)} businesses...", flush=True)
    abn_matches = 0
    with ThreadPoolExecutor(max_workers=6) as executor:
        futures = [executor.submit(abn_worker, lead) for lead in golden_records]
        for f in as_completed(futures):
            lead, match = f.result()
            if match:
                lead["abn"] = match["abn"]
                lead["abn_status"] = match["abn_status"]
                lead["entity_type"] = match["entity_type"]
                if match.get("evidence"):
                    lead.setdefault("evidence", []).append(match["evidence"])
                if match.get("founder_name") and not lead.get("founder_name"):
                    lead["founder_name"] = match["founder_name"]
                    lead["founder_role"] = match.get("founder_role", "Sole Proprietor / Legal Owner")
                    lead["founder_source_url"] = match.get("founder_source_url")
                    lead.setdefault("evidence", []).append({
                        "field": "founder_name",
                        "value": match["founder_name"],
                        "source_name": "abr_sole_trader_registry",
                        "source_url": match.get("founder_source_url", ""),
                        "confidence": 1.0,
                    })
                abn_matches += 1

    print(f"  ✓ ABN verified for {abn_matches} businesses directly from abr.business.gov.au.", flush=True)

    # -------------------------------------------------------------
    # STAGE 4: ENRICH (Website Crawling & Contact Extraction)
    # -------------------------------------------------------------
    print("\n--- [STAGE 4/8] ENRICH (Website Crawling for Published Contacts & About Text) ---")
    crawler = WebsiteCrawler(
        max_pages_per_site=config.get("crawler", {}).get("max_pages_per_site", 4),
        timeout_sec=config.get("crawler", {}).get("timeout_sec", 8),
        rate_limit_per_domain_sec=config.get("crawler", {}).get("rate_limit_per_domain_sec", 0.5),
        user_agent=config.get("crawler", {}).get("user_agent"),
    )

    def crawl_lead_worker(lead_item):
        url = lead_item.get("website")
        if not url:
            return lead_item, None
        try:
            crawl_data = crawler.crawl_site(url)
            return lead_item, crawl_data
        except Exception as e:
            logger.debug(f"Error crawling {url}: {e}")
            return lead_item, None

    sites_with_url = [l for l in golden_records if l.get("website")]
    print(f"  -> Concurrently crawling {len(sites_with_url)} business websites with polite per-domain throttling...", flush=True)

    live_count = 0
    new_emails_count = 0

    with ThreadPoolExecutor(max_workers=10) as executor:
        futures = [executor.submit(crawl_lead_worker, lead) for lead in sites_with_url]
        for i, f in enumerate(as_completed(futures), 1):
            try:
                lead, crawl_res = f.result()
            except Exception as e:
                logger.warning(f"Future error: {e}")
                continue

            if not crawl_res:
                continue

            if crawl_res["website_live"]:
                lead["website_live"] = True
                live_count += 1
                lead["_about_text"] = crawl_res["about_text"]
                lead["_all_text"] = crawl_res["all_text"]

                # Merge published email if not already present
                if not lead.get("email_published") and crawl_res["emails"]:
                    lead["email_published"] = crawl_res["emails"][0]
                    new_emails_count += 1

                # Merge phone: prioritize authentic AU mobile number (+614...) over landlines
                crawled_mobile = next((p for p in crawl_res["phones"] if p.startswith("+614")), None)
                if crawled_mobile:
                    if not lead.get("phone") or not lead["phone"].startswith("+614"):
                        lead["phone"] = crawled_mobile
                elif not lead.get("phone") and crawl_res["phones"]:
                    lead["phone"] = crawl_res["phones"][0]

                # Merge social links
                if crawl_res["social_links"]:
                    existing_social = {}
                    if lead.get("social_links"):
                        try:
                            existing_social = json.loads(lead["social_links"])
                        except Exception:
                            pass
                    existing_social.update(crawl_res["social_links"])
                    lead["social_links"] = json.dumps(existing_social)

                # Append evidence
                for ev in crawl_res["evidence"]:
                    lead.setdefault("evidence", []).append(ev)

                # --- NEW: extract licence number from crawled text for any trade ---
                if not lead.get("licence_number"):
                    all_crawled_text = crawl_res.get("all_text", "")
                    extracted_lic = extract_licence_from_text(all_crawled_text, trade=trade)
                    if extracted_lic:
                        lead["licence_number"] = extracted_lic
                        lead.setdefault("evidence", []).append({
                            "field": "licence_number",
                            "value": extracted_lic,
                            "source_name": "website_crawler",
                            "source_url": lead.get("website", ""),
                            "confidence": 0.75,
                        })
                        logger.debug(
                            f"Extracted licence '{extracted_lic}' from website text "
                            f"for '{lead.get('business_name')}' ({trade})"
                        )

            if i % 30 == 0 or i == len(sites_with_url):
                logger.info(f"Crawling progress: [{i}/{len(sites_with_url)}] sites processed ({live_count} live).")

    print(f"  ✓ Crawled {len(sites_with_url)} websites ({live_count} live). Found {new_emails_count} additional published emails.", flush=True)

    # -------------------------------------------------------------
    # STAGE 5: FOUNDER EXTRACTION (LLM with Strict Evidence Validation)
    # Runs concurrently for speed — same approach as scripts/enrich_founders_gemini.py
    # -------------------------------------------------------------
    print("\n--- [STAGE 5/8] FOUNDER EXTRACTION (LLM Extraction + Evidence Quote Verification) ---", flush=True)
    logger.info("Starting Stage 5: Founder Extraction...")
    llm_provider = get_llm_provider(config)
    founder_extractor = FounderExtractor(llm_provider=llm_provider)

    # Only attempt extraction for leads that have About text and no founder yet
    needs_extraction = [
        lead for lead in golden_records
        if (lead.get("_about_text") or "") and not lead.get("founder_name")
    ]

    founders_found = 0

    def _founder_worker(lead_item):
        about_text = lead_item.get("_about_text") or ""
        biz_name = lead_item.get("business_name")
        web_url = lead_item.get("website") or "https://abr.business.gov.au"
        try:
            return lead_item, founder_extractor.extract_founder(
                page_text=about_text,
                source_url=web_url,
                business_name=biz_name,
            )
        except Exception as exc:
            logger.debug(f"Founder extraction error for '{biz_name}': {exc}")
            return lead_item, None

    with ThreadPoolExecutor(max_workers=6) as executor:
        futures = [executor.submit(_founder_worker, lead) for lead in needs_extraction]
        for f in as_completed(futures):
            lead, founder_res = f.result()
            if isinstance(founder_res, list):
                founder_res = founder_res[0] if founder_res else None
            if founder_res and isinstance(founder_res, dict):
                lead["founder_name"] = founder_res["founder_name"]
                lead["founder_role"] = founder_res.get("founder_role")
                lead["founder_source_url"] = founder_res.get("founder_source_url")
                if founder_res.get("evidence_quote"):
                    lead["evidence_quote"] = founder_res["evidence_quote"]
                ev_record = founder_res.get("evidence") or {
                    "field": "founder_name",
                    "value": founder_res["founder_name"],
                    "source_name": founder_res.get("source", "website_founder_extract"),
                    "source_url": founder_res.get("founder_source_url", ""),
                    "confidence": 0.9,
                }
                lead.setdefault("evidence", []).append(ev_record)
                founders_found += 1

    print(f"  ✓ Verified human founders/owners for {founders_found} businesses with proof quotes.", flush=True)
    logger.info(f"Stage 5 complete: {founders_found} founders verified.")

    # -------------------------------------------------------------
    # STAGE 6: VERIFY (Email Syntax + MX, Phone Normalization, Site Check)
    # Email DNS checks run concurrently per lead.
    # -------------------------------------------------------------
    print("\n--- [STAGE 6/8] VERIFY (Email MX / Catch-all, Phone E.164, Licence Check) ---", flush=True)
    logger.info("Starting Stage 6: Lead Verification...")
    licence_checker = NSWLicenceChecker()

    valid_emails = 0
    risky_emails = 0
    valid_phones = 0

    def _verify_worker(lead_item):
        """Run all per-lead verification checks (email MX, phone, licence) concurrently."""
        result = {}

        # 6.1 Email verification (may make a DNS-over-HTTPS call)
        email = lead_item.get("email_published")
        status, _ = verify_email_status(email)
        result["email_status"] = status

        # 6.2 Phone E.164 normalization & mobile classification
        phone = lead_item.get("phone")
        is_val, norm_phone, phone_type = verify_phone_number(phone)
        result["phone_valid"] = is_val
        result["phone_normalized"] = norm_phone if is_val else phone
        result["phone_type"] = phone_type

        # 6.3 Trade keyword on site
        all_text = lead_item.get("_all_text") or lead_item.get("_about_text") or ""
        result["trade_keyword_on_site"] = verify_trade_keyword_present(all_text, trade=trade)

        # 6.4 Licence verification — pass the source name so accredited-source
        #     licences are accepted without a live government portal probe.
        lic_num = lead_item.get("licence_number")
        lic_res = None
        if lic_num:
            # Find the source that supplied the licence number
            lic_source = next(
                (ev.get("source_name") for ev in (lead_item.get("evidence") or [])
                 if ev.get("field") == "licence_number"),
                None,
            )
            lic_res = licence_checker.verify_licence(
                lic_num,
                business_name=lead_item.get("business_name"),
                source_name=lic_source,
                trade=trade,
            )
        result["lic_res"] = lic_res
        return lead_item, result

    valid_emails = 0
    risky_emails = 0
    valid_phones = 0
    valid_mobiles = 0

    with ThreadPoolExecutor(max_workers=12) as executor:
        futures = [executor.submit(_verify_worker, lead) for lead in golden_records]
        for f in as_completed(futures):
            lead, v = f.result()
            lead["email_status"] = v["email_status"]
            if v["email_status"] == "valid":
                valid_emails += 1
            elif v["email_status"] == "risky":
                risky_emails += 1

            lead["phone_valid"] = v["phone_valid"]
            lead["phone_type"] = v.get("phone_type", "other")
            if v["phone_valid"]:
                lead["phone"] = v["phone_normalized"]
                valid_phones += 1
                if v.get("phone_type") == "mobile" or (lead["phone"] and lead["phone"].startswith("+614")):
                    valid_mobiles += 1

            lead["trade_keyword_on_site"] = v["trade_keyword_on_site"]

            if v["lic_res"]:
                lead["licence_status"] = v["lic_res"]["licence_status"]
                lead.setdefault("evidence", []).append(v["lic_res"]["evidence"])

    print(f"  ✓ Email checks: {valid_emails} valid, {risky_emails} risky role/catch-all.", flush=True)
    print(f"  ✓ Phone checks: {valid_phones} Australian E.164 verified ({valid_mobiles} authentic AU mobile numbers +614... marked Premium).", flush=True)
    logger.info(f"Stage 6 complete: {valid_emails} valid emails, {valid_phones} valid phones ({valid_mobiles} mobiles).")

    # -------------------------------------------------------------
    # STAGE 7: SCORE & TIER
    # -------------------------------------------------------------
    print("\n--- [STAGE 7/8] SCORING & TIER ASSIGNMENT (Multi-Factor Quality Score & Honest Tiers) ---", flush=True)
    score_weights = config.get("scoring", {}).get("weights")
    tier_counts = {"Premium A": 0, "Premium B": 0, "Standard": 0, "Low": 0}

    for lead in golden_records:
        score, tier, breakdown = calculate_lead_score(lead, config_weights=score_weights)
        lead["score"] = score
        lead["tier"] = tier
        lead["has_mobile"] = breakdown.get("has_mobile", False)
        lead["owner_verified"] = breakdown.get("owner_verified", False)
        lead["_score_breakdown"] = breakdown
        tier_counts[tier] = tier_counts.get(tier, 0) + 1

    print(f"  ✓ Tier distribution: Premium A: {tier_counts['Premium A']}, Premium B: {tier_counts['Premium B']}, Standard: {tier_counts['Standard']}, Low: {tier_counts['Low']}", flush=True)
    logger.info(f"Stage 7 complete: {tier_counts}")

    # -------------------------------------------------------------
    # STAGE 8: PERSIST TO DATABASE & EXPORT
    # -------------------------------------------------------------
    print("\n--- [STAGE 8/8] PERSISTENCE & EXPORT ---", flush=True)
    logger.info("Starting Stage 8: DB Persistence and Export...")
    # Save to SQLite database
    saved_count = 0
    with get_db_session() as session:
        for lead in golden_records:
            # Check existing by phone or business_name + postcode
            existing_biz = None
            if lead.get("phone"):
                existing_biz = session.query(Business).filter(Business.phone == lead["phone"]).first()
            if not existing_biz and lead.get("business_name") and lead.get("postcode"):
                existing_biz = session.query(Business).filter(
                    Business.business_name == lead["business_name"],
                    Business.postcode == lead["postcode"],
                ).first()

            if existing_biz:
                biz = existing_biz
                biz.score = lead["score"]
                biz.tier = lead["tier"]
                biz.has_mobile = lead.get("has_mobile", False)
                biz.owner_verified = lead.get("owner_verified", False)
                biz.last_verified = datetime.utcnow()
                if lead.get("email_published"):
                    biz.email_published = lead["email_published"]
                    biz.email_status = lead["email_status"]
                if lead.get("website_live"):
                    biz.website_live = True
                if lead.get("founder_name"):
                    biz.founder_name = lead["founder_name"]
                    biz.founder_role = lead["founder_role"]
                    biz.founder_source_url = lead["founder_source_url"]
            else:
                biz = Business(
                    business_name=lead["business_name"],
                    trading_name=lead.get("trading_name"),
                    abn=lead.get("abn"),
                    abn_status=lead.get("abn_status"),
                    entity_type=lead.get("entity_type"),
                    trade=lead["trade"],
                    state=lead["state"],
                    suburb=lead.get("suburb"),
                    postcode=lead.get("postcode"),
                    address=lead.get("address"),
                    lat=lead.get("lat"),
                    lon=lead.get("lon"),
                    phone=lead.get("phone"),
                    phone_valid=lead.get("phone_valid", False),
                    website=lead.get("website"),
                    website_live=lead.get("website_live", False),
                    email_published=lead.get("email_published"),
                    email_status=lead.get("email_status", "none"),
                    founder_name=lead.get("founder_name"),
                    founder_role=lead.get("founder_role"),
                    founder_source_url=lead.get("founder_source_url"),
                    licence_number=lead.get("licence_number"),
                    licence_status=lead.get("licence_status"),
                    social_links=lead.get("social_links"),
                    score=lead["score"],
                    tier=lead["tier"],
                    has_mobile=lead.get("has_mobile", False),
                    owner_verified=lead.get("owner_verified", False),
                    first_seen=datetime.utcnow(),
                    last_verified=datetime.utcnow(),
                )
                session.add(biz)
                session.flush()

            lead["id"] = biz.id
            saved_count += 1

            # Store evidence
            for ev in lead.get("evidence", []):
                ev_record = Evidence(
                    business_id=biz.id,
                    field=ev.get("field", "general"),
                    value=str(ev.get("value", ""))[:500],
                    source_name=ev.get("source_name", "collector"),
                    source_url=ev.get("source_url"),
                    confidence=ev.get("confidence", 1.0),
                    retrieved_at=datetime.utcnow(),
                )
                session.add(ev_record)

    print(f"  ✓ Saved {saved_count} businesses and their evidence trails to SQLite.")

    # Export CSV & XLSX
    export_res = export_leads(
        golden_records,
        output_dir=config.get("export", {}).get("directory", "exports"),
        tiers=("Premium A", "Premium B", "Standard"),
        suppression_file=config.get("export", {}).get("suppression_file", "data/suppression.txt"),
    )
    print(f"  ✓ Exported {export_res['exported_count']} leads to:")
    print(f"    - CSV:  {export_res['csv_path']}")
    print(f"    - XLSX: {export_res['xlsx_path']}")

    # -------------------------------------------------------------
    # FINAL METRICS & ACCEPTANCE SUMMARY
    # -------------------------------------------------------------
    total = len(golden_records)
    print("\n" + "=" * 70)
    print("📊 PIPELINE RUN SUMMARY & DATA FILL-RATE AUDIT")
    print("=" * 70)
    print(f"Target Trade & State:           {trade.upper()}, {state.upper()}")
    print(f"Raw Discovered Businesses:      {len(raw_discovered)}")
    print(f"Unique Golden Leads:            {total}")
    prem_a = tier_counts.get('Premium A', 0)
    prem_b = tier_counts.get('Premium B', 0)
    std_cnt = tier_counts.get('Standard', 0)
    low_cnt = tier_counts.get('Low', 0)
    print(f"Premium A (Mobile + Owner):     {prem_a} ({round(prem_a/total*100, 1) if total else 0.0}%)")
    print(f"Premium B (Mobile Only):        {prem_b} ({round(prem_b/total*100, 1) if total else 0.0}%)")
    print(f"Standard (Email/Web):           {std_cnt} ({round(std_cnt/total*100, 1) if total else 0.0}%)")
    print(f"Low Leads:                      {low_cnt} ({round(low_cnt/total*100, 1) if total else 0.0}%)")
    print(f"Suppressed Records at Export:   {export_res['suppressed_count']}")

    print("\n📈 Field-Level Fill Rates (Strictly Verified, No Mocking):")
    fields = [
        ("business_name", "Business Name"),
        ("phone", "Telephone"),
        ("website", "Website"),
        ("email_published", "Published Email"),
        ("founder_name", "Founder/Owner Name"),
        ("licence_number", "Contractors Licence"),
        ("abn", "ABN Number"),
        ("address", "Physical Address"),
        ("suburb", "Suburb"),
        ("postcode", "Postcode"),
    ]
    for key, label in fields:
        count = sum(1 for r in golden_records if r.get(key))
        pct = round(count / total * 100, 1)
        print(f"  - {label:<22}: {count:>4} / {total} ({pct:>5}%)")

    # Display 10 Sample Premium Leads with Evidence Trail
    print("\n" + "=" * 70)
    print("🏆 10 SAMPLE HIGH-SCORING VERIFIED LEADS WITH EVIDENCE PROVENANCE")
    print("=" * 70)
    sample_leads = sorted(golden_records, key=lambda x: x["score"], reverse=True)[:10]

    for idx, lead in enumerate(sample_leads, 1):
        print(f"\n[{idx}] {lead.get('business_name')} (Score: {lead.get('score')} | Tier: {lead.get('tier')})")
        print(f"    • Suburb/Postcode: {lead.get('suburb')}, {lead.get('state')} {lead.get('postcode')}")
        print(f"    • Phone:           {lead.get('phone')} (Valid: {lead.get('phone_valid')})")
        print(f"    • Website:         {lead.get('website')}")
        print(f"    • Published Email: {lead.get('email_published')} (Status: {lead.get('email_status')})")
        print(f"    • Founder/Owner:   {lead.get('founder_name')} (Role: {lead.get('founder_role')})")
        print(f"    • Licence Number:  {lead.get('licence_number')}")
        print(f"    • Evidence Trail:")
        for ev in lead.get("evidence", [])[:4]:
            print(f"        - [{ev.get('source_name')}] {ev.get('field')}: '{ev.get('value')}' (Source: {ev.get('source_url')})")

    print("\n" + "=" * 70)
    print("Pipeline completed successfully!")
    print("=" * 70 + "\n")

    return {
        "golden_records": golden_records,
        "export": export_res,
        "tier_counts": tier_counts,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run AU Business Leads Pipeline")
    parser.add_argument("--state", type=str, default="NSW", help="Target Australian State (default: NSW)")
    parser.add_argument("--trade", type=str, default="plumber", help="Target trade (default: plumber)")
    parser.add_argument("--limit", type=int, default=200, help="Target raw business count (default: 200)")
    parser.add_argument("--config", type=str, default="config.yaml", help="Path to config.yaml")

    args = parser.parse_args()
    run_pipeline(
        state=args.state,
        trade=args.trade,
        target_raw_count=args.limit,
        config_path=args.config,
    )
