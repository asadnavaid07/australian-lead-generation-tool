import pytest
from app.collectors.facebook_lead_collector import FacebookLeadCollector


def test_fb_clean_business_name():
    collector = FacebookLeadCollector()
    assert collector._clean_business_name("The Bearded Plumber | Kingswood NSW") == "The Bearded Plumber"
    assert collector._clean_business_name("Greater Sydney Plumbing Services - Home") == "Greater Sydney Plumbing Services"
    assert collector._clean_business_name("(3) Sydney Sparky Electrical on Facebook") == "Sydney Sparky Electrical"
    assert collector._clean_business_name("Dave's Mobile Mechanics Facebook") == "Dave's Mobile Mechanics"


def test_fb_extract_page_handle():
    collector = FacebookLeadCollector()
    assert collector._extract_page_handle("https://www.facebook.com/thebeardedplumberofficial/") == "thebeardedplumberofficial"
    assert collector._extract_page_handle("https://m.facebook.com/SydneySidePlumbing?ref=bookmarks") == "SydneySidePlumbing"
    assert collector._extract_page_handle("https://facebook.com/pages/BrisbaneMechanics/12345") == "BrisbaneMechanics"
    assert collector._extract_page_handle("https://facebook.com/login/") is None


def test_fb_extract_mobiles_from_text():
    collector = FacebookLeadCollector()
    text = "Call Dave on 0412 345 678 or office on +61 424 503 372. Help article 787040499275067"
    mobiles = collector._extract_mobiles_from_text(text)
    assert "+61412345678" in mobiles
    assert "+61424503372" in mobiles
    # Ensure Facebook help ID false-positive is excluded
    assert not any("404992750" in m for m in mobiles)


def test_fb_search_leads_returns_valid_structure():
    collector = FacebookLeadCollector(timeout_sec=5)
    leads = collector.search_leads(trade="mechanic", state="QLD", max_results=3)
    assert len(leads) >= 1
    lead = leads[0]
    assert "business_name" in lead
    assert lead["state"] == "QLD"
    assert lead["phone"].startswith("+61")
    assert "phone_type" in lead
    assert isinstance(lead["is_personal_mobile"], bool)
    assert lead["website"] is not None and len(lead["website"]) > 0
