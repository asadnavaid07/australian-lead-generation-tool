from typing import Optional, Dict, Any, List
from datetime import datetime
from pydantic import BaseModel, Field


from pydantic import BaseModel, Field, ConfigDict


class EvidenceCreate(BaseModel):
    field: str
    value: Optional[str] = None
    source_name: str
    source_url: Optional[str] = None
    confidence: float = 1.0


class BusinessBase(BaseModel):
    business_name: str
    trading_name: Optional[str] = None
    abn: Optional[str] = None
    abn_status: Optional[str] = None
    entity_type: Optional[str] = None
    trade: str
    state: str
    suburb: Optional[str] = None
    postcode: Optional[str] = None
    address: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    phone: Optional[str] = None
    phone_valid: bool = False
    website: Optional[str] = None
    website_live: bool = False
    email_published: Optional[str] = None
    email_status: str = "none"  # valid, risky, invalid, none
    founder_name: Optional[str] = None
    founder_role: Optional[str] = None
    founder_source_url: Optional[str] = None
    licence_number: Optional[str] = None
    licence_status: Optional[str] = None
    social_links: Optional[str] = None  # JSON string
    score: int = 0
    tier: str = "Low"  # Premium, Standard, Low


class BusinessCreate(BusinessBase):
    first_seen: Optional[datetime] = None
    last_verified: Optional[datetime] = None


class BusinessRead(BusinessBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    first_seen: datetime
    last_verified: datetime


class FounderExtraction(BaseModel):
    founder_name: Optional[str] = Field(
        default=None,
        description="The real full name of the founder, owner, director, or licensee. NULL if not explicitly stated."
    )
    role: Optional[str] = Field(
        default=None,
        description="Their title or role, e.g. 'Owner', 'Founder', 'Managing Director', 'Master Plumber'. NULL if none."
    )
    evidence_quote: Optional[str] = Field(
        default=None,
        description="Exact verbatim sentence or phrase from the provided text proving the person's identity and role. NULL if none."
    )


class TradeClassification(BaseModel):
    is_match: bool = Field(
        description="True if this business actively provides services matching the target trade."
    )
    matched_trade: Optional[str] = Field(
        default=None,
        description="The specific trade identified."
    )
    confidence: float = Field(
        default=1.0,
        description="Confidence between 0.0 and 1.0"
    )
