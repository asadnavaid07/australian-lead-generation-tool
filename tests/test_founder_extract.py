import pytest
from app.enrich.founder_extract import verify_quote_in_text, FounderExtractor
from app.schema import FounderExtraction
from app.llm import LLMProvider


class MockLLMForTest(LLMProvider):
    def __init__(self, return_founder=None, return_role=None, return_quote=None):
        self.return_founder = return_founder
        self.return_role = return_role
        self.return_quote = return_quote

    def generate_json(self, prompt: str, schema_cls):
        if self.return_founder:
            return schema_cls(
                founder_name=self.return_founder,
                role=self.return_role,
                evidence_quote=self.return_quote,
            )
        return schema_cls(founder_name=None, role=None, evidence_quote=None)


def test_quote_verification_exact_and_fuzzy():
    source_text = "Alan Oxford established our company in 1988 as a family-owned plumbing service in Castle Hill."
    
    # Exact match
    quote1 = "Alan Oxford established our company in 1988"
    assert verify_quote_in_text(quote1, source_text) is True

    # Whitespace difference
    quote2 = "Alan Oxford  established our company in 1988"
    assert verify_quote_in_text(quote2, source_text) is True

    # Hallucinated quote
    fake_quote = "Founded by Steve Jobs in Sydney"
    assert verify_quote_in_text(fake_quote, source_text) is False


def test_founder_extractor_accepts_verified_quote():
    source_text = "Founded by Mark Johnson, our director and licensed master plumber."
    mock_llm = MockLLMForTest(
        return_founder="Mark Johnson",
        return_role="Director",
        return_quote="Founded by Mark Johnson, our director"
    )
    extractor = FounderExtractor(mock_llm)
    res = extractor.extract_founder(source_text, "https://example.com/about")
    assert res is not None
    assert res["founder_name"] == "Mark Johnson"
    assert res["founder_role"] == "Director"
    assert res["evidence"]["source_name"] == "llm_founder_extract"


def test_founder_extractor_rejects_hallucinated_quote():
    source_text = "We are a trusted plumbing business serving Sydney for over 20 years."
    # LLM hallucinates a founder not in the text
    mock_llm = MockLLMForTest(
        return_founder="John Doe",
        return_role="Owner",
        return_quote="John Doe is the owner of Sydney Plumbers"
    )
    extractor = FounderExtractor(mock_llm)
    res = extractor.extract_founder(source_text, "https://example.com/about")
    assert res is None  # Must discard hallucination!


def test_person_name_validator():
    from app.enrich.founder_extract import validate_person_name

    # Valid human names (2-3 capitalized tokens)
    assert validate_person_name("Mark Johnson") is True
    assert validate_person_name("Alan Oxford") is True
    assert validate_person_name("Bruce James Mckechnie") is True
    assert validate_person_name("Mary-Jane O'Connor") is True

    # Invalid names (stop words, company indicators, wrong token counts)
    assert validate_person_name("Mark") is False  # Single token
    assert validate_person_name("Dan Winning and Tim Von Behr") is False  # 6 tokens & 'and'
    assert validate_person_name("vs Strata Responsibility") is False  # Stop words
    assert validate_person_name("Tom and his") is False  # Stop words
    assert validate_person_name("Director William") is False  # Stop word 'director'
    assert validate_person_name("Sydney Plumbing Services") is False  # Stop words
    assert validate_person_name("john doe") is False  # Lowercase
