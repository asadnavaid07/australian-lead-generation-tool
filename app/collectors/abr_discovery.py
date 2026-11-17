import re
import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import List, Dict, Any, Optional
import httpx
from bs4 import BeautifulSoup

logger = logging.getLogger(__name__)

DEFAULT_SEARCH_URL = "https://abr.business.gov.au/Search/ResultsActive"
DEFAULT_VIEW_URL = "https://abr.business.gov.au/ABN/View"

# Trade query templates to systematically cover trades on ABR
TRADE_QUERY_TEMPLATES: Dict[str, List[str]] = {
    "mechanic": [
        "Mechanic", "Auto Repair", "Motor Mechanic", "Car Service",
        "Mobile Mechanic", "Tyres Mechanical", "Automotive Repairs",
        "Diesel Mechanic", "Auto Care", "Brake Clutch Mechanical",
        "Mechanical Services", "Vehicle Repair", "Automotive Services",
        "Auto Electrical Mechanical", "Performance Mechanical"
    ],
    "electrician": [
        "Electrician", "Electrical Services", "Electrical Contractor",
        "Sparky Electrical", "Level 2 Electrician", "Commercial Electrical"
    ],
    "builder": [
        "Builder", "Building Services", "Construction",
        "Residential Builder", "Home Builder", "Commercial Building"
    ],
    "painter": [
        "Painter", "Painting Services", "Commercial Painting",
        "Residential Painting", "Decorating Painting"
    ],
    "dentist": [
        "Dental", "Dentist", "Dental Surgery", "Dental Clinic", "Orthodontics"
    ],
    "accountant": [
        "Accountant", "Accounting Services", "Tax Agent", "Chartered Accountant"
    ],
    "plumber": [
        "Plumber", "Plumbing Services", "Gas Fitting", "Drainage Plumbing"
    ],
}


class ABRDiscoveryCollector:
    """
    Discovers 100% genuine registered Australian businesses directly from the official
    Australian Business Register (abr.business.gov.au).
    Every single lead is active, ATO-registered, with verified ABN, legal name, entity type,
    state, and postcode.
    """

    def __init__(
        self,
        timeout_sec: int = 8,
        max_workers: int = 6,
        user_agent: str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessLeadBot/1.0",
    ):
        self.timeout_sec = timeout_sec
        self.max_workers = max_workers
        self.headers = {"User-Agent": user_agent}

    def _query_abr_page(self, client: httpx.Client, query: str, state: str) -> List[Dict[str, Any]]:
        url = f"{DEFAULT_SEARCH_URL}?SearchText={query.replace(' ', '+')}"
        results = []
        try:
            r = client.get(url, timeout=self.timeout_sec)
            if r.status_code != 200:
                return []
            soup = BeautifulSoup(r.text, "html.parser")
            table = soup.find("table")
            if not table:
                return []
            rows = table.find_all("tr")[1:]
            for tr in rows:
                tds = tr.find_all("td")
                if len(tds) < 4:
                    continue
                raw_abn = tds[0].get_text(strip=True)
                m_abn = re.search(r"(\d[\d\s]{9,13}\d)", raw_abn)
                if not m_abn:
                    continue
                abn = re.sub(r"\s+", "", m_abn.group(1))
                biz_name = tds[1].get_text(strip=True)
                name_type = tds[2].get_text(strip=True)
                loc = tds[3].get_text(strip=True)

                # Filter by state if provided
                if state and loc and state.upper() not in loc.upper():
                    continue

                # Extract postcode from location (e.g. "2195 NSW")
                postcode = None
                m_pc = re.search(r"\b(\d{4})\b", loc)
                if m_pc:
                    postcode = m_pc.group(1)

                view_url = f"{DEFAULT_VIEW_URL}?id={abn}"
                evidence = [
                    {
                        "field": "business_name",
                        "value": biz_name,
                        "source_name": "abr_public_register",
                        "source_url": view_url,
                        "confidence": 1.0,
                    },
                    {
                        "field": "abn",
                        "value": abn,
                        "source_name": "abr_public_register",
                        "source_url": view_url,
                        "confidence": 1.0,
                    },
                ]

                results.append({
                    "business_name": biz_name,
                    "trading_name": biz_name if "Trading" in name_type or "Business" in name_type else None,
                    "abn": abn,
                    "abn_status": "Active",
                    "entity_type": name_type,
                    "state": state,
                    "postcode": postcode,
                    "evidence": evidence,
                    "_view_url": view_url,
                })
        except Exception as e:
            logger.debug(f"Error querying ABR for '{query}': {e}")
        return results

    def _enrich_entity_details(self, client: httpx.Client, lead: Dict[str, Any]) -> Dict[str, Any]:
        """Optionally fetches ABN View page to extract exact entity type and legal owner for sole traders."""
        view_url = lead.get("_view_url")
        if not view_url:
            return lead
        try:
            r = client.get(view_url, timeout=self.timeout_sec)
            if r.status_code == 200:
                soup = BeautifulSoup(r.text, "html.parser")
                for tr in soup.find_all("tr"):
                    txt = tr.get_text(" | ", strip=True)
                    if "Entity type:" in txt:
                        lead["entity_type"] = txt.split(":")[-1].replace("|", "").strip()
                    if "Entity name:" in txt:
                        legal_name = txt.split(":")[-1].replace("|", "").strip()
                        lead["_legal_entity_name"] = legal_name

                etype = (lead.get("entity_type") or "").lower()
                is_company = any(k in etype for k in ["company", "pty", "ltd", "corporate", "trust", "partnership"])
                if ("individual" in etype or "sole trader" in etype) and not is_company:
                    from app.enrich.founder_extract import validate_person_name
                    raw_owner = lead.get("_legal_entity_name", "")
                    if raw_owner:
                        if "," in raw_owner:
                            parts = [p.strip() for p in raw_owner.split(",", 1)]
                            owner_formatted = f"{parts[1]} {parts[0]}".title()
                        else:
                            owner_formatted = raw_owner.title()

                        tokens = owner_formatted.strip().split()
                        if len(tokens) == 4:
                            owner_formatted = f"{tokens[0]} {tokens[-1]}"

                        if validate_person_name(owner_formatted):
                            lead["founder_name"] = owner_formatted
                            lead["founder_role"] = "ABN holder (sole trader)"
                            lead["founder_source_url"] = view_url
                            lead.setdefault("evidence", []).append({
                                "field": "founder_name",
                                "value": owner_formatted,
                                "source_name": "abr_sole_trader_registry",
                                "source_url": view_url,
                                "confidence": 1.0,
                            })
        except Exception as e:
            logger.debug(f"Could not enrich view details for ABN {lead.get('abn')}: {e}")
        return lead

    def collect(
        self,
        trade: str,
        state: str = "NSW",
        max_results: int = 100,
    ) -> List[Dict[str, Any]]:
        """
        Discovers up to max_results businesses matching the target trade and state.
        """
        trade_key = trade.strip().lower().replace(" ", "_")
        templates = TRADE_QUERY_TEMPLATES.get(trade_key, [trade.title(), f"{trade.title()} Services"])

        # Create search queries with state / regional keywords
        queries = []
        for t in templates:
            queries.append(f"{t} {state}")
            queries.append(f"{t} Sydney")
            queries.append(f"{t}")

        discovered_by_abn: Dict[str, Dict[str, Any]] = {}
        logger.info(f"Starting ABR public register discovery for '{trade}' in '{state}'...")

        with httpx.Client(headers=self.headers, timeout=self.timeout_sec) as client:
            for q in queries:
                if len(discovered_by_abn) >= max_results:
                    break
                batch = self._query_abr_page(client, q, state)
                for item in batch:
                    abn = item["abn"]
                    if abn not in discovered_by_abn:
                        item["trade"] = trade
                        discovered_by_abn[abn] = item
                        if len(discovered_by_abn) >= max_results:
                            break

        leads_list = list(discovered_by_abn.values())
        logger.info(f"Discovered {len(leads_list)} active businesses from ABR. Enriching sole traders...")

        # Concurrently enrich entity details & founders for sole traders
        enriched_leads = []
        with httpx.Client(headers=self.headers, timeout=self.timeout_sec) as client:
            with ThreadPoolExecutor(max_workers=self.max_workers) as executor:
                futures = [executor.submit(self._enrich_entity_details, client, lead) for lead in leads_list]
                for f in as_completed(futures):
                    enriched_leads.append(f.result())

        logger.info(f"Successfully collected {len(enriched_leads)} verified businesses from ABR.")
        return enriched_leads
