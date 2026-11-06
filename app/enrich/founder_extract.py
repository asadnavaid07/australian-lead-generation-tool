import re
import logging
from typing import Optional, Dict, Any
from rapidfuzz import fuzz
from app.schema import FounderExtraction
from app.llm import LLMProvider

logger = logging.getLogger(__name__)


def verify_quote_in_text(quote: str, source_text: str) -> bool:
    """
    Verifies that the extracted evidence_quote actually appears in the source page text.
    Uses exact substring search after whitespace normalization, with a fuzzy fallback.
    """
    if not quote or not source_text:
        return False

    norm_quote = re.sub(r"\s+", " ", quote.strip().lower())
    norm_text = re.sub(r"\s+", " ", source_text.strip().lower())

    # Exact normalized substring check
    if norm_quote in norm_text:
        return True

    # Fuzzy partial ratio check for minor punctuation or line-break differences
    ratio = fuzz.partial_ratio(norm_quote, norm_text)
    return ratio >= 92.0


class FounderExtractor:
    def __init__(self, llm_provider: LLMProvider):
        self.llm = llm_provider

    def extract_founder(
        self,
        page_text: str,
        source_url: str,
        business_name: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Extracts owner/founder details from page text using LLM and validates evidence.
        Returns None if no explicitly named owner/founder is verified.
        """
        if not page_text or len(page_text.strip()) < 30:
            return None

        # Truncate text to avoid token limits while keeping crucial About text
        truncated_text = page_text[:4000].strip()

        prompt = (
            f"Business: {business_name or 'Australian Business'}\n"
            f"Source Page Text:\n"
            f"\"\"\"\n{truncated_text}\n\"\"\"\n\n"
            f"INSTRUCTIONS:\n"
            f"Extract the name of the real human owner, founder, director, or licensee of this business.\n"
            f"CRITICAL RULES:\n"
            f"1. You must ONLY extract if the person is explicitly identified with a role (Owner, Founder, Director, Master Plumber, Licensee, Partner, Principal).\n"
            f"2. You must provide the exact verbatim sentence from the text as 'evidence_quote'.\n"
            f"3. If no person is explicitly named with one of these roles, you MUST set founder_name, role, and evidence_quote to null.\n"
            f"4. Never guess, invent, or assume. If ambiguous, return null."
        )

        try:
            result: Optional[FounderExtraction] = self.llm.generate_json(prompt, FounderExtraction)
            if not result or not result.founder_name:
                return None

            # Evidence Verification
            if not result.evidence_quote:
                logger.warning(f"Discarding founder '{result.founder_name}': missing evidence quote.")
                return None

            if not verify_quote_in_text(result.evidence_quote, truncated_text):
                logger.warning(
                    f"Discarding hallucination for '{result.founder_name}': "
                    f"quote '{result.evidence_quote[:40]}...' not found in source text."
                )
                return None

            # Clean name
            clean_name = result.founder_name.strip()
            # Filter out non-person names (e.g. company names parsed as persons).
            # Reject names that contain legal entity / generic trade suffixes rather
            # than hard-coding "plumbing" — this makes the filter trade-agnostic.
            BUSINESS_INDICATORS = [
                "pty", "ltd", "proprietary", "limited", "inc",
                # service / industry nouns that signal a company name, not a person
                "plumbing", "electrical", "electrical services", "building",
                "construction", "roofing", "painting", "landscaping", "cleaning",
                "dental", "legal", "accounting", "realty", "hvac",
                "solutions", "services", "group",
            ]
            if any(term in clean_name.lower() for term in BUSINESS_INDICATORS):
                return None

            evidence = {
                "field": "founder_name",
                "value": clean_name,
                "source_name": "llm_founder_extract",
                "source_url": source_url,
                "confidence": 0.95,
            }

            return {
                "founder_name": clean_name,
                "founder_role": result.role or "Owner",
                "founder_source_url": source_url,
                "evidence_quote": result.evidence_quote,
                "evidence": evidence,
            }

        except Exception as e:
            logger.warning(f"Error during founder extraction: {e}")
            return None
