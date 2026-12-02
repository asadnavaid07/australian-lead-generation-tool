"""
LinkedIn Public X-Ray Snippet Enricher (Paid Serper `site:linkedin.com/in`)

Finds real human Founders / Owners / Managing Directors for EXISTING leads
(especially Pty Ltd companies where ABR hides directors) using Google's
public index of LinkedIn profile titles & snippets.

Zero direct HTTP requests are sent to linkedin.com.

Usage:
    # Safe 20-lead pilot test (default)
    python3 scripts/enrich_linkedin_serper.py --limit 20

    # Dry run (0 Serper credits, no DB writes)
    python3 scripts/enrich_linkedin_serper.py --limit 10 --dry-run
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

from app.enrich.founder_extract import validate_person_name
from app.resolve.entity_match import clean_biz_name
from app.scoring import calculate_lead_score
from scripts.abn_bulk_stream import derive_display_name

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [LinkedInXRay] %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("supervisor.log", encoding="utf-8", mode="a"),
    ],
)
logger = logging.getLogger("LinkedInSerperEnricher")

SERPER_SEARCH_URL = "https://google.serper.dev/search"
ROLE_KEYWORDS = (
    "owner", "founder", "co-founder", "cofounder", "director",
    "managing director", "principal", "ceo", "partner", "proprietor", "licensee",
)


def sql_literal(val: Any) -> str:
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


def ensure_li_columns(pg: pg8000.native.Connection):
    pg.run("""
        ALTER TABLE businesses
        ADD COLUMN IF NOT EXISTS linkedin_enriched_at TIMESTAMP WITH TIME ZONE;
    """)


def parse_linkedin_result(
    biz_name: str,
    trade: str,
    state: str,
    title: str,
    snippet: str,
    link: str,
) -> Optional[Dict[str, str]]:
    """
    Parses a Google LinkedIn /in/ result like:
      "Mark Jones - Managing Director - Bright Electrical | LinkedIn"
    Returns {name, role, quote, url} if confident match, else None.
    """
    lower_link = (link or "").lower()
    if "linkedin.com/in/" not in lower_link:
        return None

    clean_title = re.sub(r"\s*[|•·]\s*LinkedIn.*$", "", title or "", flags=re.I).strip()
    if not clean_title:
        return None

    # Split "Person Name - Role - Company" or "Person Name – Role at Company"
    parts = [p.strip() for p in re.split(r"\s+[-–—]\s+", clean_title) if p.strip()]
    if not parts:
        return None

    person_cand = parts[0]
    # Remove trailing credentials like ", CPA" or "(Owner)"
    person_cand = re.sub(r"\s*[\(\[].*?[\)\]]", "", person_cand).split(",")[0].strip()
    if not validate_person_name(person_cand):
        return None

    combined = f"{clean_title} {snippet}".lower()

    # Confirm business name appears in the LinkedIn title or snippet
    norm_biz = clean_biz_name(biz_name, trade=trade or "")
    biz_words = [w for w in norm_biz.split() if len(w) >= 3]
    words_in_text = sum(1 for w in biz_words if w in combined) if biz_words else 0
    partial_match = fuzz.partial_ratio(norm_biz, combined) if len(norm_biz) >= 5 else 0

    if not (
        (biz_words and words_in_text >= max(1, len(biz_words) - 1) and partial_match >= 75)
        or (biz_name.lower() in combined)
    ):
        return None

    # Confirm decision-maker role keyword appears
    matched_role = None
    for kw in ROLE_KEYWORDS:
        if re.search(rf"\b{re.escape(kw)}\b", combined):
            matched_role = kw.title()
            break

    if not matched_role:
        return None

    # Extract clean role from title part[1] if present, else matched_role
    role_str = matched_role
    if len(parts) >= 2 and any(kw in parts[1].lower() for kw in ROLE_KEYWORDS):
        role_str = parts[1][:120]

    return {
        "name": person_cand,
        "role": role_str,
        "quote": f"{clean_title} | {snippet[:220]}".strip(),
        "url": link.strip(),
    }


def query_serper_linkedin(
    keys: List[str],
    biz_name: str,
    state: str,
) -> Tuple[Optional[List[Dict[str, Any]]], bool]:
    loc = state.strip().upper() if state and state.strip() else "Australia"
    query = f'site:linkedin.com/in "{biz_name}" {loc} (Owner OR Founder OR Director)'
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

    return None, False


def run_linkedin_enrichment(
    limit: int = 20,
    state_filter: Optional[str] = None,
    trade_filter: Optional[str] = None,
    dry_run: bool = False,
):
    keys = get_serper_keys()
    if not keys and not dry_run:
        raise RuntimeError("SERPER_API_KEY / SERPER_API_KEYS is missing in .env")

    pg = get_pg_connection()
    ensure_li_columns(pg)

    conditions = [
        "linkedin_enriched_at IS NULL",
        "COALESCE(owner_verified, FALSE) = FALSE",
        "business_name IS NOT NULL",
        "trim(business_name) != ''",
        "business_name !~* '\\m(llc|inc)\\M'",
    ]
    if state_filter:
        conditions.append(f"UPPER(TRIM(state)) = {sql_literal(state_filter.strip().upper())}")
    if trade_filter:
        conditions.append(f"LOWER(TRIM(trade)) = {sql_literal(trade_filter.strip().lower())}")

    where_sql = " AND ".join(conditions)
    rows = pg.run(
        f"""
        SELECT
            id, business_name, trade, state,
            phone_e164, has_mobile, email_published, website, website_live,
            abn, abn_status, entity_type
        FROM businesses
        WHERE {where_sql}
        ORDER BY (COALESCE(has_mobile, FALSE) = TRUE) DESC, id DESC
        LIMIT {int(limit)};
        """
    )

    logger.info(f"Loaded {len(rows)} leads without verified owners for LinkedIn X-Ray (dry_run={dry_run}).")

    stats = {"processed": 0, "credits_used": 0, "owners_found": 0}

    for row in rows:
        (
            biz_id, biz_name, trade, state,
            curr_phone, curr_has_mobile, curr_email, website, website_live,
            abn, abn_status, entity_type
        ) = row

        if dry_run:
            loc = state.strip().upper() if state and state.strip() else "Australia"
            logger.info(f'[DRY-RUN] #{biz_id} | Query: site:linkedin.com/in "{biz_name}" {loc} (Owner OR Founder OR Director)')
            stats["processed"] += 1
            continue

        organic, spent = query_serper_linkedin(keys, biz_name, state or "")
        if spent:
            stats["credits_used"] += 1
        if organic is None:
            logger.warning("Stopping early due to Serper error or exhausted credits.")
            break

        stats["processed"] += 1

        parsed = None
        for item in organic:
            parsed = parse_linkedin_result(
                biz_name=biz_name,
                trade=trade or "",
                state=state or "",
                title=item.get("title", ""),
                snippet=item.get("snippet", ""),
                link=item.get("link", ""),
            )
            if parsed:
                break

        if not parsed:
            pg.run(f"UPDATE businesses SET linkedin_enriched_at = CURRENT_TIMESTAMP WHERE id = {int(biz_id)};")
            time.sleep(0.35)
            continue

        stats["owners_found"] += 1
        owner_full = parsed["name"]
        owner_disp = derive_display_name(owner_full)
        owner_role = parsed["role"]
        owner_quote = parsed["quote"]
        owner_url = parsed["url"]

        pg.run(
            f"""
            INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, verbatim_quote, retrieved_at)
            VALUES ({int(biz_id)}, 'founder_name', {sql_literal(owner_full)}, 'linkedin_google_xray', {sql_literal(owner_url)}, 0.85, {sql_literal(owner_quote)}, CURRENT_TIMESTAMP);
            """
        )
        pg.run(
            f"""
            INSERT INTO owners (business_id, name_full, display_name, role, source, evidence_quote, evidence_url, verified, created_at)
            VALUES ({int(biz_id)}, {sql_literal(owner_full)}, {sql_literal(owner_disp)}, {sql_literal(owner_role)}, 'linkedin_google_xray', {sql_literal(owner_quote)}, {sql_literal(owner_url)}, TRUE, CURRENT_TIMESTAMP)
            ON CONFLICT DO NOTHING;
            """
        )

        score_obj = {
            "has_mobile": bool(curr_has_mobile),
            "personal_mobile": bool(curr_has_mobile),
            "owner_verified": True,
            "founder_name": owner_disp,
            "founder_role": owner_role,
            "founder_source_url": owner_url,
            "evidence_quote": owner_quote,
            "entity_type": entity_type,
            "email_valid": bool(curr_email),
            "email_status": "valid" if curr_email else None,
            "email_published": curr_email,
            "phone_e164": curr_phone,
            "phone_valid": bool(curr_phone),
            "website": website,
            "website_live": bool(website_live),
            "abn_status": abn_status,
            "abn": abn,
        }
        new_score, new_tier, _ = calculate_lead_score(score_obj)

        pg.run(
            f"""
            UPDATE businesses
            SET owner_name_full = COALESCE(owner_name_full, {sql_literal(owner_full)}),
                owner_display_name = COALESCE(owner_display_name, {sql_literal(owner_disp)}),
                owner_role = COALESCE(owner_role, {sql_literal(owner_role)}),
                owner_source = COALESCE(owner_source, 'linkedin_google_xray'),
                owner_evidence_quote = COALESCE(owner_evidence_quote, {sql_literal(owner_quote)}),
                owner_evidence_url = COALESCE(owner_evidence_url, {sql_literal(owner_url)}),
                owner_verified = TRUE,
                trust_level = 'high',
                source_names = CASE
                    WHEN source_names IS NULL THEN ARRAY['linkedin_google_xray']
                    WHEN NOT ('linkedin_google_xray' = ANY(source_names)) THEN array_append(source_names, 'linkedin_google_xray')
                    ELSE source_names
                END,
                score = GREATEST(COALESCE(score, 0), {int(new_score)}),
                tier = {sql_literal(new_tier)},
                linkedin_enriched_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = {int(biz_id)};
            """
        )

        logger.info(f"[OWNER] #{biz_id} {biz_name} -> {owner_disp} ({owner_role}) | {owner_url}")
        time.sleep(0.35)

    pg.close()
    print("\n" + "=" * 65)
    print("  LINKEDIN X-RAY SERPER ENRICHMENT SUMMARY")
    print("=" * 65)
    for k, v in stats.items():
        print(f"  {k:<18}: {v}")
    print("=" * 65 + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="LinkedIn X-Ray owner enrichment via paid Serper")
    parser.add_argument("--limit", type=int, default=20, help="Max leads to query (default: 20)")
    parser.add_argument("--state", type=str, default=None, help="Optional state filter (e.g. NSW)")
    parser.add_argument("--trade", type=str, default=None, help="Optional trade filter (e.g. plumber)")
    parser.add_argument("--dry-run", action="store_true", help="Print queries without spending Serper credits")
    args = parser.parse_args()

    run_linkedin_enrichment(
        limit=args.limit,
        state_filter=args.state,
        trade_filter=args.trade,
        dry_run=args.dry_run,
    )
