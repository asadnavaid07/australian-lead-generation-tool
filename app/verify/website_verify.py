import re
import logging
from typing import Tuple, Optional

logger = logging.getLogger(__name__)

PARKED_DOMAIN_PATTERNS = [
    r"buy this domain",
    r"domain is parked",
    r"parked domain",
    r"domain has expired",
    r"renew your domain",
    r"this domain may be for sale",
    r"godaddy.*parked",
    r"hugedomains\.com",
    r"sedoparking",
    r"namecheap.*parked",
    r"default cpanel page",
]

TRADE_KEYWORDS = {
    "plumber": [
        "plumb", "drain", "gas", "hot water", "blocked", "pipe", "leak",
        "emergency plumber", "tap", "toilet", "roofing", "gutter", "backflow"
    ],
    "electrician": ["electric", "wiring", "switchboard", "lighting", "power"],
    "builder": ["builder", "construction", "renovation", "carpentry", "home build"],
}


def is_parked_domain(html_text: str) -> bool:
    """Detects if website HTML text is a parked domain or domain-for-sale placeholder."""
    if not html_text:
        return False
    lower_text = html_text.lower()
    for pattern in PARKED_DOMAIN_PATTERNS:
        if re.search(pattern, lower_text):
            return True
    return False


def verify_trade_keyword_present(page_text: str, trade: str = "plumber") -> bool:
    """Verifies that relevant trade keywords appear on the business website text."""
    if not page_text:
        return False
    lower_text = page_text.lower()
    keywords = TRADE_KEYWORDS.get(trade.lower(), TRADE_KEYWORDS["plumber"])
    return any(kw in lower_text for kw in keywords)
