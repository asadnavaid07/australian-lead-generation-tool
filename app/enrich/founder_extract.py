import os
import re
import json
import logging
from typing import Optional, Dict, Any, List, Tuple
from rapidfuzz import fuzz
from app.schema import FounderExtraction
from app.llm import LLMProvider

logger = logging.getLogger(__name__)

STOP_WORDS = {
    "of", "and", "or", "vs", "the", "has", "with", "our", "your",
    "director", "comes", "became", "part", "manager", "strata",
    "property", "plumber", "plumbing", "services", "service", "pty",
    "ltd", "limited", "proprietary", "solutions", "group", "co",
    "australia", "sydney", "licensed", "responsibility", "satisfaction",
    "family", "personal", "team", "head", "wife", "husband", "son",
    "sons", "brother", "brothers", "mr", "mrs", "dr", "about", "contact",
    "home", "terms", "privacy", "copyright", "all", "rights", "reserved",
    "sitemap", "disclaimer", "policy", "navigation", "genesis", "menu", "footer",
    "finance", "operations", "general", "marketing", "sales", "technical",
    "commercial", "project", "business", "development", "assistant", "deputy",
    "executive", "officer", "president", "lead", "supervisor", "coordinator",
    "city", "coast", "bay", "hill", "hills", "valley", "north", "south",
    "east", "west", "central", "coastal", "metro", "suburban", "urban",
    "regional", "national", "state", "apex", "peak", "prime", "elite", "pro",
    "master", "star", "one", "first", "direct", "express", "fast", "quick",
    "total", "complete", "quality", "precision", "choice", "expert", "best",
    "top", "smart", "bright", "clean", "pure", "green", "blue", "eco"
}

BUSINESS_INDICATORS = [
    "pty", "ltd", "proprietary", "limited", "inc", "corp", "corporation",
    "plumbing", "electrical", "building", "construction", "roofing",
    "painting", "landscaping", "cleaning", "dental", "legal", "accounting",
    "realty", "hvac", "solutions", "services", "group", "holdings",
    "enterprises", "contractors", "automotive", "repairs", "clinic",
    "agency", "management", "consulting", "australia", "nsw", "vic", "qld"
]

PLACEHOLDER_NAMES = {
    "john doe", "jane doe", "your name", "full name", "first last",
    "author name", "admin user", "test user", "lorem ipsum", "site owner"
}

def validate_person_name(name: str) -> bool:
    """
    Validates that a string is a genuine human person name:
    - 2 to 3 capitalized tokens
    - Each token contains valid name characters (letters, hyphens, apostrophes)
    - No stop words, corporate indicators, or placeholder names
    """
    if not name or not isinstance(name, str):
        return False
    clean = re.sub(r"\s+", " ", name.strip())
    if clean.lower() in PLACEHOLDER_NAMES:
        return False
    tokens = clean.split(" ")
    if len(tokens) < 2 or len(tokens) > 3:
        return False
    for t in tokens:
        if not re.match(r"^[A-Z][a-zA-Z'\-]{1,25}$", t):
            return False
        if t.lower() in STOP_WORDS:
            return False
    if any(term in clean.lower() for term in BUSINESS_INDICATORS):
        return False
    return True

def verify_quote_in_text(quote: str, source_text: str) -> bool:
    if not quote or not source_text:
        return False
    norm_quote = re.sub(r"\s+", " ", quote.strip().lower())
    norm_text = re.sub(r"\s+", " ", source_text.strip().lower())
    if norm_quote in norm_text:
        return True
    ratio = fuzz.partial_ratio(norm_quote, norm_text)
    return ratio >= 90.0

def extract_candidate_from_biz_name(biz_name: str, trade: str = "") -> Optional[str]:
    """
    Extracts a candidate human name from business name like 'Matt Korn Plumbing' or 'John Smith Electrical'.
    Treat as CANDIDATE only — must be confirmed by ABN or website text.
    """
    if not biz_name:
        return None
    clean = re.sub(r"[^\w\s]", " ", biz_name).strip()
    clean = re.sub(r"\b(pty|ltd|proprietary|limited|services|solutions|group|co|australia)\b", "", clean, flags=re.I)
    if trade:
        clean = re.sub(rf"\b{re.escape(trade)}\b", "", clean, flags=re.I)
    tokens = [t for t in clean.split() if t and t[0].isupper()]
    if 2 <= len(tokens) <= 3:
        cand = " ".join(tokens)
        if validate_person_name(cand):
            return cand
    return None

class FounderExtractor:
    def __init__(self, llm_provider: Optional[LLMProvider] = None):
        self.llm = llm_provider

    def extract_from_phrases(self, text: str, source_url: str) -> List[Dict[str, Any]]:
        """
        Rule-based regex extraction for explicit phrases:
        'owned and operated by [Name]', 'founded by [Name]', 'I'm [Name], founder/owner', 'director [Name]'
        """
        results = []
        patterns = [
            (r"(?:owned and operated by|owner and founder)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})", "Owner"),
            (r"(?:founded by|established by)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})", "Founder"),
            (r"(?:I(?:'m| am)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})[,\s]+(?:the\s+)?(?:owner|founder|director))", "Owner"),
            (r"(?:Director|Managing Director|Principal|Licensee)[:\s]+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})", "Director"),
            (r"([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\s+(?:is the owner|is the founder|is the director)", "Owner"),
        ]

        # Scan text for each pattern
        for pat, default_role in patterns:
            for m in re.finditer(pat, text, re.I):
                cand_name = m.group(1).strip()
                if validate_person_name(cand_name):
                    # Formulate verbatim evidence quote around match
                    start_pos = max(0, m.start() - 20)
                    end_pos = min(len(text), m.end() + 20)
                    quote = text[start_pos:end_pos].strip()
                    results.append({
                        "founder_name": cand_name,
                        "founder_role": default_role,
                        "founder_source_url": source_url,
                        "evidence_quote": quote,
                        "source": "website_rule_phrase",
                    })

        # Check for multiple persons joined by 'and' (e.g. "owned and operated by John Smith and Bob Smith")
        multi_pat = r"(?:owned and operated by|founders)[:\s]+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\s+and\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})"
        for m in re.finditer(multi_pat, text, re.I):
            p1, p2 = m.group(1).strip(), m.group(2).strip()
            quote = m.group(0).strip()
            if validate_person_name(p1):
                results.append({
                    "founder_name": p1,
                    "founder_role": "Co-Owner",
                    "founder_source_url": source_url,
                    "evidence_quote": quote,
                    "source": "website_rule_phrase",
                })
            if validate_person_name(p2):
                results.append({
                    "founder_name": p2,
                    "founder_role": "Co-Owner",
                    "founder_source_url": source_url,
                    "evidence_quote": quote,
                    "source": "website_rule_phrase",
                })

        return results

    def extract_from_footer_and_meta(
        self,
        footer_texts: List[str],
        meta_authors: List[str],
        json_ld_persons: List[Dict[str, Any]],
        source_url: str
    ) -> List[Dict[str, Any]]:
        results = []

        # 1. JSON-LD Persons
        for p in json_ld_persons:
            p_name = p.get("name", "").strip()
            if validate_person_name(p_name):
                results.append({
                    "founder_name": p_name,
                    "founder_role": p.get("role") or "Founder",
                    "founder_source_url": p.get("source_url") or source_url,
                    "evidence_quote": f"JSON-LD Person: {p_name}",
                    "source": "website_json_ld",
                })

        # 2. Meta authors
        for auth in meta_authors:
            if validate_person_name(auth):
                results.append({
                    "founder_name": auth,
                    "founder_role": "Author / Owner",
                    "founder_source_url": source_url,
                    "evidence_quote": f"<meta name='author' content='{auth}'>",
                    "source": "website_meta_author",
                })

        # 3. Footer copyright lines
        # Pattern: © 2024 Matt Korn or Copyright 2024 John Smith
        for f_text in footer_texts:
            m = re.search(r"(?:©|copyright|\(c\))\s*(?:20\d\d(?:\s*-\s*20\d\d)?)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})", f_text, re.I)
            if m:
                cand = m.group(1).strip()
                if validate_person_name(cand):
                    results.append({
                        "founder_name": cand,
                        "founder_role": "Owner / Copyright Holder",
                        "founder_source_url": source_url,
                        "evidence_quote": m.group(0).strip(),
                        "source": "website_footer_copyright",
                    })

        return results

    def extract_founder(
        self,
        page_text: str,
        source_url: str,
        business_name: Optional[str] = None,
        footer_texts: Optional[List[str]] = None,
        meta_authors: Optional[List[str]] = None,
        json_ld_persons: Optional[List[Dict[str, Any]]] = None,
        abn_match_name: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Comprehensive owner extraction:
        1. Checks rule-based explicit phrases in page text
        2. Checks footer copyright, meta author, JSON-LD
        3. Checks candidate person-name in business_name (confirmed by text quote or ABN)
        4. If LLM available, runs Gemini JSON extraction with quote verification
        """
        all_found: List[Dict[str, Any]] = []
        seen_names = set()

        # 1. Rule-based phrase extraction
        if page_text:
            phrase_owners = self.extract_from_phrases(page_text, source_url)
            for o in phrase_owners:
                if o["founder_name"].lower() not in seen_names:
                    seen_names.add(o["founder_name"].lower())
                    all_found.append(o)

        # 2. Footer, meta author, JSON-LD
        struct_owners = self.extract_from_footer_and_meta(
            footer_texts or [], meta_authors or [], json_ld_persons or [], source_url
        )
        for o in struct_owners:
            if o["founder_name"].lower() not in seen_names:
                seen_names.add(o["founder_name"].lower())
                all_found.append(o)

        # 3. Candidate name from business name
        if business_name:
            cand_name = extract_candidate_from_biz_name(business_name)
            if cand_name and cand_name.lower() not in seen_names:
                # Accept candidate ONLY if confirmed by ABN match OR verbatim quote with role
                is_confirmed_abn = bool(abn_match_name and cand_name.lower() in abn_match_name.lower())
                role_quote = None
                if page_text:
                    m_role = re.search(rf"\b{re.escape(cand_name)}\b[^\.\n]{{0,60}}\b(owner|founder|director|principal|licensee)\b", page_text, re.I)
                    if m_role:
                        role_quote = m_role.group(0)
                    else:
                        m_role2 = re.search(rf"\b(owner|founder|director|principal|licensee)\b[^\.\n]{{0,60}}\b{re.escape(cand_name)}\b", page_text, re.I)
                        if m_role2:
                            role_quote = m_role2.group(0)

                if is_confirmed_abn or role_quote:
                    seen_names.add(cand_name.lower())
                    quote = f"ABN register entity: {abn_match_name}" if is_confirmed_abn else role_quote
                    all_found.append({
                        "founder_name": cand_name,
                        "founder_role": "Owner / Named Principal",
                        "founder_source_url": source_url,
                        "evidence_quote": quote,
                        "source": "biz_name_candidate_verified",
                    })

        # 4. LLM Extraction (Gemini) if configured and no owner found yet
        if not all_found and self.llm and page_text and len(page_text.strip()) >= 50:
            truncated_text = page_text[:4000].strip()
            prompt = (
                f"Business: {business_name or 'Australian Business'}\n"
                f"Source Page Text:\n\"\"\"\n{truncated_text}\n\"\"\"\n\n"
                f"Extract the name of the real human owner, founder, director, or licensee.\n"
                f"RULES:\n"
                f"1. ONLY extract if explicitly identified with a role (Owner, Founder, Director, Master Plumber, Licensee, Partner).\n"
                f"2. Provide the exact verbatim sentence from the text as 'evidence_quote'.\n"
                f"3. If no person is explicitly named, set founder_name, role, and evidence_quote to null.\n"
                f"4. Never guess or assume."
            )
            try:
                result = self.llm.generate_json(prompt, FounderExtraction)
                if result and result.founder_name and result.evidence_quote:
                    clean_name = result.founder_name.strip()
                    if validate_person_name(clean_name) and verify_quote_in_text(result.evidence_quote, truncated_text):
                        if clean_name.lower() not in seen_names:
                            seen_names.add(clean_name.lower())
                            all_found.append({
                                "founder_name": clean_name,
                                "founder_role": result.role or "Owner",
                                "founder_source_url": source_url,
                                "evidence_quote": result.evidence_quote,
                                "source": "llm_founder_extract",
                            })
            except Exception as e:
                logger.debug(f"LLM extraction error: {e}")

        return all_found
