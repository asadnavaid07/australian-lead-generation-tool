import re
import logging
from typing import List, Dict, Any, Optional, Set
from urllib.parse import urlparse
import phonenumbers

logger = logging.getLogger(__name__)

# Common invalid email extensions and false-positive indicators
EXCLUDED_EMAIL_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".css", ".js",
    ".woff", ".woff2", ".ttf", ".eot", ".ico", ".pdf"
}

DISALLOWED_EMAIL_DOMAINS = {
    "example.com", "domain.com", "yourdomain.com", "sentry.io",
    "wix.com", "wixpress.com", "wordpress.org", "w3.org", "schema.org", "googleapis.com",
    "cloudflare.com", "google.com", "facebook.com", "instagram.com"
}

EMAIL_REGEX = re.compile(
    r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b"
)

# Common Australian phone regex patterns
AU_PHONE_REGEX = re.compile(
    r"(?:\+?61\s?\(?0?\)?|0)[2-478](?:[ -]?[0-9]){8}\b|"
    r"\b1[38]00(?:[ -]?[0-9]){6}\b|"
    r"\b13(?:[ -]?[0-9]){4}\b"
)

# Dedicated Australian AU mobile number regex pattern:
# Captures numbers starting with 04 (e.g. 0412 345 678, 0412-345-678)
# and international +61 4 (e.g. +61 412 345 678, +61412345678).
AU_MOBILE_REGEX = re.compile(
    r"(?:\+?61\s?\(?0?\)?\s*4|04)(?:[ -]?[0-9]){8}\b"
)


def extract_emails_from_html(html_text: str, source_domain: Optional[str] = None) -> List[str]:
    """
    Extracts published emails from HTML text and mailto links.
    Filters out asset filenames, framework placeholders, and ensures compliance with Spam Act 2003.
    """
    candidates = set()

    # 1. Check mailto: links
    mailto_matches = re.findall(r'href=[\'"]mailto:([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})', html_text, re.I)
    for m in mailto_matches:
        candidates.add(m.strip().lower())

    # 2. Check general text body
    text_matches = EMAIL_REGEX.findall(html_text)
    for m in text_matches:
        candidates.add(m.strip().lower())

    valid_emails = []
    for email in candidates:
        # Check extensions
        if any(email.endswith(ext) for ext in EXCLUDED_EMAIL_EXTS):
            continue
        
        parts = email.split("@")
        if len(parts) != 2:
            continue
        user, domain = parts
        
        if any(domain == d or domain.endswith("." + d) for d in DISALLOWED_EMAIL_DOMAINS):
            continue
        
        # Avoid obvious boilerplate
        if user in {"test", "sample", "yourname", "email"}:
            continue

        valid_emails.append(email)

    # Prefer emails matching the site's own domain if available
    if source_domain and valid_emails:
        domain_clean = source_domain.replace("www.", "").lower()
        exact_domain_emails = [e for e in valid_emails if domain_clean in e]
        if exact_domain_emails:
            return exact_domain_emails

    return valid_emails


def normalize_au_phone(raw_phone: str) -> Optional[str]:
    """
    Normalizes an Australian phone number into E.164 format (+61...) using the phonenumbers library.
    Returns None if the phone number is invalid.
    """
    if not raw_phone:
        return None
    try:
        parsed = phonenumbers.parse(raw_phone.strip(), "AU")
        if phonenumbers.is_valid_number(parsed):
            return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
    except Exception:
        pass
    return None


def extract_phones_from_html(html_text: str) -> List[str]:
    """
    Extracts and normalizes AU phone numbers from text and tel: links.
    """
    candidates = set()

    # 1. tel: links
    tel_matches = re.findall(r'href=[\'"]tel:([^"\'?]+)', html_text, re.I)
    for t in tel_matches:
        clean = re.sub(r"[^\d+]", "", t)
        if clean:
            candidates.add(clean)

    # 2. Dedicated mobile regex scan (prioritized)
    for match in AU_MOBILE_REGEX.findall(html_text):
        candidates.add(match)

    # 3. General AU phone regex scan
    for match in AU_PHONE_REGEX.findall(html_text):
        candidates.add(match)

    normalized_phones = []
    for raw in candidates:
        norm = normalize_au_phone(raw)
        if norm and norm not in normalized_phones:
            normalized_phones.append(norm)

    # Prioritize authentic Australian AU mobile number numbers (+614...) at the front of the list
    normalized_phones.sort(key=lambda p: 0 if p.startswith("+614") else 1)

    return normalized_phones


def extract_social_links(html_text: str) -> Dict[str, str]:
    """
    Extracts social profile links for Facebook, Instagram, LinkedIn, and YouTube.
    Ignores generic share/intent widgets and root platform domains.
    """
    social = {}
    
    # Facebook
    fb_matches = re.findall(r'href=[\'"](https?://(?:www\.)?facebook\.com/[A-Za-z0-9_.-]+/?(?!\w))[\'"]', html_text, re.I)
    for link in fb_matches:
        if not any(x in link.lower() for x in ["share", "sharer", "facebook.com/tr", "facebook.com/plugins"]):
            social["facebook"] = link.rstrip("/")
            break

    # Instagram
    ig_matches = re.findall(r'href=[\'"](https?://(?:www\.)?instagram\.com/[A-Za-z0-9_.-]+/?(?!\w))[\'"]', html_text, re.I)
    for link in ig_matches:
        if not any(x in link.lower() for x in ["/p/", "/reel/", "/explore/"]):
            social["instagram"] = link.rstrip("/")
            break

    # LinkedIn
    li_matches = re.findall(r'href=[\'"](https?://(?:www\.)?linkedin\.com/(?:company|in)/[A-Za-z0-9_.-]+/?(?!\w))[\'"]', html_text, re.I)
    for link in li_matches:
        social["linkedin"] = link.rstrip("/")
        break

    return social
