from datetime import datetime
from sqlalchemy import (
    Column,
    Integer,
    String,
    Float,
    Boolean,
    Text,
    DateTime,
    ForeignKey,
    Index,
)
from sqlalchemy.orm import declarative_base, relationship

Base = declarative_base()


class Business(Base):
    __tablename__ = "businesses"

    id = Column(Integer, primary_key=True, autoincrement=True)
    business_name = Column(String(255), nullable=False, index=True)
    trading_name = Column(String(255), nullable=True)
    abn = Column(String(20), nullable=True, index=True)
    abn_status = Column(String(50), nullable=True)
    entity_type = Column(String(100), nullable=True)
    trade = Column(String(100), nullable=False, index=True)
    state = Column(String(20), nullable=False, index=True)
    suburb = Column(String(100), nullable=True, index=True)
    postcode = Column(String(10), nullable=True, index=True)
    address = Column(Text, nullable=True)
    lat = Column(Float, nullable=True)
    lon = Column(Float, nullable=True)
    phone = Column(String(50), nullable=True, index=True)
    phone_valid = Column(Boolean, default=False)
    website = Column(String(500), nullable=True)
    website_live = Column(Boolean, default=False)
    email_published = Column(String(255), nullable=True)
    email_status = Column(String(20), default="none")  # valid, risky, invalid, none
    founder_name = Column(String(255), nullable=True)
    founder_role = Column(String(255), nullable=True)
    founder_source_url = Column(String(500), nullable=True)
    licence_number = Column(String(100), nullable=True)
    licence_status = Column(String(50), nullable=True)
    social_links = Column(Text, nullable=True)  # JSON-encoded dictionary
    score = Column(Integer, default=0, index=True)
    tier = Column(String(20), default="Low", index=True)  # Premium A, Premium B, Standard, Low
    has_mobile = Column(Boolean, default=False, index=True)
    owner_verified = Column(Boolean, default=False, index=True)
    first_seen = Column(DateTime, default=datetime.utcnow)
    last_verified = Column(DateTime, default=datetime.utcnow)

    evidence_records = relationship(
        "Evidence", back_populates="business", cascade="all, delete-orphan"
    )

    __table_args__ = (
        Index("idx_biz_phone_state", "phone", "state"),
        Index("idx_biz_name_postcode", "business_name", "postcode"),
    )


class Evidence(Base):
    __tablename__ = "evidence"

    id = Column(Integer, primary_key=True, autoincrement=True)
    business_id = Column(Integer, ForeignKey("businesses.id", ondelete="CASCADE"), index=True)
    field = Column(String(50), nullable=False)
    value = Column(Text, nullable=True)
    source_name = Column(String(100), nullable=False)
    source_url = Column(Text, nullable=True)
    retrieved_at = Column(DateTime, default=datetime.utcnow)
    confidence = Column(Float, default=1.0)

    business = relationship("Business", back_populates="evidence_records")


class Suppression(Base):
    __tablename__ = "suppression"

    id = Column(Integer, primary_key=True, autoincrement=True)
    identifier = Column(String(255), unique=True, index=True, nullable=False)  # email, phone, domain
    reason = Column(String(255), nullable=True)
    added_at = Column(DateTime, default=datetime.utcnow)


class DiscoveryQueue(Base):
    __tablename__ = "discovery_queue"

    id = Column(Integer, primary_key=True, autoincrement=True)
    tile_name = Column(String(100), nullable=False)
    state = Column(String(20), nullable=False)
    trade = Column(String(50), nullable=False)
    bbox = Column(String(100), nullable=False)  # "min_lat,min_lon,max_lat,max_lon"
    status = Column(String(20), default="pending")  # pending, in_progress, completed, failed
    leads_found = Column(Integer, default=0)
    last_run_at = Column(DateTime, nullable=True)
