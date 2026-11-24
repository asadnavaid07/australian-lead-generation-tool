import os
import re
import sys
import json
import time
import socket
import logging
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Any, List, Optional, Set

# Ensure project root in sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv
load_dotenv()

if sys.stdout.encoding != 'utf-8':
    try:
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pass

import httpx
import pg8000.native

from app.enrich.website_crawler import WebsiteCrawler
from app.enrich.contact_extract import (
    extract_emails_from_html,
    extract_phones_from_html,
    normalize_au_phone,
    AU_MOBILE_REGEX,
    AU_PHONE_REGEX,
)
from app.verify.phone_verify import is_au_mobile, count_distinct_phone_sources, verify_phone_number
from app.enrich.founder_extract import validate_person_name
from app.resolve.entity_match import extract_domain, clean_biz_name, PLATFORM_DOMAIN_BLOCKLIST
from app.collectors.abn_lookup import ABNLookupService
from app.scoring import calculate_lead_score
from scripts.abn_bulk_stream import derive_display_name
from scripts.australian_taxonomy import EXPANDED_TRADES, EXPANDED_LOCATIONS

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("supervisor.log", encoding="utf-8", mode="a"),
    ],
)
logger = logging.getLogger("SerperGoogleHarvester")

SERPER_MAPS_URL = "https://google.serper.dev/maps"
SERPER_SEARCH_URL = "https://google.serper.dev/search"

TRADES = EXPANDED_TRADES
CITIES = EXPANDED_LOCATIONS
COMPLETED_QUERIES_FILE = Path("data/completed_serper_queries.json")
ENGINE_STATE_FILE = Path("data/engine_state.json")


def is_engine_paused() -> bool:
    if ENGINE_STATE_FILE.exists():
        try:
            with open(ENGINE_STATE_FILE, "r", encoding="utf-8") as f:
                return bool(json.load(f).get("paused", False))
        except Exception:
            pass
    return False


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


def clean_biz_title(raw: str) -> str:
    name = raw
    for sep in [" | ", " - ", " – ", " — ", " : "]:
        if sep in name:
            cand = name.split(sep)[0].strip()
            if len(cand) >= 3 and not any(w in cand.lower() for w in ["welcome", "home", "about"]):
                name = cand
                break
    name = re.sub(r'^\(\d+\)\s*', '', name)
    return name.strip()


def parse_au_address(raw_address: str, default_state: str = "NSW", default_suburb: str = ""):
    if not raw_address:
        return default_suburb, default_state, None
    m_postcode = re.search(r'\b(0[89]\d{2}|[1-9]\d{3})\b', raw_address)
    postcode = m_postcode.group(1) if m_postcode else None

    m_state = re.search(r'\b(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\b', raw_address, re.I)
    state = m_state.group(1).upper() if m_state else default_state

    suburb = default_suburb
    if m_state:
        parts = raw_address[:m_state.start()].strip().rstrip(',').split(',')
        if parts:
            cand = parts[-1].strip()
            if cand and len(cand) < 35 and not cand.isdigit():
                suburb = cand
    return suburb, state, postcode


class SerperLeadHarvester:
    def __init__(self):
        self.api_key = os.getenv("SERPER_API_KEY")
        self.pg = get_pg_connection()
        self.crawler = WebsiteCrawler(max_pages_per_site=3, timeout_sec=6, rate_limit_per_domain_sec=1.0)
        self.abn_service = ABNLookupService()
        self.seen_domains: Set[str] = set()
        self.seen_phones: Set[str] = set()
        self.completed_queries: Set[str] = self._load_completed_queries()
        self._load_existing_keys()
        self.last_alert_time: float = 0.0
        self.alert_active: bool = False
        self.session_queries_count: int = 0

    def _load_completed_queries(self) -> Set[str]:
        queries = set()
        # 1. Load from Neon DB (cross-machine persistence)
        try:
            self.execute_sql("""
                CREATE TABLE IF NOT EXISTS completed_serper_queries (
                    query TEXT PRIMARY KEY,
                    completed_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
                    places_count INT DEFAULT 0
                );
            """)
            rows = self.execute_sql("SELECT query FROM completed_serper_queries;")
            for r in rows:
                if r[0]:
                    queries.add(r[0])
            logger.info(f"Loaded {len(queries)} completed market queries from Neon PostgreSQL.")
        except Exception as e:
            logger.warning(f"Could not load completed queries from Neon DB: {e}")

        # 2. Also merge with local JSON cache
        if COMPLETED_QUERIES_FILE.exists():
            try:
                with open(COMPLETED_QUERIES_FILE, "r", encoding="utf-8") as f:
                    local_queries = set(json.load(f))
                    queries.update(local_queries)
            except Exception:
                pass

        logger.info(f"Total deduplicated completed search markets: {len(queries)}")
        return queries

    def get_today_queries_count(self) -> int:
        """Counts how many Serper queries were completed today in UTC from Neon DB."""
        try:
            rows = self.execute_sql("SELECT COUNT(*) FROM completed_serper_queries WHERE completed_at >= CURRENT_DATE;")
            if rows and len(rows) > 0 and rows[0][0] is not None:
                return int(rows[0][0])
        except Exception as e:
            logger.debug(f"Could not fetch today's query count from DB: {e}")
        return self.session_queries_count

    def _save_completed_query(self, query: str, places_count: int = 0):
        self.completed_queries.add(query)
        # 1. Save to local JSON
        try:
            COMPLETED_QUERIES_FILE.parent.mkdir(parents=True, exist_ok=True)
            with open(COMPLETED_QUERIES_FILE, "w", encoding="utf-8") as f:
                json.dump(list(self.completed_queries), f)
        except Exception:
            pass

        # 2. Save to Neon DB
        try:
            q_escaped = query.replace("'", "''")
            self.execute_sql(f"""
                INSERT INTO completed_serper_queries (query, places_count)
                VALUES ('{q_escaped}', {places_count})
                ON CONFLICT (query) DO UPDATE SET
                    completed_at = CURRENT_TIMESTAMP,
                    places_count = EXCLUDED.places_count;
            """)
        except Exception as e:
            logger.debug(f"Failed to record completed query in DB: {e}")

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
                    logger.warning(f"Database query error (attempt {attempt+1}/{retries}): {e}. Reconnecting in {delay}s...")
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

    def _load_existing_keys(self):
        try:
            doms = self.execute_sql("SELECT domain FROM businesses WHERE domain IS NOT NULL;")
            for d in doms:
                if d[0]:
                    self.seen_domains.add(d[0].lower())
            
            phones = self.execute_sql("SELECT phone_e164 FROM businesses WHERE phone_e164 IS NOT NULL;")
            for p in phones:
                if p[0]:
                    self.seen_phones.add(p[0])
            logger.info(f"Loaded {len(self.seen_domains)} existing domains and {len(self.seen_phones)} existing phones from Neon.")
        except Exception as e:
            logger.warning(f"Failed to pre-load existing keys: {e}")

    def notify_credits_exhausted(self, query: str = ""):
        now = time.time()
        # Cooldown: send external alert at most once every 30 minutes while still exhausted
        should_send_external = (now - self.last_alert_time >= 1800) or not self.alert_active
        self.last_alert_time = now
        self.alert_active = True

        banner = f"""
================================================================================
  [ALERT] ALL SERPER API CREDITS EXHAUSTED!
  Harvester is now PAUSED on query: "{query}"

  ACTION REQUIRED:
  1. Open your .env file on the VPS: nano .env
  2. Add or update SERPER_API_KEY=your_new_key (or comma-separated SERPER_API_KEYS)
  3. Save the file.
  The harvester will automatically detect the new key and resume immediately!
================================================================================
"""
        logger.error(banner)

        # 1. Update Neon DB worker_heartbeats with prominent alert
        try:
            det = {
                "alert": "CREDITS_EXHAUSTED",
                "message": "All Serper API keys exhausted. Please update SERPER_API_KEY in .env",
                "paused_at": datetime.now(timezone.utc).isoformat(),
                "query": query,
            }
            det_json = json.dumps(det).replace("'", "''")
            self.execute_sql(f"""
                INSERT INTO worker_heartbeats (worker_name, worker_id, status, last_heartbeat, details)
                VALUES ('serper_harvester', 'harvester-alert', 'CREDITS_EXHAUSTED', CURRENT_TIMESTAMP, '{det_json}'::jsonb)
                ON CONFLICT (worker_name) DO UPDATE SET
                    status = 'CREDITS_EXHAUSTED',
                    last_heartbeat = CURRENT_TIMESTAMP,
                    details = EXCLUDED.details;
            """)
        except Exception as e:
            logger.debug(f"Could not record exhaustion heartbeat: {e}")

        if not should_send_external:
            return

        # Email Notification via SMTP if configured in .env
        email_to = os.getenv("ALERT_EMAIL_TO")
        smtp_host = os.getenv("SMTP_HOST")
        if email_to and smtp_host:
            try:
                import smtplib
                from email.mime.text import MIMEText
                from email.mime.multipart import MIMEMultipart

                smtp_port = int(os.getenv("SMTP_PORT", 587))
                smtp_user = os.getenv("SMTP_USER", "")
                smtp_pass = os.getenv("SMTP_PASSWORD", "")
                sender = os.getenv("ALERT_EMAIL_FROM", smtp_user or "alerts@leads.internal")

                msg = MIMEMultipart()
                msg["Subject"] = "🚨 [AU Leads Alert] Serper API Credits Exhausted"
                msg["From"] = sender
                msg["To"] = email_to

                body = (
                    "Hello,\n\n"
                    "All configured Serper API keys on your VPS have exhausted their free search credits.\n\n"
                    f"Query: {query}\n"
                    f"Timestamp: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}\n\n"
                    "ACTION REQUIRED:\n"
                    "1. Get a new free key from https://serper.dev\n"
                    "2. Update SERPER_API_KEY in your VPS .env file: nano .env\n"
                    "3. Save the file. The harvester is standing by and will automatically detect the new key and resume.\n\n"
                    "- Australian Lead Generation Pipeline"
                )
                msg.attach(MIMEText(body, "plain"))

                if smtp_port == 465:
                    with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=12) as server:
                        if smtp_user and smtp_pass:
                            server.login(smtp_user, smtp_pass)
                        server.send_message(msg)
                else:
                    with smtplib.SMTP(smtp_host, smtp_port, timeout=12) as server:
                        server.starttls()
                        if smtp_user and smtp_pass:
                            server.login(smtp_user, smtp_pass)
                        server.send_message(msg)
                logger.info(f"Sent credit exhaustion email notification to {email_to}.")
            except Exception as ee:
                logger.warning(f"Failed to send alert email: {ee}")

    def notify_credits_restored(self):
        if not self.alert_active:
            return
        self.alert_active = False
        logger.info("""
================================================================================
  [RESUMED] New Serper API key detected with active credits!
  Resuming lead harvesting operations.
================================================================================
""")
        try:
            self.execute_sql("""
                INSERT INTO worker_heartbeats (worker_name, worker_id, status, last_heartbeat, details)
                VALUES ('serper_harvester', 'harvester-live', 'running', CURRENT_TIMESTAMP, '{"status": "active", "message": "Key replaced, harvester running"}'::jsonb)
                ON CONFLICT (worker_name) DO UPDATE SET
                    status = 'running',
                    last_heartbeat = CURRENT_TIMESTAMP,
                    details = EXCLUDED.details;
            """)
        except Exception:
            pass

        email_to = os.getenv("ALERT_EMAIL_TO")
        smtp_host = os.getenv("SMTP_HOST")
        if email_to and smtp_host:
            try:
                import smtplib
                from email.mime.text import MIMEText
                from email.mime.multipart import MIMEMultipart

                smtp_port = int(os.getenv("SMTP_PORT", 587))
                smtp_user = os.getenv("SMTP_USER", "")
                smtp_pass = os.getenv("SMTP_PASSWORD", "")
                sender = os.getenv("ALERT_EMAIL_FROM", smtp_user or "alerts@leads.internal")

                msg = MIMEMultipart()
                msg["Subject"] = "✅ [AU Leads Resolved] Serper API Key Updated & Harvester Resumed"
                msg["From"] = sender
                msg["To"] = email_to

                body = (
                    "Hello,\n\n"
                    "A new active Serper API key has been detected in .env!\n\n"
                    f"Timestamp: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}\n"
                    "The harvester has resumed lead harvesting automatically.\n\n"
                    "- Australian Lead Generation Pipeline"
                )
                msg.attach(MIMEText(body, "plain"))

                if smtp_port == 465:
                    with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=12) as server:
                        if smtp_user and smtp_pass:
                            server.login(smtp_user, smtp_pass)
                        server.send_message(msg)
                else:
                    with smtplib.SMTP(smtp_host, smtp_port, timeout=12) as server:
                        server.starttls()
                        if smtp_user and smtp_pass:
                            server.login(smtp_user, smtp_pass)
                        server.send_message(msg)
                logger.info("Sent resolution email notification.")
            except Exception as ee:
                logger.debug(f"Failed to send resolution email: {ee}")

    def get_api_keys(self) -> List[str]:
        load_dotenv(override=True)
        # Prioritize SERPER_API_KEY if defined and non-empty
        single_key = (os.getenv("SERPER_API_KEY") or "").strip()
        multi_keys = (os.getenv("SERPER_API_KEYS") or "").strip()
        raw_keys = single_key if single_key else multi_keys
        keys = [k.strip("'\"\r\n ") for k in re.split(r'[,;\n]', raw_keys) if k.strip("'\"\r\n ")]
        return keys

    def query_google_places(self, trade: str, city: str, state: str) -> Optional[List[Dict[str, Any]]]:
        keys = self.get_api_keys()
        if not keys:
            logger.warning("No SERPER_API_KEY or SERPER_API_KEYS found in .env.")
            self.notify_credits_exhausted(f"{trade} in {city} {state}")
            return None

        query = f"{trade} in {city} {state}"
        payload = json.dumps({
            "q": query,
            "gl": "au",
            "hl": "en"
        })

        for key_idx, key in enumerate(keys):
            headers = {
                "X-API-KEY": key,
                "Content-Type": "application/json"
            }
            try:
                r = httpx.post(SERPER_MAPS_URL, headers=headers, content=payload, timeout=12)
                if r.status_code == 200:
                    data = r.json()
                    places = data.get("places", [])
                    self._save_completed_query(query, places_count=len(places))
                    self.session_queries_count += 1
                    self.notify_credits_restored()
                    return places
                elif r.status_code == 400 and "not enough credits" in r.text.lower():
                    logger.warning(f"[CREDITS EXHAUSTED] Key #{key_idx+1} ({key[:6]}...{key[-4:]}) has 0 credits. Rotating to next key...")
                    continue
                elif r.status_code in (401, 403) or "unauthorized" in r.text.lower() or "invalid api key" in r.text.lower():
                    logger.error(f"[INVALID KEY] Key #{key_idx+1} ({key[:6]}...) is invalid or unauthorized: {r.text[:200]}")
                    continue
                else:
                    logger.warning(f"Serper API Maps returned HTTP {r.status_code} on key #{key_idx+1}: {r.text[:200]}")
            except Exception as e:
                logger.error(f"Serper API Maps request failed for '{query}' on key #{key_idx+1}: {e}")

        logger.warning(f"[ALL KEYS EXHAUSTED] All {len(keys)} Serper keys have exhausted their credits.")
        self.notify_credits_exhausted(query)
        return None

    def query_facebook_snippets(self, trade: str, city: str, state: str) -> Optional[List[Dict[str, Any]]]:
        keys = self.get_api_keys()
        if not keys:
            self.notify_credits_exhausted(f"{trade} in {city} {state}")
            return None

        query = f'facebook "{trade}" "{city}" "{state}"'
        payload = json.dumps({
            "q": query,
            "gl": "au",
            "hl": "en",
            "num": 15
        })

        all_keys_exhausted = True
        for key_idx, key in enumerate(keys):
            headers = {
                "X-API-KEY": key,
                "Content-Type": "application/json"
            }
            try:
                r = httpx.post(SERPER_SEARCH_URL, headers=headers, content=payload, timeout=12)
                if r.status_code == 200:
                    data = r.json()
                    self._save_completed_query(f"fb:{query}")
                    self.notify_credits_restored()
                    return data.get("organic", [])
                elif r.status_code == 400 and "not allowed for free accounts" in r.text.lower():
                    # Serper free tier disallows certain search patterns (e.g. site:)
                    logger.info("Serper free tier disallowed search pattern for Facebook snippets. Skipping without alerting.")
                    return []
                elif r.status_code == 400 and "not enough credits" in r.text.lower():
                    continue
                else:
                    all_keys_exhausted = False
                    logger.warning(f"Serper API search returned HTTP {r.status_code} on key #{key_idx+1}: {r.text[:200]}")
            except Exception as e:
                all_keys_exhausted = False
                logger.error(f"Serper API search failed for '{query}': {e}")

        if all_keys_exhausted:
            self.notify_credits_exhausted(query)
        return None

    def harvest_facebook_snippet(self, item: Dict[str, Any], trade: str, default_city: str, default_state: str):
        title = item.get("title", "").strip()
        snippet = item.get("snippet", "").strip()
        link = item.get("link", "").strip()

        if not link or "facebook.com" not in link.lower():
            return
        lower_link = link.lower()
        if any(bad in lower_link for bad in ["/groups/", "/login", "/recover", "/hashtag/", "/events/", "/photo", "/watch/", "/posts/"]):
            return

        name = re.sub(r"\s*[-|•·]\s*Facebook.*$", "", title, flags=re.I).strip()
        name = clean_biz_title(name)
        if not name or len(name) < 3 or any(g in name.lower() for g in ["login", "sign up", "forgot", "directory"]):
            return

        full_text = f"{title} {snippet}"
        raw_phones = extract_phones_from_html(full_text)
        primary_phone = None
        has_mobile = False
        phone_type = "Landline/Office"

        for rp in raw_phones:
            is_valid, norm, ptype = verify_phone_number(rp)
            if is_valid and norm:
                if ptype == "mobile" or is_au_mobile(norm):
                    primary_phone = norm
                    has_mobile = True
                    phone_type = "AU Mobile Number (+614)"
                    break
                elif not primary_phone:
                    primary_phone = norm

        raw_emails = extract_emails_from_html(snippet)
        published_email = None
        for em in raw_emails:
            clean_em = em.strip().lower()
            if not any(clean_em.endswith(x) for x in [".png", ".jpg", ".jpeg", ".css", ".js", ".svg"]):
                published_email = clean_em
                break

        if not primary_phone and not published_email:
            return

        if primary_phone and primary_phone in self.seen_phones:
            return

        norm_name = clean_biz_name(name)
        suburb = default_city
        state = default_state
        postcode = None

        m_pc = re.search(r'\b(0[89]\d{2}|[1-9]\d{3})\b', snippet)
        if m_pc:
            postcode = m_pc.group(1)

        owner_name = None
        evidence_quote = None
        m_owner = re.search(r'(?:owned\s+(?:and\s+operated\s+)?by|director\s*:?|founder\s*:?|licensee\s*:?|i\'m)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})', full_text, re.I)
        if m_owner:
            cand_name = m_owner.group(1).strip()
            if validate_person_name(cand_name, name):
                owner_name = cand_name
                evidence_quote = snippet[:250]

        owner_disp = derive_display_name(owner_name) if owner_name else None
        owner_v = bool(owner_disp)

        score_obj = {
            "has_mobile": has_mobile,
            "personal_mobile": has_mobile,
            "owner_verified": owner_v,
            "founder_name": owner_disp,
            "entity_type": None,
            "email_valid": bool(published_email),
            "email_status": "valid" if published_email else None,
            "email_published": published_email,
            "phone_e164": primary_phone,
            "phone_valid": bool(primary_phone),
            "website": None,
            "website_live": False,
            "abn_status": None,
            "abn": None,
        }
        score, tier, _ = calculate_lead_score(score_obj)

        insert_sql = f"""
            INSERT INTO businesses (
                business_name, normalized_name, trading_name,
                state, suburb, postcode, trade,
                phone_e164, phone_type, has_mobile,
                email_published, email_status,
                owner_name_full, owner_display_name, owner_role, owner_source, owner_verified,
                score, tier, lead_stage, trust_level, source_names,
                created_at, updated_at, last_enriched_at
            ) VALUES (
                {escape_sql(name)}, {escape_sql(norm_name)}, {escape_sql(name)},
                {escape_sql(state)}, {escape_sql(suburb)}, {escape_sql(postcode)}, {escape_sql(trade)},
                {escape_sql(primary_phone)}, {escape_sql(phone_type)}, {escape_sql(has_mobile)},
                {escape_sql(published_email)}, {escape_sql('Valid (syntax passed)' if published_email else None)},
                {escape_sql(owner_name)}, {escape_sql(owner_disp)}, {escape_sql('Owner' if owner_disp else None)}, 
                {escape_sql('google_snippet:facebook' if owner_disp else None)}, {escape_sql(owner_v)},
                {score}, {escape_sql(tier)}, 'facebook_snippet', 'medium', ARRAY['google_snippet:facebook', 'serper'],
                CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            )
            ON CONFLICT DO NOTHING
            RETURNING id;
        """
        try:
            res = self.execute_sql(insert_sql)
            if not res:
                return
            biz_id = res[0][0]

            if primary_phone:
                self.seen_phones.add(primary_phone)
                self.execute_sql(f"""
                    INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                    VALUES ({biz_id}, 'phone_e164', {escape_sql(primary_phone)}, 'google_snippet:facebook', {escape_sql(link)}, 0.85, CURRENT_TIMESTAMP);
                """)

            if published_email:
                self.execute_sql(f"""
                    INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                    VALUES ({biz_id}, 'email_published', {escape_sql(published_email)}, 'google_snippet:facebook', {escape_sql(link)}, 0.85, CURRENT_TIMESTAMP);
                """)

            if owner_v and owner_disp:
                self.execute_sql(f"""
                    INSERT INTO owners (business_id, name_full, display_name, role, source, evidence_quote, evidence_url, verified, created_at)
                    VALUES ({biz_id}, {escape_sql(owner_name)}, {escape_sql(owner_disp)}, 'Owner', 'google_snippet:facebook', {escape_sql(evidence_quote)}, {escape_sql(link)}, TRUE, CURRENT_TIMESTAMP)
                    ON CONFLICT DO NOTHING;
                """)

            mob_flag = "[04 MOBILE]" if has_mobile else "[PHONE]"
            email_flag = f"[EMAIL: {published_email}]" if published_email else ""
            owner_flag = f"[OWNER: {owner_disp}]" if owner_disp else ""
            logger.info(f"[FB SNIPPET] #{biz_id} | {name} ({state}) | {trade.upper()} | {tier} (Score: {score}) | {mob_flag} {primary_phone or 'No phone'} {email_flag} {owner_flag}")
        except Exception as e:
            logger.error(f"Error saving FB snippet lead '{name}': {e}")

    def harvest_place(self, place: Dict[str, Any], trade: str, default_city: str, default_state: str):
        raw_name = place.get("title", "").strip()
        if not raw_name:
            return

        name = clean_biz_title(raw_name)
        if not name:
            name = raw_name

        raw_phone = place.get("phoneNumber", "")
        norm_phone = normalize_au_phone(raw_phone) if raw_phone else None
        
        raw_website = place.get("website", "")
        domain = extract_domain(raw_website) if raw_website else None
        website = raw_website if domain else None

        # Filter out junk/aggregator sites
        if domain and domain in PLATFORM_DOMAIN_BLOCKLIST:
            website = None
            domain = None

        # High Quality Gate: Must have an authentic Australian phone or a dedicated business website
        if not norm_phone and not website:
            return

        # Deduplication check
        if domain and domain.lower() in self.seen_domains:
            return
        if norm_phone and norm_phone in self.seen_phones:
            return

        address = place.get("address", "")
        suburb, state, postcode = parse_au_address(address, default_state=default_state, default_suburb=default_city)

        # Website Deep Crawl for email & direct 04 mobile
        published_email = None
        crawled_mobile = None
        crawled_phone = None
        website_live = False

        if website:
            try:
                crawl_res = self.crawler.crawl_site(website)
                website_live = crawl_res.get("pages_crawled", 0) > 0
                
                # Check for direct Australian 04 mobile on website
                for p in crawl_res.get("phones", []):
                    if is_au_mobile(p):
                        crawled_mobile = p
                        break
                    elif not crawled_phone:
                        crawled_phone = p

                # Check for published email
                for em in crawl_res.get("emails", []):
                    if not any(em.endswith(x) for x in [".png", ".jpg", ".jpeg", ".css", ".js", ".svg"]):
                        published_email = em.lower()
                        break
            except Exception as e:
                logger.debug(f"Website crawl error for {website}: {e}")

        # Choose best primary phone: Prioritize direct AU mobile (+614...)
        primary_phone = crawled_mobile or norm_phone or crawled_phone
        has_mobile = bool(primary_phone and is_au_mobile(primary_phone))

        # ABR / ABN Matching
        abn = None
        entity_type = None
        abn_status = None
        owner_name_full = None
        owner_display_name = None
        owner_role = None
        owner_source = None
        owner_verified = False

        try:
            abn_match = self.abn_service.search_by_name(name, postcode=postcode, state=state)
            if abn_match and abn_match.get("score", 0) >= 0.85:
                abn = abn_match.get("abn")
                entity_type = abn_match.get("entity_type")
                abn_status = "Active" if abn_match.get("is_active") else "Inactive"
                
                # Check if Sole Trader (Individual owner verified!)
                if entity_type and ("individual" in entity_type.lower() or "sole trader" in entity_type.lower()):
                    legal_name = abn_match.get("legal_name")
                    if legal_name:
                        owner_name_full = legal_name
                        owner_display_name = derive_display_name(legal_name)
                        owner_role = "Sole Trader"
                        owner_source = "abr_register"
                        owner_verified = True
        except Exception as e:
            logger.debug(f"ABN search error for {name}: {e}")

        # Lead Score & Tier
        biz_score_obj = {
            "has_mobile": has_mobile,
            "personal_mobile": has_mobile,
            "owner_verified": owner_verified,
            "founder_name": owner_display_name,
            "entity_type": entity_type,
            "email_valid": bool(published_email),
            "email_status": "valid" if published_email else None,
            "email_published": published_email,
            "phone_e164": primary_phone,
            "phone_valid": bool(primary_phone),
            "website": website,
            "website_live": website_live,
            "abn_status": abn_status,
            "abn": abn,
            "evidence": ([{"source_name": "google_maps", "field": "phone_e164"}] if primary_phone else []) +
                        ([{"source_name": "abr_register", "field": "phone_e164"}] if abn else []),
        }
        score, tier, _ = calculate_lead_score(biz_score_obj)

        norm_name = clean_biz_name(name, trade=trade)
        phone_type = "AU Mobile Number (+614)" if has_mobile else ("Landline/Office" if primary_phone else None)
        lead_stage = "enriched" if (published_email or primary_phone) else "discovered"
        trust_level = "verified"

        # Database Insertion / Upsert
        try:
            # Check if domain or phone already exists in DB
            existing_id = None
            if domain:
                res = self.execute_sql(f"SELECT id FROM businesses WHERE domain = {escape_sql(domain)} LIMIT 1;")
                if res:
                    existing_id = res[0][0]
            if not existing_id and primary_phone:
                res = self.execute_sql(f"SELECT id FROM businesses WHERE phone_e164 = {escape_sql(primary_phone)} LIMIT 1;")
                if res:
                    existing_id = res[0][0]

            if existing_id:
                # Update existing
                update_sql = f"""
                    UPDATE businesses
                    SET phone_e164 = COALESCE(phone_e164, {escape_sql(primary_phone)}),
                        phone_type = COALESCE(phone_type, {escape_sql(phone_type)}),
                        has_mobile = COALESCE(has_mobile, FALSE) OR {escape_sql(has_mobile)},
                        website = COALESCE(website, {escape_sql(website)}),
                        domain = COALESCE(domain, {escape_sql(domain)}),
                        website_live = COALESCE(website_live, FALSE) OR {escape_sql(website_live)},
                        email_published = COALESCE(email_published, {escape_sql(published_email)}),
                        email_status = CASE WHEN {escape_sql(published_email)} IS NOT NULL THEN 'Valid (syntax passed)' ELSE email_status END,
                        abn = COALESCE(abn, {escape_sql(abn)}),
                        entity_type = COALESCE(entity_type, {escape_sql(entity_type)}),
                        abn_status = COALESCE(abn_status, {escape_sql(abn_status)}),
                        score = GREATEST(score, {score}),
                        tier = CASE WHEN {escape_sql(tier)} = 'Premium A' THEN 'Premium A' 
                                    WHEN {escape_sql(tier)} = 'Premium B' AND tier != 'Premium A' THEN 'Premium B' 
                                    ELSE tier END,
                        lead_stage = 'enriched',
                        last_enriched_at = CURRENT_TIMESTAMP,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = {existing_id};
                """
                self.execute_sql(update_sql)
                biz_id = existing_id
                action = "UPDATED"
            else:
                # Insert new
                source_names_arr = "ARRAY['google_maps', 'serper']"
                if published_email or crawled_mobile:
                    source_names_arr = "ARRAY['google_maps', 'website_crawl', 'serper']"

                insert_sql = f"""
                    INSERT INTO businesses (
                        business_name, normalized_name, trading_name, entity_type,
                        abn, abn_status, state, suburb, postcode, address, trade,
                        phone_e164, phone_type, has_mobile, website, domain, website_live,
                        email_published, email_status,
                        owner_name_full, owner_display_name, owner_role, owner_source, owner_verified,
                        score, tier, lead_stage, trust_level, source_names,
                        created_at, updated_at, last_enriched_at
                    ) VALUES (
                        {escape_sql(name)}, {escape_sql(norm_name)}, {escape_sql(name)}, {escape_sql(entity_type)},
                        {escape_sql(abn)}, {escape_sql(abn_status)}, {escape_sql(state)}, {escape_sql(suburb)}, {escape_sql(postcode)}, {escape_sql(address)}, {escape_sql(trade)},
                        {escape_sql(primary_phone)}, {escape_sql(phone_type)}, {escape_sql(has_mobile)}, {escape_sql(website)}, {escape_sql(domain)}, {escape_sql(website_live)},
                        {escape_sql(published_email)}, {escape_sql('Valid (syntax passed)' if published_email else None)},
                        {escape_sql(owner_name_full)}, {escape_sql(owner_display_name)}, {escape_sql(owner_role)}, {escape_sql(owner_source)}, {escape_sql(owner_verified)},
                        {score}, {escape_sql(tier)}, {escape_sql(lead_stage)}, {escape_sql(trust_level)}, {source_names_arr},
                        CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                    ) RETURNING id;
                """
                res = self.execute_sql(insert_sql)
                biz_id = res[0][0]
                action = "INSERTED"

            # Add to local cache to prevent re-querying
            if domain:
                self.seen_domains.add(domain.lower())
            if primary_phone:
                self.seen_phones.add(primary_phone)

            # Insert Evidence
            evidence_url = website or f"https://www.google.com/maps/search/?api=1&query={urllib.parse.quote(name + ' ' + address)}"
            if primary_phone:
                self.execute_sql(f"""
                    INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                    VALUES ({biz_id}, 'phone_e164', {escape_sql(primary_phone)}, 'google_maps', {escape_sql(evidence_url)}, 1.0, CURRENT_TIMESTAMP);
                """)
            if published_email:
                self.execute_sql(f"""
                    INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                    VALUES ({biz_id}, 'email_published', {escape_sql(published_email)}, 'website_crawl', {escape_sql(website)}, 1.0, CURRENT_TIMESTAMP);
                """)

            # Insert Owner if verified
            if owner_verified and owner_display_name:
                self.execute_sql(f"""
                    INSERT INTO owners (business_id, name_full, display_name, role, source, verified, created_at)
                    VALUES ({biz_id}, {escape_sql(owner_name_full)}, {escape_sql(owner_display_name)}, 'Sole Trader', 'abr_register', TRUE, CURRENT_TIMESTAMP)
                    ON CONFLICT DO NOTHING;
                """)

            mob_flag = "[04 MOBILE]" if has_mobile else "[PHONE]"
            email_flag = f"[EMAIL: {published_email}]" if published_email else ""
            owner_flag = f"[OWNER: {owner_display_name}]" if owner_display_name else ""
            logger.info(f"[{action}] #{biz_id} | {name} ({state}) | {trade.upper()} | {tier} (Score: {score}) | {mob_flag} {primary_phone or 'No phone'} {email_flag} {owner_flag}")

        except Exception as e:
            logger.error(f"DB error saving lead '{name}': {e}")

    def run_continuous_harvest(self):
        logger.info("================================================================================")
        logger.info("   AUSTRALIAN NATIONWIDE LEAD HARVESTER (EXPANDED GRID + AUTO-RESUME)")
        logger.info("================================================================================")
        logger.info(f"Targeting {len(TRADES)} Niches across {len(CITIES)} Australian Commercial Suburbs & Hubs.")
        logger.info(f"Already completed {len(self.completed_queries)} unique search markets.")
        logger.info("================================================================================")

        cycle = 0
        while True:
            cycle += 1
            logger.info(f"\n--- Starting Harvest Cycle #{cycle} ---")
            for city_obj in CITIES:
                city = city_obj["city"]
                state = city_obj["state"]
                for trade in TRADES:
                    while is_engine_paused():
                        logger.info("[PAUSED] Harvester is paused by user. Standing by...")
                        time.sleep(5)

                    query = f"{trade} in {city} {state}"
                    if query in self.completed_queries:
                        continue  # Do not waste API credits on already harvested markets!

                    # Safety Daily Quota Check (prevents runaway credit burn and enforces daily cap)
                    max_queries_str = os.getenv("SERPER_DAILY_MAX_QUERIES") or os.getenv("SERPER_MAX_QUERIES", "0")
                    try:
                        max_queries = int(max_queries_str.strip())
                    except (ValueError, AttributeError):
                        max_queries = 0

                    if max_queries > 0:
                        today_count = self.get_today_queries_count()
                        if today_count >= max_queries:
                            logger.info("=" * 80)
                            logger.info(f"  [DAILY CREDIT CAP REACHED] Harvested {today_count}/{max_queries} Serper queries today.")
                            logger.info("  Harvester entering daily standby until next calendar day (midnight UTC).")
                            logger.info("  NOTE: Background Enrichment Worker continues 24/7 crawling websites with 0 Serper credits!")
                            logger.info("  To increase limit immediately, update SERPER_MAX_QUERIES in .env.")
                            logger.info("=" * 80)
                            while True:
                                load_dotenv(override=True)
                                try:
                                    env_val = os.getenv("SERPER_DAILY_MAX_QUERIES") or os.getenv("SERPER_MAX_QUERIES", "0")
                                    new_max = int(env_val.strip() or 0)
                                except (ValueError, AttributeError):
                                    new_max = 0
                                
                                # Check if calendar day rolled over or limit increased
                                current_today_count = self.get_today_queries_count()
                                if new_max == 0 or current_today_count < new_max:
                                    logger.info(f"[RESUMING] Quota available ({current_today_count}/{new_max if new_max > 0 else 'unlimited'}). Resuming harvester...")
                                    break
                                time.sleep(30)

                    today_so_far = self.get_today_queries_count()
                    cap_info = f" [Today's Cap: {today_so_far + 1}/{max_queries}]" if max_queries > 0 else ""
                    logger.info(f"Fetching Google Places{cap_info}: {trade} in {city}, {state}...")
                    places = self.query_google_places(trade=trade, city=city, state=state)
                    while places is None:
                        # None indicates all keys exhausted or missing
                        logger.info("Harvester on standby: waiting 15s for active Serper key...")
                        time.sleep(15)
                        places = self.query_google_places(trade=trade, city=city, state=state)

                    logger.info(f"-> Serper returned {len(places)} listings for {trade} in {city}.")
                    for place in places:
                        self.harvest_place(place, trade=trade, default_city=city, default_state=state)
                        time.sleep(0.5)  # Respectful pacing between website crawls
                    
                    time.sleep(1.0)  # Serper API rate spacing

                    # Facebook snippets: disabled by default to save 50% of Serper credits!
                    # Enable only if ENABLE_FACEBOOK_SNIPPETS=true in .env
                    enable_fb = os.getenv("ENABLE_FACEBOOK_SNIPPETS", "false").lower() == "true"
                    if enable_fb:
                        fb_tag = f'fb:facebook "{trade}" "{city}" "{state}"'
                        if fb_tag not in self.completed_queries:
                            logger.info(f"Fetching Facebook Snippets: {trade} in {city}, {state}...")
                            fb_items = self.query_facebook_snippets(trade=trade, city=city, state=state)
                            if fb_items:
                                logger.info(f"-> Serper returned {len(fb_items)} Facebook snippets for {trade} in {city}.")
                                for item in fb_items:
                                    self.harvest_facebook_snippet(item, trade=trade, default_city=city, default_state=state)
                            time.sleep(1.0)
            
            logger.info("Sweep completed. Pausing 60 seconds before next pass...")
            time.sleep(60)


if __name__ == "__main__":
    harvester = SerperLeadHarvester()
    harvester.run_continuous_harvest()
