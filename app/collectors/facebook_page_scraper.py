"""
Logged-out Facebook business page reader.

Opens one public page at a time in a normal browser and reads only the "Intro"
block, where a business publishes its own contact details. Posts and comments are
never parsed, because they contain other people's personal data.

Deliberately not included: logins, proxies, fingerprint spoofing or CAPTCHA
solving. If Facebook asks us to stop, the caller is expected to stop.

NOTE: Facebook's robots.txt and terms prohibit automated collection without
written permission. Running this is the operator's decision and risk.
"""

import re
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlparse

from rapidfuzz import fuzz

from app.enrich.contact_extract import extract_emails_from_html, extract_phones_from_html
from app.resolve.entity_match import clean_biz_name, extract_domain

MIN_DELAY_SEC = 8.0

# First path segments that are never a business page handle
NON_PAGE_SEGMENTS = {
    "share", "sharer", "sharer.php", "groups", "events", "watch", "reel", "reels",
    "hashtag", "photo", "photo.php", "photos", "posts", "videos", "story.php",
    "permalink.php", "login", "login.php", "recover", "help", "policies", "tr",
    "plugins", "dialog", "marketplace", "gaming", "search", "public", "media",
    "home.php", "l.php", "business", "legal", "privacy",
}

INTRO_END_LINES = {"photos", "see all photos", "privacy", "posts", "reels", "featured", "videos"}

BLOCK_MARKERS = (
    "you're temporarily blocked", "you’re temporarily blocked",
    "confirm you're human", "confirm you’re human", "security check",
    "enter the characters you see",
)
UNAVAILABLE_MARKERS = (
    "this content isn't available", "this content isn’t available",
    "this page isn't available", "this page isn’t available",
)

STATE_NAMES = {
    "NSW": "new south wales", "VIC": "victoria", "QLD": "queensland",
    "SA": "south australia", "WA": "western australia", "TAS": "tasmania",
    "ACT": "australian capital territory", "NT": "northern territory",
}


def normalize_facebook_url(url: Optional[str]) -> Optional[str]:
    """Reduce any link under a page (videos, posts, about...) to the page itself."""
    if not url:
        return None
    url = url.strip()
    if not re.match(r"^https?://", url, re.I):
        url = f"https://{url}"
    try:
        parsed = urlparse(url)
    except ValueError:
        return None
    host = (parsed.hostname or "").lower()
    if host != "facebook.com" and not host.endswith(".facebook.com"):
        return None

    parts = [p for p in parsed.path.split("/") if p]
    if not parts:
        return None
    first = parts[0].lower()
    base = "https://www.facebook.com"

    if first == "profile.php":
        page_id = parse_qs(parsed.query).get("id", [""])[0]
        return f"{base}/profile.php?id={page_id}" if page_id.isdigit() else None
    if first in ("people", "pages"):
        return f"{base}/{'/'.join(parts[:3])}/" if len(parts) >= 3 else None
    if first == "p":
        return f"{base}/p/{parts[1]}/" if len(parts) >= 2 else None
    if first in NON_PAGE_SEGMENTS or not re.fullmatch(r"[\w.\-]{3,}", unquote(parts[0])):
        return None
    return f"{base}/{parts[0]}/"


def extract_intro(body_text: str) -> Optional[str]:
    """Return only the Intro block, or None if the page does not show one."""
    lines = [ln.strip() for ln in (body_text or "").splitlines()]
    try:
        start = lines.index("Intro") + 1
    except ValueError:
        return None
    intro: List[str] = []
    for line in lines[start:]:
        if line.lower() in INTRO_END_LINES:
            break
        if line:
            intro.append(line)
    return "\n".join(intro) or None


def classify_page(http_status: int, final_url: str, title: str, body_text: str) -> str:
    """ok | blocked | login_wall | unavailable | error"""
    path = urlparse(final_url or "").path.lower()
    title_l = (title or "").lower()
    # A business could write any of these phrases in its own posts, so block and
    # error markers only count when no Intro block was rendered.
    has_intro = extract_intro(body_text) is not None
    lower = (body_text or "").lower()

    if http_status in (403, 429) or path.startswith("/checkpoint"):
        return "blocked"
    if not has_intro and any(m in lower for m in BLOCK_MARKERS):
        return "blocked"
    if path.startswith("/login") or title_l.startswith(("log in to facebook", "log into facebook")):
        return "login_wall"
    if http_status == 404 or (not has_intro and any(m in lower for m in UNAVAILABLE_MARKERS)):
        return "unavailable"
    if http_status >= 400:
        return "error"
    return "ok"


def parse_page(title: str, body_text: str, outbound_links: List[str]) -> Dict[str, Any]:
    """Extract the business's own published details from a rendered page."""
    intro = extract_intro(body_text)
    if not intro:
        return {"status": "no_intro"}

    category = next(
        (ln.split("·", 1)[1].strip() for ln in intro.splitlines() if re.match(r"^Page\s*·", ln)), None
    )
    if category is None:
        # Not labelled as a business page: treat as a personal profile and keep nothing.
        return {"status": "not_a_page"}

    phones: List[str] = []
    emails: List[str] = []
    for line in intro.splitlines():  # per line, so digits never join across lines
        for phone in extract_phones_from_html(line):
            if phone.startswith("+61") and phone not in phones:
                phones.append(phone)
        for email in extract_emails_from_html(line):
            if email not in emails:
                emails.append(email)
    phones.sort(key=lambda p: 0 if p.startswith("+614") else 1)

    domains: List[str] = []
    for link in outbound_links:
        target = parse_qs(urlparse(link).query).get("u", [""])[0]
        domain = extract_domain(target) if target else None
        if domain and domain not in domains:
            domains.append(domain)
    for token in re.findall(r"(?<![@\w.])(?:[a-z0-9-]+\.)+[a-z]{2,}(?![\w@])", intro.lower()):
        domain = extract_domain(token)
        if domain and domain not in domains:
            domains.append(domain)

    name = re.sub(r"^\(\d+\)\s*", "", re.split(r"\s*\|\s*", title or "")[0]).strip()
    return {
        "status": "ok",
        "page_name": name,
        "page_title": re.sub(r"\s*\|\s*Facebook\s*$", "", title or "").strip(),
        "category": category,
        "phones": phones,
        "emails": emails,
        "domains": domains,
        "intro": intro,
    }


def _states_in(text: str) -> set:
    found = set()
    for abbr, full in STATE_NAMES.items():
        # Abbreviations are matched in upper case only: "act" and "sa" are ordinary text.
        if re.search(rf"\b{abbr}\b", text) or re.search(rf"\b{full}\b", text, re.I):
            found.add(abbr)
    return found


def match_page_to_lead(lead: Dict[str, Any], page: Dict[str, Any]) -> Tuple[bool, str]:
    """Decide whether the page really belongs to this lead."""
    lead_domain = extract_domain(lead.get("website"))
    if lead_domain and lead_domain in page.get("domains", []):
        return True, "same_website"
    if lead.get("phone") and lead["phone"] in page.get("phones", []):
        return True, "same_phone"

    trade = lead.get("trade") or ""
    lead_name = (lead.get("business_name") or "").strip()
    page_name = page.get("page_name") or ""
    clean_lead, clean_page = clean_biz_name(lead_name, trade), clean_biz_name(page_name, trade)
    score = fuzz.token_sort_ratio(lead_name.lower(), page_name.lower())
    if len(clean_lead) >= 4 and len(clean_page) >= 4:
        score = max(score, fuzz.token_sort_ratio(clean_lead, clean_page))

    place_text = f"{page.get('page_title', '')}\n{page.get('intro', '')}"
    page_states = _states_in(place_text)
    lead_state = (lead.get("state") or "").strip().upper()
    suburb = (lead.get("suburb") or "").strip()
    in_suburb = bool(suburb and re.search(rf"\b{re.escape(suburb)}\b", place_text, re.I))
    if page_states and lead_state and lead_state not in page_states:
        return False, "different_state"
    if score >= 80 and (in_suburb or lead_state in page_states):
        return True, "name_and_location"
    return False, "name_only" if score >= 80 else "different_name"


class FacebookPageScraper:
    """Sequential reader. Use as a context manager."""

    def __init__(self, delay_sec: float = 10.0, channel: Optional[str] = "chrome", headless: bool = True):
        self.delay_sec = max(MIN_DELAY_SEC, delay_sec)
        self.channel = channel
        self.headless = headless
        self._last_fetch = 0.0

    def __enter__(self) -> "FacebookPageScraper":
        from playwright.sync_api import sync_playwright

        self._pw = sync_playwright().start()
        try:
            self._browser = self._pw.chromium.launch(channel=self.channel, headless=self.headless)
            self._page = self._browser.new_context(locale="en-AU").new_page()
            # We only read text, so don't make Facebook serve us media.
            self._page.route(
                "**/*",
                lambda route: route.abort()
                if route.request.resource_type in ("image", "media", "font")
                else route.continue_(),
            )
        except Exception:
            self._pw.stop()
            raise
        return self

    def __exit__(self, *exc) -> None:
        try:
            self._browser.close()
        finally:
            self._pw.stop()

    def fetch(self, url: str) -> Dict[str, Any]:
        wait = self.delay_sec - (time.monotonic() - self._last_fetch)
        if self._last_fetch and wait > 0:
            time.sleep(wait)
        self._last_fetch = time.monotonic()
        try:
            response = self._page.goto(url, wait_until="domcontentloaded", timeout=30000)
            try:
                self._page.get_by_text("Intro", exact=True).first.wait_for(timeout=7000)
                self._page.wait_for_timeout(1000)
            except Exception:
                pass  # No Intro block: classified below
            body = self._page.locator("body").inner_text()
            title = self._page.title()
            final_url = self._page.url
            status = classify_page(response.status if response else 0, final_url, title, body)
            if status != "ok":
                return {"status": status, "final_url": final_url}
            links = self._page.eval_on_selector_all(
                "a[href*='l.facebook.com/l.php']", "els => els.map(e => e.href)"
            )
            return {**parse_page(title, body, links), "final_url": final_url}
        except Exception as exc:
            return {"status": "error", "error": f"{type(exc).__name__}: {exc}"[:300]}
