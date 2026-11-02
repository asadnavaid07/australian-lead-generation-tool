import logging
from typing import Dict, Any, Optional, Tuple
import phonenumbers
from phonenumbers import PhoneNumberType

logger = logging.getLogger(__name__)


def verify_phone_number(raw_phone: Optional[str]) -> Tuple[bool, Optional[str], Optional[str]]:
    """
    Verifies and categorizes an Australian phone number.
    Returns: (is_valid, normalized_e164, phone_type)
    Phone types: 'mobile', 'landline', 'toll_free', 'shared_cost', 'voip', 'other'
    """
    if not raw_phone or not raw_phone.strip():
        return False, None, None

    try:
        parsed = phonenumbers.parse(raw_phone.strip(), "AU")
        if not phonenumbers.is_valid_number(parsed):
            return False, None, None

        formatted = phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
        num_type = phonenumbers.number_type(parsed)

        type_str = "other"
        if num_type == PhoneNumberType.MOBILE:
            type_str = "mobile"
        elif num_type == PhoneNumberType.FIXED_LINE:
            type_str = "landline"
        elif num_type == PhoneNumberType.TOLL_FREE:
            type_str = "toll_free"
        elif num_type == PhoneNumberType.SHARED_COST:
            type_str = "shared_cost"
        elif num_type == PhoneNumberType.VOIP:
            type_str = "voip"

        return True, formatted, type_str
    except Exception:
        return False, None, None


def count_distinct_phone_sources(evidence_records: list) -> int:
    """
    Counts how many distinct data sources independently confirmed the business phone number.
    Requirement: phone verified on 2+ sources gets +15 points.
    """
    if not evidence_records:
        return 0
    phone_sources = set()
    for ev in evidence_records:
        if ev.get("field") == "phone" and ev.get("source_name"):
            phone_sources.add(ev.get("source_name"))
    return len(phone_sources)
