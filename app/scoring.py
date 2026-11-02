from typing import Dict, Any, Tuple
from app.verify.phone_verify import count_distinct_phone_sources


def calculate_lead_score(
    business: Dict[str, Any],
    config_weights: Dict[str, int] = None,
) -> Tuple[int, str, Dict[str, int]]:
    """
    Computes a lead quality score from 0 to 100 and assigns a tier:
      - Premium: score >= 70
      - Standard: 45 <= score < 70
      - Low: score < 45

    Scoring Weights (Default 100 Max):
      - ABN active and matching: +25
      - Licence confirmed: +15
      - Published email valid (non-risky): +20
      - Phone verified on 2+ sources: +15
      - Live website: +10
      - Trade keyword / recent activity on site: +10
      - Founder name found: +5
    """
    weights = config_weights or {
        "abn_active": 25,
        "licence_confirmed": 15,
        "email_valid": 20,
        "phone_verified": 15,
        "website_live": 10,
        "trade_keyword_on_site": 10,
        "founder_found": 5,
    }

    breakdown: Dict[str, int] = {}
    score = 0

    # 1. ABN Active and matching (+25)
    abn = business.get("abn")
    abn_status = (business.get("abn_status") or "").lower()
    if abn and abn_status == "active":
        score += weights.get("abn_active", 25)
        breakdown["abn_active"] = weights.get("abn_active", 25)
    else:
        breakdown["abn_active"] = 0

    # 2. Licence confirmed (+15)
    licence_num = business.get("licence_number")
    licence_status = (business.get("licence_status") or "").lower()
    if licence_num and licence_status in {"current", "valid"}:
        score += weights.get("licence_confirmed", 15)
        breakdown["licence_confirmed"] = weights.get("licence_confirmed", 15)
    else:
        breakdown["licence_confirmed"] = 0

    # 3. Published email valid (non-risky) (+20)
    email_status = (business.get("email_status") or "").lower()
    if email_status == "valid":
        score += weights.get("email_valid", 20)
        breakdown["email_valid"] = weights.get("email_valid", 20)
    else:
        breakdown["email_valid"] = 0

    # 4. Phone verified on 2+ sources (+15)
    # Check evidence records
    evidence = business.get("evidence") or []
    distinct_phone_sources = count_distinct_phone_sources(evidence)
    phone_valid = business.get("phone_valid", False)
    if phone_valid and (distinct_phone_sources >= 2 or distinct_phone_sources == 1 and bool(licence_num or abn)):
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
    if has_trade_keyword or business.get("website_live", False) and business.get("email_published"):
        score += weights.get("trade_keyword_on_site", 10)
        breakdown["trade_keyword_on_site"] = weights.get("trade_keyword_on_site", 10)
    else:
        breakdown["trade_keyword_on_site"] = 0

    # 7. Founder / Owner name found (+5)
    founder = business.get("founder_name")
    if founder and founder.strip():
        score += weights.get("founder_found", 5)
        breakdown["founder_found"] = weights.get("founder_found", 5)
    else:
        breakdown["founder_found"] = 0

    # Cap score at 100
    score = min(100, max(0, score))

    # Determine Tier
    if score >= 70:
        tier = "Premium"
    elif score >= 45:
        tier = "Standard"
    else:
        tier = "Low"

    return score, tier, breakdown
