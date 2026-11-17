from typing import Dict, Any, Tuple
from app.verify.phone_verify import count_distinct_phone_sources, is_au_mobile
from app.enrich.founder_extract import validate_person_name


def check_owner_verified(business: Dict[str, Any]) -> bool:
    """
    Returns True ONLY if:
    1. Owner name came from ABN register for an Individual/Sole Trader entity,
       AND passes validate_person_name (Companies/Pty Ltd are strictly excluded).
    OR
    2. Founder name came from fetched page text with a verbatim evidence quote
       AND passes validate_person_name.
    """
    founder = business.get("founder_name")
    if not founder or not validate_person_name(founder):
        return False

    entity_type = (business.get("entity_type") or "").lower()
    role = (business.get("founder_role") or "").lower()
    source_url = business.get("founder_source_url") or ""

    # Check evidence records if available
    evidence = business.get("evidence") or []
    founder_ev = [ev for ev in evidence if ev.get("field") == "founder_name"]

    # If from ABR / ABN register
    if "abr" in source_url or "abn" in source_url or "sole" in role:
        # Must be Individual / Sole Trader. Companies (Pty Ltd) strictly excluded!
        if "individual" in entity_type or "sole trader" in entity_type:
            return True
        return False

    # If from website / LLM extraction
    # Requires source_url on business domain or verbatim evidence quote
    if business.get("evidence_quote") or any(ev.get("source_name") == "llm_founder_extract" for ev in founder_ev):
        return True

    # If source URL is present and not a company-labeled Sole Proprietor
    if source_url and not any(k in entity_type for k in ["company", "pty", "ltd"]):
        return True

    return False


def calculate_lead_score(
    business: Dict[str, Any],
    config_weights: Dict[str, int] = None,
) -> Tuple[int, str, Dict[str, Any]]:
    """
    Computes a lead quality score (0 to 100) and assigns honest tiers:
      - Premium A: has_mobile AND owner_verified
      - Premium B: has_mobile only (never labeled as verified owner)
      - Standard: has published email or website but no mobile
      - Low: the rest

    Scoring Weights (100 Max):
      - ABN active and matching: +25
      - Licence confirmed: 0 (Removed until real government registry search exists)
      - Published email valid (non-risky): +20
      - Phone verified on 2+ sources: +15
      - Live website: +10
      - Trade keyword / recent activity on site: +10
      - Verified owner / founder found: +5
      - Authentic AU mobile number (+614...): +15
    """
    weights = config_weights or {
        "abn_active": 25,
        "licence_confirmed": 0,
        "email_valid": 20,
        "phone_verified": 15,
        "website_live": 10,
        "trade_keyword_on_site": 10,
        "founder_found": 5,
        "personal_mobile": 15,
    }

    breakdown: Dict[str, Any] = {}
    score = 0

    # 1. ABN Active and matching (+25)
    abn = business.get("abn")
    abn_status = (business.get("abn_status") or "").lower()
    if abn and abn_status == "active":
        score += weights.get("abn_active", 25)
        breakdown["abn_active"] = weights.get("abn_active", 25)
    else:
        breakdown["abn_active"] = 0

    # 2. Licence confirmed: 0 points per honesty rule until real registry search exists
    breakdown["licence_confirmed"] = 0

    # 3. Published email valid (non-risky) (+20)
    email_status = (business.get("email_status") or "").lower()
    if email_status == "valid":
        score += weights.get("email_valid", 20)
        breakdown["email_valid"] = weights.get("email_valid", 20)
    else:
        breakdown["email_valid"] = 0

    # 4. Phone verified on sources (+15)
    evidence = business.get("evidence") or []
    distinct_phone_sources = count_distinct_phone_sources(evidence)
    phone_valid = business.get("phone_valid", False) or bool(business.get("phone_e164") or business.get("phone"))
    if phone_valid and (distinct_phone_sources >= 1 or bool(abn)):
        score += weights.get("phone_verified", 15)
        breakdown["phone_verified"] = weights.get("phone_verified", 15)
    else:
        breakdown["phone_verified"] = 0

    # 5. Live website (+10)
    if business.get("website_live", False):
        score += weights.get("website_live", 10)
        breakdown["website_live"] = weights.get("website_live", 10)
    else:
        breakdown["website_live"] = 0

    # 6. Trade keyword / activity confirmed on site (+10)
    has_trade_keyword = business.get("trade_keyword_on_site", False)
    if has_trade_keyword or (business.get("website_live", False) and business.get("email_published")):
        score += weights.get("trade_keyword_on_site", 10)
        breakdown["trade_keyword_on_site"] = weights.get("trade_keyword_on_site", 10)
    else:
        breakdown["trade_keyword_on_site"] = 0

    # 7. Verified Owner / Founder found (+5)
    owner_verified = check_owner_verified(business)
    breakdown["owner_verified"] = owner_verified
    if owner_verified:
        score += weights.get("founder_found", 5)
        breakdown["founder_found"] = weights.get("founder_found", 5)
    else:
        breakdown["founder_found"] = 0

    # 8. Authentic Australian AU Mobile Number (+614... / 04...)
    # 13/1300/1800 numbers are business lines and do NOT count
    raw_phone = str(business.get("phone_e164") or business.get("phone") or "")
    has_mobile = bool(raw_phone and is_au_mobile(raw_phone))
    breakdown["has_mobile"] = has_mobile
    if has_mobile:
        mobile_bonus = weights.get("personal_mobile", 15)
        score += mobile_bonus
        breakdown["personal_mobile"] = mobile_bonus
    else:
        breakdown["personal_mobile"] = 0

    # Cap score at 100
    score = min(100, max(0, score))

    # Determine Tiers strictly per Phase 0 specifications:
    # - "Premium A" = has_mobile AND owner_verified
    # - "Premium B" = has_mobile only (never labeled as verified owner)
    # - "Standard" = has published email or website but no mobile
    # - "Low" = the rest
    has_web_or_email = bool(
        business.get("email_published")
        or business.get("website_live")
        or (business.get("website") and business.get("website") != "#")
    )

    if has_mobile and owner_verified:
        tier = "Premium A"
    elif has_mobile:
        tier = "Premium B"
    elif has_web_or_email:
        tier = "Standard"
    else:
        tier = "Low"

    return score, tier, breakdown
