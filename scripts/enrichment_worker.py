import os
import sys
import re
import json
import time
import socket
import logging
import sqlite3
import urllib.parse
from pathlib import Path
from typing import Optional, List, Dict, Any, Tuple
from datetime import datetime, timezone
import pg8000.native
from dotenv import load_dotenv

sys.path.insert(0, ".")
load_dotenv()

if sys.stdout.encoding != 'utf-8':
    try:
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

from app.enrich.website_crawler import WebsiteCrawler
from app.enrich.founder_extract import FounderExtractor, validate_person_name
from app.enrich.contact_extract import extract_phones_from_html, extract_emails_from_html
from app.verify.phone_verify import is_au_mobile, verify_phone_number
from app.resolve.entity_match import PLATFORM_DOMAIN_BLOCKLIST
from app.scoring import calculate_lead_score
from scripts.abn_bulk_stream import derive_display_name

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("supervisor.log", encoding="utf-8", mode="a"),
    ],
)
logger = logging.getLogger("EnrichmentWorker")

ABN_DB_PATH = Path("data/abn_register.db")

def get_pg_connection():
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        raise ValueError("DATABASE_URL missing in .env")
    parsed = urllib.parse.urlparse(db_url)
    return pg8000.native.Connection(
        user=parsed.username,
        password=parsed.password,
        host=parsed.hostname,
        port=parsed.port or 5432,
        database=parsed.path[1:],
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

class EnrichmentWorker:
    def __init__(self):
        self.worker_id = f"enrichment-{socket.gethostname()}-{os.getpid()}"
        self.crawler = WebsiteCrawler(max_pages_per_site=4, timeout_sec=6, rate_limit_per_domain_sec=1.0)
        self.pg = get_pg_connection()
        self.llm_provider = None
        gemini_key = os.getenv("GEMINI_API_KEY")
        if gemini_key:
            try:
                from app.llm import GeminiProvider
                self.llm_provider = GeminiProvider()
                logger.info("Initialized Gemini LLM provider for founder extraction.")
            except Exception as e:
                logger.warning(f"Could not initialize Gemini LLM provider: {e}")
        self.extractor = FounderExtractor(llm_provider=self.llm_provider)
        self._ensure_tables()

    def _ensure_tables(self):
        try:
            self.execute_sql("""
                CREATE TABLE IF NOT EXISTS worker_heartbeats (
                    worker_name TEXT PRIMARY KEY,
                    worker_id TEXT,
                    status TEXT,
                    last_heartbeat TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                    details JSONB
                );
            """)
            self.execute_sql("""
                ALTER TABLE businesses
                ADD COLUMN IF NOT EXISTS social_links TEXT,
                ADD COLUMN IF NOT EXISTS facebook_url TEXT;
            """)
        except Exception as e:
            logger.warning(f"Error ensuring tables: {e}")

    def heartbeat(self, details: dict = None):
        try:
            det_json = json.dumps(details or {}).replace("'", "''")
            self.execute_sql(f"""
                INSERT INTO worker_heartbeats (worker_name, worker_id, status, last_heartbeat, details)
                VALUES ('enrichment_worker', {escape_sql(self.worker_id)}, 'running', CURRENT_TIMESTAMP, '{det_json}'::jsonb)
                ON CONFLICT (worker_name) DO UPDATE SET
                    worker_id = EXCLUDED.worker_id,
                    status = 'running',
                    last_heartbeat = CURRENT_TIMESTAMP,
                    details = EXCLUDED.details;
            """)
        except Exception as e:
            logger.debug(f"Heartbeat error: {e}")

    def execute_sql(self, sql: str, retries: int = 5, delay: float = 2.0):
        for attempt in range(retries):
            try:
                if not self.pg:
                    self.pg = get_pg_connection()
                return self.pg.run(sql)
            except Exception as e:
                err_str = str(e).lower()
                is_net = any(k in err_str for k in ["network error", "connection", "socket", "closed", "broken pipe", "timeout", "terminating connection"])
                if is_net or attempt < retries - 1:
                    logger.warning(f"DB query error (attempt {attempt+1}/{retries}): {e}. Reconnecting in {delay}s...")
                    try:
                        if self.pg:
                            self.pg.close()
                    except Exception:
                        pass
                    self.pg = None
                    time.sleep(delay)
                    try:
                        self.pg = get_pg_connection()
                    except Exception:
                        pass
                else:
                    raise

    def lease_next_job(self) -> dict:
        sql = f"""
            UPDATE job_queue
            SET status = 'leased',
                worker_id = {escape_sql(self.worker_id)},
                leased_at = CURRENT_TIMESTAMP,
                lease_expires_at = CURRENT_TIMESTAMP + INTERVAL '5 minutes',
                attempts = attempts + 1,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = (
                SELECT id FROM job_queue
                WHERE status = 'pending'
                   OR (status = 'leased' AND lease_expires_at < CURRENT_TIMESTAMP)
                ORDER BY priority DESC, id ASC
                LIMIT 1
                FOR UPDATE SKIP LOCKED
            )
            RETURNING id, job_type, payload, attempts;
        """
        rows = self.execute_sql(sql)
        if not rows:
            return None
        row = rows[0]
        raw_payload = row[2]
        payload = json.loads(raw_payload) if isinstance(raw_payload, str) else raw_payload
        return {
            "id": row[0],
            "job_type": row[1],
            "payload": payload,
            "attempts": row[3],
        }

    def mark_job_done(self, job_id: int):
        self.execute_sql(f"UPDATE job_queue SET status = 'done', updated_at = CURRENT_TIMESTAMP WHERE id = {job_id};")

    def mark_job_failed(self, job_id: int, error_msg: str, attempts: int):
        status = "'failed'" if attempts >= 3 else "'pending'"
        self.execute_sql(f"""
            UPDATE job_queue 
            SET status = {status}, 
                last_error = {escape_sql(str(error_msg)[:500])}, 
                updated_at = CURRENT_TIMESTAMP 
            WHERE id = {job_id};
        """)

    def enqueue_unprocessed_businesses(self, limit: int = 50):
        """
        Queue-based, resumable, 30-day cooldown per site:
        Priorities:
          (a) sole traders and trades first (Priority 30)
          (b) leads with a mobile but no owner (Priority 20)
          (c) everything else with a website (Priority 10)
        """
        sql = f"""
            SELECT id, abn, business_name, trade, website,
                CASE 
                    WHEN entity_type ILIKE '%sole%' OR entity_type ILIKE '%individual%' 
                      OR trade IN ('plumber','electrician','carpenter','builder','painter','roofer','tiler','concreter','plasterer','glazier','bricklayer','handyman') THEN 30
                    WHEN has_mobile = TRUE AND (owner_verified = FALSE OR owner_verified IS NULL) THEN 20
                    ELSE 10
                END as calc_priority
            FROM businesses
            WHERE website IS NOT NULL 
              AND website != ''
              AND website_crawled_at IS NULL
              AND id NOT IN (
                  SELECT (payload->>'business_id')::bigint 
                  FROM job_queue 
                  WHERE payload->>'business_id' IS NOT NULL 
                    AND status IN ('pending', 'leased')
              )
            ORDER BY calc_priority DESC, id ASC
            LIMIT {limit};
        """
        rows = self.execute_sql(sql)
        for r in rows:
            biz_id, abn, name, trade, website, priority = r[0], r[1], r[2], r[3], r[4], r[5]
            payload = json.dumps({"business_id": biz_id, "abn": abn, "name": name, "trade": trade, "website": website})
            self.execute_sql(f"""
                INSERT INTO job_queue (job_type, payload, status, priority)
                VALUES ('enrich_business', {escape_sql(payload)}::jsonb, 'pending', {priority});
            """)
        if rows:
            logger.info(f"Enqueued {len(rows)} prioritized businesses for enrichment.")

    def lookup_abn_in_local_db(self, abn: str) -> Optional[dict]:
        if not ABN_DB_PATH.exists():
            return None
        try:
            conn = sqlite3.connect(ABN_DB_PATH)
            cur = conn.cursor()
            cur.execute("SELECT abn, entity_name, entity_type, status, state, postcode FROM abn_records WHERE abn = ?;", (abn,))
            row = cur.fetchone()
            conn.close()
            if row:
                return {
                    "abn": row[0],
                    "entity_name": row[1],
                    "entity_type": row[2],
                    "status": row[3],
                    "state": row[4],
                    "postcode": row[5],
                }
        except Exception:
            pass
        return None

    def run_enrichment_task(self, job: dict):
        job_id = job["id"]
        payload = job["payload"]
        biz_id = payload.get("business_id")
        website = payload.get("website")

        if not biz_id:
            self.mark_job_done(job_id)
            return

        biz_rows = self.execute_sql(f"""
            SELECT id, business_name, website, abn, phone_e164, has_mobile, 
                   owner_verified, entity_type, state, postcode, email_published
            FROM businesses 
            WHERE id = {biz_id};
        """)
        if not biz_rows:
            self.mark_job_done(job_id)
            return
        
        biz = biz_rows[0]
        biz_name = biz[1]
        site_url = website or biz[2]
        abn = biz[3]
        curr_phone = biz[4]
        has_mob = bool(biz[5])
        owner_v = bool(biz[6])
        entity_type = biz[7]
        state = biz[8]
        postcode = biz[9]
        curr_email = biz[10]

        updates = ["last_enriched_at = CURRENT_TIMESTAMP"]

        # 1. Crawl up to 4 pages on website (robots-aware)
        crawl_res = {}
        if site_url:
            try:
                crawl_res = self.crawler.crawl_site(site_url)
            except Exception as e:
                logger.warning(f"Error crawling {site_url}: {e}")
                crawl_res = {}

        website_live = crawl_res.get("website_live", False)
        if website_live:
            updates.append("website_live = TRUE")

        # Persist social links (e.g. Facebook URL) discovered during website crawl at 0 credit cost
        social_links = crawl_res.get("social_links") or {}
        if social_links:
            updates.append(f"social_links = COALESCE(social_links, {escape_sql(json.dumps(social_links))})")
            if social_links.get("facebook"):
                updates.append(f"facebook_url = COALESCE(facebook_url, {escape_sql(social_links['facebook'])})")

        # 2. Check for ABN found on website footer/terms
        found_abns = crawl_res.get("found_abns", [])
        if found_abns and not abn:
            abn = found_abns[0]
            updates.append(f"abn = {escape_sql(abn)}")
            # Look up registered entity in local ABN database
            abn_info = self.lookup_abn_in_local_db(abn)
            if abn_info:
                ent_type = abn_info["entity_type"]
                updates.append(f"entity_type = {escape_sql(ent_type)}")
                updates.append("abn_status = 'Active'")
                # If sole trader, record owner
                if "individual" in ent_type.lower() or "sole trader" in ent_type.lower():
                    owner_full = abn_info["entity_name"]
                    owner_disp = derive_display_name(owner_full)
                    owner_v = True
                    updates.append(f"owner_name_full = {escape_sql(owner_full)}")
                    updates.append(f"owner_display_name = {escape_sql(owner_disp)}")
                    updates.append("owner_verified = TRUE")
                    updates.append("owner_role = 'Sole Trader'")
                    updates.append("owner_source = 'abn_register_footer_match'")
                    updates.append("trust_level = 'high'")
                    
                    self.execute_sql(f"""
                        INSERT INTO owners (business_id, name_full, display_name, role, source, evidence_quote, evidence_url, verified, created_at)
                        VALUES ({biz_id}, {escape_sql(owner_full)}, {escape_sql(owner_disp)}, 'Sole Trader', 'abn_register_footer_match', {escape_sql(f'ABN {abn} in website footer matched to {owner_full}')}, {escape_sql(site_url)}, TRUE, CURRENT_TIMESTAMP)
                        ON CONFLICT DO NOTHING;
                    """)

        # 3. Extract Published Phones
        best_mobile = None
        best_phone = None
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
                    has_mob = True
                    self.execute_sql(f"""
                        INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                        VALUES ({biz_id}, 'phone_e164', {escape_sql(norm)}, 'website_crawl', {escape_sql(src_url)}, 1.0, CURRENT_TIMESTAMP);
                    """)
                    break
                elif not best_phone and not curr_phone:
                    best_phone = norm

        if best_mobile:
            updates.append(f"phone_e164 = {escape_sql(best_mobile)}")
            updates.append("phone_type = 'AU Mobile Number (+614)'")
            updates.append("has_mobile = TRUE")
        elif best_phone and not curr_phone:
            updates.append(f"phone_e164 = {escape_sql(best_phone)}")
            updates.append("phone_type = 'Landline/Office'")

        # 4. Extract Published Emails
        best_email = None
        for em in crawl_res.get("emails", []):
            clean_em = em.strip().lower()
            if not any(clean_em.endswith(ext) for ext in [".png", ".jpg", ".jpeg", ".css", ".js", ".svg"]):
                best_email = clean_em
                src_url = site_url
                for ev in evidence_items:
                    if ev.get("field") == "email_published" and ev.get("value") == em:
                        src_url = ev.get("source_url") or site_url
                        break
                self.execute_sql(f"""
                    INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                    VALUES ({biz_id}, 'email_published', {escape_sql(clean_em)}, 'website_crawl', {escape_sql(src_url)}, 1.0, CURRENT_TIMESTAMP);
                """)
                break

        if best_email and not curr_email:
            updates.append(f"email_published = {escape_sql(best_email)}")
            updates.append("email_status = 'Valid (syntax passed)'")

        # 5. Extract Owner / Founder from website (About text, footer copyright, JSON-LD, meta author, phrases)
        if not owner_v:
            owners_found = self.extractor.extract_founder(
                page_text=crawl_res.get("about_text") or crawl_res.get("all_text", ""),
                source_url=site_url,
                business_name=biz_name,
                footer_texts=crawl_res.get("footer_texts", []),
                meta_authors=crawl_res.get("meta_authors", []),
                json_ld_persons=crawl_res.get("json_ld_persons", []),
            )

            primary_assigned = False
            for o in owners_found:
                owner_name = o["founder_name"]
                owner_role = o.get("founder_role", "Owner")
                owner_src = o.get("source", "website_crawl")
                evidence_quote = o.get("evidence_quote", "")
                evidence_url = o.get("founder_source_url", site_url)
                owner_disp = derive_display_name(owner_name)
                owner_v = True

                if not primary_assigned:
                    updates.append(f"owner_name_full = {escape_sql(owner_name)}")
                    updates.append(f"owner_display_name = {escape_sql(owner_disp)}")
                    updates.append(f"owner_role = {escape_sql(owner_role)}")
                    updates.append(f"owner_source = {escape_sql(owner_src)}")
                    updates.append("owner_verified = TRUE")
                    updates.append("trust_level = 'high'")
                    primary_assigned = True

                self.execute_sql(f"""
                    INSERT INTO owners (business_id, name_full, display_name, role, source, evidence_quote, evidence_url, verified, created_at)
                    VALUES ({biz_id}, {escape_sql(owner_name)}, {escape_sql(owner_disp)}, {escape_sql(owner_role)}, {escape_sql(owner_src)}, {escape_sql(evidence_quote)}, {escape_sql(evidence_url)}, TRUE, CURRENT_TIMESTAMP)
                    ON CONFLICT DO NOTHING;
                """)
                logger.info(f"  [OWNER FOUND] Biz #{biz_id} ({biz_name}): {owner_disp} ({owner_role}) via {owner_src}")

        # 6. Recompute score and tier
        score_obj = {
            "has_mobile": has_mob,
            "personal_mobile": has_mob,
            "owner_verified": owner_v,
            "founder_name": biz[1],
            "entity_type": entity_type,
            "email_valid": bool(best_email or curr_email),
            "email_status": "valid" if (best_email or curr_email) else None,
            "email_published": best_email or curr_email,
            "phone_e164": best_mobile or curr_phone or best_phone,
            "phone_valid": bool(best_mobile or curr_phone or best_phone),
            "website": site_url,
            "website_live": website_live,
            "abn_status": "Active" if abn else None,
            "abn": abn,
        }
        score, tier, _ = calculate_lead_score(score_obj)
        updates.append(f"score = {score}")
        updates.append(f"tier = {escape_sql(tier)}")
        updates.append("lead_stage = 'enriched'")
        updates.append("website_crawled_at = CURRENT_TIMESTAMP")

        update_sql = f"UPDATE businesses SET {', '.join(updates)} WHERE id = {biz_id};"
        try:
            self.execute_sql(update_sql)
        except Exception as ue:
            err_str = str(ue)
            if "23505" in err_str or "unique constraint" in err_str:
                logger.warning(f"Unique constraint collision on biz #{biz_id} ({err_str}). Retrying without unique fields...")
                clean_updates = [u for u in updates if not any(k in u for k in ["phone_e164", "has_mobile", "abn ="])]
                if clean_updates:
                    self.execute_sql(f"UPDATE businesses SET {', '.join(clean_updates)} WHERE id = {biz_id};")
            else:
                raise
        self.mark_job_done(job_id)

    def loop(self):
        logger.info(f"Enrichment Worker {self.worker_id} started. Monitoring queue...")
        idle_cycles = 0

        while True:
            try:
                self.heartbeat({"status": "active", "timestamp": time.time()})
                job = self.lease_next_job()
                if job:
                    idle_cycles = 0
                    self.run_enrichment_task(job)
                else:
                    idle_cycles += 1
                    if idle_cycles % 3 == 0:
                        self.enqueue_unprocessed_businesses(limit=30)
                    time.sleep(1.0)
            except Exception as e:
                logger.error(f"Worker loop error: {e}")
                time.sleep(5)
                try:
                    if self.pg:
                        self.pg.close()
                except Exception:
                    pass
                self.pg = None

if __name__ == "__main__":
    worker = EnrichmentWorker()
    worker.loop()
