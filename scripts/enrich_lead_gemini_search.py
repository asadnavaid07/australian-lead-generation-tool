"""
Single-Lead & Batch Missing-Data Finder via Live Web Search (Serper / DuckDuckGo) + Gemini LLM

Fetches live web search snippets (via Serper if SERPER_API_KEY is set, otherwise free
DuckDuckGo HTML search) + optional WebsiteCrawler text, then asks Gemini (`gemini-3.5-flash-lite`)
to extract ONLY verified missing fields with source URLs and evidence quotes.

Usage:
    # 1. Test on a single lead right from the CLI:
    python3 scripts/enrich_lead_gemini_search.py --name "Big Flush Plumbing Pty Ltd" --state NSW

    # 2. Test on 3 real incomplete leads from Neon DB:
    python3 scripts/enrich_lead_gemini_search.py --from-db --limit 3
"""

import os
import re
import sys
import json
import argparse
import logging
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional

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

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [GeminiSearch] %(message)s",
)
logger = logging.getLogger("GeminiLeadSearch")


def get_gemini_key() -> str:
    load_dotenv(override=False)
    single = os.getenv("GEMINI_API_KEY", "").strip()
    if single:
        return single
    pool = os.getenv("GEMINI_API_KEYS", "").strip()
    if pool:
        return [k.strip() for k in pool.split(",") if k.strip()][0]
    raise RuntimeError("GEMINI_API_KEY is missing in .env")


def search_web_snippets(query: str, max_results: int = 8) -> List[Dict[str, str]]:
    """
    Fetches live Google/web search snippets:
    - Uses Serper API if SERPER_API_KEY is configured.
    - Falls back to free DuckDuckGo HTML search if no Serper key is present.
    """
    serper_key = os.getenv("SERPER_API_KEY", "").strip()
    if serper_key:
        try:
            r = httpx.post(
                "https://google.serper.dev/search",
                headers={"X-API-KEY": serper_key, "Content-Type": "application/json"},
                content=json.dumps({"q": query, "gl": "au", "hl": "en", "num": max_results}),
                timeout=12,
            )
            if r.status_code == 200:
                return [
                    {
                        "title": item.get("title", ""),
                        "url": item.get("link", ""),
                        "snippet": item.get("snippet", ""),
                    }
                    for item in r.json().get("organic", [])[:max_results]
                ]
        except Exception as e:
            logger.warning(f"Serper search failed, falling back to DuckDuckGo: {e}")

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

    return results


def enrich_single_lead_with_gemini(
    lead: Dict[str, Any],
    api_key: Optional[str] = None,
    model: str = "gemini-3.5-flash-lite",
) -> Dict[str, Any]:
    """
    1. Gathers live web snippets (Serper / DuckDuckGo) + website text (if website known).
    2. Passes real fetched text to plain Gemini (`gemini-3.5-flash-lite`) to extract
       ONLY verified missing fields (no GoogleSearch grounding quota needed).
    """
    key = api_key or get_gemini_key()
    client = genai.Client(api_key=key)

    biz_name = lead.get("business_name") or ""
    suburb = lead.get("suburb") or ""
    state = lead.get("state") or "Australia"
    website = lead.get("website") or ""
    phone = lead.get("phone") or ""
    email = lead.get("email") or ""
    abn = lead.get("abn") or ""

    loc = f"{suburb} {state}".strip() if suburb else state
    queries = [
        f'"{biz_name}" {loc} (owner OR director OR founder OR ABN OR 04)',
        f'"{biz_name}" {state} (facebook OR linkedin OR email)',
    ]

    all_snippets: List[Dict[str, str]] = []
    seen_urls = set()
    for q in queries:
        for item in search_web_snippets(q, max_results=6):
            u = item.get("url", "")
            if u and u not in seen_urls:
                seen_urls.add(u)
                all_snippets.append(item)

    # Also crawl website if provided (or discovered in snippets)
    site_text = ""
    if website and website not in ("#", "NO WEBSITE"):
        try:
            crawl_res = WebsiteCrawler(max_pages_per_site=3, timeout_sec=6).crawl_site(website)
            site_text = (crawl_res.get("about_text") or crawl_res.get("all_text") or "")[:3000]
        except Exception:
            pass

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

    response = client.models.generate_content(
        model=model,
        contents=prompt,
        config=types.GenerateContentConfig(temperature=0.0),
    )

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
        if parsed.get("owner_name") and not validate_person_name(str(parsed["owner_name"])):
            parsed["owner_name_rejected_reason"] = f"Failed person-name check: {parsed['owner_name']}"
            parsed["owner_name"] = None

    return {
        "input_lead": lead,
        "search_provider": "serper" if os.getenv("SERPER_API_KEY", "").strip() else "duckduckgo",
        "snippets_fetched": len(all_snippets),
        "gemini_result": parsed,
        "source_urls": [s["url"] for s in all_snippets if s.get("url")],
    }


def fetch_incomplete_leads_from_db(limit: int = 5) -> List[Dict[str, Any]]:
    import pg8000.native
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        raise RuntimeError("DATABASE_URL missing in .env")
    p = urllib.parse.urlparse(db_url)
    pg = pg8000.native.Connection(
        user=p.username,
        password=p.password,
        host=p.hostname,
        port=p.port or 5432,
        database=p.path[1:],
        ssl_context=True,
    )
    rows = pg.run(
        f"""
        SELECT id, business_name, suburb, state, website, phone_e164, email_published, abn
        FROM businesses
        WHERE business_name IS NOT NULL
          AND business_name !~* '\\m(llc|inc)\\M'
          AND (COALESCE(has_mobile, FALSE) = FALSE OR COALESCE(owner_verified, FALSE) = FALSE)
        ORDER BY id DESC
        LIMIT {int(limit)};
        """
    )
    pg.close()
    return [
        {
            "id": r[0],
            "business_name": r[1],
            "suburb": r[2],
            "state": r[3],
            "website": r[4],
            "phone": r[5],
            "email": r[6],
            "abn": r[7],
        }
        for r in rows
    ]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Enrich missing lead fields using Web Search (Serper/DDG) + Gemini")
    parser.add_argument("--name", type=str, help="Business name")
    parser.add_argument("--suburb", type=str, default="", help="Suburb")
    parser.add_argument("--state", type=str, default="NSW", help="State (e.g. NSW, VIC, SA)")
    parser.add_argument("--website", type=str, default="", help="Known website")
    parser.add_argument("--phone", type=str, default="", help="Known phone")
    parser.add_argument("--from-db", action="store_true", help="Pull incomplete leads from Neon DB")
    parser.add_argument("--limit", type=int, default=3, help="Number of DB leads to test (default: 3)")
    parser.add_argument("--model", type=str, default="gemini-3.5-flash-lite", help="Gemini model name")
    args = parser.parse_args()

    if args.from_db:
        leads_to_check = fetch_incomplete_leads_from_db(limit=args.limit)
    elif args.name:
        leads_to_check = [{
            "business_name": args.name,
            "suburb": args.suburb,
            "state": args.state,
            "website": args.website,
            "phone": args.phone,
        }]
    else:
        parser.error("Provide --name 'Business Name' or --from-db")

    for lead in leads_to_check:
        logger.info(f"Searching & extracting with Gemini for: {lead['business_name']} ({lead.get('suburb') or lead.get('state')})...")
        res = enrich_single_lead_with_gemini(lead, model=args.model)
        print(json.dumps(res, indent=2, ensure_ascii=False))
