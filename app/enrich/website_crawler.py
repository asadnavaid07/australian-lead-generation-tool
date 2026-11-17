import re
import time
import json
import logging
import threading
from typing import Dict, Any, Optional, List, Set, Union, Tuple
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser
import httpx
from bs4 import BeautifulSoup
from app.enrich.contact_extract import (
    extract_emails_from_html,
    extract_phones_from_html,
    extract_social_links,
)

logger = logging.getLogger(__name__)

DEFAULT_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessLeadBot/1.0 (LeadGenResearch; contact@leadgen-au.org)"

_GLOBAL_DOMAIN_TIMESTAMPS: Dict[str, float] = {}
_GLOBAL_LOCK = threading.Lock()

PAGE_KEYWORDS = ["about", "contact", "team", "who-we-are", "our-story", "meet-the-team", "profile", "privacy", "terms"]
CHALLENGE_PATTERNS = ["cf-challenge", "cloudflare", "captcha", "attention required", "robot check", "distil_identification"]

def is_challenge_page(html: str) -> bool:
    if not html:
        return False
    lower = html[:2000].lower()
    return any(p in lower for p in CHALLENGE_PATTERNS)

class WebsiteCrawler:
    def __init__(
        self,
        max_pages_per_site: int = 4,
        timeout_sec: int = 6,
        rate_limit_per_domain_sec: float = 1.0,
        user_agent: str = DEFAULT_UA,
    ):
        self.max_pages_per_site = max_pages_per_site
        self.timeout_sec = timeout_sec
        self.rate_limit_sec = max(1.0, rate_limit_per_domain_sec)
        self.user_agent = user_agent
        self.headers = {
            "User-Agent": user_agent,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        }
        self.robots_cache: Dict[str, Optional[Union[RobotFileParser, str]]] = {}

    def _throttle(self, domain: str):
        with _GLOBAL_LOCK:
            now = time.time()
            last = _GLOBAL_DOMAIN_TIMESTAMPS.get(domain, 0.0)
            elapsed = now - last
            if elapsed < self.rate_limit_sec:
                time.sleep(self.rate_limit_sec - elapsed)
            _GLOBAL_DOMAIN_TIMESTAMPS[domain] = time.time()

    def can_fetch(self, url: str, client: Optional[httpx.Client] = None) -> bool:
        try:
            parsed = urlparse(url)
            scheme = parsed.scheme or "https"
            netloc = parsed.netloc.lower()
            if not netloc:
                return True

            if netloc not in self.robots_cache:
                robots_url = f"{scheme}://{netloc}/robots.txt"
                self._throttle(netloc)
                try:
                    if client:
                        resp = client.get(robots_url, timeout=3.0)
                    else:
                        with httpx.Client(timeout=3.0, headers=self.headers) as c:
                            resp = c.get(robots_url)

                    if resp.status_code == 200:
                        rfp = RobotFileParser()
                        rfp.parse(resp.text.splitlines())
                        self.robots_cache[netloc] = rfp
                    elif resp.status_code in (401, 403):
                        self.robots_cache[netloc] = "disallowed"
                    else:
                        self.robots_cache[netloc] = None
                except Exception as ex:
                    logger.debug(f"Could not fetch robots.txt for {netloc}: {ex}")
                    self.robots_cache[netloc] = None

            cached = self.robots_cache.get(netloc)
            if cached == "disallowed":
                logger.info(f"Skipping {url}: domain {netloc} robots.txt returned 401/403.")
                return False
            if isinstance(cached, RobotFileParser):
                if not cached.can_fetch(self.user_agent, url):
                    logger.info(f"Skipping {url}: forbidden by robots.txt for {self.user_agent}.")
                    return False

            return True
        except Exception as e:
            logger.debug(f"Error checking robots.txt for {url}: {e}")
            return True

    def clean_text(self, soup: BeautifulSoup) -> str:
        for element in soup(["script", "style", "nav", "noscript", "svg"]):
            element.decompose()
        text = soup.get_text(separator=" ", strip=True)
        return re.sub(r"\s+", " ", text).strip()

    def crawl_site(self, base_url: str) -> Dict[str, Any]:
        """
        Crawls a business website:
        1. Visits homepage
        2. Discovers links to About, Contact, Team, Privacy, Terms
        3. Crawls up to max_pages_per_site (4 pages max)
        4. Extracts published emails, phones, social links, footer text, json-ld, meta authors, and text corpus.
        """
        if not base_url:
            return {
                "website_live": False,
                "emails": [],
                "phones": [],
                "social_links": {},
                "about_text": "",
                "all_text": "",
                "pages_crawled": 0,
                "footer_texts": [],
                "meta_authors": [],
                "json_ld_persons": [],
                "found_abns": [],
                "evidence": [],
            }

        parsed_url = urlparse(base_url)
        if not parsed_url.scheme:
            base_url = f"https://{base_url}"
            parsed_url = urlparse(base_url)

        domain = parsed_url.netloc.lower()
        clean_dom = re.sub(r"^www\.", "", domain)
        from app.resolve.entity_match import PLATFORM_DOMAIN_BLOCKLIST
        if any(clean_dom == b or clean_dom.endswith("." + b) for b in PLATFORM_DOMAIN_BLOCKLIST):
            logger.info(f"Skipping {base_url}: platform/directory domain blocked.")
            return {
                "base_url": base_url,
                "website_live": False,
                "emails": [],
                "phones": [],
                "social_links": {},
                "about_text": "",
                "all_text": "",
                "pages_crawled": 0,
                "footer_texts": [],
                "meta_authors": [],
                "json_ld_persons": [],
                "found_abns": [],
                "evidence": [],
            }

        pages_to_visit = [base_url]
        visited_urls: Set[str] = set()

        all_emails: Set[str] = set()
        all_phones: Set[str] = set()
        all_social: Dict[str, str] = {}
        about_snippets: List[str] = []
        full_text_corpus: List[str] = []
        footer_texts: List[str] = []
        meta_authors: List[str] = []
        json_ld_persons: List[Dict[str, Any]] = []
        found_abns: Set[str] = set()
        is_live = False
        evidence_list = []

        timeout_cfg = httpx.Timeout(float(self.timeout_sec), connect=2.5, read=3.5, write=2.5, pool=2.5)
        with httpx.Client(
            timeout=timeout_cfg,
            headers=self.headers,
            follow_redirects=True,
        ) as client:
            while pages_to_visit and len(visited_urls) < self.max_pages_per_site:
                current_url = pages_to_visit.pop(0)
                if current_url in visited_urls:
                    continue

                visited_urls.add(current_url)

                if not self.can_fetch(current_url, client):
                    continue

                self._throttle(domain)

                try:
                    resp = client.get(current_url)
                    if resp.status_code == 200:
                        is_live = True
                        content_type = resp.headers.get("content-type", "")
                        if "text/html" not in content_type and "text/plain" not in content_type:
                            continue

                        html = resp.text
                        if is_challenge_page(html):
                            logger.warning(f"Anti-bot/CAPTCHA challenge detected on {current_url}. Stopping crawl for {domain}.")
                            break

                        soup = BeautifulSoup(html, "html.parser")

                        # 1. Extract JSON-LD Person / founder data
                        for s_tag in soup.find_all("script", type="application/ld+json"):
                            try:
                                if s_tag.string:
                                    ld_data = json.loads(s_tag.string)
                                    if isinstance(ld_data, dict):
                                        items = [ld_data]
                                    elif isinstance(ld_data, list):
                                        items = ld_data
                                    else:
                                        items = []
                                    for item in items:
                                        t = item.get("@type", "")
                                        if t in ("Person", "founder", "author"):
                                            p_name = item.get("name")
                                            if p_name and isinstance(p_name, str):
                                                json_ld_persons.append({
                                                    "name": p_name.strip(),
                                                    "role": item.get("jobTitle") or t,
                                                    "source_url": current_url,
                                                })
                                        # Also check founder attribute on Organization/LocalBusiness
                                        founder_attr = item.get("founder")
                                        if isinstance(founder_attr, dict) and founder_attr.get("name"):
                                            json_ld_persons.append({
                                                "name": founder_attr["name"].strip(),
                                                "role": "Founder",
                                                "source_url": current_url,
                                            })
                            except Exception:
                                pass

                        # 2. Extract Meta Author
                        meta_auth = soup.find("meta", attrs={"name": re.compile(r"^author$", re.I)})
                        if meta_auth and meta_auth.get("content"):
                            auth_val = meta_auth["content"].strip()
                            if auth_val and len(auth_val) < 60:
                                meta_authors.append(auth_val)

                        # 3. Extract Footer text for copyright & ABN
                        footers = soup.find_all("footer")
                        for f in footers:
                            f_text = f.get_text(separator=" ", strip=True)
                            if f_text:
                                footer_texts.append(f_text)

                        # 4. Search for ABNs in HTML / text
                        raw_abn_matches = re.findall(r"\bABN\s*:?\s*(\d{2}\s*\d{3}\s*\d{3}\s*\d{3}|\d{11})\b", html, re.I)
                        for abn_match in raw_abn_matches:
                            digits = re.sub(r"\s+", "", abn_match)
                            if len(digits) == 11:
                                found_abns.add(digits)

                        # 5. Extract emails
                        found_emails = extract_emails_from_html(html, source_domain=domain)
                        for em in found_emails:
                            if em not in all_emails:
                                all_emails.add(em)
                                evidence_list.append({
                                    "field": "email_published",
                                    "value": em,
                                    "source_name": "website_crawl",
                                    "source_url": current_url,
                                    "confidence": 0.95,
                                })

                        # 6. Extract phones
                        found_phones = extract_phones_from_html(html)
                        for ph in found_phones:
                            if ph not in all_phones:
                                all_phones.add(ph)
                                evidence_list.append({
                                    "field": "phone",
                                    "value": ph,
                                    "source_name": "website_crawl",
                                    "source_url": current_url,
                                    "confidence": 0.90,
                                })

                        # 7. Extract social links
                        social = extract_social_links(html)
                        all_social.update(social)

                        # 8. Clean text
                        page_text = self.clean_text(soup)
                        full_text_corpus.append(page_text)

                        url_lower = current_url.lower()
                        if any(kw in url_lower for kw in PAGE_KEYWORDS):
                            about_snippets.append(page_text[:3000])

                        # Discover internal links to About, Contact, Team, Privacy, Terms
                        for a in soup.find_all("a", href=True):
                            href = a["href"].strip()
                            abs_link = urljoin(current_url, href)
                            parsed_link = urlparse(abs_link)

                            if parsed_link.netloc.lower() == domain:
                                path_lower = parsed_link.path.lower()
                                if any(path_lower.endswith(ext) for ext in ('.pdf', '.jpg', '.jpeg', '.png', '.gif', '.zip', '.exe', '.docx', '.svg', '.mp4', '.mp3')):
                                    continue
                                if any(kw in path_lower for kw in PAGE_KEYWORDS):
                                    if abs_link not in visited_urls and abs_link not in pages_to_visit:
                                        pages_to_visit.append(abs_link)

                except Exception as e:
                    logger.debug(f"Failed to crawl {current_url}: {e}")

        combined_about = "\n\n".join(about_snippets)
        if not combined_about and full_text_corpus:
            combined_about = full_text_corpus[0][:3000]

        if is_live:
            evidence_list.append({
                "field": "website_live",
                "value": "true",
                "source_name": "website_crawl",
                "source_url": base_url,
                "confidence": 1.0,
            })

        return {
            "website_live": is_live,
            "pages_crawled": len(visited_urls),
            "emails": list(all_emails),
            "phones": list(all_phones),
            "social_links": all_social,
            "about_text": combined_about,
            "all_text": " ".join(full_text_corpus),
            "footer_texts": footer_texts,
            "meta_authors": meta_authors,
            "json_ld_persons": json_ld_persons,
            "found_abns": list(found_abns),
            "evidence": evidence_list,
        }
