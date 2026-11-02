import re
import logging
from typing import List, Dict, Any, Optional, Tuple
from urllib.parse import urlparse
from rapidfuzz import fuzz
from app.enrich.contact_extract import normalize_au_phone

logger = logging.getLogger(__name__)


def extract_domain(url: Optional[str]) -> Optional[str]:
    """Extract clean domain name without www or protocol."""
    if not url:
        return None
    try:
        if not (url.startswith("http://") or url.startswith("https://")):
            url = f"https://{url}"
        parsed = urlparse(url)
        domain = parsed.netloc.lower()
        domain = re.sub(r"^www\.", "", domain)
        return domain if domain else None
    except Exception:
        return None


def clean_biz_name(name: str) -> str:
    """Normalize business name by removing corporate suffix words and punctuation."""
    if not name:
        return ""
    clean = re.sub(r"[^\w\s]", " ", name.lower())
    clean = re.sub(r"\b(pty|ltd|proprietary|limited|co|services|plumbing)\b", "", clean)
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
    name1 = clean_biz_name(rec1.get("business_name") or "")
    name2 = clean_biz_name(rec2.get("business_name") or "")
    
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
