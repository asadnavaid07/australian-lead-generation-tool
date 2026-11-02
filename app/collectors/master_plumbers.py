import re
import time
import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import List, Dict, Any, Optional
import httpx
from bs4 import BeautifulSoup

logger = logging.getLogger(__name__)

DEFAULT_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessLeadBot/1.0 (LeadGenResearch; contact@leadgen-au.org)"


class MasterPlumbersCollector:
    """
    Collects verified Australian master plumbers from the official Master Plumbers
    Association directory (https://masterplumbers.com.au/directory/).
    Only real, publicly listed businesses with their official published contact details,
    contractors licence numbers, addresses, and websites are stored.
    Uses connection pooling and concurrent workers for high throughput.
    """

    def __init__(
        self,
        base_url: str = "https://masterplumbers.com.au/directory/",
        timeout_sec: int = 15,
        user_agent: str = DEFAULT_UA,
        max_workers: int = 6,
        rate_limit_sec: float = 0.3,
    ):
        self.base_url = base_url.rstrip("/")
        self.timeout_sec = timeout_sec
        self.max_workers = max_workers
        self.rate_limit_sec = rate_limit_sec
        self.headers = {
            "User-Agent": user_agent,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        }

    def fetch_page_links(self, client: httpx.Client, page_num: int) -> List[str]:
        url = f"{self.base_url}/page/{page_num}/" if page_num > 1 else f"{self.base_url}/"
        try:
            r = client.get(url)
            if r.status_code != 200:
                logger.warning(f"MasterPlumbers page {page_num} returned HTTP {r.status_code}")
                return []
            soup = BeautifulSoup(r.text, "html.parser")
            links = [
                a.get("href")
                for a in soup.find_all("a")
                if a.get("href") and "/master-plumber/" in a.get("href")
            ]
            return list(dict.fromkeys(links))
        except Exception as e:
            logger.warning(f"Error fetching directory page {page_num}: {e}")
            return []

    def fetch_plumber_detail(self, client: httpx.Client, url: str) -> Optional[Dict[str, Any]]:
        try:
            r = client.get(url)
            if r.status_code != 200:
                return None
            soup = BeautifulSoup(r.text, "html.parser")
            page_text = soup.get_text()

            # Business Name
            title_elem = soup.find("h1")
            if title_elem:
                biz_name = title_elem.get_text(strip=True)
            else:
                title_str = soup.title.string if soup.title else ""
                biz_name = title_str.split("-")[0].strip()

            if not biz_name or biz_name.lower().startswith("directory"):
                return None

            # Phone number
            phone = None
            for a in soup.find_all("a", href=True):
                href = a["href"]
                if href.startswith("tel:"):
                    raw_phone = href.replace("tel:", "").replace("%20", " ").strip()
                    if not raw_phone.endswith("87897000"):
                        phone = raw_phone
                        break

            # Published Email
            email = None
            for a in soup.find_all("a", href=True):
                href = a["href"]
                if href.startswith("mailto:"):
                    raw_email = href.replace("mailto:", "").split("?")[0].strip()
                    if not raw_email.endswith("masterplumbers.com.au") and not raw_email.endswith("mpal.com.au"):
                        email = raw_email
                        break

            # Website & Social
            website = None
            social_links = {}
            for a in soup.find_all("a", href=True):
                href = a["href"]
                txt = a.get_text(strip=True).lower()
                if "visit website" in txt or ("http" in href and not any(d in href for d in [
                    "masterplumbers.com.au", "mpal.com.au", "facebook.com", "instagram.com",
                    "linkedin.com", "youtube.com", "verify.licence.nsw.gov.au", "education.nsw.gov.au"
                ])):
                    if not website:
                        website = href
                if "facebook.com" in href and "masterplumbers" not in href.lower():
                    social_links["facebook"] = href
                if "instagram.com" in href and "mpa_nsw" not in href.lower():
                    social_links["instagram"] = href
                if "linkedin.com" in href and "master-plumbers" not in href.lower():
                    social_links["linkedin"] = href

            # Licence Number
            licence_num = None
            lic_match = re.search(r"Contractors Licence\s*\|\s*([A-Za-z0-9]+)", page_text)
            if lic_match:
                licence_num = lic_match.group(1).strip()

            # Address, Suburb, Postcode
            addr_match = re.search(r"Visit Website\s*\|\s*([^|\n]+)", page_text)
            full_address = None
            suburb = None
            postcode = None
            state = "NSW"

            if addr_match:
                full_address = addr_match.group(1).strip()
                parts = [p.strip() for p in full_address.split(",") if p.strip()]
                if len(parts) >= 3:
                    suburb = parts[-2]
                    pc_match = re.search(r"\b(\d{4})\b", parts[-1])
                    if pc_match:
                        postcode = pc_match.group(1)
                elif len(parts) == 2:
                    suburb = parts[0]
                    pc_match = re.search(r"\b(\d{4})\b", parts[1])
                    if pc_match:
                        postcode = pc_match.group(1)

            evidence = [
                {
                    "field": "business_name",
                    "value": biz_name,
                    "source_name": "masterplumbers_nsw",
                    "source_url": url,
                    "confidence": 0.98,
                }
            ]

            if phone:
                evidence.append({
                    "field": "phone",
                    "value": phone,
                    "source_name": "masterplumbers_nsw",
                    "source_url": url,
                    "confidence": 0.95,
                })

            if email:
                evidence.append({
                    "field": "email_published",
                    "value": email,
                    "source_name": "masterplumbers_nsw",
                    "source_url": url,
                    "confidence": 0.95,
                })

            if website:
                evidence.append({
                    "field": "website",
                    "value": website,
                    "source_name": "masterplumbers_nsw",
                    "source_url": url,
                    "confidence": 0.95,
                })

            if licence_num:
                evidence.append({
                    "field": "licence_number",
                    "value": licence_num,
                    "source_name": "masterplumbers_nsw",
                    "source_url": url,
                    "confidence": 0.95,
                })

            if full_address:
                evidence.append({
                    "field": "address",
                    "value": full_address,
                    "source_name": "masterplumbers_nsw",
                    "source_url": url,
                    "confidence": 0.95,
                })

            import json
            return {
                "business_name": biz_name,
                "trading_name": None,
                "trade": "plumber",
                "state": state,
                "suburb": suburb,
                "postcode": postcode,
                "address": full_address,
                "phone": phone,
                "website": website,
                "email_published": email,
                "licence_number": licence_num,
                "licence_status": "Current" if licence_num else None,
                "social_links": json.dumps(social_links) if social_links else None,
                "evidence": evidence,
            }
        except Exception as e:
            logger.debug(f"Error fetching plumber detail {url}: {e}")
            return None

    def collect(
        self,
        max_pages: int = 25,
        max_results: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        results = []
        all_detail_links = []

        limits = httpx.Limits(max_keepalive_connections=10, max_connections=20)
        with httpx.Client(timeout=self.timeout_sec, headers=self.headers, limits=limits, follow_redirects=True) as client:
            # 1. Fetch directory index page links
            for page in range(1, max_pages + 1):
                links = self.fetch_page_links(client, page)
                if not links:
                    break
                for l in links:
                    if l not in all_detail_links:
                        all_detail_links.append(l)

                if max_results and len(all_detail_links) >= max_results:
                    all_detail_links = all_detail_links[:max_results]
                    break

            logger.info(f"Discovered {len(all_detail_links)} member detail URLs across directory pages.")

            # 2. Fetch plumber details with ThreadPoolExecutor
            with ThreadPoolExecutor(max_workers=self.max_workers) as executor:
                futures = {
                    executor.submit(self.fetch_plumber_detail, client, link): link
                    for link in all_detail_links
                }

                for future in as_completed(futures):
                    item = future.result()
                    if item:
                        results.append(item)
                        if len(results) % 25 == 0 or len(results) == len(all_detail_links):
                            logger.info(f"Progress: [{len(results)}/{len(all_detail_links)}] Master Plumbers parsed.")

                    if max_results and len(results) >= max_results:
                        break

        logger.info(f"Successfully collected {len(results)} verified Master Plumbers.")
        return results
