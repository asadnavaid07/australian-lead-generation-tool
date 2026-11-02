import re
from typing import Tuple, Optional


def validate_abn_checksum(abn: str) -> bool:
    """
    Validates an 11-digit Australian Business Number (ABN) using the official
    Australian Taxation Office (ATO) modulus 89 weighting algorithm.
    """
    if not abn:
        return False

    clean_abn = re.sub(r"[^\d]", "", abn)
    if len(clean_abn) != 11:
        return False

    weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19]
    digits = [int(d) for d in clean_abn]

    # Subtract 1 from the first digit
    digits[0] -= 1

    # Calculate weighted sum
    weighted_sum = sum(d * w for d, w in zip(digits, weights))

    return (weighted_sum % 89) == 0


def verify_abn_status(abn: Optional[str], status: Optional[str]) -> Tuple[bool, str]:
    """
    Verifies ABN syntax, checksum, and active status.
    """
    if not abn:
        return False, "no_abn_present"

    if not validate_abn_checksum(abn):
        return False, "invalid_abn_checksum"

    if status and status.lower() == "active":
        return True, "active_and_valid"

    return False, f"abn_status_{status or 'unknown'}"
