import time
import logging
from typing import List, Dict, Any, Optional
import httpx

logger = logging.getLogger(__name__)

DEFAULT_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


class OSMOverpassCollector:
    def __init__(
        self,
        endpoints: Optional[List[str]] = None,
        timeout_sec: int = 40,
        user_agent: str = "AUBusinessLeadBot/1.0 (LeadGenResearch; contact@leadgen-au.org)",
    ):
        self.endpoints = endpoints or DEFAULT_ENDPOINTS
        self.timeout_sec = timeout_sec
        self.headers = {
            "User-Agent": user_agent,
            "Referer": "https://leadgen-au.org",
            "Accept": "application/json",
        }

    def build_query(self, bbox: List[float], tags: List[str]) -> str:
        """
        Build an Overpass QL query string for given bounding box and tag filters.
        bbox format: [min_lat, min_lon, max_lat, max_lon]
        """
        min_lat, min_lon, max_lat, max_lon = bbox
        bbox_str = f"{min_lat},{min_lon},{max_lat},{max_lon}"
        
        statements = []
        for tag in tags:
            if "=" in tag:
                k, v = tag.split("=", 1)
                statements.append(f'  node["{k}"="{v}"]({bbox_str});')
                statements.append(f'  way["{k}"="{v}"]({bbox_str});')
            else:
                statements.append(f'  node["{tag}"]({bbox_str});')
                statements.append(f'  way["{tag}"]({bbox_str});')
        
        query = (
            f"[out:json][timeout:{self.timeout_sec}];\n"
            "(\n"
            + "\n".join(statements)
            + "\n);\n"
            "out center tags;\n"
        )
        return query

    def fetch_tile(self, bbox: List[float], tags: List[str], retries: int = 2) -> List[Dict[str, Any]]:
        query = self.build_query(bbox, tags)
        timeout_cfg = httpx.Timeout(float(self.timeout_sec), connect=5.0, read=float(self.timeout_sec))

        for endpoint in self.endpoints:
            for attempt in range(1, retries + 1):
                try:
                    logger.debug(f"Querying {endpoint} for bbox {bbox} (attempt {attempt})...")
                    with httpx.Client(timeout=timeout_cfg, headers=self.headers) as client:
                        resp = client.post(endpoint, data={"data": query})
                        if resp.status_code == 200:
                            data = resp.json()
                            elements = data.get("elements", [])
                            logger.info(f"Retrieved {len(elements)} elements from {endpoint}")
                            return elements
                        elif resp.status_code == 429:
                            logger.warning(f"Overpass 429 rate limit on {endpoint}, skipping mirror...")
                            break
                        else:
                            logger.warning(f"Overpass returned HTTP {resp.status_code} from {endpoint}")
                            break
                except Exception as e:
                    logger.warning(f"Overpass query failed on {endpoint} (attempt {attempt}): {e}")
                    time.sleep(1.0)
        logger.error(f"Failed to query Overpass endpoints for bbox {bbox}")
        return []

    def parse_element(
        self, element: Dict[str, Any], default_state: str, default_trade: str
    ) -> Optional[Dict[str, Any]]:
        tags = element.get("tags", {})
        if not tags:
            return None

        # Name extraction: prefer explicit name, fallback to operator or brand
        name = tags.get("name") or tags.get("operator") or tags.get("brand")
        if not name:
            return None

        elem_id = element.get("id")
        elem_type = element.get("type", "node")
        source_url = f"https://www.openstreetmap.org/{elem_type}/{elem_id}"

        # Coordinates
        lat = element.get("lat")
        lon = element.get("lon")
        if lat is None and "center" in element:
            lat = element["center"].get("lat")
            lon = element["center"].get("lon")

        # Contact fields
        phone = (
            tags.get("phone")
            or tags.get("contact:phone")
            or tags.get("telephone")
            or tags.get("mobile")
            or tags.get("contact:mobile")
        )

        website = tags.get("website") or tags.get("contact:website") or tags.get("url")

        # Address resolution
        house_num = tags.get("addr:housenumber", "")
        street = tags.get("addr:street", "")
        suburb = (
            tags.get("addr:suburb")
            or tags.get("addr:city")
            or tags.get("addr:town")
            or tags.get("addr:village")
        )
        postcode = tags.get("addr:postcode")
        state = tags.get("addr:state") or default_state

        address_parts = [p for p in [house_num, street] if p]
        street_address = " ".join(address_parts) if address_parts else None
        
        full_address_parts = [p for p in [street_address, suburb, state, postcode] if p]
        full_address = ", ".join(full_address_parts) if full_address_parts else None

        if website and not (website.startswith("http://") or website.startswith("https://")):
            website = f"https://{website}"

        evidence_list = [
            {
                "field": "business_name",
                "value": name,
                "source_name": "osm_overpass",
                "source_url": source_url,
                "confidence": 0.95,
            }
        ]

        if phone:
            evidence_list.append({
                "field": "phone",
                "value": phone,
                "source_name": "osm_overpass",
                "source_url": source_url,
                "confidence": 0.90,
            })

        if website:
            evidence_list.append({
                "field": "website",
                "value": website,
                "source_name": "osm_overpass",
                "source_url": source_url,
                "confidence": 0.90,
            })

        if full_address:
            evidence_list.append({
                "field": "address",
                "value": full_address,
                "source_name": "osm_overpass",
                "source_url": source_url,
                "confidence": 0.90,
            })

        return {
            "business_name": name.strip(),
            "trading_name": tags.get("brand") or tags.get("operator"),
            "trade": default_trade,
            "state": state,
            "suburb": suburb,
            "postcode": postcode,
            "address": full_address,
            "lat": lat,
            "lon": lon,
            "phone": phone.strip() if phone else None,
            "website": website.strip() if website else None,
            "evidence": evidence_list,
        }

    def collect(
        self,
        tiles: List[Dict[str, Any]],
        tags: List[str],
        state: str,
        trade: str,
        max_results: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        results = []
        seen_names = set()

        for tile in tiles:
            tile_name = tile.get("name", "Unknown Tile")
            bbox = tile.get("bbox")
            logger.info(f"Querying discovery tile: {tile_name} ({bbox})")
            elements = self.fetch_tile(bbox, tags)
            
            for elem in elements:
                parsed = self.parse_element(elem, default_state=state, default_trade=trade)
                if parsed:
                    dedup_key = (
                        parsed["business_name"].lower(),
                        parsed.get("phone") or parsed.get("suburb") or "",
                    )
                    if dedup_key not in seen_names:
                        seen_names.add(dedup_key)
                        results.append(parsed)

                if max_results and len(results) >= max_results:
                    logger.info(f"Reached max_results limit ({max_results})")
                    return results

            time.sleep(1.0)

        logger.info(f"Total discovered leads from OSM Overpass: {len(results)}")
        return results
