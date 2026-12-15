import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.collectors.facebook_page_scraper import (
    classify_page,
    match_page_to_lead,
    normalize_facebook_url,
    parse_page,
)
from scripts import enrich_facebook_pages as job

BODY = """Log in
Smith Plumbing
5.7K followers
Intro
Family plumbers. Text Joe on 0412 345 678
Page · Plumber
Parramatta, NSW, Australia
+61 2 9876 5432
hello@smithplumbing.com.au
smithplumbing.com.au
Photos
See All Photos
A Commenter
Call me on 0499 888 777 or private.person@gmail.com
"""
TITLE = "Smith Plumbing | Parramatta NSW | Facebook"


def lead(**kw):
    base = {
        "id": 1, "business_name": "Smith Plumbing Pty Ltd", "trade": "plumber", "suburb": "Parramatta",
        "state": "NSW", "phone_e164": "+61298765432", "has_mobile": False, "email_published": None,
        "email_status": None, "website": None, "website_live": False, "abn": None, "abn_status": None,
        "owner_verified": False, "score": 10, "tier": "Low",
    }
    return {**base, **kw}


@pytest.mark.parametrize("url,expected", [
    ("http://facebook.com/smithplumbing", "https://www.facebook.com/smithplumbing/"),
    ("https://m.facebook.com/smithplumbing/videos/some-title/123/", "https://www.facebook.com/smithplumbing/"),
    ("https://www.facebook.com/people/Smith/1000/?ref=x", "https://www.facebook.com/people/Smith/1000/"),
    ("https://www.facebook.com/profile.php?id=123&x=1", "https://www.facebook.com/profile.php?id=123"),
    ("https://www.facebook.com/share/1Rq/", None),
    ("https://www.facebook.com/groups/plumbers", None),
    ("https://notfacebook.com/smith", None),
    ("https://facebook.com.evil.test/smith", None),
    ("", None),
])
def test_normalize_facebook_url(url, expected):
    assert normalize_facebook_url(url) == expected


def test_parser_reads_intro_only_and_puts_mobile_first():
    page = parse_page(TITLE, BODY, [])
    assert page["status"] == "ok"
    assert page["page_name"] == "Smith Plumbing"
    assert page["phones"] == ["+61412345678", "+61298765432"]
    assert page["emails"] == ["hello@smithplumbing.com.au"]
    assert "0499" not in str(page) and "private.person" not in str(page)


def test_personal_profile_is_discarded():
    assert parse_page("Joe", BODY.replace("Page · Plumber", "Lives in Sydney"), []) == {"status": "not_a_page"}


@pytest.mark.parametrize("status,url,title,body,expected", [
    (200, "https://www.facebook.com/x/", TITLE, BODY, "ok"),
    (429, "https://www.facebook.com/x/", "", "", "blocked"),
    (200, "https://www.facebook.com/checkpoint/1", "", "", "blocked"),
    (200, "https://www.facebook.com/x/", "", "You're Temporarily Blocked", "blocked"),
    (200, "https://www.facebook.com/login/?next=x", "", "", "login_wall"),
    (200, "https://www.facebook.com/x/", "Facebook", "This content isn't available right now", "unavailable"),
    # The same words inside a real page's own posts must not stop the run
    (200, "https://www.facebook.com/x/", TITLE, BODY + "We passed a security check", "ok"),
])
def test_classify_page(status, url, title, body, expected):
    assert classify_page(status, url, title, body) == expected


def test_match_requires_more_than_a_similar_name():
    page = parse_page(TITLE, BODY, [])
    other = {"phone": None, "website": None}
    assert match_page_to_lead({**lead(), **other}, page) == (True, "name_and_location")
    assert match_page_to_lead({**lead(state="WA", suburb="Perth"), **other}, page) == (False, "different_state")
    assert match_page_to_lead({**lead(business_name="Orange Spot Bakery", trade="bakery"), **other}, page)[0] is False
    nowhere = {**page, "intro": "Page · Plumber", "page_title": "Smith Plumbing"}
    assert match_page_to_lead({**lead(), **other}, nowhere) == (False, "name_only")
    assert match_page_to_lead({**lead(), "phone": None, "website": "https://www.smithplumbing.com.au"}, page)[1] == "same_website"


def test_pick_contacts_only_fills_gaps_and_respects_suppression(monkeypatch):
    monkeypatch.setattr(job, "verify_email_status", lambda e: ("valid", ""))
    page = parse_page(TITLE, BODY, [])
    assert job.pick_contacts(lead(), page, set())["mobile"] == "+61412345678"
    full = lead(has_mobile=True, email_published="old@x.com.au")
    assert job.pick_contacts(full, page, set()) == {"mobile": None, "email": None, "email_status": None}
    assert job.pick_contacts(lead(), page, {"+61412345678"})["mobile"] is None
    assert job.pick_contacts(lead(), page, {"smithplumbing.com.au"})["email"] is None
    assert job.pick_contacts(lead(), page, {"+61298765432"})["mobile"] is None  # lead itself is suppressed


def test_rescore_keeps_verified_owner_and_never_downgrades():
    assert job.rescore(lead(owner_verified=True), "+61412345678", None, None)[1] == "Premium A"
    assert job.rescore(lead(), "+61412345678", None, None)[1] == "Premium B"
    assert job.rescore(lead(score=90, tier="Premium A"), None, "a@b.com.au", "valid") == (90, "Premium A")


class FakeScraper:
    pages: list = []
    fetched: list = []

    def __init__(self, **kw): pass
    def __enter__(self): return self
    def __exit__(self, *a): pass

    def fetch(self, url):
        FakeScraper.fetched.append(url)
        return dict(FakeScraper.pages.pop(0))


@pytest.mark.parametrize("statuses,expected_fetches", [
    (["blocked", "ok"], 1),
    (["login_wall"] * 5, 3),
    (["login_wall", "login_wall", "unavailable", "login_wall", "unavailable"], 5),
])
def test_scrape_stops_when_facebook_pushes_back(monkeypatch, tmp_path, statuses, expected_fetches):
    FakeScraper.pages = [{"status": s} for s in statuses]
    FakeScraper.fetched = []
    monkeypatch.setattr(job, "FacebookPageScraper", FakeScraper)
    monkeypatch.setattr(job, "RESULTS_FILE", tmp_path / "r.jsonl")
    monkeypatch.setattr(job, "load_targets", lambda: [
        {**lead(id=i), "facebook_url": f"https://facebook.com/page{i}"} for i in range(5)
    ])
    job.scrape(limit=5, delay=10, headed=False)
    assert len(FakeScraper.fetched) == expected_fetches
