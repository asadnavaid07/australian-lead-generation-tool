import os
import sys
import json
import math
import urllib.parse
from datetime import datetime
import pandas as pd
import streamlit as st
import streamlit.components.v1 as components
import pg8000.native
from dotenv import load_dotenv

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from app.export import format_lead_export_row, EXPORT_COLUMNS

load_dotenv()

st.set_page_config(
    page_title="AusLeads Executive Live Intelligence | Neon Postgres",
    page_icon="🇦🇺",
    layout="wide",
    initial_sidebar_state="collapsed",
)

st.markdown("""
<head>
    <meta http-equiv="refresh" content="15">
</head>
<style>
    .main-header {
        font-size: 2.0rem;
        font-weight: 700;
        color: #0f172a;
        margin-bottom: 0.1rem;
    }
    .sub-header {
        font-size: 0.95rem;
        color: #64748b;
        margin-bottom: 1.2rem;
    }
    .metric-box {
        background-color: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 0.75rem 1rem;
        text-align: center;
    }
</style>
""", unsafe_allow_html=True)

def get_pg_connection():
    db_url = os.getenv("DATABASE_URL")
    if not db_url:
        st.error("DATABASE_URL environment variable missing in .env!")
        st.stop()
    parsed = urllib.parse.urlparse(db_url)
    return pg8000.native.Connection(
        user=parsed.username,
        password=parsed.password,
        host=parsed.hostname,
        port=parsed.port or 5432,
        database=parsed.path[1:],
        ssl_context=True,
    )

@st.cache_data(ttl=5)
def fetch_neon_stats():
    pg = get_pg_connection()
    try:
        row = pg.run("""
            SELECT 
                count(*) as total,
                count(*) FILTER (WHERE trust_level IN ('medium', 'high')) as verified_headline,
                count(*) FILTER (WHERE trust_level = 'low' OR trust_level IS NULL) as low_trust,
                count(*) FILTER (WHERE owner_verified = TRUE) as owners_total,
                count(*) FILTER (WHERE owner_verified = TRUE AND (owner_source ILIKE '%abr%' OR owner_source ILIKE '%abn%')) as owners_abn,
                count(*) FILTER (WHERE owner_verified = TRUE AND (owner_source ILIKE '%website%' OR owner_source ILIKE '%llm%' OR owner_source ILIKE '%candidate%')) as owners_website,
                count(*) FILTER (WHERE lead_stage IN ('enriched', 'verified_owner')) as enriched,
                count(*) FILTER (WHERE tier = 'Premium A') as premium_a,
                count(*) FILTER (WHERE tier = 'Premium B') as premium_b,
                count(*) FILTER (WHERE has_mobile = TRUE) as with_mobile,
                count(*) FILTER (WHERE email_published IS NOT NULL AND trim(email_published) != '') as with_email
            FROM businesses;
        """)[0]
        cols = [
            "total", "verified_headline", "low_trust", "owners_total", "owners_abn",
            "owners_website", "enriched", "premium_a", "premium_b", "with_mobile", "with_email"
        ]
        return dict(zip(cols, row))
    finally:
        pg.close()

@st.cache_data(ttl=5)
def fetch_worker_health():
    pg = get_pg_connection()
    try:
        q_row = pg.run("""
            SELECT 
                count(*) FILTER (WHERE status = 'pending') as pending,
                count(*) FILTER (WHERE status = 'leased') as leased,
                count(*) FILTER (WHERE status = 'done') as done,
                count(*) FILTER (WHERE status = 'failed') as failed
            FROM job_queue;
        """)[0]
        workers = pg.run("""
            SELECT worker_name, status, last_heartbeat, 
                   EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - last_heartbeat))::int as seconds_ago
            FROM worker_heartbeats
            ORDER BY last_heartbeat DESC;
        """)
        return {
            "pending": q_row[0],
            "leased": q_row[1],
            "done": q_row[2],
            "failed": q_row[3],
            "workers": workers,
        }
    except Exception:
        return {"pending": 0, "leased": 0, "done": 0, "failed": 0, "workers": []}
    finally:
        pg.close()

@st.cache_data(ttl=5)
def fetch_latest_owners():
    pg = get_pg_connection()
    try:
        rows = pg.run("""
            SELECT o.id, b.business_name, o.display_name, o.role, o.source, o.evidence_quote, o.created_at
            FROM owners o
            JOIN businesses b ON b.id = o.business_id
            ORDER BY o.id DESC
            LIMIT 10;
        """)
        cols = ["id", "business_name", "display_name", "role", "source", "evidence_quote", "created_at"]
        return [dict(zip(cols, r)) for r in rows]
    except Exception:
        return []
    finally:
        pg.close()

@st.cache_data(ttl=5)
def fetch_leads_feed(filter_mode: str = "enriched", page: int = 1, page_size: int = 50):
    pg = get_pg_connection()
    try:
        where_clause = ""
        if filter_mode == "owners":
            where_clause = "WHERE b.owner_verified = TRUE"
        elif filter_mode == "premium":
            where_clause = "WHERE b.tier IN ('Premium A', 'Premium B')"
        elif filter_mode == "enriched":
            where_clause = "WHERE (b.lead_stage IN ('enriched', 'verified_owner') OR b.phone_e164 IS NOT NULL OR b.email_published IS NOT NULL)"

        # Get total count
        count_rows = pg.run(f"SELECT count(*)::int FROM businesses b {where_clause};")
        total_count = count_rows[0][0] if count_rows else 0

        offset = max(0, (page - 1) * page_size)
        rows = pg.run(f"""
            SELECT 
                b.id,
                b.business_name,
                b.lead_stage,
                b.trust_level,
                b.phone_e164,
                b.has_mobile,
                b.email_published,
                b.owner_display_name,
                b.owner_role,
                b.owner_verified,
                b.abn,
                b.trade,
                b.address,
                b.state,
                b.suburb,
                b.postcode,
                b.tier,
                b.score,
                b.source_names::text as all_sources,
                b.website
            FROM businesses b
            {where_clause}
            ORDER BY b.owner_verified DESC, (b.phone_e164 IS NOT NULL) DESC, (b.email_published IS NOT NULL) DESC, b.id DESC
            LIMIT {page_size} OFFSET {offset};
        """)
        cols = [
            "id", "business_name", "lead_stage", "trust_level", "phone", "has_mobile",
            "email", "owner", "owner_role", "owner_verified", "abn", "trade", "address",
            "state", "suburb", "postcode", "tier", "score", "all_sources", "website"
        ]
        return pd.DataFrame([dict(zip(cols, r)) for r in rows]), total_count
    finally:
        pg.close()

# UI Layout
st.markdown('<div class="main-header">🇦🇺 AusLeads Executive Live Intelligence</div>', unsafe_allow_html=True)
st.markdown(f'<div class="sub-header">Connected to <b>Neon Serverless Postgres</b> | Auto-refreshing every 15s | Time: {datetime.now().strftime("%H:%M:%S")}</div>', unsafe_allow_html=True)

stats = fetch_neon_stats()
health = fetch_worker_health()

# Metrics Row 1: Core Leads & Trust
c1, c2, c3, c4, c5, c6 = st.columns(6)
with c1:
    st.metric("Verified Leads (Med/High)", f"{stats['verified_headline']:,}", help="Trust level medium (Google Maps) or high (ABN/Site)")
with c2:
    st.metric("Total in DB", f"{stats['total']:,}")
with c3:
    st.metric("Low Trust Leads", f"{stats['low_trust']:,}", help="Snippets or unverified external sources")
with c4:
    st.metric("Enriched Leads", f"{stats['enriched']:,}")
with c5:
    st.metric("Authentic 04 Mobiles", f"{stats['with_mobile']:,}")
with c6:
    st.metric("Published Emails", f"{stats['with_email']:,}")

# Metrics Row 2: Owner Extraction & Queue
o1, o2, o3, o4, o5, o6 = st.columns(6)
with o1:
    st.metric("Verified Owners Total", f"{stats['owners_total']:,}")
with o2:
    st.metric("Owners via ABN Register", f"{stats['owners_abn']:,}")
with o3:
    st.metric("Owners via Website Crawl", f"{stats['owners_website']:,}")
with o4:
    st.metric("Enrichment Queue Depth", f"{health['pending']:,}")
with o5:
    st.metric("Leased Jobs", f"{health['leased']:,}")
with o6:
    st.metric("Jobs Done", f"{health['done']:,}")

st.markdown("---")

# Worker Health & Controls
h_col, ctrl_col = st.columns([2, 1])
with h_col:
    st.subheader("⚡ Active Worker Health & Heartbeats")
    if health["workers"]:
        w_items = []
        for w in health["workers"]:
            w_name, status, last_seen, sec_ago = w[0], w[1], w[2], w[3]
            icon = "🟢" if sec_ago < 60 else ("🟡" if sec_ago < 180 else "🔴")
            w_items.append(f"{icon} **{w_name}**: {status} (last seen {sec_ago}s ago)")
        st.markdown(" · ".join(w_items))
    else:
        st.info("No active worker heartbeats recorded yet.")

with ctrl_col:
    STATE_FILE_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "engine_state.json")
    def get_engine_state():
        if os.path.exists(STATE_FILE_PATH):
            try:
                with open(STATE_FILE_PATH, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                pass
        return {"paused": False}

    def set_engine_state(paused: bool):
        os.makedirs(os.path.dirname(STATE_FILE_PATH), exist_ok=True)
        with open(STATE_FILE_PATH, "w", encoding="utf-8") as f:
            json.dump({"paused": paused, "updated_at": datetime.now().isoformat()}, f, indent=2)

    current_state = get_engine_state()
    is_paused = current_state.get("paused", False)
    if is_paused:
        st.warning("⏸️ Harvester: PAUSED (zero credits)")
        if st.button("▶️ Resume Harvester"):
            set_engine_state(False)
            st.rerun()
    else:
        st.success("🟢 Harvester: ACTIVE")
        if st.button("⏸️ Pause Harvester"):
            set_engine_state(True)
            st.rerun()

st.markdown("---")

# Latest Owners Found Table
st.subheader("👑 Latest Owners Found (Live Verifications)")
owners_list = fetch_latest_owners()
if owners_list:
    df_owners = pd.DataFrame(owners_list)
    df_owners["created_at"] = df_owners["created_at"].astype(str)
    st.dataframe(
        df_owners[["business_name", "display_name", "role", "source", "evidence_quote", "created_at"]],
        column_config={
            "business_name": "Business Name",
            "display_name": "Verified Owner",
            "role": "Role",
            "source": "Source",
            "evidence_quote": "Verbatim Evidence Quote",
            "created_at": "Found At",
        },
        use_container_width=True,
        hide_index=True,
    )
else:
    st.info("No owners extracted yet. Enrichment worker is currently scanning websites.")

st.markdown("---")

# Lead Feed Table
st.subheader("📋 Lead Intelligence Feed with Source Provenance")
feed_mode = st.radio(
    "Filter Feed:",
    ["👤 Verified Owners Only", "⭐ Contact-Ready (Phones/Emails)", "👑 Premium A & B", "🌐 All Leads"],
    horizontal=True,
    label_visibility="collapsed"
)
mode_dict = {
    "👤 Verified Owners Only": "owners",
    "⭐ Contact-Ready (Phones/Emails)": "enriched",
    "👑 Premium A & B": "premium",
    "🌐 All Leads": "all",
}

# Pagination Controls
p_col1, p_col2, p_col3 = st.columns([2, 1, 1])
with p_col2:
    feed_page_size = st.selectbox("Page Size:", [25, 50, 100, 250], index=1, key="feed_page_size")

# Pre-fetch count or use state
if "feed_page" not in st.session_state:
    st.session_state.feed_page = 1

df_feed, total_feed_count = fetch_leads_feed(
    filter_mode=mode_dict.get(feed_mode, "enriched"),
    page=st.session_state.feed_page,
    page_size=feed_page_size
)

total_feed_pages = max(1, math.ceil(total_feed_count / feed_page_size))
if st.session_state.feed_page > total_feed_pages:
    st.session_state.feed_page = total_feed_pages

with p_col1:
    start_num = (st.session_state.feed_page - 1) * feed_page_size + 1 if total_feed_count > 0 else 0
    end_num = min(st.session_state.feed_page * feed_page_size, total_feed_count)
    st.markdown(f"<div style='padding-top:24px; font-size:0.9rem; color:#475569;'>Showing <b>{start_num:,}–{end_num:,}</b> of <b>{total_feed_count:,}</b> businesses (Page {st.session_state.feed_page} of {total_feed_pages})</div>", unsafe_allow_html=True)

with p_col3:
    nav_c1, nav_c2 = st.columns(2)
    with nav_c1:
        if st.button("◀ Prev", disabled=(st.session_state.feed_page <= 1), use_container_width=True):
            st.session_state.feed_page = max(1, st.session_state.feed_page - 1)
            st.rerun()
    with nav_c2:
        if st.button("Next ▶", disabled=(st.session_state.feed_page >= total_feed_pages), use_container_width=True):
            st.session_state.feed_page = min(total_feed_pages, st.session_state.feed_page + 1)
            st.rerun()

if not df_feed.empty:
    # CSV Export Button (Standardized 9-Column Format)
    export_df = pd.DataFrame(
        [format_lead_export_row(row.to_dict()) for _, row in df_feed.iterrows()],
        columns=EXPORT_COLUMNS,
    )
    csv_bytes = export_df.to_csv(index=False, encoding="utf-8-sig").encode("utf-8-sig")
    st.download_button(
        label="📥 Export Current Feed to CSV",
        data=csv_bytes,
        file_name=f"ausleads_export_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv",
        mime="text/csv",
    )

    rows_html = []
    for _, r in df_feed.iterrows():
        tier_str = str(r["tier"])
        if tier_str == "Premium A":
            tier_badge = '<span style="background-color:#dcfce7; color:#166534; padding:2px 8px; border-radius:4px; font-weight:700; font-size:0.75rem;">⭐ Prem A</span>'
        elif tier_str == "Premium B":
            tier_badge = '<span style="background-color:#e0e7ff; color:#3730a3; padding:2px 8px; border-radius:4px; font-weight:600; font-size:0.75rem;">⚡ Prem B</span>'
        elif tier_str == "Standard":
            tier_badge = '<span style="background-color:#f1f5f9; color:#475569; padding:2px 8px; border-radius:4px; font-size:0.75rem;">Standard</span>'
        else:
            tier_badge = '<span style="background-color:#f8fafc; color:#64748b; padding:2px 6px; border-radius:4px; font-size:0.75rem; border:1px solid #e2e8f0;">Low</span>'

        trust_str = str(r.get("trust_level") or "medium")
        if trust_str == "high":
            trust_badge = '<span style="background-color:#dcfce7; color:#166534; padding:2px 6px; border-radius:4px; font-weight:600; font-size:0.7rem;">HIGH</span>'
        elif trust_str == "medium":
            trust_badge = '<span style="background-color:#f1f5f9; color:#334155; padding:2px 6px; border-radius:4px; font-size:0.7rem;">MED</span>'
        else:
            trust_badge = '<span style="background-color:#fee2e2; color:#991b1b; padding:2px 6px; border-radius:4px; font-size:0.7rem;">LOW</span>'

        phone_val = f"📱 {r['phone']}" if r["has_mobile"] else (f"📞 {r['phone']}" if r["phone"] else "—")
        email_val = f'<a href="mailto:{r["email"]}" style="color:#2563eb; text-decoration:none;">{r["email"]}</a>' if r["email"] else '—'
        owner_val = f"<b>👤 {r['owner']}</b>" if (r["owner"] and r["owner_verified"]) else (f"👤 {r['owner']}" if r["owner"] else "—")
        abn_val = str(r["abn"]) if r["abn"] else "—"
        sources_val = str(r.get("all_sources") or "—").replace("{", "").replace("}", "")
        web_link = f'<a href="{r["website"]}" target="_blank" style="color:#2563eb; text-decoration:none;">Link ↗</a>' if r["website"] else "—"
        biz_name = str(r["business_name"]).replace("<", "&lt;").replace(">", "&gt;")

        row_str = f"""<tr style="border-bottom:1px solid #f1f5f9;">
            <td style="padding:6px 8px;"><code>{r["id"]}</code></td>
            <td style="padding:6px 8px;"><b>{biz_name}</b></td>
            <td style="padding:6px 8px;">{tier_badge}</td>
            <td style="padding:6px 8px;">{trust_badge}</td>
            <td style="padding:6px 8px; white-space:nowrap;">{phone_val}</td>
            <td style="padding:6px 8px;">{email_val}</td>
            <td style="padding:6px 8px; white-space:nowrap;">{owner_val}</td>
            <td style="padding:6px 8px;"><code>{abn_val}</code></td>
            <td style="padding:6px 8px;">{r["trade"] or "—"}</td>
            <td style="padding:6px 8px;">{r.get("suburb") or r.get("state") or "—"}</td>
            <td style="padding:6px 8px;"><small>{sources_val}</small></td>
            <td style="padding:6px 8px;">{web_link}</td>
        </tr>"""
        rows_html.append(row_str)

    tbody_str = "".join(rows_html)
    table_html = f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 0; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 0.82rem; text-align: left; background: #ffffff; }}
  th {{ background-color: #f8fafc; color: #475569; padding: 8px 8px; border-bottom: 2px solid #e2e8f0; font-weight: 600; white-space: nowrap; }}
  td {{ vertical-align: middle; }}
  tr:hover {{ background-color: #f8fafc; }}
</style>
</head>
<body>
<div style="overflow-x: auto; border: 1px solid #e2e8f0; border-radius: 8px;">
<table>
<thead>
<tr>
  <th>ID</th>
  <th>Business Name</th>
  <th>Tier</th>
  <th>Trust</th>
  <th>Phone</th>
  <th>Email</th>
  <th>Owner</th>
  <th>ABN</th>
  <th>Trade</th>
  <th>Location</th>
  <th>All Sources</th>
  <th>Website</th>
</tr>
</thead>
<tbody>
{tbody_str}
</tbody>
</table>
</div>
</body>
</html>"""
    components.html(table_html, height=700, scrolling=True)
else:
    st.info("No leads matching selected filter.")
