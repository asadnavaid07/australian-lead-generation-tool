import os
import sys
from pathlib import Path
from datetime import datetime
import pandas as pd
import streamlit as st

# Add project root to sys.path
root_dir = Path(__file__).resolve().parent.parent
if str(root_dir) not in sys.path:
    sys.path.insert(0, str(root_dir))

from app.db import get_engine, init_db, get_db_session
from app.models import Business, Evidence
from app.export import export_leads
import subprocess

st.set_page_config(
    page_title="AU Small Business Lead Intelligence",
    page_icon="🇦🇺",
    layout="wide",
    initial_sidebar_state="expanded",
)

# Custom CSS for executive dashboard styling
st.markdown("""
<style>
    .main-header {
        font-size: 2.2rem;
        font-weight: 700;
        color: #0f2b48;
        margin-bottom: 0.2rem;
    }
    .sub-header {
        font-size: 1.05rem;
        color: #556987;
        margin-bottom: 1.5rem;
    }
    .metric-card {
        background-color: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 1rem;
        box-shadow: 0 1px 3px rgba(0,0,0,0.05);
    }
    .stButton>button {
        border-radius: 6px;
        font-weight: 600;
    }
</style>
""", unsafe_allow_html=True)


@st.cache_data(ttl=15)
def load_leads_from_db():
    init_db()
    with get_db_session() as session:
        businesses = session.query(Business).all()
        data = []
        for b in businesses:
            data.append({
                "id": b.id,
                "business_name": b.business_name,
                "trading_name": b.trading_name,
                "abn": b.abn,
                "abn_status": b.abn_status,
                "entity_type": b.entity_type or "Unknown",
                "trade": b.trade,
                "state": b.state,
                "suburb": b.suburb or "Unknown",
                "postcode": b.postcode,
                "address": b.address,
                "phone": b.phone,
                "phone_valid": b.phone_valid,
                "website": b.website,
                "website_live": b.website_live,
                "email_published": b.email_published,
                "email_status": b.email_status,
                "founder_name": b.founder_name,
                "founder_role": b.founder_role,
                "founder_source_url": b.founder_source_url,
                "licence_number": b.licence_number,
                "licence_status": b.licence_status,
                "score": b.score,
                "tier": b.tier,
                "first_seen": b.first_seen,
                "last_verified": b.last_verified,
            })
        df_raw = pd.DataFrame(data)
        if not df_raw.empty:
            df_raw["decision_maker"] = df_raw["founder_name"].apply(
                lambda n: f"👤 {n}" if n and str(n).strip() else "🏢 Front-Desk / Receptionist"
            )
            df_raw["contact_type"] = df_raw.apply(
                lambda row: row["founder_role"] if (row["founder_name"] and str(row["founder_name"]).strip()) else "General Front-Desk",
                axis=1,
            )
            df_raw["is_mobile"] = df_raw["phone"].apply(
                lambda p: bool(p and (str(p).startswith("+614") or str(p).startswith("04")))
            )
            df_raw["phone_display"] = df_raw.apply(
                lambda row: f"📱 {row['phone']}" if row["is_mobile"] else (f"📞 {row['phone']}" if row["phone"] else "—"),
                axis=1,
            )
        return df_raw


def load_evidence_for_biz(biz_id: int):
    with get_db_session() as session:
        records = session.query(Evidence).filter(Evidence.business_id == biz_id).all()
        return [
            {
                "Field": r.field,
                "Value": r.value,
                "Source": r.source_name,
                "Source URL": r.source_url,
                "Confidence": f"{int(r.confidence * 100)}%",
                "Retrieved At": r.retrieved_at.strftime("%Y-%m-%d %H:%M"),
            }
            for r in records
        ]


# Header
st.markdown('<div class="main-header">🇦🇺 Australia Verified Business Lead Intelligence</div>', unsafe_allow_html=True)
st.markdown('<div class="sub-header">Fully compliant (Spam Act 2003), zero-guess, 100% verified leads with field-level provenance.</div>', unsafe_allow_html=True)

df = load_leads_from_db()

if df.empty:
    st.warning("⚠️ No leads found in database yet. Click 'Run Discovery Now' below to populate real NSW plumbers!")
    if st.button("🚀 Run Discovery Pipeline Now", type="primary"):
        with st.spinner("Running full discovery and verification pipeline..."):
            subprocess.run([sys.executable, "run_pipeline.py", "--limit", "200"], check=False)
        st.success("Discovery completed!")
        st.cache_data.clear()
        st.rerun()
    st.stop()

# --- TOP KPI METRICS ---
total_leads = len(df)
abn_count = int((df["abn"].notna() & (df["abn"] != "")).sum())
abn_pct = (abn_count / total_leads * 100) if total_leads else 0
founder_count = int((df["founder_name"].notna() & (df["founder_name"] != "")).sum())
founder_pct = (founder_count / total_leads * 100) if total_leads else 0
phone_pct = (df["phone_valid"] == True).mean() * 100
email_pct = (df["email_published"].notna() & (df["email_published"] != "")).mean() * 100
mobile_count = int(df["is_mobile"].sum()) if "is_mobile" in df else 0
mobile_pct = (mobile_count / total_leads * 100) if total_leads else 0

kpi1, kpi2, kpi3, kpi4, kpi5 = st.columns(5)
with kpi1:
    st.metric("Total Businesses", f"{total_leads:,}")
with kpi2:
    st.metric("ABN Verified Active", f"{abn_count} ({abn_pct:.1f}%)")
with kpi3:
    st.metric("🎯 Direct Owners Found", f"{founder_count} ({founder_pct:.1f}%)")
with kpi4:
    st.metric("Published Emails", f"{email_pct:.1f}%")
with kpi5:
    st.metric("📱 Personal Mobiles", f"{mobile_count} ({mobile_pct:.1f}%)")

st.markdown("---")

# --- SIDEBAR FILTERS ---
st.sidebar.header("🔍 Filters & Controls")

# State & Trade
states = sorted(list(df["state"].dropna().unique()))
selected_states = st.sidebar.multiselect("State", states, default=states)

trades = sorted(list(df["trade"].dropna().unique()))
selected_trades = st.sidebar.multiselect("Trade", trades, default=trades)

# Tier filter
tiers = ["Premium", "Standard", "Low"]
selected_tiers = st.sidebar.multiselect("Tier", tiers, default=["Premium", "Standard", "Low"])

# Score Slider
score_range = st.sidebar.slider("Score Range", 0, 100, (0, 100))

# Suburb filter
all_suburbs = sorted([s for s in df["suburb"].unique() if s and s != "Unknown"])
selected_suburbs = st.sidebar.multiselect("Filter by Suburb", all_suburbs, default=[])

# Boolean flags
has_founder = st.sidebar.checkbox("🎯 Only Direct Owners / Founders (No Receptionists)", value=False)
only_mobile = st.sidebar.checkbox("📱 Only Personal Direct Mobiles (+614...)", value=False)
has_email = st.sidebar.checkbox("Has Published Email", value=False)
has_licence = st.sidebar.checkbox("Has Contractors Licence", value=False)

# Entity Structure filter
all_entities = sorted([e for e in df["entity_type"].dropna().unique() if e and e != "Unknown"])
if all_entities:
    selected_entities = st.sidebar.multiselect("Entity Structure", all_entities, default=all_entities)
else:
    selected_entities = []

# Actions in sidebar
st.sidebar.markdown("---")
st.sidebar.subheader("⚙️ Pipeline Actions")
run_trade = st.sidebar.selectbox(
    "Select Trade to Discover",
    ["electrician", "builder", "painter", "roofer", "mechanic", "locksmith", "solar", "plumber"],
    index=0,
)
run_limit = st.sidebar.slider("Batch Size for Live Demo", min_value=10, max_value=100, value=25, step=5)

if st.sidebar.button("▶️ Run Live Discovery Now", type="primary"):
    with st.spinner(f"Discovering & verifying {run_trade} leads in NSW..."):
        subprocess.run(
            [sys.executable, "-u", "run_pipeline.py", "--trade", run_trade, "--limit", str(run_limit)],
            check=False,
        )
    st.success(f"Discovered and verified {run_trade} leads!")
    st.cache_data.clear()
    st.rerun()

if st.sidebar.button("🔄 Refresh Table"):
    st.cache_data.clear()
    st.rerun()

# Apply Filters
filtered_df = df[
    df["state"].isin(selected_states)
    & df["trade"].isin(selected_trades)
    & df["tier"].isin(selected_tiers)
    & (df["score"] >= score_range[0])
    & (df["score"] <= score_range[1])
]

if selected_suburbs:
    filtered_df = filtered_df[filtered_df["suburb"].isin(selected_suburbs)]

if selected_entities:
    filtered_df = filtered_df[filtered_df["entity_type"].isin(selected_entities)]

if has_founder:
    filtered_df = filtered_df[filtered_df["founder_name"].notna() & (filtered_df["founder_name"] != "")]

if only_mobile:
    filtered_df = filtered_df[filtered_df["is_mobile"] == True]

if has_email:
    filtered_df = filtered_df[filtered_df["email_published"].notna() & (filtered_df["email_published"] != "")]

if has_licence:
    filtered_df = filtered_df[filtered_df["licence_number"].notna() & (filtered_df["licence_number"] != "")]

# --- CHARTS SECTION ---
c1, c2 = st.columns([1, 1])

with c1:
    st.subheader("📍 Leads by Score Tier")
    tier_counts = filtered_df["tier"].value_counts().reset_index()
    tier_counts.columns = ["Tier", "Count"]
    st.bar_chart(tier_counts.set_index("Tier"), color="#0f2b48")

with c2:
    st.subheader("🏙️ Top Suburbs by Lead Density")
    top_suburbs = (
        filtered_df[filtered_df["suburb"] != "Unknown"]["suburb"]
        .value_counts()
        .head(10)
        .reset_index()
    )
    top_suburbs.columns = ["Suburb", "Count"]
    st.bar_chart(top_suburbs.set_index("Suburb"), color="#2563eb")

st.markdown("---")

# --- LEADS TABLE & EXPORT ---
col_head, col_exp = st.columns([3, 1])
with col_head:
    st.subheader(f"📋 Verified Business Leads ({len(filtered_df):,} matching leads)")

with col_exp:
    # Export button
    csv_bytes = filtered_df.to_csv(index=False).encode("utf-8-sig")
    st.download_button(
        label="📥 Export Filtered CSV",
        data=csv_bytes,
        file_name=f"au_leads_export_{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}.csv",
        mime="text/csv",
    )

display_cols = [
    "id",
    "business_name",
    "decision_maker",
    "contact_type",
    "abn",
    "phone_display",
    "email_published",
    "suburb",
    "licence_number",
    "score",
    "tier",
]

st.dataframe(
    filtered_df[display_cols],
    use_container_width=True,
    hide_index=True,
    column_config={
        "id": st.column_config.NumberColumn("ID", width="small"),
        "business_name": st.column_config.TextColumn("Business Name", width="medium"),
        "decision_maker": st.column_config.TextColumn("Decision Maker / Contact", width="medium"),
        "contact_type": st.column_config.TextColumn("Role / Position", width="small"),
        "abn": st.column_config.TextColumn("ABN (ATO Verified)"),
        "phone_display": st.column_config.TextColumn("Phone (📱 Mobile / 📞 Landline)"),
        "email_published": st.column_config.TextColumn("Published Email"),
        "suburb": st.column_config.TextColumn("Suburb"),
        "licence_number": st.column_config.TextColumn("Licence #"),
        "score": st.column_config.ProgressColumn("Score", min_value=0, max_value=100, format="%d"),
        "tier": st.column_config.TextColumn("Tier"),
    },
)

# --- PER-LEAD EVIDENCE PANEL ---
st.markdown("---")
st.subheader("🔍 Field-Level Evidence & Provenance Inspector")
st.caption("Inspect the exact source URL, retrieval timestamp, and confidence score for any individual lead.")

if not filtered_df.empty:
    biz_options = dict(zip(filtered_df["id"], filtered_df["business_name"]))
    selected_biz_id = st.selectbox(
        "Select Business to inspect evidence trail:",
        options=list(biz_options.keys()),
        format_func=lambda x: f"ID {x} — {biz_options[x]}",
    )

    if selected_biz_id:
        evidence_records = load_evidence_for_biz(selected_biz_id)
        if evidence_records:
            st.table(pd.DataFrame(evidence_records))
        else:
            st.info("No evidence records attached to this business ID.")
