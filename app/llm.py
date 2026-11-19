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
        # Support single key or comma-separated pool via GEMINI_API_KEY / GEMINI_API_KEYS
        raw_keys = []
        if api_key:
            raw_keys.append(api_key)
        env_single = os.getenv("GEMINI_API_KEY", "").strip()
        if env_single:
            raw_keys.append(env_single)
        env_pool = os.getenv("GEMINI_API_KEYS", "").strip()
        if env_pool:
            raw_keys.extend([k.strip() for k in env_pool.split(",") if k.strip()])
        
        # Deduplicate while preserving order
        self.api_keys = list(dict.fromkeys(raw_keys))
        self.model = model
        self._warned = False
        # Track exhausted keys and when they can be tried again
        self.key_exhausted_until: dict = {}
        self.clients: dict = {}

        for k in self.api_keys:
            try:
                from google import genai
                self.clients[k] = genai.Client(api_key=k)
            except Exception as e:
                logger.warning(f"Could not initialize google.genai client for key {k[:8]}...: {e}")

    def is_configured(self) -> bool:
        return bool(self.clients)

    def generate_json(self, prompt: str, schema_cls: Type[T]) -> Optional[T]:
        if not self.is_configured():
            if not self._warned:
                logger.warning("No valid GEMINI_API_KEY configured. LLM extraction will fallback gracefully.")
                self._warned = True
            return None

        # Request strict JSON from Gemini
        system_instruction = (
            f"You are a strict data extraction system. Return ONLY valid JSON matching this schema:\n"
            f"{json.dumps(schema_cls.model_json_schema())}\n"
            f"If information is missing, use null. Never guess or hallucinate."
        )

        models_to_try = [self.model, "gemini-3.5-flash"]
        models_to_try = list(dict.fromkeys(models_to_try))

        now = time.time()
        # Find available keys that are not in cooldown
        available_keys = [k for k in self.api_keys if k in self.clients and now >= self.key_exhausted_until.get(k, 0.0)]
        if not available_keys:
            # All keys are currently exhausted / cooling down
            return None

        for key in available_keys:
            client = self.clients[key]
            for mod in models_to_try:
                try:
                    _gemini_rate_wait()
                    response = client.models.generate_content(
                        model=mod,
                        contents=f"{system_instruction}\n\nTask:\n{prompt}",
                    )
                    if response and response.text:
                        raw_text = response.text.strip()
                        clean_json = re.sub(r"^```(?:json)?\s*", "", raw_text, flags=re.I)
                        clean_json = re.sub(r"\s*```$", "", clean_json)
                        data = json.loads(clean_json)
                        return schema_cls.model_validate(data)
                except Exception as me:
                    err_str = str(me)
                    # 403 PERMISSION_DENIED: Free tier disabled or billing required for this project
                    if "403" in err_str or "PERMISSION_DENIED" in err_str:
                        logger.warning(f"[GEMINI KEY #{self.api_keys.index(key)+1} {key[:8]}...] Permission denied / billing required. Marking disabled.")
                        self.key_exhausted_until[key] = time.time() + 86400  # 24h
                        break
                    # Daily quota exhaustion
                    elif "per day limit exceeded" in err_str.lower() or "quotafailure" in err_str.lower():
                        logger.warning(f"[GEMINI KEY #{self.api_keys.index(key)+1} {key[:8]}...] Daily 500 quota exceeded. Rotating to next key...")
                        self.key_exhausted_until[key] = time.time() + 3600
                        break
                    # Short-term 429 rate limit
                    elif "429" in err_str or "resource_exhausted" in err_str.lower():
                        self.key_exhausted_until[key] = time.time() + 60
                        break
                    continue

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
