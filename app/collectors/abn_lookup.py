import os
import re
import json
import logging
from typing import Dict, Any, Optional, List
import httpx
from bs4 import BeautifulSoup
from rapidfuzz import fuzz

logger = logging.getLogger(__name__)

DEFAULT_API_URL = "https://abr.business.gov.au/json/MatchingNames.aspx"
DEFAULT_PUBLIC_URL = "https://abr.business.gov.au/Search/ResultsActive"


class ABNLookupService:
    def __init__(
        self,
        guid: Optional[str] = None,
        api_url: str = DEFAULT_API_URL,
        min_similarity: float = 0.85,
        timeout_sec: int = 8,
    ):
        self.guid = guid or os.getenv("ABN_GUID", "").strip()
        self.api_url = api_url
        self.min_similarity = min_similarity
        self.timeout_sec = timeout_sec
        self.headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessLeadBot/1.0 (contact@leadgen-au.org)"}
        self.warned_no_guid = False

    def is_configured(self) -> bool:
        return bool(self.guid)

    def search_by_name(
        self,
        business_name: str,
        postcode: Optional[str] = None,
        state: Optional[str] = "NSW",
    ) -> Optional[Dict[str, Any]]:
        """
        Search ABN Lookup by business name and optional postcode.
        Uses ABR JSON Web Service if GUID is configured; otherwise falls back
        directly to the official public ABN Lookup search without requiring an API key.
        Accepts match only if:
        1. Fuzzy name similarity >= self.min_similarity (0.85)
        2. State matches or postcode matches
        3. ABN status is Active
        """
        if not self.is_configured():
            # Fallback to direct public search on abr.business.gov.au
            return self.search_public_web(business_name, postcode, state)

        # Clean business name for query
        clean_query = re.sub(r"\b(pty|ltd|proprietary|limited)\b", "", business_name, flags=re.I).strip()
        params = {
            "name": clean_query,
            "postcode": postcode or "",
            "legalName": "Y",
            "businessName": "Y",
            "tradingName": "Y",
            "activeABNsOnly": "Y",
            "guid": self.guid,
        }

        try:
            with httpx.Client(timeout=self.timeout_sec, headers=self.headers) as client:
                r = client.get(self.api_url, params=params)
                if r.status_code != 200:
                    logger.warning(f"ABN Lookup API returned HTTP {r.status_code}")
                    return None

                # Clean callback wrapper: callback(...) -> JSON
                raw_text = r.text.strip()
                match = re.search(r"^[^(]*\((.*)\)[^)]*$", raw_text, re.DOTALL)
                if match:
                    json_text = match.group(1)
                else:
                    json_text = raw_text

                data = json.loads(json_text)
                message = data.get("Message", "")
                if "not recognised as a Registered Party" in message:
                    if not self.warned_no_guid:
                        logger.warning(f"[ABN Lookup] {message}. Skipping ABN lookups.")
                        self.warned_no_guid = True
                    return None

                names_list = data.get("Names", [])
                if not names_list:
                    return None

                best_match = None
                highest_sim = 0.0

                for item in names_list:
                    candidate_name = item.get("Name", "")
                    abn_status = item.get("AbnStatus", "")
                    cand_state = item.get("State", "")
                    cand_postcode = str(item.get("Postcode", ""))

                    # Calculate fuzzy similarity
                    sim = fuzz.token_sort_ratio(business_name.lower(), candidate_name.lower()) / 100.0

                    # Check state / postcode match
                    state_match = (state and cand_state and state.upper() == cand_state.upper())
                    postcode_match = (postcode and cand_postcode and postcode.strip() == cand_postcode.strip())

                    # Require Active ABN, similarity >= min_similarity, and geographic match
                    if (
                        sim >= self.min_similarity
                        and (state_match or postcode_match or not state)
                        and abn_status.lower() == "active"
                    ):
                        if sim > highest_sim:
                            highest_sim = sim
                            best_match = {
                                "abn": item.get("Abn"),
                                "abn_status": "Active",
                                "matched_name": candidate_name,
                                "name_type": item.get("NameType", "Business Name"),
                                "entity_type": item.get("NameType", "Australian Entity"),
                                "state": cand_state,
                                "postcode": cand_postcode,
                                "similarity": sim,
                                "source_url": f"https://abr.business.gov.au/ABN/View?id={item.get('Abn')}",
                            }

                return best_match
        except Exception as e:
            logger.warning(f"Error querying ABN Lookup for '{business_name}': {e}")
            return None

    def search_public_web(
        self,
        business_name: str,
        postcode: Optional[str] = None,
        state: Optional[str] = "NSW",
    ) -> Optional[Dict[str, Any]]:
        """
        Direct public search on abr.business.gov.au without requiring a GUID key.
        Extracts active ABN, legal entity name, entity type, and location.
        """
        clean_query = re.sub(r"\b(pty|ltd|proprietary|limited)\b", "", business_name, flags=re.I).strip()
        url = f"{DEFAULT_PUBLIC_URL}?SearchText={clean_query}"

        try:
            with httpx.Client(timeout=self.timeout_sec, headers=self.headers) as client:
                r = client.get(url)
                if r.status_code != 200:
                    return None

                soup = BeautifulSoup(r.text, "html.parser")
                table = soup.find("table")
                if not table:
                    return None

                best_match = None
                highest_sim = 0.0

                for tr in table.find_all("tr")[1:]:
                    tds = tr.find_all("td")
                    if len(tds) < 4:
                        continue

                    raw_abn_td = tds[0].get_text(strip=True)
                    m_abn = re.search(r"(\d[\d\s]{9,13}\d)", raw_abn_td)
                    if not m_abn:
                        continue

                    abn = re.sub(r"\s+", "", m_abn.group(1))
                    status = "Active" if "active" in raw_abn_td.lower() else "Cancelled"
                    entity_name = tds[1].get_text(strip=True)
                    name_type = tds[2].get_text(strip=True)
                    loc = tds[3].get_text(strip=True)

                    # Clean business words for robust matching
                    clean_b = re.sub(r"\b(pty|ltd|proprietary|limited|co|the|services)\b", "", business_name, flags=re.I).strip()
                    clean_e = re.sub(r"\b(pty|ltd|proprietary|limited|co|the|services)\b", "", entity_name, flags=re.I).strip()
                    sim_sort = fuzz.token_sort_ratio(clean_b.lower(), clean_e.lower()) / 100.0
                    sim_set = fuzz.token_set_ratio(clean_b.lower(), clean_e.lower()) / 100.0
                    sim = max(sim_sort, sim_set)
                    state_match = (state and loc and state.upper() in loc.upper()) or not state
                    postcode_match = (postcode and loc and postcode.strip() in loc) or not postcode

                    if (
                        sim >= self.min_similarity
                        and (state_match or postcode_match)
                        and status == "Active"
                    ):
                        if sim > highest_sim:
                            highest_sim = sim
                            view_url = f"https://abr.business.gov.au/ABN/View?id={abn}"
                            best_match = {
                                "abn": abn,
                                "abn_status": "Active",
                                "matched_name": entity_name,
                                "name_type": name_type,
                                "entity_type": name_type,
                                "similarity": sim,
                                "source_url": view_url,
                                "evidence": {
                                    "field": "abn",
                                    "value": abn,
                                    "source_name": "abn_lookup_public",
                                    "source_url": view_url,
                                    "confidence": round(sim, 2),
                                },
                            }

                if best_match:
                    try:
                        # Enrich with exact entity type and legal owner details from ABN View
                        vr = client.get(best_match["source_url"], timeout=self.timeout_sec)
                        if vr.status_code == 200:
                            vsoup = BeautifulSoup(vr.text, "html.parser")
                            for vtr in vsoup.find_all("tr"):
                                vtext = vtr.get_text(" | ", strip=True)
                                if "Entity type:" in vtext:
                                    etype = vtext.split(":")[-1].replace("|", "").strip()
                                    best_match["entity_type"] = etype
                                if "Entity name:" in vtext:
                                    ename = vtext.split(":")[-1].replace("|", "").strip()
                                    best_match["legal_entity_name"] = ename

                            # If entity is an Individual/Sole Trader, extract owner name!
                            # Strict honesty rule: Companies (Pty Ltd) must NEVER be labeled Sole Proprietor
                            etype_str = (best_match.get("entity_type") or "").lower()
                            is_company = any(k in etype_str for k in ["company", "pty", "ltd", "corporate", "trust", "partnership"])
                            if ("individual" in etype_str or "sole trader" in etype_str) and not is_company:
                                from app.enrich.founder_extract import validate_person_name
                                raw_owner = best_match.get("legal_entity_name", "")
                                if "," in raw_owner:
                                    parts = [p.strip() for p in raw_owner.split(",", 1)]
                                    owner_formatted = f"{parts[1]} {parts[0]}".title()
                                else:
                                    owner_formatted = raw_owner.title()
                                
                                # Format into 2-3 tokens if 4 tokens (e.g. "First M1 M2 Last" -> "First Last")
                                tokens = owner_formatted.strip().split()
                                if len(tokens) == 4:
                                    owner_formatted = f"{tokens[0]} {tokens[-1]}"

                                if validate_person_name(owner_formatted):
                                    best_match["founder_name"] = owner_formatted
                                    best_match["founder_role"] = "ABN holder (sole trader)"
                                    best_match["founder_source_url"] = best_match["source_url"]
                    except Exception as ve:
                        logger.debug(f"Could not fetch ABN View details: {ve}")

                return best_match
        except Exception as e:
            logger.debug(f"Public ABN search error for '{business_name}': {e}")
            return None


def verify_business_abn(business: Dict[str, Any], service: ABNLookupService) -> Optional[Dict[str, Any]]:
    """Helper to verify a single business dictionary and return ABN details with evidence."""
    name = business.get("business_name")
    postcode = business.get("postcode")
    state = business.get("state", "NSW")

    match = service.search_by_name(name, postcode=postcode, state=state)
    if match:
        evidence = {
            "field": "abn",
            "value": match["abn"],
            "source_name": "abn_lookup",
            "source_url": match["source_url"],
            "confidence": round(match["similarity"], 2),
        }
        res = {
            "abn": match["abn"],
            "abn_status": match["abn_status"],
            "entity_type": match.get("entity_type", "Australian Entity"),
            "evidence": evidence,
        }
        if match.get("founder_name"):
            res["founder_name"] = match["founder_name"]
            res["founder_role"] = match.get("founder_role", "Sole Proprietor / Legal Owner")
            res["founder_source_url"] = match.get("founder_source_url")
        return res
    return None
