# 🇦🇺 Australian Business Lead Intelligence System (`au-leads`)

A fully automated, 100% free, compliant lead-generation and data-enrichment platform engineered specifically for Australian small businesses (starting with licensed plumbers in New South Wales).

Every lead is **strictly real**, traceable to public government or association registers, verified across DNS/MX and telecommunications standards, and enriched with verified founder/owner intelligence.

---

## 🛡️ Core Principles & Hard Constraints

1. **Zero Paid Services**: Relies strictly on official public government data, OpenStreetMap/Overpass, official trade associations (Master Plumbers NSW), free-tier LLMs (Google Gemini free tier), and open-source packages.
2. **Zero Fake or LLM-Invented Data**: If a piece of data is not found, the field remains `NULL`. Every single field retains provenance in the `evidence` table, recording its source name, exact source URL, confidence score, and timestamp.
3. **Australian Spam Act 2003 Compliance**: Only emails published on the business's own website or verified directory listing are captured. Email guessing/permutations are strictly forbidden. Suppression lists (`data/suppression.txt` and `suppression` table) are automatically enforced at export.
4. **Polite Crawling & Rate-Limiting**: Max 1 request/second per domain, descriptive User-Agent, robots.txt adherence, and exponential backoff retry.

---

## 🏗️ Architecture & Pipeline Flow

```
+-----------------------------------------------------------------------------------------+
|                                     au-leads PIPELINE                                   |
+-----------------------------------------------------------------------------------------+
       |
       v
 [1. DISCOVERY] -------> OpenStreetMap Overpass (NSW geographic bounding-box tiles)
                         + Master Plumbers Association NSW Official Directory
       |
       v
 [2. RESOLVE] ---------> Entity Matching (E.164 phone, domain, RapidFuzz token match + geo)
                         Consolidates into golden records & preserves provenance evidence
       |
       v
 [3. ABN VERIFY] ------> Australian Business Register (ABR) Lookup Web Service
                         Fuzzy name >= 0.88 + state/postcode match + active status check
       |
       v
 [4. ENRICH] ----------> Polite Multi-Page Crawler (Homepage, About, Contact, Team)
                         Extracts published emails, AU phones, and social links
       |
       v
 [5. FOUNDER EXTRACT] -> Abstracted LLM Layer (Google Gemini free tier / local Ollama)
                         Extracts owner/founder with strict verbatim evidence quote check
       |
       v
 [6. VERIFY] ----------> Email syntax + DNS MX record verification + catch-all heuristic
                         Phone E.164 normalization + NSW Fair Trading licence validation
       |
       v
 [7. SCORE & TIER] ----> Multi-factor scoring (0-100) -> Premium (>=70), Standard, Low
       |
       v
 [8. EXPORT] ----------> Suppressed CSV & XLSX exports with full evidence audit trail
```

---

## ⏱️ Setup in Under 10 Minutes

### 1. Prerequisites
- **Python 3.11+** installed
- Windows, macOS, or Linux

### 2. Clone and Install Dependencies
```bash
# Clone the repository
git clone https://github.com/your-username/au-leads.git
cd au-leads

# Install required packages
pip install -r requirements.txt
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Edit `.env`:
```ini
# Google Gemini API Key (Free tier from https://aistudio.google.com)
GEMINI_API_KEY=your_gemini_api_key_here

# ABN Lookup Web Services GUID (Free from https://abr.business.gov.au/web-services)
ABN_GUID=your_abn_guid_here

# Optional: custom database URL (defaults to SQLite: sqlite:///data/leads.db)
DATABASE_URL=sqlite:///data/leads.db

# Log level (INFO, DEBUG, WARNING, ERROR)
LOG_LEVEL=INFO
```

> **Note on Free Keys**:
> - If `ABN_GUID` is omitted, the pipeline gracefully skips the ABN verification stage with a clear log message, ensuring **zero fake data** is fabricated.
> - If `GEMINI_API_KEY` is omitted, the founder extraction stage falls back to a high-precision regex parser.

---

## 🚀 Running the Pipeline

To run the complete 8-stage pipeline from discovery through export:
```bash
python run_pipeline.py --state NSW --trade plumber --limit 200
```

### Command Line Options:
- `--state`: Australian state code (default: `NSW`)
- `--trade`: Trade category (default: `plumber`, configurable in `config.yaml`)
- `--limit`: Target raw lead volume (default: `200`)
- `--config`: Path to custom configuration YAML (default: `config.yaml`)

The pipeline will print:
1. Stage-by-stage execution progress.
2. Deduplication statistics.
3. Verification results (Email MX, Phone E.164, Licence).
4. Complete field-level data fill-rate audit.
5. 10 sample **Premium Leads** with their complete evidence provenance trail.
6. Exported CSV and Excel file locations in `exports/`.

---

## 📊 Streamlit Dashboard (Client Interface)

Launch the interactive executive dashboard:
```bash
streamlit run dashboard/app.py
```

### Dashboard Features:
- **KPI Metrics**: Total businesses, % ABN-verified, % published emails, % founder identified, Premium lead count.
- **Dynamic Filters**: State, Suburb, Trade, Score range slider, Tier, "Has Founder", "Has Email", "Has Licence".
- **Visual Analytics**: Top suburbs by lead density chart & Leads by score tier distribution.
- **Interactive Leads Table**: Filter, sort, and inspect verified records.
- **Field-Level Evidence Inspector**: Select any business ID to see the verbatim provenance for every field (source URL, source name, timestamp, confidence score).
- **One-Click Export**: Export filtered views directly to CSV.
- **One-Click Discovery**: Trigger on-demand discovery directly from the web interface.

---

## ⏰ Automation & Scheduler

The automated scheduler (`scheduler.py`) manages recurring background operations:
```bash
python scheduler.py
```

### Scheduled Cron Tasks:
1. **Nightly Discovery Batch** (`02:00 AM`): Processes the next pending geographic tile from the `discovery_queue` database table to systematically expand national coverage within free API rate limits.
2. **Weekly Re-Verification** (Sundays `03:00 AM`): Re-verifies records older than 60 days (tests website live status, re-validates DNS MX records, recalculates scores).
3. **Weekly Automated Export** (Mondays `06:00 AM`): Generates dated CSV and XLSX exports to `exports/` applying suppression filters.

To run a single immediate scheduler cycle:
```bash
python scheduler.py --now
```

---

## 🧪 Running the Unit Tests

Execute the comprehensive test suite:
```bash
python -m pytest tests/ -v
```

### Test Coverage:
- `tests/test_entity_match.py`: Verifies phone matching (E.164), domain matching, fuzzy name + postcode similarity, and evidence preservation during merges.
- `tests/test_scoring.py`: Verifies the 0-100 scoring model, point allocations, and tier assignments.
- `tests/test_phone_verify.py`: Validates AU mobile, landline, and toll-free normalization, and multi-source confirmation counting.
- `tests/test_founder_extract.py`: Validates strict verbatim evidence quote verification and rejection of hallucinated LLM quotes.

---

## 🗄️ Database Schema & Provenance Model

The relational schema is implemented in SQLAlchemy (compatible with both local SQLite and PostgreSQL):

### `businesses` Table
- `id`: Unique lead identifier
- `business_name`, `trading_name`
- `abn`, `abn_status`, `entity_type`
- `trade`, `state`, `suburb`, `postcode`, `address`
- `lat`, `lon`
- `phone`, `phone_valid` (Boolean)
- `website`, `website_live` (Boolean)
- `email_published`, `email_status` (`valid`, `risky`, `invalid`, `none`)
- `founder_name`, `founder_role`, `founder_source_url`
- `licence_number`, `licence_status`
- `social_links` (JSON string)
- `score` (0-100), `tier` (`Premium`, `Standard`, `Low`)
- `first_seen`, `last_verified`

### `evidence` Table (Field-Level Provenance)
- `id`: Primary key
- `business_id`: Foreign key referencing `businesses.id`
- `field`: The specific field being evidenced (e.g., `phone`, `email_published`, `founder_name`, `licence_number`)
- `value`: The raw confirmed value
- `source_name`: Data collector identifier (`masterplumbers_nsw`, `osm_overpass`, `website_crawler`, `abn_lookup`, `llm_founder_extract`)
- `source_url`: Verifiable public URL where the data point was observed
- `retrieved_at`: UTC timestamp of extraction
- `confidence`: Confidence score (0.0 to 1.0)

### `suppression` Table
- `id`: Primary key
- `identifier`: Suppressed email, domain, or phone
- `reason`: Justification for suppression
- `added_at`: Timestamp

---

## 💯 Lead Quality Scoring Model (0 - 100)

| Factor | Weight | Verification Method |
|---|---|---|
| **Active & Matching ABN** | `+25` | ABN Lookup web service fuzzy match >= 0.88 + state/postcode match + active status |
| **Published Email Valid** | `+20` | Published on site/listing + valid syntax + DNS MX confirmed (non-risky) |
| **Contractors Licence Confirmed** | `+15` | Valid NSW Fair Trading contractor licence format / register match |
| **Phone Verified (2+ Sources)** | `+15` | Normalized E.164 confirmed across 2 or more independent sources |
| **Live Business Website** | `+10` | HTTP 200 response and verified not a parked/expired domain |
| **Trade Keyword on Site** | `+10` | Specific plumbing/trade terminology confirmed on site text |
| **Founder/Owner Identified** | `+5` | Real human founder/owner extracted with verbatim proof quote |

### Lead Tiers:
- **Premium**: Score $\ge 70$
- **Standard**: Score $45 - 69$
- **Low**: Score $< 45$

---

## 🚀 24/7 Deployment & Portability Guide (Linux VPS & Windows)

The system is engineered to be 100% portable across Windows local machines and Linux cloud VPS servers (Ubuntu/Debian) with zero Windows-specific paths, environment-variable-only configuration, and non-blocking background daemons.

### Option A: Linux VPS via Docker Compose (Recommended)

1. **Clone repository on your VPS:**
   ```bash
   git clone https://github.com/your-username/lead-generation-agent.git /opt/leadgen
   cd /opt/leadgen
   ```
2. **Configure `.env`:**
   ```bash
   cp .env.example .env
   nano .env
   ```
   Add your `DATABASE_URL` (Neon Postgres) and `GEMINI_API_KEY`.
3. **Launch with Docker Compose:**
   ```bash
   docker compose up -d --build
   ```
4. **Monitor health:**
   ```bash
   docker compose ps
   docker compose logs -f dashboard
   ```
   Dashboard is live on `http://<your-vps-ip>:8501`.

---

### Option B: Linux VPS via Native Systemd Services

If running directly on Ubuntu/Debian with Python 3.12:

1. **Create Streamlit Dashboard Service (`/etc/systemd/system/leadgen-dashboard.service`):**
   ```ini
   [Unit]
   Description=Australian Lead Generation Dashboard
   After=network.target

   [Service]
   Type=simple
   User=www-data
   WorkingDirectory=/opt/leadgen
   EnvironmentFile=/opt/leadgen/.env
   ExecStart=/usr/local/bin/streamlit run dashboard/app.py --server.port 8501 --server.address 0.0.0.0 --server.headless true
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=multi-user.target
   ```

2. **Create Enrichment Worker Service (`/etc/systemd/system/leadgen-enricher.service`):**
   ```ini
   [Unit]
   Description=Lead Enrichment & Owner Finding Worker
   After=network.target

   [Service]
   Type=simple
   User=www-data
   WorkingDirectory=/opt/leadgen
   EnvironmentFile=/opt/leadgen/.env
   ExecStart=/usr/bin/python3 scripts/enrichment_worker.py
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=multi-user.target
   ```

3. **Enable and Start Services:**
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now leadgen-dashboard leadgen-enricher
   sudo systemctl status leadgen-dashboard leadgen-enricher
   ```

---

### Option C: Windows 10/11 Local Run

Double click or run `run_system.bat` from PowerShell / Command Prompt:
```bat
.\run_system.bat
```
This automatically verifies dependencies, initializes the database, and launches the supervisor and Streamlit dashboard in headless mode.

