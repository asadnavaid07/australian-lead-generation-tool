"""
Single-Lead & Batch Missing-Data Finder via Live Web Search (Serper / DuckDuckGo) + Gemini LLM

Fetches live web search snippets (via Serper if SERPER_API_KEY is set, otherwise free
DuckDuckGo HTML search) + WebsiteCrawler text, then asks Gemini (`gemini-3.5-flash-lite`)
to extract ONLY verified missing fields with source URLs and evidence quotes.

Usage:
    # 1. Test on a single lead right from the CLI:
    python3 scripts/enrich_lead_gemini_search.py --name "Betteridge & Son Plumbing Pty Ltd" --state NSW --website "https://betteridgeandsonsplumbing.com.au"

    # 2. Run 500 leads from Neon DB (website-only, 0 Serper credits, saves results to Neon):
    python3 scripts/enrich_lead_gemini_search.py --from-db --limit 500 --no-serper --save

    # 3. Run 500 leads using 1 Serper credit/lead + Gemini + save to Neon:
    python3 scripts/enrich_lead_gemini_search.py --from-db --limit 500 --single-query --save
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
from typing import Any, Dict, List, Optional, Tuple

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
from bs4 import BeautifulSoup
from google import genai
from google.genai import types

from app.enrich.founder_extract import validate_person_name
from app.enrich.website_crawler import WebsiteCrawler
from app.verify.phone_verify import is_au_mobile, verify_phone_number
from app.scoring import calculate_lead_score
from scripts.abn_bulk_stream import derive_display_name

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [GeminiSearch] %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("supervisor.log", encoding="utf-8", mode="a"),
    ],
)
logger = logging.getLogger("GeminiLeadSearch")

_LAST_GEMINI_TS = 0.0
_MIN_GEMINI_INTERVAL = 4.2  # ~14 RPM safe under 15 RPM free-tier cap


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


def get_gemini_keys() -> List[str]:
    load_dotenv(override=False)
    keys: List[str] = []
    single = os.getenv("GEMINI_API_KEY", "").strip()
    if single:
        keys.append(single)
    pool = os.getenv("GEMINI_API_KEYS", "").strip()
    if pool:
        for k in re.split(r"[,;\n]", pool):
            k = k.strip()
            if k and k not in keys:
                keys.append(k)
    if not keys:
        raise RuntimeError("GEMINI_API_KEY / GEMINI_API_KEYS is missing in .env")
    return keys


def _rate_limit_gemini():
    global _LAST_GEMINI_TS
    now = time.monotonic()
    wait = _MIN_GEMINI_INTERVAL - (now - _LAST_GEMINI_TS)
    if wait > 0:
        time.sleep(wait)
    _LAST_GEMINI_TS = time.monotonic()


def search_web_snippets(query: str, max_results: int = 6, use_serper: bool = True) -> Tuple[List[Dict[str, str]], int]:
    """
    Fetches live web search snippets.
    Returns (snippets_list, serper_credits_used).
    """
    serper_key = os.getenv("SERPER_API_KEY", "").strip()
    if use_serper and serper_key:
        try:
            r = httpx.post(
                "https://google.serper.dev/search",
                headers={"X-API-KEY": serper_key, "Content-Type": "application/json"},
                content=json.dumps({"q": query, "gl": "au", "hl": "en", "num": max_results}),
                timeout=12,
            )
            if r.status_code == 200:
                items = [
                    {
                        "title": item.get("title", ""),
                        "url": item.get("link", ""),
                        "snippet": item.get("snippet", ""),
                    }
                    for item in r.json().get("organic", [])[:max_results]
                ]
                return items, 1
        except Exception as e:
            logger.warning(f"Serper search failed: {e}")
        return [], 0

    if not use_serper:
        return [], 0

    # Free DuckDuckGo HTML fallback
    results: List[Dict[str, str]] = []
    try:
        url = f"https://html.duckduckgo.com/html/?q={urllib.parse.quote(query)}"
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        }
        resp = httpx.get(url, headers=headers, timeout=12, follow_redirects=True)
        if resp.status_code == 200:
            soup = BeautifulSoup(resp.text, "html.parser")
            for res in soup.select(".result"):
                a = res.select_one(".result__a")
                snip = res.select_one(".result__snippet")
                if not a:
                    continue
                href = a.get("href", "")
                if "uddg=" in href:
                    qs = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
                    href = qs.get("uddg", [href])[0]
                results.append({
                    "title": a.get_text(" ", strip=True),
                    "url": href,
                    "snippet": snip.get_text(" ", strip=True) if snip else "",
                })
                if len(results) >= max_results:
                    break
    except Exception as e:
        logger.warning(f"DuckDuckGo search failed for '{query}': {e}")

    return results, 0


def enrich_single_lead_with_gemini(
    lead: Dict[str, Any],
    api_keys: Optional[List[str]] = None,
    model: str = "gemini-3.5-flash-lite",
    use_serper: bool = True,
    single_query: bool = False,
) -> Dict[str, Any]:
    keys = api_keys or get_gemini_keys()

    biz_name = lead.get("business_name") or ""
    suburb = lead.get("suburb") or ""
    state = lead.get("state") or "Australia"
    website = lead.get("website") or ""
    phone = lead.get("phone") or ""
    email = lead.get("email") or ""
    abn = lead.get("abn") or ""

    loc = f"{suburb} {state}".strip() if suburb else state
    queries = [f'"{biz_name}" {loc} (owner OR director OR founder OR ABN OR 04)']
    if not single_query:
        queries.append(f'"{biz_name}" {state} (facebook OR linkedin OR email)')

    all_snippets: List[Dict[str, str]] = []
    seen_urls = set()
    serper_credits = 0

    if use_serper or not (website and website not in ("#", "NO WEBSITE")):
        for q in queries:
            items, spent = search_web_snippets(q, max_results=6, use_serper=use_serper)
            serper_credits += spent
            for item in items:
                u = item.get("url", "")
                if u and u not in seen_urls:
                    seen_urls.add(u)
                    all_snippets.append(item)

    site_text = ""
    if website and website not in ("#", "NO WEBSITE"):
        try:
            crawl_res = WebsiteCrawler(max_pages_per_site=3, timeout_sec=6).crawl_site(website)
            site_text = (crawl_res.get("about_text") or crawl_res.get("all_text") or "")[:3500]
        except Exception:
            pass

    if not all_snippets and not site_text:
        return {
            "input_lead": lead,
            "search_provider": "none",
            "snippets_fetched": 0,
            "serper_credits_used": serper_credits,
            "gemini_called": False,
            "gemini_result": None,
            "source_urls": [],
        }

    snippets_block = "\n".join(
        f"[{i+1}] Title: {s['title']}\n    URL: {s['url']}\n    Snippet: {s['snippet']}"
        for i, s in enumerate(all_snippets)
    ) or "No search snippets returned."

    prompt = f"""You are an Australian B2B business data researcher.
Read ONLY the live search results and website text below to extract VERIFIED missing details for this Australian business.

Known Lead Details:
- Business Name: {biz_name}
- Suburb: {suburb or 'Unknown'}
- State: {state}
- Existing Website: {website or 'Missing'}
- Existing Phone: {phone or 'Missing'}
- Existing Email: {email or 'Missing'}
- Existing ABN: {abn or 'Missing'}

Live Web Search Results:
{snippets_block}

Website Text Excerpt:
{site_text or 'Not crawled / unavailable.'}

Strict Rules:
1. ONLY extract facts explicitly present in the Search Results or Website Text above. NEVER guess, invent, or permute emails or phone numbers. If missing, return null.
2. Only return an owner/founder/director name if explicitly identified as Owner, Founder, Director, Managing Director, Sole Trader, or Licensee for this exact business.
3. Prefer direct Australian mobile numbers (04xx / +614xx) over landlines if present.
4. Return ONLY valid JSON (no markdown fences) matching:
{{
  "owner_name": string | null,
  "owner_role": string | null,
  "direct_mobile": string | null,
  "other_phone": string | null,
  "direct_email": string | null,
  "abn": string | null,
  "website": string | null,
  "facebook_url": string | null,
  "evidence_quote": string | null,
  "confidence_notes": string
}}"""

    response = None
    last_err = None
    models_to_try = list(dict.fromkeys([model, "gemini-3.5-flash"]))
    for key in keys:
        client = genai.Client(api_key=key)
        for mod in models_to_try:
            for attempt in range(2):
                try:
                    _rate_limit_gemini()
                    response = client.models.generate_content(
                        model=mod,
                        contents=prompt,
                        config=types.GenerateContentConfig(temperature=0.0),
                    )
                    break
                except Exception as e:
                    last_err = e
                    err_s = str(e)
                    if "503" in err_s or "UNAVAILABLE" in err_s or "500" in err_s:
                        logger.warning(f"Gemini {mod} transient error ({err_s[:80]}). Retrying/falling back in 5s...")
                        time.sleep(5)
                        continue
                    if "429" in err_s or "RESOURCE_EXHAUSTED" in err_s:
                        logger.warning(f"Gemini key {key[:8]}... hit 429 rate/quota limit on {mod}. Backing off 15s...")
                        time.sleep(15)
                        break
                    raise
            if response is not None:
                break
        if response is not None:
            break

    if response is None:
        raise RuntimeError(f"All Gemini keys exhausted/rate-limited: {last_err}")

    raw_text = (response.text or "").strip()
    clean_json = re.sub(r"^```(?:json)?\s*", "", raw_text, flags=re.I)
    clean_json = re.sub(r"\s*```$", "", clean_json).strip()

    try:
        parsed = json.loads(clean_json)
    except Exception:
        m = re.search(r"\{[\s\S]*\}", clean_json)
        parsed = json.loads(m.group(0)) if m else {"raw_response": raw_text}

    if isinstance(parsed, dict):
        if parsed.get("direct_mobile"):
            ok, norm, _ = verify_phone_number(str(parsed["direct_mobile"]))
            parsed["direct_mobile"] = norm if (ok and norm and is_au_mobile(norm)) else None
        if parsed.get("abn"):
            digits = re.sub(r"\D", "", str(parsed["abn"]))
            parsed["abn"] = digits if len(digits) == 11 else None
        if parsed.get("owner_name") and not validate_person_name(str(parsed["owner_name"])):
            parsed["owner_name_rejected_reason"] = f"Failed person-name check: {parsed['owner_name']}"
            parsed["owner_name"] = None

    return {
        "input_lead": lead,
        "search_provider": "serper" if (use_serper and os.getenv("SERPER_API_KEY", "").strip()) else ("duckduckgo" if use_serper else "website_only"),
        "snippets_fetched": len(all_snippets),
        "serper_credits_used": serper_credits,
        "gemini_called": True,
        "gemini_result": parsed,
        "source_urls": [s["url"] for s in all_snippets if s.get("url")],
    }


def get_pg_connection():
    import pg8000.native
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        raise RuntimeError("DATABASE_URL missing in .env")
    p = urllib.parse.urlparse(db_url)
    return pg8000.native.Connection(
        user=p.username,
        password=p.password,
        host=p.hostname,
        port=p.port or 5432,
        database=p.path[1:],
        ssl_context=True,
    )


def ensure_gemini_columns(pg):
    pg.run("""
        ALTER TABLE businesses
        ADD COLUMN IF NOT EXISTS gemini_enriched_at TIMESTAMP WITH TIME ZONE,
        ADD COLUMN IF NOT EXISTS facebook_url TEXT;
    """)


def fetch_incomplete_leads_from_db(pg, limit: int = 500, no_serper: bool = False) -> List[Dict[str, Any]]:
    web_filter = "AND website IS NOT NULL AND trim(website) != '' AND website != '#'" if no_serper else ""
    rows = pg.run(
        f"""
        SELECT id, business_name, suburb, state, website, phone_e164, has_mobile,
               email_published, abn, abn_status, entity_type, owner_verified, owner_display_name
        FROM businesses
        WHERE gemini_enriched_at IS NULL
          AND business_name IS NOT NULL
          AND trim(business_name) != ''
          AND business_name !~* '\\m(llc|inc)\\M'
          AND (COALESCE(has_mobile, FALSE) = FALSE OR COALESCE(owner_verified, FALSE) = FALSE)
          {web_filter}
        ORDER BY (COALESCE(has_mobile, FALSE) = TRUE) DESC, id DESC
        LIMIT {int(limit)};
        """
    )
    return [
        {
            "id": r[0],
            "business_name": r[1],
            "suburb": r[2],
            "state": r[3],
            "website": r[4],
            "phone": r[5],
            "has_mobile": bool(r[6]),
            "email": r[7],
            "abn": r[8],
            "abn_status": r[9],
            "entity_type": r[10],
            "owner_verified": bool(r[11]),
            "owner_display_name": r[12],
        }
        for r in rows
    ]


def save_gemini_result_to_db(pg, lead: Dict[str, Any], res: Dict[str, Any], stats: Dict[str, int]):
    biz_id = int(lead["id"])
    g = res.get("gemini_result") or {}
    if not isinstance(g, dict):
        pg.run(f"UPDATE businesses SET gemini_enriched_at = CURRENT_TIMESTAMP WHERE id = {biz_id};")
        return

    src_url = (res.get("source_urls") or [lead.get("website") or ""])[0]
    quote = g.get("evidence_quote") or ""

    new_owner = g.get("owner_name")
    new_role = g.get("owner_role") or "Owner"
    new_mobile = g.get("direct_mobile")
    new_email = g.get("direct_email")
    new_abn = g.get("abn")
    new_fb = g.get("facebook_url")

    final_owner_v = lead.get("owner_verified", False)
    final_owner_disp = lead.get("owner_display_name")
    if new_owner and not final_owner_v:
        final_owner_v = True
        final_owner_disp = derive_display_name(new_owner)
        stats["owners_found"] += 1
        pg.run(
            f"""
            INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, verbatim_quote, retrieved_at)
            VALUES ({biz_id}, 'founder_name', {sql_literal(new_owner)}, 'gemini_search_extract', {sql_literal(src_url)}, 0.85, {sql_literal(quote)}, CURRENT_TIMESTAMP);
            """
        )
        pg.run(
            f"""
            INSERT INTO owners (business_id, name_full, display_name, role, source, evidence_quote, evidence_url, verified, created_at)
            VALUES ({biz_id}, {sql_literal(new_owner)}, {sql_literal(final_owner_disp)}, {sql_literal(new_role)}, 'gemini_search_extract', {sql_literal(quote)}, {sql_literal(src_url)}, TRUE, CURRENT_TIMESTAMP)
            ON CONFLICT DO NOTHING;
            """
        )

    final_mobile = lead.get("phone")
    final_has_mob = lead.get("has_mobile", False)
    if new_mobile and not final_has_mob:
        final_mobile = new_mobile
        final_has_mob = True
        stats["new_mobiles"] += 1
        pg.run(
            f"""
            INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
            VALUES ({biz_id}, 'phone_e164', {sql_literal(new_mobile)}, 'gemini_search_extract', {sql_literal(src_url)}, 0.85, CURRENT_TIMESTAMP);
            """
        )

    final_email = lead.get("email")
    if new_email and not (final_email and str(final_email).strip()):
        final_email = new_email.strip().lower()
        stats["new_emails"] += 1
        pg.run(
            f"""
            INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
            VALUES ({biz_id}, 'email_published', {sql_literal(final_email)}, 'gemini_search_extract', {sql_literal(src_url)}, 0.85, CURRENT_TIMESTAMP);
            """
        )

    final_abn = lead.get("abn")
    if new_abn and not final_abn:
        final_abn = new_abn
        stats["new_abns"] += 1

    score_obj = {
        "has_mobile": final_has_mob,
        "personal_mobile": final_has_mob,
        "owner_verified": final_owner_v,
        "founder_name": final_owner_disp,
        "founder_role": new_role,
        "founder_source_url": src_url,
        "evidence_quote": quote,
        "entity_type": lead.get("entity_type"),
        "email_valid": bool(final_email),
        "email_status": "valid" if final_email else None,
        "email_published": final_email,
        "phone_e164": final_mobile,
        "phone_valid": bool(final_mobile),
        "website": lead.get("website"),
        "website_live": bool(lead.get("website")),
        "abn_status": lead.get("abn_status") or ("Active" if final_abn else None),
        "abn": final_abn,
    }
    new_score, new_tier, _ = calculate_lead_score(score_obj)

    try:
        pg.run(
            f"""
            UPDATE businesses
            SET owner_name_full = COALESCE(owner_name_full, {sql_literal(new_owner)}),
                owner_display_name = COALESCE(owner_display_name, {sql_literal(final_owner_disp if new_owner else None)}),
                owner_role = COALESCE(owner_role, {sql_literal(new_role if new_owner else None)}),
                owner_source = COALESCE(owner_source, {sql_literal('gemini_search_extract' if new_owner else None)}),
                owner_evidence_quote = COALESCE(owner_evidence_quote, {sql_literal(quote if new_owner else None)}),
                owner_evidence_url = COALESCE(owner_evidence_url, {sql_literal(src_url if new_owner else None)}),
                owner_verified = COALESCE(owner_verified, FALSE) OR {sql_literal(bool(new_owner))},
                phone_e164 = COALESCE({sql_literal(new_mobile if (new_mobile and not lead.get('has_mobile')) else None)}, phone_e164),
                has_mobile = COALESCE(has_mobile, FALSE) OR {sql_literal(final_has_mob)},
                email_published = COALESCE(NULLIF(trim(email_published), ''), {sql_literal(final_email if new_email else None)}),
                abn = COALESCE(abn, {sql_literal(final_abn if new_abn else None)}),
                facebook_url = COALESCE(facebook_url, {sql_literal(new_fb)}),
                score = GREATEST(COALESCE(score, 0), {int(new_score)}),
                tier = {sql_literal(new_tier)},
                gemini_enriched_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = {biz_id};
            """
        )
    except Exception as ue:
        if "23505" in str(ue):
            pg.run(f"UPDATE businesses SET gemini_enriched_at = CURRENT_TIMESTAMP WHERE id = {biz_id};")
        else:
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Enrich missing lead fields using Web Search (Serper/DDG) + Gemini")
    parser.add_argument("--name", type=str, help="Business name")
    parser.add_argument("--suburb", type=str, default="", help="Suburb")
    parser.add_argument("--state", type=str, default="NSW", help="State (e.g. NSW, VIC, SA)")
    parser.add_argument("--website", type=str, default="", help="Known website")
    parser.add_argument("--phone", type=str, default="", help="Known phone")
    parser.add_argument("--from-db", action="store_true", help="Pull incomplete leads from Neon DB")
    parser.add_argument("--limit", type=int, default=5, help="Number of DB leads to process (e.g. 500)")
    parser.add_argument("--no-serper", action="store_true", help="Website-only mode (0 Serper credits)")
    parser.add_argument("--single-query", action="store_true", help="Use max 1 Serper query per lead")
    parser.add_argument("--save", action="store_true", help="Save verified findings back to Neon DB")
    parser.add_argument("--model", type=str, default="gemini-3.5-flash-lite", help="Gemini model name")
    args = parser.parse_args()

    keys = get_gemini_keys()

    if args.from_db:
        pg = get_pg_connection()
        ensure_gemini_columns(pg)
        leads_to_check = fetch_incomplete_leads_from_db(pg, limit=args.limit, no_serper=args.no_serper)
        logger.info(f"Loaded {len(leads_to_check)} incomplete leads from Neon DB (save={args.save}, no_serper={args.no_serper}).")
        stats = {
            "processed": 0,
            "gemini_calls": 0,
            "serper_credits": 0,
            "owners_found": 0,
            "new_mobiles": 0,
            "new_emails": 0,
            "new_abns": 0,
        }
        for idx, lead in enumerate(leads_to_check, 1):
            try:
                res = enrich_single_lead_with_gemini(
                    lead,
                    api_keys=keys,
                    model=args.model,
                    use_serper=not args.no_serper,
                    single_query=args.single_query,
                )
                stats["processed"] += 1
                stats["serper_credits"] += res.get("serper_credits_used", 0)
                if res.get("gemini_called"):
                    stats["gemini_calls"] += 1

                if args.save:
                    save_gemini_result_to_db(pg, lead, res, stats)
                else:
                    print(json.dumps(res, indent=2, ensure_ascii=False))

                if idx % 25 == 0:
                    logger.info(f"Progress [{idx}/{len(leads_to_check)}] | Owners={stats['owners_found']} | Mobiles={stats['new_mobiles']} | Emails={stats['new_emails']} | ABNs={stats['new_abns']}")
            except Exception as exc:
                logger.error(f"Stopped/error on lead #{lead.get('id')} ({lead.get('business_name')}): {exc}")
                if "All Gemini keys exhausted" in str(exc):
                    break

        pg.close()
        print("\n" + "=" * 65)
        print("  GEMINI LEAD ENRICHMENT SUMMARY")
        print("=" * 65)
        for k, v in stats.items():
            print(f"  {k:<18}: {v}")
        print("=" * 65 + "\n")
    elif args.name:
        lead = {
            "business_name": args.name,
            "suburb": args.suburb,
            "state": args.state,
            "website": args.website,
            "phone": args.phone,
        }
        res = enrich_single_lead_with_gemini(
            lead,
            api_keys=keys,
            model=args.model,
            use_serper=not args.no_serper,
            single_query=args.single_query,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
    else:
        parser.error("Provide --name 'Business Name' or --from-db")
