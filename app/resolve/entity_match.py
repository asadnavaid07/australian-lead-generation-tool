import re
import logging
from typing import List, Dict, Any, Optional, Tuple
from urllib.parse import urlparse
from rapidfuzz import fuzz
from app.enrich.contact_extract import normalize_au_phone

logger = logging.getLogger(__name__)


PLATFORM_DOMAIN_BLOCKLIST = {
    "google.com",
    "google.com.au",
    "facebook.com",
    "instagram.com",
    "linkedin.com",
    "twitter.com",
    "x.com",
    "yelp.com",
    "yelp.com.au",
    "fresha.com",
    "bestsalons.com",
    "yellowpages.com.au",
    "truelocal.com.au",
    "womo.com.au",
    "hipages.com.au",
    "oneflare.com.au",
    "localsearch.com.au",
    "pinnaclepeople.com.au",
    "bakingbusiness.com.au",
    "wordpress.com",
    "blogspot.com",
    "squarespace.com",
}


def extract_domain(url: Optional[str]) -> Optional[str]:
    """Extract clean domain name without www or protocol, rejecting platform/directory domains."""
    if not url:
        return None
    try:
        if not (url.startswith("http://") or url.startswith("https://")):
            url = f"https://{url}"
        parsed = urlparse(url)
        domain = parsed.netloc.lower()
        domain = re.sub(r"^www\.", "", domain)
        if not domain or domain in PLATFORM_DOMAIN_BLOCKLIST:
            return None
        # Also reject subdomains of blocked platforms (e.g. m.yelp.com)
        for blocked in PLATFORM_DOMAIN_BLOCKLIST:
            if domain == blocked or domain.endswith("." + blocked):
                return None
        return domain
    except Exception:
        return None


def clean_biz_name(name: str, trade: str = "") -> str:
    """
    Normalize business name by removing corporate suffix words, punctuation,
    and trade-specific noise words so fuzzy deduplication works across all
    Australian small-business categories, not just plumbing.
    """
    if not name:
        return ""
    clean = re.sub(r"[^\w\s]", " ", name.lower())

    # Always strip legal entity suffixes
    clean = re.sub(
        r"\b(pty|ltd|proprietary|limited|co|and|&)\b", "", clean
    )

    # Strip generic service words that appear in many business names
    clean = re.sub(
        r"\b(services|solutions|group|australia|australian|nsw|sydney)\b", "", clean
    )

    # Strip the target trade word itself so "Bondi Plumbing" and "Bondi" can still match
    if trade:
        trade_key = trade.strip().lower().replace("_", " ")
        clean = re.sub(rf"\b{re.escape(trade_key)}\b", "", clean)
        # Also strip common trade synonyms / variants
        _TRADE_SYNONYMS = {
            "plumber": ["plumbing", "plumber", "gasfitter", "drainer"],
            "electrician": ["electrical", "electrician", "electric"],
            "builder": ["building", "builder", "construction", "carpentry"],
            "roofer": ["roofing", "roofer"],
            "painter": ["painting", "painter", "decorator"],
            "mechanic": ["mechanical", "mechanic", "automotive"],
            "locksmith": ["locksmith", "locksmithing"],
            "landscaper": ["landscaping", "landscaper", "gardens", "garden"],
            "solar": ["solar", "renewables"],
            "dentist": ["dental", "dentist"],
            "physiotherapist": ["physiotherapy", "physio"],
            "optometrist": ["optical", "optometry", "optometrist"],
            "accountant": ["accounting", "accountant", "accounts"],
            "lawyer": ["legal", "law", "solicitor"],
            "real_estate": ["realty", "real estate", "property"],
            "cleaner": ["cleaning", "cleaner", "cleaners"],
            "tiler": ["tiling", "tiler"],
            "plasterer": ["plastering", "plasterer"],
            "concreter": ["concreting", "concreter", "concrete"],
            "hvac": ["hvac", "air conditioning", "refrigeration"],
        }
        for synonym in _TRADE_SYNONYMS.get(trade_key.replace(" ", "_"), []):
            clean = re.sub(rf"\b{re.escape(synonym)}\b", "", clean)

    return re.sub(r"\s+", " ", clean).strip()


def calculate_match_score(rec1: Dict[str, Any], rec2: Dict[str, Any]) -> Tuple[bool, str]:
    """
    Determines if two business records refer to the same legal/trading entity.
    Returns (is_match, reason).
    """
    # 1. Phone match
    phone1 = normalize_au_phone(rec1.get("phone") or "")
    phone2 = normalize_au_phone(rec2.get("phone") or "")
    if phone1 and phone2 and phone1 == phone2:
        return True, "exact_phone_match"

    # 2. Website domain match
    dom1 = extract_domain(rec1.get("website"))
    dom2 = extract_domain(rec2.get("website"))
    if dom1 and dom2 and dom1 == dom2:
        return True, "exact_domain_match"

    # 3. ABN match (if present)
    abn1 = re.sub(r"\s+", "", rec1.get("abn") or "")
    abn2 = re.sub(r"\s+", "", rec2.get("abn") or "")
    if abn1 and abn2 and abn1 == abn2:
        return True, "exact_abn_match"

    # 4. Fuzzy name + Postcode / Suburb
    # Pass the trade so trade-specific words are stripped before comparison
    trade = rec1.get("trade", "") or rec2.get("trade", "")
    name1 = clean_biz_name(rec1.get("business_name") or "", trade=trade)
    name2 = clean_biz_name(rec2.get("business_name") or "", trade=trade)

    if name1 and name2:
        sim = fuzz.token_sort_ratio(name1, name2) / 100.0
        pc1 = str(rec1.get("postcode") or "").strip()
        pc2 = str(rec2.get("postcode") or "").strip()
        sub1 = str(rec1.get("suburb") or "").strip().lower()
        sub2 = str(rec2.get("suburb") or "").strip().lower()

        geo_match = (pc1 and pc2 and pc1 == pc2) or (sub1 and sub2 and sub1 == sub2)

        if sim >= 0.88 and geo_match:
            return True, f"fuzzy_name_geo_match_{round(sim, 2)}"
        elif sim >= 0.95:
            # Very strong name similarity across same state
            st1 = str(rec1.get("state") or "").upper()
            st2 = str(rec2.get("state") or "").upper()
            if st1 and st2 and st1 == st2:
                return True, f"high_fuzzy_name_match_{round(sim, 2)}"

    return False, "no_match"


def merge_two_records(base_rec: Dict[str, Any], new_rec: Dict[str, Any]) -> Dict[str, Any]:
    """
    Merges new_rec into base_rec, keeping non-null fields and appending all evidence provenance.
    """
    merged = dict(base_rec)

    # Fields to populate if currently null in base
    fields_to_fill = [
        "trading_name", "abn", "abn_status", "entity_type", "suburb", "postcode",
        "address", "lat", "lon", "phone", "website", "email_published",
        "founder_name", "founder_role", "founder_source_url",
        "licence_number", "licence_status", "social_links"
    ]

    for f in fields_to_fill:
        if not merged.get(f) and new_rec.get(f):
            merged[f] = new_rec[f]

    # Prioritize authentic Australian personal mobile (+614...) over general landlines
    new_phone = new_rec.get("phone") or ""
    base_phone = merged.get("phone") or ""
    if new_phone.startswith("+614") and not base_phone.startswith("+614"):
        merged["phone"] = new_phone

    # Combine evidence list
    base_evidence = list(merged.get("evidence") or [])
    new_evidence = list(new_rec.get("evidence") or [])
    
    seen_evidence_signatures = set(
        (e.get("field"), str(e.get("value")), e.get("source_name"))
        for e in base_evidence
    )
    for e in new_evidence:
        sig = (e.get("field"), str(e.get("value")), e.get("source_name"))
        if sig not in seen_evidence_signatures:
            base_evidence.append(e)
            seen_evidence_signatures.add(sig)

    merged["evidence"] = base_evidence
    return merged


def resolve_and_deduplicate(records: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Takes a raw list of discovered leads from multiple collectors,
    identifies duplicates across telephone, domain, ABN, and fuzzy name + geo,
    and returns deduplicated golden records with consolidated evidence trails.
    """
    golden_records: List[Dict[str, Any]] = []

    for new_record in records:
        matched_idx = None
        match_reason = None

        for idx, existing in enumerate(golden_records):
            is_match, reason = calculate_match_score(existing, new_record)
            if is_match:
                matched_idx = idx
                match_reason = reason
                break

        if matched_idx is not None:
            logger.debug(f"Merged duplicate lead '{new_record.get('business_name')}' into '{golden_records[matched_idx].get('business_name')}' ({match_reason})")
            golden_records[matched_idx] = merge_two_records(golden_records[matched_idx], new_record)
        else:
            golden_records.append(dict(new_record))

    logger.info(f"Resolved {len(records)} raw records into {len(golden_records)} golden records.")
    return golden_records
