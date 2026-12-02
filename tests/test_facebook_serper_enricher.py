import json
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scripts.enrich_facebook_serper import (
    clean_fb_title,
    is_confident_fb_match,
    query_serper_facebook,
)
from app.enrich.contact_extract import extract_emails_from_html, extract_phones_from_html
from app.enrich.founder_extract import FounderExtractor
from app.verify.phone_verify import is_au_mobile, verify_phone_number
from app.scoring import calculate_lead_score


def test_clean_fb_title_strips_facebook_suffixes():
    assert clean_fb_title("Smith Plumbing - Home | Facebook") == "Smith Plumbing"
    assert clean_fb_title("Bright Electrical | Facebook") == "Bright Electrical"
    assert clean_fb_title("(2) Green Thumb Landscaping - About") == "Green Thumb Landscaping"


def test_is_confident_fb_match_accepts_valid_business():
    ok, conf = is_confident_fb_match(
        biz_name="Smith Plumbing Pty Ltd",
        trade="plumber",
        suburb="Parramatta",
        state="NSW",
        existing_phone="",
        fb_title="Smith Plumbing - Home | Facebook",
        fb_snippet="Licensed plumber in Parramatta NSW. Call John on 0412 345 678.",
        fb_url="https://www.facebook.com/smithplumbingnsw/",
    )
    assert ok is True
    assert conf >= 0.78


def test_is_confident_fb_match_rejects_wrong_business_and_bad_urls():
    # Wrong business name and wrong location
    ok_wrong, _ = is_confident_fb_match(
        biz_name="Smith Plumbing",
        trade="plumber",
        suburb="Parramatta",
        state="NSW",
        existing_phone="",
        fb_title="Jones Bakery | Facebook",
        fb_snippet="Fresh sourdough in Perth WA.",
        fb_url="https://www.facebook.com/jonesbakery/",
    )
    assert ok_wrong is False

    # Bad Facebook URL segment (/groups/ or /posts/)
    ok_group, _ = is_confident_fb_match(
        biz_name="Smith Plumbing",
        trade="plumber",
        suburb="Parramatta",
        state="NSW",
        existing_phone="",
        fb_title="Smith Plumbing | Facebook",
        fb_snippet="Parramatta NSW",
        fb_url="https://www.facebook.com/groups/smithplumbing/",
    )
    assert ok_group is False


def test_end_to_end_snippet_extraction_and_scoring():
    """Simulates a Serper site:facebook.com hit enriching a Standard landline lead into Premium A."""
    mock_serper_json = {
        "organic": [
            {
                "title": "Harbourline Plumbing - Home | Facebook",
                "link": "https://www.facebook.com/harbourlineplumbing/",
                "snippet": (
                    "Harbourline Plumbing, Bondi NSW. Owned and operated by Liam Carter. "
                    "Call 0418 777 999 or email liam@harbourline.com.au for 24/7 service."
                ),
            }
        ]
    }

    class FakeResp:
        status_code = 200
        text = "{}"
        def json(self):
            return mock_serper_json

    with patch("scripts.enrich_facebook_serper.httpx.post", return_value=FakeResp()) as mock_post:
        organic, spent = query_serper_facebook(["fake-key"], "Harbourline Plumbing", "Bondi", "NSW")
        assert spent is True
        assert len(organic) == 1
        sent_payload = json.loads(mock_post.call_args.kwargs["content"])
        assert sent_payload["q"] == 'site:facebook.com "Harbourline Plumbing" NSW (04 OR "@")'

    item = organic[0]
    ok, _ = is_confident_fb_match(
        "Harbourline Plumbing", "plumber", "Bondi", "NSW", "",
        item["title"], item["snippet"], item["link"],
    )
    assert ok is True

    full_text = f"{item['title']} {item['snippet']}"
    phones = [verify_phone_number(p) for p in extract_phones_from_html(full_text)]
    mobiles = [norm for valid, norm, ptype in phones if valid and is_au_mobile(norm)]
    emails = extract_emails_from_html(full_text)
    founders = FounderExtractor(llm_provider=None).extract_founder(
        page_text=full_text, source_url=item["link"], business_name="Harbourline Plumbing"
    )

    assert mobiles == ["+61418777999"]
    assert emails == ["liam@harbourline.com.au"]
    assert len(founders) >= 1
    assert founders[0]["founder_name"] == "Liam Carter"

    score, tier, _ = calculate_lead_score({
        "has_mobile": True,
        "personal_mobile": True,
        "owner_verified": True,
        "founder_name": founders[0]["founder_name"],
        "founder_role": founders[0]["founder_role"],
        "founder_source_url": item["link"],
        "evidence_quote": founders[0]["evidence_quote"],
        "email_valid": True,
        "email_status": "valid",
        "email_published": emails[0],
        "phone_e164": mobiles[0],
        "phone_valid": True,
        "website_live": True,
        "abn_status": "Active",
        "abn": "12345678901",
    })
    assert tier == "Premium A"
    assert score >= 85
