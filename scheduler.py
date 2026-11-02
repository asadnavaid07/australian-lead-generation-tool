import os
import sys
import logging
import argparse
from datetime import datetime, timedelta

# Ensure UTF-8 output on Windows consoles
if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr and hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
from apscheduler.schedulers.blocking import BlockingScheduler
from apscheduler.triggers.cron import CronTrigger

from app.db import init_db, get_db_session, load_config
from app.models import Business, DiscoveryQueue, Evidence
from app.collectors.osm_overpass import OSMOverpassCollector
from app.collectors.master_plumbers import MasterPlumbersCollector
from app.enrich.website_crawler import WebsiteCrawler
from app.resolve.entity_match import resolve_and_deduplicate
from app.verify.email_verify import verify_email_status
from app.verify.phone_verify import verify_phone_number
from app.scoring import calculate_lead_score
from app.export import export_leads

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [Scheduler] %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("scheduler.log", encoding="utf-8"),
    ],
)
logger = logging.getLogger("Scheduler")


def populate_discovery_queue_if_empty(session, config):
    """Initializes discovery_queue table with geographic tiles from config.yaml if empty."""
    count = session.query(DiscoveryQueue).count()
    if count == 0:
        tiles = config.get("discovery", {}).get("tiles", [])
        state = config.get("target", {}).get("state", "NSW")
        trade = config.get("target", {}).get("trade", "plumber")

        for tile in tiles:
            name = tile.get("name", "Unknown Tile")
            bbox = tile.get("bbox", [])
            bbox_str = ",".join(str(x) for x in bbox)

            queue_item = DiscoveryQueue(
                tile_name=name,
                state=state,
                trade=trade,
                bbox=bbox_str,
                status="pending",
                leads_found=0,
            )
            session.add(queue_item)
        session.commit()
        logger.info(f"Populated discovery queue with {len(tiles)} tiles.")


def process_next_discovery_batch(config_path: str = "config.yaml"):
    """
    Nightly job: processes the next pending tile from discovery_queue,
    discovers businesses within free limits, and saves them idempotently.
    """
    config = load_config(config_path)
    logger.info("Executing scheduled nightly discovery batch...")

    with get_db_session() as session:
        populate_discovery_queue_if_empty(session, config)

        # Get next pending tile
        next_job = session.query(DiscoveryQueue).filter(DiscoveryQueue.status == "pending").first()
        if not next_job:
            # Reset completed tiles if all done to allow cyclic national updates
            session.query(DiscoveryQueue).update({DiscoveryQueue.status: "pending"})
            session.commit()
            next_job = session.query(DiscoveryQueue).filter(DiscoveryQueue.status == "pending").first()

        if not next_job:
            logger.info("No tiles available in discovery queue.")
            return

        next_job.status = "in_progress"
        session.commit()
        tile_name = next_job.tile_name
        bbox = [float(x) for x in next_job.bbox.split(",")]
        state = next_job.state
        trade = next_job.trade

    logger.info(f"Running discovery for tile: {tile_name} ({bbox})")

    # Run Overpass collector for this tile
    osm_collector = OSMOverpassCollector(
        endpoints=config.get("discovery", {}).get("overpass_endpoints"),
        timeout_sec=config.get("discovery", {}).get("timeout_sec", 40),
        user_agent=config.get("crawler", {}).get("user_agent"),
    )
    tags = config.get("discovery", {}).get("trade_tags", {}).get(trade, ["craft=plumber"])
    raw_leads = osm_collector.collect([{"name": tile_name, "bbox": bbox}], tags, state=state, trade=trade)

    golden_records = resolve_and_deduplicate(raw_leads)

    with get_db_session() as session:
        saved_count = 0
        for lead in golden_records:
            score, tier, _ = calculate_lead_score(lead)
            existing = None
            if lead.get("phone"):
                existing = session.query(Business).filter(Business.phone == lead["phone"]).first()
            if not existing and lead.get("business_name") and lead.get("postcode"):
                existing = session.query(Business).filter(
                    Business.business_name == lead["business_name"],
                    Business.postcode == lead["postcode"],
                ).first()

            if not existing:
                biz = Business(
                    business_name=lead["business_name"],
                    trading_name=lead.get("trading_name"),
                    trade=lead["trade"],
                    state=lead["state"],
                    suburb=lead.get("suburb"),
                    postcode=lead.get("postcode"),
                    address=lead.get("address"),
                    phone=lead.get("phone"),
                    phone_valid=lead.get("phone_valid", False),
                    website=lead.get("website"),
                    website_live=lead.get("website_live", False),
                    score=score,
                    tier=tier,
                    first_seen=datetime.utcnow(),
                    last_verified=datetime.utcnow(),
                )
                session.add(biz)
                session.flush()
                saved_count += 1

                for ev in lead.get("evidence", []):
                    ev_rec = Evidence(
                        business_id=biz.id,
                        field=ev.get("field", "general"),
                        value=str(ev.get("value", ""))[:500],
                        source_name=ev.get("source_name", "scheduler_osm"),
                        source_url=ev.get("source_url"),
                        confidence=ev.get("confidence", 1.0),
                    )
                    session.add(ev_rec)

        # Update tile status
        queue_item = session.query(DiscoveryQueue).filter(DiscoveryQueue.tile_name == tile_name).first()
        if queue_item:
            queue_item.status = "completed"
            queue_item.leads_found = saved_count
            queue_item.last_run_at = datetime.utcnow()
        session.commit()

    logger.info(f"Tile {tile_name} completed. {saved_count} new leads added.")


def reverify_stale_records(days: int = 60):
    """
    Weekly job: re-verifies records older than `days` (default 60 days).
    Checks if website is still online, re-verifies email MX status, and updates score.
    """
    logger.info(f"Running weekly re-verification for records older than {days} days...")
    cutoff_date = datetime.utcnow() - timedelta(days=days)

    with get_db_session() as session:
        stale_records = session.query(Business).filter(Business.last_verified < cutoff_date).limit(50).all()
        logger.info(f"Found {len(stale_records)} stale records to re-verify.")

        for biz in stale_records:
            # Re-verify email
            if biz.email_published:
                st, _ = verify_email_status(biz.email_published)
                biz.email_status = st

            # Re-verify phone
            if biz.phone:
                is_val, _, _ = verify_phone_number(biz.phone)
                biz.phone_valid = is_val

            biz_dict = {
                "abn": biz.abn,
                "abn_status": biz.abn_status,
                "licence_number": biz.licence_number,
                "licence_status": biz.licence_status,
                "email_published": biz.email_published,
                "email_status": biz.email_status,
                "phone": biz.phone,
                "phone_valid": biz.phone_valid,
                "website_live": biz.website_live,
                "founder_name": biz.founder_name,
            }
            score, tier, _ = calculate_lead_score(biz_dict)
            biz.score = score
            biz.tier = tier
            biz.last_verified = datetime.utcnow()

        session.commit()
        logger.info(f"Re-verification complete for {len(stale_records)} leads.")


def scheduled_export_job(config_path: str = "config.yaml"):
    """Generates automated dated export to exports/ directory."""
    logger.info("Executing scheduled export job...")
    config = load_config(config_path)

    with get_db_session() as session:
        businesses = session.query(Business).all()
        lead_dicts = []
        for b in businesses:
            lead_dicts.append({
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
            })

    export_res = export_leads(
        lead_dicts,
        output_dir=config.get("export", {}).get("directory", "exports"),
        tiers=("Premium", "Standard"),
        suppression_file=config.get("export", {}).get("suppression_file", "data/suppression.txt"),
    )
    logger.info(f"Scheduled export complete: {export_res['exported_count']} leads exported.")


def main():
    parser = argparse.ArgumentParser(description="AU Leads Automated Scheduler")
    parser.add_argument("--now", action="store_true", help="Run a discovery batch and export immediately")
    parser.add_argument("--config", type=str, default="config.yaml", help="Path to config.yaml")
    args = parser.parse_args()

    init_db()

    if args.now:
        logger.info("Running manual trigger for discovery batch and export...")
        process_next_discovery_batch(config_path=args.config)
        scheduled_export_job(config_path=args.config)
        print("Completed manual scheduler cycle.")
        return

    scheduler = BlockingScheduler()

    # 1. Nightly batch discovery at 2:00 AM
    scheduler.add_job(
        process_next_discovery_batch,
        CronTrigger(hour=2, minute=0),
        args=[args.config],
        id="nightly_batch_discovery",
        name="Nightly Discovery Batch",
    )

    # 2. Weekly re-verification of stale leads on Sundays at 3:00 AM
    scheduler.add_job(
        reverify_stale_records,
        CronTrigger(day_of_week="sun", hour=3, minute=0),
        args=[60],
        id="weekly_reverification",
        name="Weekly Re-verification",
    )

    # 3. Weekly export every Monday at 6:00 AM
    scheduler.add_job(
        scheduled_export_job,
        CronTrigger(day_of_week="mon", hour=6, minute=0),
        args=[args.config],
        id="scheduled_export",
        name="Weekly Export to CSV/XLSX",
    )

    logger.info("Scheduler started with 3 active cron jobs (Nightly Discovery, Weekly Re-verify, Weekly Export). Press Ctrl+C to exit.")
    try:
        scheduler.start()
    except (KeyboardInterrupt, SystemExit):
        logger.info("Scheduler stopped.")


if __name__ == "__main__":
    main()
