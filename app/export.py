import os
import re
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Dict, Any, Set, Tuple, Optional
from zoneinfo import ZoneInfo
import pandas as pd
from app.resolve.entity_match import extract_domain
from app.enrich.contact_extract import normalize_au_phone

logger = logging.getLogger(__name__)

EXPORT_COLUMNS = [
    "Company Name",
    "Contact Name",
    "Role",
    "Company Size",
    "Website",
    "Email",
    "Phone",
    "Address",
    "Industry",
    "Timezone",
]

TRADE_TO_INDUSTRY: Dict[str, str] = {
    "plumber": "Plumbing",
    "plumbing": "Plumbing",
    "electrician": "Electrical",
    "electrical": "Electrical",
    "landscaper": "Landscaping",
    "landscaping": "Landscaping",
    "builder": "Building & Construction",
    "carpenter": "Carpentry",
    "roofer": "Roofing",
    "painter": "Painting",
    "mechanic": "Automotive",
    "locksmith": "Locksmith",
    "solar": "Solar",
    "dentist": "Dental",
    "physiotherapist": "Physiotherapy",
    "optometrist": "Optometry",
    "accountant": "Accounting",
    "lawyer": "Legal",
    "real_estate": "Real Estate",
    "cleaner": "Cleaning",
    "tiler": "Tiling",
    "plasterer": "Plastering",
    "concreter": "Concreting",
    "hvac": "HVAC & Air Conditioning",
}

STATE_TO_IANA_TZ: Dict[str, str] = {
    "NSW": "Australia/Sydney",
    "ACT": "Australia/Sydney",
    "VIC": "Australia/Melbourne",
    "TAS": "Australia/Hobart",
    "QLD": "Australia/Brisbane",
    "SA": "Australia/Adelaide",
    "NT": "Australia/Darwin",
    "WA": "Australia/Perth",
}


def format_industry(trade: Optional[str]) -> str:
    if not trade:
        return ""
    key = trade.strip().lower()
    if key in TRADE_TO_INDUSTRY:
        return TRADE_TO_INDUSTRY[key]
    return key.replace("_", " ").title()


def get_au_timezone(state: Optional[str], now: Optional[datetime] = None) -> str:
    if not state:
        return ""
    st = state.strip().upper()
    iana = STATE_TO_IANA_TZ.get(st)
    if not iana:
        return ""
    dt_utc = now or datetime.now(timezone.utc)
    try:
        tz_abbr = dt_utc.astimezone(ZoneInfo(iana)).tzname()
        if tz_abbr in {"AEDT", "AEST", "ACDT", "ACST", "AWST"}:
            return tz_abbr
    except Exception:
        pass

    # Deterministic fallback for Australian DST (first Sunday Oct -> first Sunday Apr)
    month = dt_utc.month
    in_dst = month >= 10 or month <= 3
    if st in {"NSW", "ACT", "VIC", "TAS"}:
        return "AEDT" if in_dst else "AEST"
    if st == "SA":
        return "ACDT" if in_dst else "ACST"
    if st == "QLD":
        return "AEST"
    if st == "NT":
        return "ACST"
    if st == "WA":
        return "AWST"
    return ""


def format_au_address(
    address: Optional[str],
    suburb: Optional[str],
    state: Optional[str],
    postcode: Optional[str],
) -> str:
    addr = (address or "").strip()
    sub = (suburb or "").strip()
    st = (state or "").strip().upper()
    pc = (postcode or "").strip()

    locality = " ".join(part for part in [sub, st, pc] if part).strip()
    if addr and locality:
        addr_lower = addr.lower()
        # Avoid duplicating suburb/postcode if already included in street address
        if (sub and sub.lower() in addr_lower) or (pc and pc in addr):
            return addr
        return f"{addr}, {locality}"
    return addr or locality


def format_website(website: Optional[str]) -> str:
    raw = (website or "").strip()
    if not raw or raw in {"#", "-", "none", "null", "n/a"}:
        return "NO WEBSITE"
    if raw.upper() == "NO WEBSITE":
        return "NO WEBSITE"
    dom = extract_domain(raw)
    if dom:
        return dom
    cleaned = re.sub(r"^https?://", "", raw, flags=re.I)
    cleaned = re.sub(r"^www\.", "", cleaned, flags=re.I).rstrip("/")
    return cleaned if cleaned else "NO WEBSITE"


def format_lead_export_row(lead: Dict[str, Any]) -> Dict[str, str]:
    """Maps a lead record dict to the standardized 10-column export schema."""
    company_name = (lead.get("business_name") or lead.get("trading_name") or "").strip()
    contact_name = (
        lead.get("founder_name")
        or lead.get("owner_name_full")
        or lead.get("owner_display_name")
        or lead.get("owner")
        or ""
    ).strip()
    role = (lead.get("founder_role") or lead.get("owner_role") or "").strip()
    company_size = (lead.get("company_size") or "").strip()
    website = format_website(lead.get("website"))
    email = (lead.get("email_published") or lead.get("email") or "").strip()
    phone = (lead.get("phone_e164") or lead.get("phone") or "").strip()
    address = format_au_address(
        lead.get("address"),
        lead.get("suburb"),
        lead.get("state"),
        lead.get("postcode"),
    )
    industry = format_industry(lead.get("trade"))
    tz = get_au_timezone(lead.get("state"))

    return {
        "Company Name": company_name,
        "Contact Name": contact_name,
        "Role": role,
        "Company Size": company_size,
        "Website": website,
        "Email": email,
        "Phone": phone,
        "Address": address,
        "Industry": industry,
        "Timezone": tz,
    }


def load_suppression_set(file_path: str = "data/suppression.txt", db_session=None) -> Set[str]:
    """
    Loads suppressed emails, domains, and phone numbers from suppression file and database.
    """
    suppressed = set()
    p = Path(file_path)
    if p.is_file():
        with open(p, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#"):
                    clean = line.lower()
                    suppressed.add(clean)
                    # Also normalize phone if numeric
                    norm_phone = normalize_au_phone(line)
                    if norm_phone:
                        suppressed.add(norm_phone)
                    dom = extract_domain(line)
                    if dom:
                        suppressed.add(dom)

    # If DB session provided, load from suppression table
    if db_session:
        try:
            from app.models import Suppression
            rows = db_session.query(Suppression).all()
            for r in rows:
                if r.identifier:
                    suppressed.add(r.identifier.lower().strip())
        except Exception as e:
            logger.debug(f"Could not load DB suppression list: {e}")

    return suppressed


def is_suppressed(lead: Dict[str, Any], suppression_set: Set[str]) -> Tuple[bool, Optional[str]]:
    """Checks if lead matches any item in suppression list."""
    if not suppression_set:
        return False, None

    # Check email
    email = (lead.get("email_published") or "").lower().strip()
    if email and email in suppression_set:
        return True, f"suppressed_email_{email}"

    # Check domain
    dom = extract_domain(lead.get("website"))
    if dom and dom in suppression_set:
        return True, f"suppressed_domain_{dom}"

    # Check phone
    phone = normalize_au_phone(lead.get("phone") or "")
    if phone and phone in suppression_set:
        return True, f"suppressed_phone_{phone}"

    return False, None


def export_leads(
    leads: List[Dict[str, Any]],
    output_dir: str = "exports",
    tiers: Tuple[str, ...] = ("Premium A", "Premium B", "Standard"),
    suppression_file: str = "data/suppression.txt",
    db_session=None,
) -> Dict[str, Any]:
    """
    Filters leads to specified tiers (Premium A + Premium B + Standard by default),
    applies the suppression list, and exports to dated CSV and XLSX files.
    """
    out_path = Path(output_dir)
    out_path.mkdir(parents=True, exist_ok=True)

    suppression_set = load_suppression_set(suppression_file, db_session=db_session)
    logger.info(f"Loaded {len(suppression_set)} suppression items.")

    exportable_rows = []
    suppressed_count = 0
    tier_counts = {"Premium A": 0, "Premium B": 0, "Standard": 0, "Low": 0}

    for lead in leads:
        lead_tier = lead.get("tier", "Low")
        tier_counts[lead_tier] = tier_counts.get(lead_tier, 0) + 1

        if lead_tier not in tiers:
            continue

        supp, reason = is_suppressed(lead, suppression_set)
        if supp:
            suppressed_count += 1
            logger.info(f"Suppressed lead '{lead.get('business_name')}': {reason}")
            continue

        exportable_rows.append(format_lead_export_row(lead))

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    csv_file = out_path / f"au_leads_{timestamp}.csv"
    xlsx_file = out_path / f"au_leads_{timestamp}.xlsx"

    df = pd.DataFrame(exportable_rows, columns=EXPORT_COLUMNS)
    df.to_csv(csv_file, index=False, encoding="utf-8-sig")
    df.to_excel(xlsx_file, index=False, engine="openpyxl")

    logger.info(f"Exported {len(exportable_rows)} leads to {csv_file} and {xlsx_file}")

    return {
        "csv_path": str(csv_file),
        "xlsx_path": str(xlsx_file),
        "total_leads": len(leads),
        "exported_count": len(exportable_rows),
        "suppressed_count": suppressed_count,
        "tier_counts": tier_counts,
    }
