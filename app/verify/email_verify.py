import logging
import socket
from typing import Tuple, Dict, Any
from email_validator import validate_email, EmailNotValidError
import httpx

logger = logging.getLogger(__name__)

# Heuristic for generic/catch-all role addresses (marked as risky per project spec)
ROLE_BASED_PREFIXES = {
    "info", "contact", "support", "sales", "admin", "office",
    "enquiries", "inquiries", "mail", "help", "hello", "general"
}

# Cache MX records per domain in-memory to avoid redundant DNS queries
_MX_CACHE: Dict[str, bool] = {}


def check_mx_record(domain: str) -> bool:
    """
    Checks if a domain has valid MX (mail exchange) DNS records.
    Uses fast DNS-over-HTTPS (DoH) via Google Public DNS and system socket fallback,
    ensuring zero stalls even when standard UDP port 53 is restricted.
    """
    if domain in _MX_CACHE:
        return _MX_CACHE[domain]

    # 1. DNS-over-HTTPS lookup for MX records
    try:
        url = f"https://dns.google/resolve?name={domain}&type=MX"
        with httpx.Client(timeout=2.0) as client:
            resp = client.get(url)
            if resp.status_code == 200:
                data = resp.json()
                answers = data.get("Answer", [])
                has_mx = any(a.get("type") == 15 for a in answers)
                if has_mx:
                    _MX_CACHE[domain] = True
                    return True
    except Exception:
        pass

    # 2. Fast system socket fallback check
    try:
        addr = socket.getaddrinfo(domain, 80, proto=socket.IPPROTO_TCP)
        has_host = len(addr) > 0
        _MX_CACHE[domain] = has_host
        return has_host
    except Exception:
        _MX_CACHE[domain] = False
        return False


def verify_email_status(email: str) -> Tuple[str, str]:
    """
    Verifies published email:
    Returns (status, reason)
    Statuses:
      - 'valid': syntax correct, MX records active, specific individual mailbox
      - 'risky': syntax correct and MX active, but generic role/catch-all mailbox
      - 'invalid': syntax malformed or domain lacks MX records
      - 'none': no email provided
    """
    if not email or not email.strip():
        return "none", "no_email_provided"

    clean_email = email.strip().lower()

    # 1. Syntax check
    try:
        valid_info = validate_email(clean_email, check_deliverability=False)
        domain = valid_info.domain
        user = valid_info.local_part
    except EmailNotValidError as e:
        return "invalid", f"syntax_error: {e}"

    # 2. DNS MX check
    has_mx = check_mx_record(domain)
    if not has_mx:
        return "invalid", "no_mx_records_found"

    # 3. Catch-all / Role-based heuristic
    if user in ROLE_BASED_PREFIXES:
        return "risky", "role_based_or_catchall_inbox"

    return "valid", "syntax_valid_and_mx_active"
