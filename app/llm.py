import os
import re
import json
import time
import threading
import logging
from abc import ABC, abstractmethod
from typing import Optional, Type, TypeVar
from pydantic import BaseModel
import httpx
from dotenv import load_dotenv

load_dotenv()
logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

# ---------------------------------------------------------------------------
# Global Gemini rate limiter: free tier = 15 RPM → 1 call per 4 seconds min
# Shared across all GeminiProvider instances in the same process.
# ---------------------------------------------------------------------------
_gemini_lock = threading.Lock()
_gemini_last_call_ts: float = 0.0
_GEMINI_MIN_INTERVAL = 4.5  # seconds between calls (13 RPM to stay safe under 15 RPM limit)


def _gemini_rate_wait():
    """Block until it is safe to make the next Gemini API call."""
    global _gemini_last_call_ts
    with _gemini_lock:
        now = time.monotonic()
        wait = _GEMINI_MIN_INTERVAL - (now - _gemini_last_call_ts)
        if wait > 0:
            time.sleep(wait)
        _gemini_last_call_ts = time.monotonic()


class LLMProvider(ABC):
    @abstractmethod
    def generate_json(self, prompt: str, schema_cls: Type[T]) -> Optional[T]:
        """Generate structured JSON adhering to the given Pydantic schema."""
        pass


class GeminiProvider(LLMProvider):
    def __init__(self, api_key: Optional[str] = None, model: str = "gemini-3.5-flash-lite"):
        self.api_key = api_key or os.getenv("GEMINI_API_KEY", "").strip()
        self.model = model
        self.client = None
        self._warned = False
        self.quota_exhausted_until = 0.0

        if self.api_key:
            try:
                from google import genai
                self.client = genai.Client(api_key=self.api_key)
            except Exception as e:
                logger.warning(f"Could not initialize google.genai client: {e}")

    def is_configured(self) -> bool:
        return bool(self.api_key and self.client)

    def generate_json(self, prompt: str, schema_cls: Type[T]) -> Optional[T]:
        if not self.is_configured():
            if not self._warned:
                logger.warning("GEMINI_API_KEY not configured. LLM extraction will fallback gracefully.")
                self._warned = True
            return None

        # If daily quota was exceeded, skip network calls until cooldown expires
        now = time.time()
        if now < self.quota_exhausted_until:
            return None

        try:
            # Request strict JSON from Gemini
            system_instruction = (
                f"You are a strict data extraction system. Return ONLY valid JSON matching this schema:\n"
                f"{json.dumps(schema_cls.model_json_schema())}\n"
                f"If information is missing, use null. Never guess or hallucinate."
            )
            
            # Candidate models supported by Gemini
            models_to_try = [self.model, "gemini-3.5-flash"]
            models_to_try = list(dict.fromkeys(models_to_try))

            response = None
            last_err = None
            for mod in models_to_try:
                try:
                    _gemini_rate_wait()
                    response = self.client.models.generate_content(
                        model=mod,
                        contents=f"{system_instruction}\n\nTask:\n{prompt}",
                    )
                    if response and response.text:
                        break
                except Exception as me:
                    err_str = str(me)
                    # Check for Google Free Tier DAILY quota exhaustion (500 requests/day)
                    if "per day limit exceeded" in err_str.lower() or "quotafailure" in err_str.lower():
                        logger.warning(
                            "[GEMINI DAILY QUOTA EXHAUSTED] Free tier limit (500 req/day) reached. "
                            "Switching to fast rule-based HTML/JSON-LD/regex founder extraction for 1 hour."
                        )
                        self.quota_exhausted_until = time.time() + 3600
                        return None
                    elif "429" in err_str or "resource_exhausted" in err_str.lower():
                        # Short-term rate limit: back off
                        self.quota_exhausted_until = time.time() + 60
                        return None
                    last_err = me
                    continue

            if not response or not response.text:
                if last_err:
                    logger.warning(f"Gemini generation failed on all models: {last_err}")
                return None

            raw_text = response.text.strip()
            # Clean markdown codeblocks if returned
            clean_json = re.sub(r"^```(?:json)?\s*", "", raw_text, flags=re.I)
            clean_json = re.sub(r"\s*```$", "", clean_json)

            data = json.loads(clean_json)
            return schema_cls.model_validate(data)
        except Exception as e:
            logger.warning(f"Gemini generation error: {e}")
            return None


class OllamaProvider(LLMProvider):
    def __init__(self, base_url: str = "http://localhost:11434/api/generate", model: str = "llama3"):
        self.base_url = base_url
        self.model = model

    def generate_json(self, prompt: str, schema_cls: Type[T]) -> Optional[T]:
        payload = {
            "model": self.model,
            "prompt": (
                f"Return ONLY valid JSON matching this schema:\n{json.dumps(schema_cls.model_json_schema())}\n\n"
                f"{prompt}"
            ),
            "format": "json",
            "stream": False,
        }
        try:
            with httpx.Client(timeout=30) as client:
                r = client.post(self.base_url, json=payload)
                if r.status_code == 200:
                    resp_data = r.json()
                    response_text = resp_data.get("response", "{}")
                    parsed = json.loads(response_text)
                    return schema_cls.model_validate(parsed)
        except Exception as e:
            logger.debug(f"Ollama generation failed: {e}")
        return None


class RuleBasedFallbackProvider(LLMProvider):
    """
    High-precision regex fallback that only extracts explicitly stated owners/founders
    when no LLM key is configured. Zero guessing.
    """

    STOP_WORDS = {
        "or", "and", "the", "with", "of", "for", "in", "to", "is", "was", "has", "our", "your",
        "responsibility", "satisfaction", "company", "co", "service", "services",
        "manager", "team", "family", "personal", "licensed", "property", "comes",
        "worked", "part", "head", "strata", "australia", "sydney",
        # Trade-generic stop words (applicable across all trades)
        "director", "owner",
    }

    FOUNDER_PATTERNS = [
        # "Founded by John Doe in 1998"
        r"(?i:\b(?:founded|established|started)\s+by\s+)([A-Z][a-z]{2,15}(?:\s+[A-Z][a-z]{2,15}){1,2})",
        # "Owner: John Smith" or "Director John Smith"
        r"(?i:\b(?:owner|founder|director|managing director|licensee)\s*[:,]?\s+)([A-Z][a-z]{2,15}(?:\s+[A-Z][a-z]{2,15}){1,2})",
        # "John Smith, Owner"
        r"([A-Z][a-z]{2,15}(?:\s+[A-Z][a-z]{2,15}){1,2})\s*,\s*(?i:\b(?:owner|founder|director|licensee)\b)",
    ]

    def generate_json(self, prompt: str, schema_cls: Type[T]) -> Optional[T]:
        # For founder extraction schema
        from app.schema import FounderExtraction, TradeClassification

        if schema_cls == FounderExtraction:
            # Extract only the actual page text from the prompt, avoiding instructions
            search_text = prompt
            text_match = re.search(r'"""\s*(.*?)\s*"""', prompt, re.DOTALL)
            if text_match:
                search_text = text_match.group(1)

            for pattern in self.FOUNDER_PATTERNS:
                # Note: No re.I here, so name capitalization is strictly enforced
                match = re.search(pattern, search_text)
                if match:
                    name = match.group(1).strip()
                    tokens = [t.lower() for t in name.split()]
                    # Reject if any token is a stop word or non-name
                    if any(t in self.STOP_WORDS for t in tokens):
                        continue
                    if len(tokens) < 2:
                        continue

                    # Determine evidence quote sentence from the actual text
                    start = max(0, match.start() - 40)
                    end = min(len(search_text), match.end() + 40)
                    quote = search_text[start:end].strip()

                    # Deduce role
                    role = "Owner/Founder"
                    lower_q = quote.lower()
                    if "director" in lower_q:
                        role = "Director"
                    elif "licensee" in lower_q:
                        role = "Licensee"
                    elif "founder" in lower_q:
                        role = "Founder"

                    return schema_cls(
                        founder_name=name,
                        role=role,
                        evidence_quote=quote,
                    )
            return schema_cls(founder_name=None, role=None, evidence_quote=None)

        elif schema_cls == TradeClassification:
            lower = prompt.lower()
            # Build a broad multi-trade keyword set so the fallback works for
            # electricians, builders, dentists, etc. — not just plumbers.
            _TRADE_SIGNALS = {
                "plumber":          ["plumb", "gasfit", "drain", "hot water", "pipe", "tap", "toilet"],
                "electrician":      ["electric", "wiring", "switchboard", "lighting", "circuit"],
                "builder":          ["builder", "construction", "renovation", "carpentry", "home build"],
                "roofer":           ["roof", "roofing", "gutter", "colorbond"],
                "painter":          ["paint", "coating", "decorator"],
                "mechanic":         ["mechanic", "auto repair", "car service", "tyre", "roadworthy"],
                "locksmith":        ["locksmith", "key cutting", "deadbolt", "rekeying"],
                "landscaper":       ["landscap", "garden", "lawn", "turf", "irrigation"],
                "solar":            ["solar", "photovoltaic", "battery storage", "grid connect"],
                "dentist":          ["dental", "dentist", "teeth", "orthodont", "crown"],
                "physiotherapist":  ["physio", "rehabilitation", "musculoskeletal"],
                "optometrist":      ["optometrist", "eye test", "glasses", "vision"],
                "accountant":       ["accountant", "tax return", "bookkeeping", "bas", "cpa"],
                "lawyer":           ["lawyer", "solicitor", "conveyancing", "litigation"],
                "real_estate":      ["real estate", "property management", "appraisal", "auction"],
                "cleaner":          ["cleaning service", "bond clean", "carpet clean"],
                "tiler":            ["tiling", "ceramic", "porcelain tile"],
                "plasterer":        ["plaster", "render", "cornice", "drywall"],
                "concreter":        ["concret", "driveway", "footpath", "exposed aggregate"],
                "hvac":             ["air conditioning", "hvac", "refrigeration", "split system"],
            }
            matched_trade = None
            for trade_name, signals in _TRADE_SIGNALS.items():
                if any(sig in lower for sig in signals):
                    matched_trade = trade_name
                    break
            is_trade = matched_trade is not None
            return schema_cls(
                is_match=is_trade,
                matched_trade=matched_trade,
                confidence=0.90 if is_trade else 0.0,
            )

        return None


def get_llm_provider(config: Optional[dict] = None) -> LLMProvider:
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    if gemini_key:
        model = config.get("llm", {}).get("gemini_model", "gemini-3.5-flash-lite") if config else "gemini-3.5-flash-lite"
        return GeminiProvider(api_key=gemini_key, model=model)

    # Check if Ollama is preferred in config
    if config and config.get("llm", {}).get("provider") == "ollama":
        ollama_url = config.get("llm", {}).get("ollama_url", "http://localhost:11434/api/generate")
        ollama_model = config.get("llm", {}).get("ollama_model", "llama3")
        return OllamaProvider(base_url=ollama_url, model=ollama_model)

    # Graceful high-precision fallback
    return RuleBasedFallbackProvider()
