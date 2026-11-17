import pytest
import time
from urllib.robotparser import RobotFileParser
from app.enrich.website_crawler import WebsiteCrawler, is_challenge_page


def test_robots_txt_allow_and_disallow():
    crawler = WebsiteCrawler()

    # Pre-populate robots_cache with a parsed mock robots.txt
    mock_rfp = RobotFileParser()
    mock_rfp.parse([
        "User-agent: *",
        "Disallow: /admin",
        "Disallow: /private/",
        "Allow: /public",
    ])
    crawler.robots_cache["example.com"] = mock_rfp

    # Allowed URLs
    assert crawler.can_fetch("https://example.com/") is True
    assert crawler.can_fetch("https://example.com/about") is True
    assert crawler.can_fetch("https://example.com/public") is True

    # Disallowed URLs
    assert crawler.can_fetch("https://example.com/admin") is False
    assert crawler.can_fetch("https://example.com/private/secret") is False


def test_robots_txt_cached():
    crawler = WebsiteCrawler()
    mock_rfp = RobotFileParser()
    mock_rfp.parse(["User-agent: *", "Disallow: /secret"])
    crawler.robots_cache["mytradie.com.au"] = mock_rfp

    # First check uses cache
    assert crawler.can_fetch("https://mytradie.com.au/secret") is False
    assert "mytradie.com.au" in crawler.robots_cache


def test_challenge_page_detection():
    normal_html = "<html><body><h1>Welcome to our plumbing service</h1></body></html>"
    cf_challenge_html = "<html><head><title>Just a moment...</title></head><body><div id='cf-challenge'>Cloudflare challenge</div></body></html>"
    captcha_html = "<html><body>Please complete the captcha to continue</body></html>"

    assert is_challenge_page(normal_html) is False
    assert is_challenge_page(cf_challenge_html) is True
    assert is_challenge_page(captcha_html) is True


def test_per_domain_rate_limiter():
    crawler = WebsiteCrawler(rate_limit_per_domain_sec=1.0)
    domain = "throttle-test.com.au"

    t0 = time.time()
    crawler._throttle(domain)
    t1 = time.time()
    crawler._throttle(domain)
    t2 = time.time()

    # Second call must wait at least ~0.9s to enforce <= 1 req/sec
    assert (t2 - t1) >= 0.85
