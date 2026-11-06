import pytest
from app.scoring import calculate_lead_score


def test_premium_lead_score():
    lead = {
        "business_name": "Premium Plumbing Services",
        "abn": "12345678901",
        "abn_status": "Active",  # +25
        "licence_number": "185822C",
        "licence_status": "Current",  # +15
        "email_published": "contact@premiumplumbing.com.au",
        "email_status": "valid",  # +20
        "phone": "+61298949623",
        "phone_valid": True,  # +15
        "website_live": True,  # +10
        "trade_keyword_on_site": True,  # +10
        "founder_name": "Alan Oxford",  # +5
        "evidence": [
            {"field": "phone", "source_name": "src1"},
            {"field": "phone", "source_name": "src2"},
        ]
    }
    score, tier, breakdown = calculate_lead_score(lead)
    assert score == 100
    assert tier == "Premium"
    assert breakdown["abn_active"] == 25
    assert breakdown["licence_confirmed"] == 15
    assert breakdown["email_valid"] == 20
    assert breakdown["phone_verified"] == 15
    assert breakdown["website_live"] == 10
    assert breakdown["trade_keyword_on_site"] == 10
    assert breakdown["founder_found"] == 5


def test_standard_lead_score():
    lead = {
        "business_name": "Standard Plumbers",
        "licence_number": "99999C",
        "licence_status": "Current",  # +15
        "phone": "+61299998888",
        "phone_valid": True,
        "website_live": True,  # +10
        "email_status": "risky",  # 0 points for risky email
        "trade_keyword_on_site": True,  # +10
        "evidence": [{"field": "phone", "source_name": "src1"}]  # +15 with licence
    }
    score, tier, breakdown = calculate_lead_score(lead)
    assert 45 <= score < 70
    assert tier == "Standard"


def test_low_lead_score():
    lead = {
        "business_name": "Minimal Discovery Plumber",
        "phone": "0400000000",
        "phone_valid": False,
        "website_live": False,
        "email_status": "none",
    }
    score, tier, breakdown = calculate_lead_score(lead)
    assert score < 45
    assert tier == "Low"


def test_personal_mobile_marked_premium():
    # As requested by client: authentic personal numbers starting with 4 after Australia code (+614...)
    # are automatically elevated to Premium tier
    lead = {
        "business_name": "Authentic Tradie Direct Line",
        "phone": "+61412345678",
        "phone_valid": True,
        "website_live": True,  # +10
        "email_status": "none",
        "trade_keyword_on_site": False,
    }
    score, tier, breakdown = calculate_lead_score(lead)
    assert tier == "Premium"
    assert breakdown.get("personal_mobile") == 15
