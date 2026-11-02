import pytest
from app.resolve.entity_match import (
    calculate_match_score,
    merge_two_records,
    resolve_and_deduplicate,
    extract_domain,
)


def test_extract_domain():
    assert extract_domain("https://www.sydneyplumbing.com.au/contact") == "sydneyplumbing.com.au"
    assert extract_domain("http://plumbingpro.com.au") == "plumbingpro.com.au"
    assert extract_domain("https://sub.domain.com.au/") == "sub.domain.com.au"
    assert extract_domain("") is None
    assert extract_domain(None) is None


def test_match_by_phone():
    rec1 = {"business_name": "ABC Plumbers", "phone": "02 9894 9623", "postcode": "2000"}
    rec2 = {"business_name": "ABC Plumbing Services Pty Ltd", "phone": "+61 2 9894 9623", "postcode": "2001"}
    is_match, reason = calculate_match_score(rec1, rec2)
    assert is_match is True
    assert reason == "exact_phone_match"


def test_match_by_domain():
    rec1 = {"business_name": "Sydney Drain Pros", "website": "https://www.sydneydrains.com.au"}
    rec2 = {"business_name": "Drain Experts NSW", "website": "http://sydneydrains.com.au/about"}
    is_match, reason = calculate_match_score(rec1, rec2)
    assert is_match is True
    assert reason == "exact_domain_match"


def test_match_by_fuzzy_name_and_postcode():
    rec1 = {"business_name": "Bondi Beach Plumbing Co", "postcode": "2026", "state": "NSW"}
    rec2 = {"business_name": "Bondi Beach Plumbing Services", "postcode": "2026", "state": "NSW"}
    is_match, reason = calculate_match_score(rec1, rec2)
    assert is_match is True
    assert "fuzzy_name" in reason


def test_no_match_different_businesses():
    rec1 = {"business_name": "Bondi Plumbing", "phone": "0412000001", "postcode": "2026"}
    rec2 = {"business_name": "Newcastle Gasfitters", "phone": "0412000002", "postcode": "2300"}
    is_match, reason = calculate_match_score(rec1, rec2)
    assert is_match is False
    assert reason == "no_match"


def test_merge_two_records_preserves_evidence():
    rec1 = {
        "business_name": "Alan Oxford Plumbing",
        "phone": "+61298949623",
        "evidence": [{"field": "phone", "value": "+61298949623", "source_name": "src1"}]
    }
    rec2 = {
        "business_name": "Alan Oxford Plumbing & Electrical",
        "website": "https://alanoxford.com.au",
        "licence_number": "185822C",
        "evidence": [{"field": "licence_number", "value": "185822C", "source_name": "src2"}]
    }
    merged = merge_two_records(rec1, rec2)
    assert merged["business_name"] == "Alan Oxford Plumbing"
    assert merged["website"] == "https://alanoxford.com.au"
    assert merged["licence_number"] == "185822C"
    assert len(merged["evidence"]) == 2
