"""
Single-Lead & Batch Missing-Data Finder via Gemini + Live Google Search Grounding

Give it a business lead with missing fields (owner_name, direct_mobile, email, abn, etc.)
and Gemini searches Google live using GoogleSearch grounding, returning structured JSON
with verified source URLs from grounding_metadata.

Usage:
    # 1. Test on a single lead right from the CLI:
    python3 scripts/enrich_lead_gemini_search.py --name "Betteridge & Son Plumbing Pty Ltd" --state NSW

    # 2. Test on 5 real incomplete leads from Neon DB (dry-run by default, no DB overwrite):
    python3 scripts/enrich_lead_gemini_search.py --from-db --limit 5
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

from google import genai
from google.genai import types

from app.enrich.founder_extract import validate_person_name
from app.verify.phone_verify import is_au_mobile, verify_phone_number

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [GeminiSearch] %(message)s",
)
logger = logging.getLogger("GeminiLeadSearch")


def get_gemini_key() -> str:
    load_dotenv(override=True)
    single = os.getenv("GEMINI_API_KEY", "").strip()
    if single:
        return single
    pool = os.getenv("GEMINI_API_KEYS", "").strip()
    if pool:
        return [k.strip() for k in pool.split(",") if k.strip()][0]
    raise RuntimeError("GEMINI_API_KEY is missing in .env")


def enrich_single_lead_with_gemini(
    lead: Dict[str, Any],
    api_key: Optional[str] = None,
    model: str = "gemini-3.5-flash-lite",
) -> Dict[str, Any]:
    """
    Sends a lead's known fields to Gemini with Google Search Grounding enabled
    and asks ONLY for verified missing fields.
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

    prompt = f"""You are an Australian B2B business data researcher.
Search the live web using Google Search across the business website, ABN records, Facebook, Instagram, LinkedIn, and Australian directories (Yellow Pages, TrueLocal, Hipages) to find ONLY VERIFIED missing details for this Australian business:

Known Lead Details:
- Business Name: {biz_name}
- Suburb: {suburb or 'Unknown'}
- State: {state}
- Existing Website: {website or 'Missing'}
- Existing Phone: {phone or 'Missing'}
- Existing Email: {email or 'Missing'}
- Existing ABN: {abn or 'Missing'}

Strict Rules:
1. NEVER guess, invent, or permute emails or phone numbers. If a field is not explicitly found in search results, return null.
2. Only return an owner/founder/director name if they are explicitly named as Owner, Founder, Director, Managing Director, Sole Trader, or Licensee for this exact business.
3. Prefer direct Australian mobile numbers (04xx / +614xx) over landlines if published.
4. Return ONLY valid JSON (no markdown fences) with this exact structure:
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
        config=types.GenerateContentConfig(
            tools=[types.Tool(google_search=types.GoogleSearch())],
            temperature=0.0,
        ),
    )

    raw_text = (response.text or "").strip()
    clean_json = re.sub(r"^```(?:json)?\s*", "", raw_text, flags=re.I)
    clean_json = re.sub(r"\s*```$", "", clean_json).strip()

    try:
        parsed = json.loads(clean_json)
    except Exception:
        # Try extracting JSON object if prose wrapped it
        m = re.search(r"\{[\s\S]*\}", clean_json)
        parsed = json.loads(m.group(0)) if m else {"raw_response": raw_text}

    # Validate returned phone & owner name
    if isinstance(parsed, dict):
        if parsed.get("direct_mobile"):
            ok, norm, _ = verify_phone_number(str(parsed["direct_mobile"]))
            parsed["direct_mobile"] = norm if (ok and norm and is_au_mobile(norm)) else None
        if parsed.get("owner_name") and not validate_person_name(str(parsed["owner_name"])):
            parsed["owner_name_rejected_reason"] = f"Failed person-name check: {parsed['owner_name']}"
            parsed["owner_name"] = None

    # Extract actual grounding URLs from Gemini response metadata
    grounding_urls: List[str] = []
    try:
        cand = response.candidates[0]
        gm = getattr(cand, "grounding_metadata", None)
        if gm and getattr(gm, "grounding_chunks", None):
            for chunk in gm.grounding_chunks:
                web = getattr(chunk, "web", None)
                if web and getattr(web, "uri", None):
                    grounding_urls.append(web.uri)
    except Exception:
        pass

    return {
        "input_lead": lead,
        "gemini_result": parsed,
        "grounding_source_urls": list(dict.fromkeys(grounding_urls)),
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
    parser = argparse.ArgumentParser(description="Enrich missing lead fields using Gemini + Google Search Grounding")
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

    results = []
    for lead in leads_to_check:
        logger.info(f"Querying Gemini + Google Search for: {lead['business_name']} ({lead.get('suburb') or lead.get('state')})...")
        res = enrich_single_lead_with_gemini(lead, model=args.model)
        results.append(res)
        print(json.dumps(res, indent=2, ensure_ascii=False))
