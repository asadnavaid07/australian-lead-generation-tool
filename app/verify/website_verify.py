import re
import logging
from pathlib import Path
from typing import Tuple, Optional, List, Dict
import yaml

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

# ---------------------------------------------------------------------------
# Built-in keyword defaults (used when config.yaml is not available).
# These cover all supported trade types so the pipeline never silently falls
# back to plumbing keywords for a non-plumbing trade.
# ---------------------------------------------------------------------------
_DEFAULT_TRADE_KEYWORDS: Dict[str, List[str]] = {
    "plumber": [
        "plumb", "drain", "gas fitting", "hot water", "blocked drain",
        "pipe", "leak", "tap", "toilet", "sewer", "backflow", "gasfitter", "drainer",
    ],
    "electrician": [
        "electrician", "electrical", "wiring", "switchboard", "lighting",
        "power point", "circuit", "solar", "ev charger", "level 2 electrical",
    ],
    "builder": [
        "builder", "construction", "renovation", "carpentry", "home build",
        "extension", "knockdown rebuild", "new home", "structural",
    ],
    "roofer": [
        "roof", "roofing", "gutter", "tile replacement", "metal roof",
        "colorbond", "leak repair", "re-roofing",
    ],
    "painter": [
        "paint", "painter", "interior paint", "exterior paint", "coating",
        "spray paint", "decorator", "colour consult",
    ],
    "mechanic": [
        "mechanic", "auto repair", "car service", "logbook service", "brake",
        "tyre", "engine", "roadworthy", "rego", "smash repair",
    ],
    "locksmith": [
        "locksmith", "lock", "key cutting", "deadbolt", "rekeying",
        "access control", "lockout", "safe",
    ],
    "landscaper": [
        "landscap", "garden", "lawn", "turf", "retaining wall", "irrigation",
        "outdoor design", "paving", "hedge",
    ],
    "solar": [
        "solar", "solar panel", "photovoltaic", "battery storage",
        "clean energy", "renewable", "solar installation", "grid connect",
    ],
    "dentist": [
        "dental", "dentist", "teeth", "orthodont", "crown", "implant",
        "checkup", "oral health", "cosmetic dent",
    ],
    "physiotherapist": [
        "physio", "physiotherapy", "physiotherapist", "rehabilitation",
        "musculoskeletal", "sports injury", "dry needling",
    ],
    "optometrist": [
        "optometrist", "eye test", "glasses", "contact lens", "vision",
        "eyecare", "spectacles",
    ],
    "accountant": [
        "accountant", "accounting", "tax return", "bookkeeping", "bas",
        "payroll", "xero", "financial statement", "cpa", "ca firm",
    ],
    "lawyer": [
        "lawyer", "solicitor", "legal", "barrister", "conveyancing",
        "family law", "criminal law", "property law", "litigation",
    ],
    "real_estate": [
        "real estate", "property", "rental", "appraisal", "auction",
        "lease", "property management", "selling",
    ],
    "cleaner": [
        "clean", "cleaning service", "domestic clean", "commercial clean",
        "end of lease", "carpet clean", "bond clean", "office clean",
    ],
    "tiler": [
        "til", "tiler", "tiling", "ceramic", "porcelain", "bathroom tile",
        "floor tile", "mosaic",
    ],
    "plasterer": [
        "plaster", "plasterer", "drywall", "cornice", "set plaster",
        "ceiling repair", "render",
    ],
    "concreter": [
        "concret", "concreter", "concrete slab", "driveway", "footpath",
        "exposed aggregate", "formwork",
    ],
    "hvac": [
        "air conditioning", "hvac", "refrigeration", "air con", "split system",
        "ducted", "cool room", "heat pump", "ventilation",
    ],
}

# Module-level cache so config.yaml is only read once per process run
_LOADED_KEYWORDS: Optional[Dict[str, List[str]]] = None


def _load_trade_keywords(config_path: str = "config.yaml") -> Dict[str, List[str]]:
    """
    Reads trade_keywords from config.yaml and merges with built-in defaults.
    config.yaml always wins over built-in defaults. Returns the merged dict.
    """
    global _LOADED_KEYWORDS
    if _LOADED_KEYWORDS is not None:
        return _LOADED_KEYWORDS

    merged = dict(_DEFAULT_TRADE_KEYWORDS)
    try:
        p = Path(config_path)
        if not p.is_file():
            # Resolve relative to repo root when running from a sub-package
            p = Path(__file__).resolve().parent.parent.parent / "config.yaml"
        if p.is_file():
            with open(p, "r", encoding="utf-8") as f:
                cfg = yaml.safe_load(f)
            cfg_kw = (cfg or {}).get("trade_keywords", {})
            if cfg_kw:
                merged.update(cfg_kw)
                logger.debug(
                    "Loaded trade_keywords from config.yaml for %d trades.", len(cfg_kw)
                )
    except Exception as exc:
        logger.warning("Could not load trade_keywords from config.yaml: %s", exc)

    _LOADED_KEYWORDS = merged
    return merged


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
    """
    Verifies that relevant trade keywords appear on the business website text.

    Keywords are loaded from config.yaml (trade_keywords section) with full
    built-in fallback coverage for every supported trade.

    IMPORTANT: This function never falls back to plumbing keywords for a
    non-plumbing trade.  If a trade has no configured keywords it returns
    False gracefully (instead of awarding +10 points incorrectly).
    """
    if not page_text:
        return False

    trade_keywords = _load_trade_keywords()

    # Normalise: "Plumber" -> "plumber", "Real Estate" -> "real_estate"
    trade_key = trade.strip().lower().replace(" ", "_").replace("-", "_")

    keywords = trade_keywords.get(trade_key)
    if keywords is None:
        logger.warning(
            "No trade keywords configured for trade '%s'. "
            "Returning False to avoid false-positive scoring. "
            "Add an entry under trade_keywords in config.yaml.",
            trade,
        )
        return False

    lower_text = page_text.lower()
    return any(kw.lower() in lower_text for kw in keywords)
