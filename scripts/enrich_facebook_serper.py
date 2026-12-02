"""
Targeted Facebook Snippet Enrichment Worker (Paid Serper `site:facebook.com`)

Enriches EXISTING Google-scraped leads in Neon PostgreSQL that are missing
high-value contact fields (AU mobile, email, or verified owner) by querying
Google's index of Facebook pages via Serper (`site:facebook.com`).

Zero direct HTTP requests are sent to facebook.com.

Usage:
    # Safe 100-lead pilot test (default)
    python scripts/enrich_facebook_serper.py --limit 100

    # Dry run (shows queries without spending Serper credits or writing DB)
    python scripts/enrich_facebook_serper.py --limit 10 --dry-run

    # Filter by state/trade or only leads missing a 04 mobile
    python scripts/enrich_facebook_serper.py --limit 100 --state NSW --only-missing-mobile
"""

import os
import re
import sys
import json
import time
import argparse
import logging
import urllib.parse
from pathlib import Path
from typing import Dict, Any, List, Optional, Tuple

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv
load_dotenv()

if sys.stdout.encoding != "utf-8":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

import httpx
import pg8000.native
from rapidfuzz import fuzz

from app.enrich.contact_extract import extract_emails_from_html, extract_phones_from_html
from app.enrich.founder_extract import FounderExtractor
from app.verify.phone_verify import is_au_mobile, verify_phone_number
from app.resolve.entity_match import clean_biz_name
from app.scoring import calculate_lead_score
from scripts.abn_bulk_stream import derive_display_name

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [FBEnricher] %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("supervisor.log", encoding="utf-8", mode="a"),
    ],
)
logger = logging.getLogger("FacebookSerperEnricher")

SERPER_SEARCH_URL = "https://google.serper.dev/search"
BAD_FB_SEGMENTS = (
    "/groups/", "/login", "/recover", "/hashtag/",
    "/events/", "/photo", "/watch/", "/posts/", "/reel/",
)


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


def get_serper_keys() -> List[str]:
    load_dotenv(override=True)
    raw_primary = os.getenv("SERPER_API_KEY", "").strip()
    raw_pool = os.getenv("SERPER_API_KEYS", "").strip()
    keys: List[str] = []
    for k in [raw_primary] + re.split(r"[,;\n]", raw_pool):
        k = k.strip()
        if k and k not in keys:
            keys.append(k)
    return keys


def clean_fb_title(title: str) -> str:
    cleaned = re.sub(r"\s*[|•·]\s*Facebook.*$", "", title or "", flags=re.I).strip()
    cleaned = re.sub(r"\s*[-–—]\s*(?:Home|About|Posts|Reviews|Photos|Videos|Facebook).*$", "", cleaned, flags=re.I).strip()
    cleaned = re.sub(r"\s+on Facebook.*$", "", cleaned, flags=re.I).strip()
    cleaned = re.sub(r"^\(\d+\)\s*", "", cleaned).strip()
    return cleaned


def is_confident_fb_match(
    biz_name: str,
    trade: str,
    suburb: str,
    state: str,
    existing_phone: str,
    fb_title: str,
    fb_snippet: str,
    fb_url: str,
) -> Tuple[bool, float]:
    """Verify the Google Facebook result actually belongs to this business."""
    lower_url = (fb_url or "").lower()
    if "facebook.com" not in lower_url or any(seg in lower_url for seg in BAD_FB_SEGMENTS):
        return False, 0.0

    cand_title = clean_fb_title(fb_title)
    if not cand_title or len(cand_title) < 3:
        return False, 0.0
    if any(bad in cand_title.lower() for bad in ("log in", "sign up", "facebook")):
        return False, 0.0

    norm_biz = clean_biz_name(biz_name, trade=trade or "")
    norm_cand = clean_biz_name(cand_title, trade=trade or "")
    name_score = max(
        fuzz.token_sort_ratio(norm_biz, norm_cand),
        fuzz.token_sort_ratio(biz_name.lower(), cand_title.lower()),
    )

    combined_text = f"{fb_title} {fb_snippet}".lower()
    geo_hit = bool(
        (suburb and suburb.lower() in combined_text)
        or (state and re.search(rf"\b{re.escape(state.lower())}\b", combined_text))
    )

    # Strong name match, or moderate name match corroborated by suburb/state
    if name_score >= 78:
        return True, round(name_score / 100.0, 2)
    if name_score >= 65 and geo_hit:
        return True, round(name_score / 100.0, 2)

    # Exact phone match in snippet
    if existing_phone:
        digits_existing = re.sub(r"\D", "", existing_phone)[-8:]
        digits_snippet = re.sub(r"\D", "", combined_text)
        if len(digits_existing) >= 8 and digits_existing in digits_snippet:
            return True, 0.95

    return False, 0.0


def query_serper_facebook(
    keys: List[str],
    biz_name: str,
    suburb: str,
    state: str,
) -> Tuple[Optional[List[Dict[str, Any]]], bool]:
    """
    Runs `site:facebook.com "<biz_name>" "<location>"` against Serper Search.
    Returns (organic_results, credit_spent).
    """
    if suburb and suburb.strip() and state and state.strip():
        query = f'site:facebook.com "{biz_name}" "{suburb.strip()}" {state.strip().upper()}'
    elif suburb and suburb.strip():
        query = f'site:facebook.com "{biz_name}" "{suburb.strip()}" Australia'
    elif state and state.strip():
        query = f'site:facebook.com "{biz_name}" {state.strip().upper()} Australia'
    else:
        query = f'site:facebook.com "{biz_name}" Australia'
    payload = json.dumps({"q": query, "gl": "au", "hl": "en", "num": 5})

    for idx, key in enumerate(keys):
        headers = {"X-API-KEY": key, "Content-Type": "application/json"}
        try:
            resp = httpx.post(SERPER_SEARCH_URL, headers=headers, content=payload, timeout=12)
            if resp.status_code == 200:
                return resp.json().get("organic", []), True
            if resp.status_code == 400 and "not enough credits" in resp.text.lower():
                logger.warning(f"Serper key #{idx + 1} exhausted. Trying next key...")
                continue
            logger.warning(f"Serper HTTP {resp.status_code} for '{query}': {resp.text[:200]}")
            return None, False
        except Exception as e:
            logger.error(f"Serper request failed for '{query}': {e}")
            return None, False

    logger.error("All configured Serper API keys are exhausted.")
    return None, False


def sql_literal(val: Any) -> str:
    """Safely format a Python value as a PostgreSQL literal for Simple Query execution (PgBouncer-safe)."""
    if val is None:
        return "NULL"
    if isinstance(val, bool):
        return "TRUE" if val else "FALSE"
    if isinstance(val, int):
        return str(int(val))
    if isinstance(val, float):
        return str(float(val))
    s = str(val).replace("\x00", "").replace("'", "''")
    return f"'{s}'"


def ensure_fb_columns(pg: pg8000.native.Connection):
    pg.run("""
        ALTER TABLE businesses
        ADD COLUMN IF NOT EXISTS social_links TEXT,
        ADD COLUMN IF NOT EXISTS facebook_url TEXT,
        ADD COLUMN IF NOT EXISTS fb_enriched_at TIMESTAMP WITH TIME ZONE;
    """)


def run_facebook_enrichment(
    limit: int = 100,
    state_filter: Optional[str] = None,
    trade_filter: Optional[str] = None,
    only_missing_mobile: bool = False,
    dry_run: bool = False,
):
    keys = get_serper_keys()
    if not keys and not dry_run:
        raise RuntimeError("SERPER_API_KEY / SERPER_API_KEYS is missing in .env")

    pg = get_pg_connection()
    ensure_fb_columns(pg)

    conditions = [
        "fb_enriched_at IS NULL",
        "business_name IS NOT NULL",
        "trim(business_name) != ''",
        "business_name !~* '\\m(llc|inc)\\M'",
    ]

    if only_missing_mobile:
        conditions.append("COALESCE(has_mobile, FALSE) = FALSE")
    else:
        conditions.append(
            "(COALESCE(has_mobile, FALSE) = FALSE OR email_published IS NULL OR trim(email_published) = '' OR COALESCE(owner_verified, FALSE) = FALSE)"
        )

    if state_filter:
        conditions.append(f"UPPER(TRIM(state)) = {sql_literal(state_filter.strip().upper())}")
    if trade_filter:
        conditions.append(f"LOWER(TRIM(trade)) = {sql_literal(trade_filter.strip().lower())}")

    where_sql = " AND ".join(conditions)
    rows = pg.run(
        f"""
        SELECT
            id, business_name, trade, suburb, state,
            phone_e164, has_mobile, email_published, website, website_live,
            abn, abn_status, entity_type, owner_verified, owner_display_name, social_links
        FROM businesses
        WHERE {where_sql}
        ORDER BY (COALESCE(has_mobile, FALSE) = FALSE) DESC, id DESC
        LIMIT {int(limit)};
        """
    )

    logger.info(f"Loaded {len(rows)} candidate leads for targeted Facebook Serper enrichment (dry_run={dry_run}).")

    extractor = FounderExtractor(llm_provider=None)  # Zero extra LLM cost; strict regex + verbatim check
    stats = {
        "processed": 0,
        "credits_used": 0,
        "fb_matched": 0,
        "new_mobiles": 0,
        "new_emails": 0,
        "new_owners": 0,
    }

    for row in rows:
        (
            biz_id, biz_name, trade, suburb, state,
            curr_phone, curr_has_mobile, curr_email, website, website_live,
            abn, abn_status, entity_type, curr_owner_verified, curr_owner_name, curr_social_raw
        ) = row

        if dry_run:
            loc = f'"{suburb}" {state}' if suburb and state else f'"{suburb or state or "Australia"}"'
            logger.info(f'[DRY-RUN] #{biz_id} | Query: site:facebook.com "{biz_name}" {loc}')
            stats["processed"] += 1
            continue

        organic, spent = query_serper_facebook(keys, biz_name, suburb or "", state or "")
        if spent:
            stats["credits_used"] += 1
        if organic is None:
            logger.warning("Stopping early due to Serper error or exhausted credits.")
            break

        stats["processed"] += 1

        # Find best matching Facebook Business Page result
        best_item = None
        best_conf = 0.0
        for item in organic:
            ok, conf = is_confident_fb_match(
                biz_name=biz_name,
                trade=trade or "",
                suburb=suburb or "",
                state=state or "",
                existing_phone=curr_phone or "",
                fb_title=item.get("title", ""),
                fb_snippet=item.get("snippet", ""),
                fb_url=item.get("link", ""),
            )
            if ok and conf > best_conf:
                best_conf = conf
                best_item = item

        if not best_item:
            pg.run(f"UPDATE businesses SET fb_enriched_at = CURRENT_TIMESTAMP WHERE id = {int(biz_id)};")
            time.sleep(0.35)
            continue

        stats["fb_matched"] += 1
        fb_url = best_item.get("link", "").strip()
        full_text = f"{best_item.get('title', '')} {best_item.get('snippet', '')}".strip()

        # 1. Extract phones (prioritize 04 / +614 mobile)
        new_mobile = None
        new_landline = None
        for raw_ph in extract_phones_from_html(full_text):
            valid, norm_ph, ptype = verify_phone_number(raw_ph)
            if valid and norm_ph:
                if ptype == "mobile" or is_au_mobile(norm_ph):
                    new_mobile = norm_ph
                    break
                elif not new_landline:
                    new_landline = norm_ph

        # 2. Extract email
        new_email = None
        for em in extract_emails_from_html(full_text):
            em_clean = em.strip().lower()
            if not any(em_clean.endswith(ext) for ext in (".png", ".jpg", ".jpeg", ".css", ".js", ".svg")):
                new_email = em_clean
                break

        # 3. Extract founder/owner from snippet with strict verbatim check
        new_owner_name = None
        new_owner_role = None
        new_owner_quote = None
        if not curr_owner_verified:
            founders = extractor.extract_founder(
                page_text=full_text,
                source_url=fb_url,
                business_name=biz_name,
            )
            if founders:
                new_owner_name = founders[0]["founder_name"]
                new_owner_role = founders[0].get("founder_role", "Owner")
                new_owner_quote = founders[0].get("evidence_quote", "")

        # Merge social_links JSON
        try:
            social_dict = json.loads(curr_social_raw) if curr_social_raw else {}
            if not isinstance(social_dict, dict):
                social_dict = {}
        except Exception:
            social_dict = {}
        social_dict["facebook"] = fb_url

        final_phone = curr_phone
        final_has_mobile = bool(curr_has_mobile)
        phone_type = None
        if new_mobile and not curr_has_mobile:
            final_phone = new_mobile
            final_has_mobile = True
            phone_type = "AU Mobile Number (+614)"
            stats["new_mobiles"] += 1
            pg.run(
                f"""
                INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                VALUES ({int(biz_id)}, 'phone_e164', {sql_literal(new_mobile)}, 'facebook_google_snippet', {sql_literal(fb_url)}, {float(best_conf)}, CURRENT_TIMESTAMP);
                """
            )
        elif new_landline and not curr_phone:
            final_phone = new_landline
            phone_type = "Landline/Office"

        final_email = curr_email
        if new_email and not (curr_email and curr_email.strip()):
            final_email = new_email
            stats["new_emails"] += 1
            pg.run(
                f"""
                INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                VALUES ({int(biz_id)}, 'email_published', {sql_literal(new_email)}, 'facebook_google_snippet', {sql_literal(fb_url)}, {float(best_conf)}, CURRENT_TIMESTAMP);
                """
            )

        final_owner_verified = bool(curr_owner_verified)
        final_owner_disp = curr_owner_name
        if new_owner_name and not curr_owner_verified:
            final_owner_verified = True
            final_owner_disp = derive_display_name(new_owner_name)
            stats["new_owners"] += 1
            pg.run(
                f"""
                INSERT INTO owners (business_id, name_full, display_name, role, source, evidence_quote, evidence_url, verified, created_at)
                VALUES ({int(biz_id)}, {sql_literal(new_owner_name)}, {sql_literal(final_owner_disp)}, {sql_literal(new_owner_role)}, 'facebook_google_snippet', {sql_literal(new_owner_quote)}, {sql_literal(fb_url)}, TRUE, CURRENT_TIMESTAMP)
                ON CONFLICT DO NOTHING;
                """
            )

        # Recompute honest score & tier
        score_obj = {
            "has_mobile": final_has_mobile,
            "personal_mobile": final_has_mobile,
            "owner_verified": final_owner_verified,
            "founder_name": final_owner_disp,
            "entity_type": entity_type,
            "email_valid": bool(final_email),
            "email_status": "valid" if final_email else None,
            "email_published": final_email,
            "phone_e164": final_phone,
            "phone_valid": bool(final_phone),
            "website": website,
            "website_live": bool(website_live),
            "abn_status": abn_status,
            "abn": abn,
        }
        new_score, new_tier, _ = calculate_lead_score(score_obj)

        phone_sql = sql_literal(final_phone if (new_mobile or new_landline) else None)
        ptype_sql = sql_literal(phone_type)
        has_mob_sql = sql_literal(final_has_mobile)
        email_sql = sql_literal(final_email if new_email else None)
        owner_full_sql = sql_literal(new_owner_name)
        owner_disp_sql = sql_literal(final_owner_disp if new_owner_name else None)
        owner_role_sql = sql_literal(new_owner_role)
        owner_v_sql = sql_literal(bool(new_owner_name))
        fb_url_sql = sql_literal(fb_url)
        social_json_sql = sql_literal(json.dumps(social_dict))
        tier_sql = sql_literal(new_tier)

        try:
            pg.run(
                f"""
                UPDATE businesses
                SET facebook_url = COALESCE(facebook_url, {fb_url_sql}),
                    social_links = {social_json_sql},
                    phone_e164 = COALESCE({phone_sql}, phone_e164),
                    phone_type = COALESCE({ptype_sql}, phone_type),
                    has_mobile = COALESCE(has_mobile, FALSE) OR {has_mob_sql},
                    email_published = COALESCE(NULLIF(trim(email_published), ''), {email_sql}),
                    email_status = CASE WHEN {email_sql} IS NOT NULL AND (email_published IS NULL OR trim(email_published) = '') THEN 'Valid (syntax passed)' ELSE email_status END,
                    owner_name_full = COALESCE(owner_name_full, {owner_full_sql}),
                    owner_display_name = COALESCE(owner_display_name, {owner_disp_sql}),
                    owner_role = COALESCE(owner_role, {owner_role_sql}),
                    owner_source = COALESCE(owner_source, CASE WHEN {owner_v_sql} THEN 'facebook_google_snippet' ELSE NULL END),
                    owner_verified = COALESCE(owner_verified, FALSE) OR {owner_v_sql},
                    source_names = CASE
                        WHEN source_names IS NULL THEN ARRAY['facebook_google_snippet']
                        WHEN NOT ('facebook_google_snippet' = ANY(source_names)) THEN array_append(source_names, 'facebook_google_snippet')
                        ELSE source_names
                    END,
                    score = GREATEST(COALESCE(score, 0), {int(new_score)}),
                    tier = {tier_sql},
                    fb_enriched_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = {int(biz_id)};
                """
            )
        except Exception as ue:
            # Handle unique phone constraint collision safely
            if "23505" in str(ue):
                pg.run(
                    f"""
                    UPDATE businesses
                    SET facebook_url = COALESCE(facebook_url, {fb_url_sql}),
                        social_links = {social_json_sql},
                        fb_enriched_at = CURRENT_TIMESTAMP,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = {int(biz_id)};
                    """
                )
            else:
                raise

        logger.info(
            f"[MATCH] #{biz_id} {biz_name} -> {fb_url} | "
            f"NewMobile={new_mobile or '-'} | NewEmail={new_email or '-'} | NewOwner={new_owner_name or '-'}"
        )
        time.sleep(0.35)

    pg.close()
    print("\n" + "=" * 65)
    print("  FACEBOOK SERPER ENRICHMENT SUMMARY")
    print("=" * 65)
    for k, v in stats.items():
        print(f"  {k:<18}: {v}")
    print("=" * 65 + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Targeted Facebook snippet enrichment via paid Serper")
    parser.add_argument("--limit", type=int, default=100, help="Max businesses to process (default: 100)")
    parser.add_argument("--state", type=str, default=None, help="Optional state filter (e.g. NSW)")
    parser.add_argument("--trade", type=str, default=None, help="Optional trade filter (e.g. plumber)")
    parser.add_argument("--only-missing-mobile", action="store_true", help="Only query leads without a 04 mobile")
    parser.add_argument("--dry-run", action="store_true", help="Print queries without calling Serper or updating DB")
    args = parser.parse_args()

    run_facebook_enrichment(
        limit=args.limit,
        state_filter=args.state,
        trade_filter=args.trade,
        only_missing_mobile=args.only_missing_mobile,
        dry_run=args.dry_run,
    )
