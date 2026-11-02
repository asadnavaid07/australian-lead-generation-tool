import time
import logging
from typing import Dict, Any, Optional, List, Set
from urllib.parse import urljoin, urlparse
import httpx
from bs4 import BeautifulSoup
from app.enrich.contact_extract import (
    extract_emails_from_html,
    extract_phones_from_html,
    extract_social_links,
)

logger = logging.getLogger(__name__)

DEFAULT_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessLeadBot/1.0 (LeadGenResearch; contact@leadgen-au.org)"

# Keywords indicating relevant pages for enrichment
PAGE_KEYWORDS = ["about", "contact", "team", "who-we-are", "our-story", "meet-the-team", "profile"]


class WebsiteCrawler:
    def __init__(
        self,
        max_pages_per_site: int = 3,
        timeout_sec: int = 6,
        rate_limit_per_domain_sec: float = 0.5,
        user_agent: str = DEFAULT_UA,
    ):
        self.max_pages_per_site = max_pages_per_site
        self.timeout_sec = timeout_sec
        self.rate_limit_sec = rate_limit_per_domain_sec
        self.headers = {
            "User-Agent": user_agent,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        }
        self.last_request_time: Dict[str, float] = {}

    def _throttle(self, domain: str):
        now = time.time()
        last = self.last_request_time.get(domain, 0.0)
        elapsed = now - last
        if elapsed < self.rate_limit_sec:
            time.sleep(self.rate_limit_sec - elapsed)
        self.last_request_time[domain] = time.time()

    def clean_text(self, soup: BeautifulSoup) -> str:
        for element in soup(["script", "style", "nav", "footer", "header", "noscript", "svg"]):
            element.decompose()
        text = soup.get_text(separator=" ", strip=True)
        # Collapse multiple spaces
        import re
        return re.sub(r"\s+", " ", text).strip()

    def crawl_site(self, base_url: str) -> Dict[str, Any]:
        """
        Crawls a business website:
        1. Visits homepage
        2. Discovers links to About, Contact, Team pages
        3. Crawls up to max_pages_per_site
        4. Extracts published emails, phones, social links, and about/contact text.
        """
        if not base_url:
            return {
                "website_live": False,
                "emails": [],
                "phones": [],
                "social_links": {},
                "about_text": "",
                "all_text": "",
                "evidence": [],
            }

        parsed_url = urlparse(base_url)
        if not parsed_url.scheme:
            base_url = f"https://{base_url}"
            parsed_url = urlparse(base_url)

        domain = parsed_url.netloc.lower()
        pages_to_visit = [base_url]
        visited_urls: Set[str] = set()

        all_emails: Set[str] = set()
        all_phones: Set[str] = set()
        all_social: Dict[str, str] = {}
        about_snippets: List[str] = []
        full_text_corpus: List[str] = []
        is_live = False
        evidence_list = []

        timeout_cfg = httpx.Timeout(float(self.timeout_sec), connect=2.5, read=3.5, write=2.5, pool=2.5)
        with httpx.Client(
            timeout=timeout_cfg,
            headers=self.headers,
            follow_redirects=True,
            verify=False,
        ) as client:
            while pages_to_visit and len(visited_urls) < self.max_pages_per_site:
                current_url = pages_to_visit.pop(0)
                if current_url in visited_urls:
                    continue

                visited_urls.add(current_url)
                self._throttle(domain)

                try:
                    resp = client.get(current_url)
                    if resp.status_code == 200:
                        is_live = True
                        content_type = resp.headers.get("content-type", "")
                        if "text/html" not in content_type and "text/plain" not in content_type:
                            continue

                        html = resp.text
                        soup = BeautifulSoup(html, "html.parser")
                        page_text = self.clean_text(soup)
                        full_text_corpus.append(page_text)

                        # Check if this page is About or Contact
                        url_lower = current_url.lower()
                        is_about_or_contact = any(k in url_lower for k in PAGE_KEYWORDS)
                        if is_about_or_contact:
                            about_snippets.append(page_text[:3000])

                        # Extract emails
                        found_emails = extract_emails_from_html(html, source_domain=domain)
                        for em in found_emails:
                            if em not in all_emails:
                                all_emails.add(em)
                                evidence_list.append({
                                    "field": "email_published",
                                    "value": em,
                                    "source_name": "website_crawler",
                                    "source_url": current_url,
                                    "confidence": 0.95,
                                })

                        # Extract phones
                        found_phones = extract_phones_from_html(html)
                        for ph in found_phones:
                            if ph not in all_phones:
                                all_phones.add(ph)
                                evidence_list.append({
                                    "field": "phone",
                                    "value": ph,
                                    "source_name": "website_crawler",
                                    "source_url": current_url,
                                    "confidence": 0.90,
                                })

                        # Extract social links
                        social = extract_social_links(html)
                        all_social.update(social)

                        # Find internal links to about/contact
                        for a in soup.find_all("a", href=True):
                            href = a["href"].strip()
                            abs_link = urljoin(current_url, href)
                            parsed_link = urlparse(abs_link)

                            if parsed_link.netloc.lower() == domain:
                                path_lower = parsed_link.path.lower()
                                if any(kw in path_lower for kw in PAGE_KEYWORDS):
                                    if abs_link not in visited_urls and abs_link not in pages_to_visit:
                                        pages_to_visit.append(abs_link)

                except Exception as e:
                    logger.debug(f"Failed to crawl {current_url}: {e}")

        # If no specific about page found, use the first 3000 chars of homepage text
        combined_about = "\n\n".join(about_snippets)
        if not combined_about and full_text_corpus:
            combined_about = full_text_corpus[0][:3000]

        if is_live:
            evidence_list.append({
                "field": "website_live",
                "value": "true",
                "source_name": "website_crawler",
                "source_url": base_url,
                "confidence": 1.0,
            })

        return {
            "website_live": is_live,
            "emails": list(all_emails),
            "phones": list(all_phones),
            "social_links": all_social,
            "about_text": combined_about,
            "all_text": " ".join(full_text_corpus),
            "evidence": evidence_list,
        }
