import os
import re
import time
import json
import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import List, Dict, Any, Optional, Set
from urllib.parse import urlparse
from dotenv import load_dotenv

load_dotenv()

HAS_CURL_CFFI = False

import httpx
from bs4 import BeautifulSoup
from app.enrich.contact_extract import AU_MOBILE_REGEX, AU_PHONE_REGEX, normalize_au_phone
from app.verify.phone_verify import is_au_mobile

logger = logging.getLogger(__name__)

STATE_CAPITALS = {
    "NSW": ["Sydney", "Parramatta", "Newcastle", "Wollongong", "Penrith"],
    "VIC": ["Melbourne", "Geelong", "Ballarat", "Bendigo"],
    "QLD": ["Brisbane", "Gold Coast", "Sunshine Coast", "Townsville"],
    "WA":  ["Perth", "Fremantle", "Mandurah"],
    "SA":  ["Adelaide", "Mount Gambier"],
    "TAS": ["Hobart", "Launceston"],
    "ACT": ["Canberra"],
    "NT":  ["Darwin", "Alice Springs"],
}

SERPER_API_URL = "https://google.serper.dev/search"
SERPER_MAPS_URL = "https://google.serper.dev/maps"
SERPER_PLACES_URL = SERPER_MAPS_URL

ARTICLE_FILTER_KEYWORDS = {
    "rotation right now", "opens new", "common mistakes", "top of our", "how to",
    "guide to", "best of", "top 10", "top 5", "review", "reviews of", "reddit",
    "trademark", "registering", "things to do", "places to eat", "weekend rotation"
}

NON_PAGE_URL_PATTERNS = [
    "/posts/", "/groups/", "/events/", "/media/", "/watch/", "/photos/",
    "/videos/", "/tags/", "/search/", "wordpress.com", "blogspot.com"
]


def parse_au_address(raw_address: str, default_state: str = "NSW", default_suburb: str = ""):
    if not raw_address:
        return default_suburb, default_state, None
    m_postcode = re.search(r'\b(0[89]\d{2}|[1-9]\d{3})\b', raw_address)
    postcode = m_postcode.group(1) if m_postcode else None

    m_state = re.search(r'\b(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\b', raw_address, re.I)
    state = m_state.group(1).upper() if m_state else default_state

    suburb = default_suburb
    if m_state:
        parts = raw_address[:m_state.start()].strip().rstrip(',').split(',')
        if parts:
            cand = parts[-1].strip()
            if cand and len(cand) < 30 and not cand.isdigit():
                suburb = cand
    return suburb, state, postcode


class FacebookLeadCollector:
    """
    High-fidelity lead discovery agent for Australian small businesses:
    1. Google Search via Serper: Finds Facebook business pages with real AU mobile numbers (+614...).
    2. Google Local Places via Serper: Finds local tradies with verified phone numbers, addresses, and ratings.
    3. Stealth Facebook Page Scraper: Inspects public Facebook pages for direct phone numbers and emails.
    """

    def __init__(
        self,
        api_key: Optional[str] = None,
        timeout_sec: int = 10,
        max_workers: int = 6,
    ):
        self.api_key = api_key or os.getenv("SERPER_API_KEY")
        self.timeout_sec = timeout_sec
        self.max_workers = max_workers

    def _extract_mobiles_from_text(self, text: str) -> List[str]:
        found = []
        for raw in AU_MOBILE_REGEX.findall(text):
            norm = normalize_au_phone(raw)
            if norm and is_au_mobile(norm) and norm not in found:
                if "404992750" not in norm and "99275067" not in norm:
                    found.append(norm)
        return found

    def _extract_all_phones_from_text(self, text: str) -> List[str]:
        found = []
        for raw in AU_PHONE_REGEX.findall(text):
            norm = normalize_au_phone(raw)
            if norm and norm not in found:
                found.append(norm)
        # Prioritize mobile numbers (+614...) at the front
        found.sort(key=lambda p: 0 if p.startswith("+614") else 1)
        return found

    def _clean_business_name(self, raw: str) -> str:
        name = raw
        for sep in [" | ", " - ", " – ", " — ", " : "]:
            if sep in name:
                cand = name.split(sep)[0].strip()
                if cand.lower() not in ["facebook", "log in", "sign up", "home", "posts", "about"]:
                    name = cand
                    break
        name = re.sub(r'^\(\d+\)\s*', '', name)
        name = re.sub(r'\s+on Facebook.*$', '', name, flags=re.I)
        name = re.sub(r'\s+Facebook$', '', name, flags=re.I)
        return name.strip()

    def _parse_fb_handle(self, url: str) -> Optional[str]:
        try:
            if "facebook.com" not in url:
                return None
            parsed = urlparse(url)
            path = parsed.path.strip("/")
            if not path or any(x in path.lower() for x in ["login", "help", "groups", "sharer", "photo", "watch", "events"]):
                return None
            parts = path.split("/")
            handle = parts[0].split("?")[0]
            if handle.lower() in ["pages", "p", "profile.php"]:
                handle = parts[1].split("?")[0] if len(parts) > 1 else ""
            if handle and len(handle) > 2 and not handle.isdigit():
                return handle
            return None
        except Exception:
            return None

    _extract_page_handle = _parse_fb_handle

    def search_serper_facebook(
        self,
        trade: str,
        location: str,
        state: str,
        num_results: int = 15
    ) -> List[Dict[str, Any]]:
        """Queries Google via Serper for Facebook business pages."""
        if not self.api_key:
            return []

        queries = [
            f'facebook "{trade}" "{location}" 04',
            f'facebook "{trade} services" "{location}" Australia',
        ]

        leads: List[Dict[str, Any]] = []
        seen_names: Set[str] = set()

        headers = {
            "X-API-KEY": self.api_key,
            "Content-Type": "application/json"
        }

        for q in queries:
            payload = json.dumps({
                "q": q,
                "gl": "au",
                "hl": "en",
                "num": min(num_results, 10)
            })

            try:
                r = httpx.post(SERPER_API_URL, headers=headers, content=payload, timeout=self.timeout_sec)
                if r.status_code != 200:
                    continue

                data = r.json()
                for item in data.get("organic", []):
                    title = item.get("title", "")
                    link = item.get("link", "")
                    snippet = item.get("snippet", "")

                    clean_name = self._clean_business_name(title)
                    if not clean_name or clean_name.lower() in seen_names or "facebook" in clean_name.lower():
                        continue

                    # Filter out blog post / news article titles
                    title_lower = title.lower()
                    if any(kw in title_lower for kw in ARTICLE_FILTER_KEYWORDS):
                        continue

                    # Filter out non-page URLs (posts, groups, events, photos)
                    link_lower = link.lower()
                    if any(pat in link_lower for pat in NON_PAGE_URL_PATTERNS):
                        continue

                    # Extract AU mobile number numbers from Google search snippet
                    combined_text = f"{title} {snippet}"
                    mobiles = self._extract_mobiles_from_text(combined_text)
                    all_phones = self._extract_all_phones_from_text(combined_text)

                    primary_phone = mobiles[0] if mobiles else (all_phones[0] if all_phones else None)
                    # ONLY keep search results that have an actual phone number
                    if not primary_phone:
                        continue

                    is_mobile = bool(primary_phone and primary_phone.startswith("+614"))

                    # Extract emails
                    emails = re.findall(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', combined_text)
                    clean_emails = [e.lower() for e in emails if not any(e.endswith(x) for x in ['.png', '.jpg', '.css'])]

                    from app.resolve.entity_match import extract_domain
                    clean_website = link if extract_domain(link) else None

                    seen_names.add(clean_name.lower())
                    leads.append({
                        "business_name": clean_name,
                        "trading_name": clean_name,
                        "phone": primary_phone,
                        "all_phones": all_phones,
                        "email": clean_emails[0] if clean_emails else None,
                        "website": clean_website,
                        "facebook": link if "facebook.com" in link else None,
                        "state": state.upper(),
                        "suburb": location,
                        "source": "facebook_google_search",
                        "trade": trade.lower(),
                        "has_mobile": is_mobile,
                        "is_personal_mobile": is_mobile,
                        "phone_type": "AU Mobile Number (+614)" if is_mobile else "Landline/Office",
                        "meta": {
                            "source": "serper_facebook",
                            "google_snippet": snippet,
                            "url": link,
                        }
                    })

            except Exception as e:
                logger.debug(f"Serper Facebook search error: {e}")

        return leads

    def search_serper_places(
        self,
        trade: str,
        location: str,
        state: str,
        num_results: int = 20
    ) -> List[Dict[str, Any]]:
        """Queries Google Maps via Serper for verified businesses with authentic phone numbers."""
        if not self.api_key:
            return []

        leads: List[Dict[str, Any]] = []
        headers = {
            "X-API-KEY": self.api_key,
            "Content-Type": "application/json"
        }

        query = f"{trade} in {location} {state}"
        payload = json.dumps({
            "q": query,
            "gl": "au",
            "hl": "en"
        })

        try:
            r = httpx.post(SERPER_MAPS_URL, headers=headers, content=payload, timeout=self.timeout_sec)
            if r.status_code == 200:
                data = r.json()
                for p in data.get("places", [])[:num_results]:
                    name = p.get("title", "").strip()
                    if not name:
                        continue

                    raw_phone = p.get("phoneNumber", "")
                    norm_phone = normalize_au_phone(raw_phone) if raw_phone else None
                    raw_website = p.get("website", "")
                    from app.resolve.entity_match import extract_domain
                    website = raw_website if extract_domain(raw_website) else None

                    # High quality threshold: Must have a phone number or a business website!
                    if not norm_phone and not website:
                        continue

                    address = p.get("address", "")
                    suburb, parsed_state, postcode = parse_au_address(address, default_state=state, default_suburb=location)

                    is_mobile = bool(norm_phone and norm_phone.startswith("+614"))
                    rating = p.get("rating")
                    review_count = p.get("ratingCount")

                    leads.append({
                        "business_name": name,
                        "trading_name": name,
                        "phone": norm_phone,
                        "all_phones": [norm_phone] if norm_phone else [],
                        "email": None,
                        "website": website or None,
                        "facebook": None,
                        "address": address,
                        "postcode": postcode,
                        "state": parsed_state,
                        "suburb": suburb,
                        "source": "google_maps",
                        "trade": trade.lower(),
                        "has_mobile": is_mobile,
                        "is_personal_mobile": is_mobile,
                        "phone_type": "AU Mobile Number (+614)" if is_mobile else ("Landline/Office" if norm_phone else "Web contact"),
                        "meta": {
                            "source": "google_maps",
                            "rating": rating,
                            "review_count": review_count,
                            "address": address,
                            "cid": p.get("cid"),
                        }
                    })
        except Exception as e:
            logger.debug(f"Serper Maps error: {e}")

        return leads

    def search_leads(
        self,
        trade: str,
        state: str = "NSW",
        max_results: int = 30
    ) -> List[Dict[str, Any]]:
        """
        Main entrypoint:
        Collects real leads using Serper Google Search + Google Local Places.
        Prioritizes authentic Australian AU mobile number numbers (+614...).
        """
        logger.info(f"[Lead Collector] Searching '{trade}' in '{state}' (Target: {max_results})...")
        locations = STATE_CAPITALS.get(state.upper(), [f"{state} Australia"])
        all_leads: List[Dict[str, Any]] = []
        seen_keys: Set[str] = set()

        # Step 1: Query Google Maps for verified local businesses & direct phones
        for loc in locations[:3]:
            if len(all_leads) >= max_results:
                break

            # 1. Google Maps / Local Businesses (Primary source of verified phones)
            maps_results = self.search_serper_places(trade=trade, location=loc, state=state, num_results=max_results)
            for lead in maps_results:
                key = (lead["business_name"].lower(), lead.get("phone") or lead.get("website"))
                if key not in seen_keys:
                    seen_keys.add(key)
                    all_leads.append(lead)

            # 2. Facebook pages with phone numbers
            fb_results = self.search_serper_facebook(trade=trade, location=loc, state=state, num_results=max_results)
            for lead in fb_results:
                key = (lead["business_name"].lower(), lead.get("phone") or lead.get("website"))
                if key not in seen_keys:
                    seen_keys.add(key)
                    all_leads.append(lead)

        # Sort so leads with AU mobile numbers appear first!
        all_leads.sort(key=lambda x: 0 if x.get("is_personal_mobile") else 1)

        logger.info(f"[Lead Collector] Successfully collected {len(all_leads)} leads for {trade} in {state}.")
        return all_leads[:max_results]
