import os
import re
import logging
from datetime import datetime
from pathlib import Path
from typing import List, Dict, Any, Set, Tuple, Optional
import pandas as pd
from app.resolve.entity_match import extract_domain
from app.enrich.contact_extract import normalize_au_phone

logger = logging.getLogger(__name__)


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

        # Extract primary source url from evidence
        evidence_list = lead.get("evidence") or []
        primary_source_url = None
        for ev in evidence_list:
            if ev.get("source_url"):
                primary_source_url = ev["source_url"]
                break

        row = {
            "ID": lead.get("id"),
            "Business Name": lead.get("business_name"),
            "Trading Name": lead.get("trading_name"),
            "ABN": lead.get("abn"),
            "ABN Status": lead.get("abn_status"),
            "Entity Type": lead.get("entity_type"),
            "Trade": lead.get("trade"),
            "State": lead.get("state"),
            "Suburb": lead.get("suburb"),
            "Postcode": lead.get("postcode"),
            "Address": lead.get("address"),
            "Phone": lead.get("phone"),
            "Phone Valid": lead.get("phone_valid", False),
            "Phone Type": "AU Mobile Number (+614)" if (lead.get("phone") or "").startswith("+614") else "Landline/Other",
            "Website": lead.get("website"),
            "Website Live": lead.get("website_live", False),
            "Email Published": lead.get("email_published"),
            "Email Status": lead.get("email_status", "none"),
            "Founder Name": lead.get("founder_name"),
            "Founder Role": lead.get("founder_role"),
            "Founder Source URL": lead.get("founder_source_url"),
            "Licence Number": lead.get("licence_number"),
            "Licence Status": lead.get("licence_status"),
            "Score": lead.get("score", 0),
            "Tier": lead_tier,
            "Primary Source URL": primary_source_url,
            "Last Verified": str(lead.get("last_verified") or datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")),
        }
        exportable_rows.append(row)

    timestamp = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
    csv_file = out_path / f"au_leads_{timestamp}.csv"
    xlsx_file = out_path / f"au_leads_{timestamp}.xlsx"

    df = pd.DataFrame(exportable_rows)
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
