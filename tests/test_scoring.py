import pytest
from app.scoring import calculate_lead_score


def test_premium_a_lead():
    # Premium A = has_mobile AND owner_verified
    lead = {
        "business_name": "Premium Plumbing Services",
        "entity_type": "Individual/Sole Trader",
        "abn": "12345678901",
        "abn_status": "Active",  # +25
        "email_published": "alan@premiumplumbing.com.au",
        "email_status": "valid",  # +20
        "phone": "+61412345678",  # AU mobile
        "phone_valid": True,  # +15 (2+ sources)
        "website_live": True,  # +10
        "trade_keyword_on_site": True,  # +10
        "founder_name": "Alan Oxford",  # +5
        "founder_role": "Sole Proprietor / Legal Owner",
        "founder_source_url": "https://abr.business.gov.au/ABN/View?id=12345678901",
        "evidence": [
            {"field": "phone", "source_name": "src1"},
            {"field": "phone", "source_name": "src2"},
        ]
    }
    score, tier, breakdown = calculate_lead_score(lead)
    assert tier == "Premium A"
    assert breakdown["has_mobile"] is True
    assert breakdown["owner_verified"] is True
    assert breakdown["licence_confirmed"] == 0  # 0 points until real registry search exists
    assert score == 100


def test_premium_b_lead():
    # Premium B = has_mobile only (never labeled as verified owner)
    lead = {
        "business_name": "Dave's Fast Plumbing",
        "entity_type": "Australian Private Company",
        "phone": "+61498765432",
        "phone_valid": True,
        "website_live": True,
        "email_published": "info@davesplumbing.com.au",
        "email_status": "valid",
    }
    score, tier, breakdown = calculate_lead_score(lead)
    assert tier == "Premium B"
    assert breakdown["has_mobile"] is True
    assert breakdown["owner_verified"] is False


def test_standard_lead():
    # Standard = has published email or website but no mobile
    lead = {
        "business_name": "Standard Plumbers",
        "phone": "+61299998888",  # Landline
        "phone_valid": True,
        "website_live": True,
        "email_status": "none",
    }
    score, tier, breakdown = calculate_lead_score(lead)
    assert tier == "Standard"
    assert breakdown["has_mobile"] is False


def test_low_lead():
    # Low = no mobile, no website, no email
    lead = {
        "business_name": "Minimal Lead",
        "phone": None,
        "phone_valid": False,
        "website": None,
        "website_live": False,
        "email_published": None,
    }
    score, tier, breakdown = calculate_lead_score(lead)
    assert tier == "Low"
    assert breakdown["has_mobile"] is False
