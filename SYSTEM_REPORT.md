# Technical Audit & System Report: Australian Business Lead Intelligence System (`au-leads`)

**Date of Audit:** November 9, 2026  
**Repository Working Directory:** `c:\Users\muham\Desktop\aus\lead-generation-agent`  
**Scope:** Complete read-only audit of actual production code, database state, collectors, heuristics, automation, and test suites.  
**Guiding Mandate:** Report strictly what the code **actually does**, not what comments or documentation claim it was meant to do.

---

## 1. DATA SOURCES

| Source | What It Returns (Actual) | How It Is Called | Rate Limits / Quotas | Free? | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Master Plumbers Association NSW** | Member directory listings: business name, phone, email, website URL, physical address, contractor licence number. | HTTP GET to `https://masterplumbers.com.au/directory/` (pagination 1–30) parsed via BeautifulSoup (`app/collectors/master_plumbers.py`). | Polite delay (`rate_limit_sec=0.2`), 6-8 worker threads via `ThreadPoolExecutor`. | Yes (Public web scraping). | **Working.** Successfully parses member listings, but restricted to ~150-200 total members in NSW. |
| **OpenStreetMap / Overpass API** | Geographic nodes/ways tagged with trade keys (`craft=plumber`, etc.), containing business name, phone, website, and street address. | HTTP POST with Overpass QL query string to public interpreter mirrors (`https://overpass-api.de/api/interpreter`, etc.) via `app/collectors/osm_overpass.py`. | Server-enforced slot limits. Public servers return HTTP 429 when throttled. Code has a 1.0s sleep between tiles. | Yes. | **Partially Degraded / Broken.** `fetch_tile()` enforces a tight `httpx.Timeout(4.0, read=3.0)`. Overpass queries regularly exceed 3s, causing timeouts. The collector falls back to 15 hardcoded mock/fallback nodes in code (`lines 230–280`). |
| **ABN Lookup Live Service (ABR API)** | Official ABN, entity name, entity type, ABN status, state, postcode. | HTTP GET with callback wrapper to `https://abr.business.gov.au/json/MatchingNames.aspx` (`app/collectors/abn_lookup.py`). | Requires `ABN_GUID` issued by the ATO. Rate limit determined by ATO terms. | Yes (Free registration required). | **Fallback Mode Only.** No `ABN_GUID` is configured in `.env`. Code falls back to `search_public_web()` scraping `abr.business.gov.au/Search/ResultsActive`. |
| **ABN Public Web Search (Scraper Fallback)** | ABN, entity name, entity type, location, and owner name for Sole Traders. | HTTP GET to `https://abr.business.gov.au/Search/ResultsActive?SearchText=...` followed by GET to `https://abr.business.gov.au/ABN/View?id=...`. | No official quota, but subject to IP-level throttling / CAPTCHA on high volume. | Yes. | **Working.** Successfully verified ABNs and Sole Trader owners for current leads. |
| **ABN Bulk Extract** | *Expected:* 8M+ business records from Australian government bulk XML/ZIP dumps. | **NOT IMPLEMENTED.** No file, script, parser, or database table exists in the repository for bulk extract ingestion. | N/A | Yes (data.gov.au) | **Does Not Exist.** 0% implemented. |
| **NSW Licence Register** | *Expected:* Live verification of contractor licence validity from Service NSW / Fair Trading. | Code performs HTTP GET to `https://verify.licence.nsw.gov.au/home` (`app/collectors/licence_nsw.py`). | None enforced by code. | Yes. | **Mocked / Ineffective.** Does not query any licence verification search API. If the homepage returns HTTP 200, any regex-passing licence string (`^[A-Z]{0,3}\d{4,10}[A-Z]?$`) is stamped as `"Current"` with 0.95 confidence. |
| **Serper (Google Search & Maps API)** | Google organic search snippets and Google Local Places (name, phone, address, website, rating, CID). | HTTP POST with JSON payload to `https://google.serper.dev/search` and `https://google.serper.dev/maps` (`app/collectors/facebook_lead_collector.py`). | Free tier grants 2,500 total one-time query credits upon registration. | Freemium (Paid after 2,500 queries). | **Blocked / Missing Key.** `SERPER_API_KEY` is not present in `.env`. All collector methods immediately return `[]`. Unit test `test_fb_search_leads_returns_valid_structure` fails due to this. |
| **Website Crawling** | Raw HTML text, emails (`mailto:` and regex), phones, and social links. | Direct HTTP GET using `httpx.Client` to homepage and internal links matching keywords `["about", "contact", "team"]` (`app/enrich/website_crawler.py`). | Polite throttling (`rate_limit_per_domain_sec=0.5`), max 2–4 pages per site, timeout 6–8s. | Yes. | **Working.** High success rate for reachable Australian trade domains. |
| **LLM (Gemini / Ollama / Fallback)** | Structured JSON (`FounderExtraction`) containing `founder_name`, `role`, and `evidence_quote`. | Google Gemini API (`models.generate_content`), local Ollama REST endpoint, or `RuleBasedFallbackProvider` (`app/llm.py`). | Gemini Free Tier allows 15 RPM. Ollama is unmetered local. | Freemium / Free. | **Working via Fallback.** With `GEMINI_API_KEY` absent from `.env`, calls route seamlessly to `RuleBasedFallbackProvider` regex extraction. |

---

## 2. PIPELINE FLOW (END-TO-END)

The full discovery-to-export execution pipeline is implemented across 8 distinct stages in `run_pipeline.py:run_pipeline`:

```
[Raw Discovery] ---> [Resolve & Dedup] ---> [ABN Verify] ---> [Website Crawl]
      Stage 1                Stage 2             Stage 3           Stage 4
         |
         v
[Founder Extract] -> [Verify Contacts] -> [Score & Tier] -> [DB Persist & Export]
      Stage 5                Stage 6             Stage 7           Stage 8
```

1. **Stage 1: Discovery**
   - **File:** `run_pipeline.py` (lines 63–155)
   - **Functions:**
     - Parallel execution via `ThreadPoolExecutor(max_workers=2)`:
       - Thread A: `FacebookLeadCollector.search_leads()` (`app/collectors/facebook_lead_collector.py:319`).
       - Thread B: `MasterPlumbersCollector.collect()` (`app/collectors/master_plumbers.py:219`) if trade is plumbing; otherwise `ABRDiscoveryCollector.collect()` (`app/collectors/abr_discovery.py:172`).
     - Backfill: `OSMOverpassCollector.collect()` (`app/collectors/osm_overpass.py:192`) across bounding-box tiles until `target_raw_count` is reached.

2. **Stage 2: Resolve & Deduplicate**
   - **File:** `app/resolve/entity_match.py`
   - **Function:** `resolve_and_deduplicate(raw_discovered)` (line 171)
   - Iterates through the list of raw discovered dictionaries. Compares each candidate against accumulated golden records using `calculate_match_score()` (phone match, domain match, ABN match, or RapidFuzz name + suburb/postcode match). Merges non-null fields and preserves evidence chains via `merge_two_records()`.

3. **Stage 3: ABN Verification**
   - **File:** `app/collectors/abn_lookup.py`
   - **Function:** `verify_business_abn()` (line 246) called concurrently across golden records using `ThreadPoolExecutor(max_workers=6)`.
   - Strips corporate suffixes, queries ABR public search, evaluates fuzzy similarity (`min_similarity=0.85`), verifies state/postcode, and extracts active ABN and legal entity type. If the entity is a Sole Trader, extracts the owner name.

4. **Stage 4: Website Crawling & Contact Enrichment**
   - **File:** `app/enrich/website_crawler.py` & `app/collectors/licence_nsw.py`
   - **Function:** `WebsiteCrawler.crawl_site()` (`app/enrich/website_crawler.py:54`) called via `ThreadPoolExecutor(max_workers=10)`.
   - Requests homepage, finds about/contact internal links, scrapes up to 4 pages, extracts emails and phones.
   - Also calls `extract_licence_from_text()` (`app/collectors/licence_nsw.py:96`) to regex-scrape contractor licence numbers directly from page text.

5. **Stage 5: Founder Extraction**
   - **File:** `app/enrich/founder_extract.py` & `app/llm.py`
   - **Function:** `FounderExtractor.extract_founder()` (`app/enrich/founder_extract.py:35`) called via `ThreadPoolExecutor(max_workers=6)`.
   - Passes truncated About text (`[:4000]`) to the active LLM provider (`GeminiProvider` or `RuleBasedFallbackProvider`). Enforces strict verbatim quote presence in the source text via `verify_quote_in_text()`.

6. **Stage 6: Multi-Factor Verification**
   - **Files:** `app/verify/email_verify.py`, `app/verify/phone_verify.py`, `app/verify/website_verify.py`, `app/collectors/licence_nsw.py`
   - **Function:** `run_pipeline.py:_verify_worker()` (line 387) called via `ThreadPoolExecutor(max_workers=12)`:
     - `verify_email_status()`: validates syntax and queries Google Public DNS over HTTPS (`https://dns.google/resolve`) for MX records; classifies generic mailboxes (`info@`, `admin@`) as `"risky"`.
     - `verify_phone_number()`: normalizes via Google's `phonenumbers` library to E.164 and classifies into mobile (`+614...`) vs landline.
     - `verify_trade_keyword_present()`: checks crawled site text against trade keyword lists.
     - `NSWLicenceChecker.verify_licence()`: validates licence regex and marks status as `"Current"`.

7. **Stage 7: Scoring & Tier Assignment**
   - **File:** `app/scoring.py`
   - **Function:** `calculate_lead_score()` (line 5)
   - Calculates weighted score (0–100) based on active ABN (+25), confirmed licence (+15), valid email (+20), phone verification (+15), live website (+10), trade keywords (+10), and founder name (+5). Assigns tiers:
     - **Premium:** Score $\ge 70$ OR authentic AU mobile number (`+614...`).
     - **Standard:** $45 \le \text{Score} < 70$.
     - **Low:** $\text{Score} < 45$.

8. **Stage 8: Persistence & Export**
   - **Files:** `app/db.py` & `app/export.py`
   - **Functions:**
     - `get_db_session()`: Persists or updates `Business` and `Evidence` records in SQLite.
     - `export_leads()` (`app/export.py:72`): Filters out Low tier by default, suppresses records listed in `data/suppression.txt` or the `suppression` table, and writes dated CSV and XLSX files to `exports/`.

---

## 3. OWNER / FOUNDER EXTRACTION LOGIC

The system obtains owner and founder names via three distinct pathways:

```
                      +-----------------------------+
                      |   Founder Discovery Logic   |
                      +-----------------------------+
                                     |
         +---------------------------+---------------------------+
         |                                                       |
         v                                                       v
+-----------------------+                               +-----------------------+
|  ABR / ABN Pathway    |                               | Website Text Pathway  |
| (Individual / Sole    |                               | (LLM or Regex Engine) |
|      Trader)          |                               +-----------------------+
+-----------------------+                                           |
         |                                         +----------------+----------------+
         v                                         |                                 |
1. Check entity_type:                              v                                 v
   "individual" or "sole trader"        [Gemini / Ollama LLM]             [Rule-Based Fallback]
2. Parse legal_entity_name:             - Prompt with Pydantic schema     - Strict regex patterns
   "SURNAME, FIRST M" ->                - Verbatim evidence quote check   - Stop-word token filter
   "First M Surname"                    - Non-person business filter      - Role deduction
3. Assign role:
   "Sole Proprietor / Legal Owner"
```

### A. From ABN Data (`app/collectors/abn_lookup.py` & `app/collectors/abr_discovery.py`)
- **Rules:** The system inspects the `entity_type` field returned by the ABR view page (`https://abr.business.gov.au/ABN/View?id=...`). If and only if the string contains `"individual"` or `"sole trader"`, it reads the `legal_entity_name`.
- **Parsing:** Australian legal names for individuals on the register are formatted as `SURNAME, FIRSTNAME MIDDLENAME`. The code splits on `,` and reformats: `f"{parts[1]} {parts[0]}".title()`.
- **Role Assigned:** Hardcoded to `"Sole Proprietor / Legal Owner"`.
- **Evidence Stored:** Stored in `evidence` table with `field="founder_name"`, `source_name="abr_sole_trader_registry"`, `confidence=1.0`.
- **Known Failure Cases:**
  1. Pty Ltd and Limited Companies: Incorporated entities do not expose directors on the public ABR web lookup; the legal entity name is the company name (e.g. `WARNER'S BAY PLUMBING PTY LTD`). The parser correctly ignores companies, leaving `founder_name` as `NULL`.
  2. Family Partnerships & Discretionary Trusts: The ABR lists trustees or partners (e.g., `THE TRUSTEE FOR THE SMITH FAMILY TRUST`). These are not parsed, leaving the founder field `NULL`.

### B. From Website Text (`app/enrich/founder_extract.py` & `app/llm.py`)
- **LLM Mode (`GeminiProvider` / `OllamaProvider`):**
  - Sends the first 4,000 characters of the About/Team page text to the LLM with a strict JSON schema prompt requiring `founder_name`, `role`, and `evidence_quote`.
  - **Evidence Validation (`verify_quote_in_text`):** Compares `evidence_quote` against the source text. Verifies verbatim normalized substring match; falls back to fuzzy `fuzz.partial_ratio(quote, text) >= 92.0`. If quote verification fails, the extraction is discarded as an LLM hallucination.
  - **Business-Word Exclusion:** Rejects any extracted name containing corporate suffixes or trade words (`pty`, `ltd`, `plumbing`, `electrical`, `solutions`, `group`, etc.).
- **Rule-Based Fallback Mode (`RuleBasedFallbackProvider`):**
  - Triggered when no LLM API key is present.
  - Uses 3 case-sensitive regex patterns:
    1. `r"(?i:\b(?:founded|established|started)\s+by\s+)([A-Z][a-z]{2,15}(?:\s+[A-Z][a-z]{2,15}){1,2})"`
    2. `r"(?i:\b(?:owner|founder|director|managing director|licensee)\s*[:,]?\s+)([A-Z][a-z]{2,15}(?:\s+[A-Z][a-z]{2,15}){1,2})"`
    3. `r"([A-Z][a-z]{2,15}(?:\s+[A-Z][a-z]{2,15}){1,2})\s*,\s*(?i:\b(?:owner|founder|director|licensee)\b)"`
  - Rejects matches containing words from a 30-word stop list (`"or"`, `"and"`, `"the"`, `"licensed"`, `"strata"`, `"responsibility"`, `"head"`, `"team"`, etc.) and tokens under 2 words.
- **Known Failure Cases from Real Runs:**
  - An earlier regex version extracted junk phrases like `"or manager"`, `"vs Strata Responsibility"`, `"with the personal"`, `"William Director William"`, `"Darren and wife"`, and `"Tom and his"`. A cleanup script (`scripts/clean_dirty_founders.py`) had to be executed to purge these false positives from `data/leads.db`.

### C. From Serper / Facebook
- **Does it extract owner names from Serper or Facebook?** **NO.**
- Inspection of `app/collectors/facebook_lead_collector.py` confirms that neither `search_serper_facebook()` nor `search_serper_places()` contains any logic to extract founder or owner names. They extract only business names, phone numbers, and published emails.

---

## 4. SERPER / GOOGLE / FACEBOOK ENGINE

### Exact Queries Sent
The collector (`FacebookLeadCollector`) issues the following queries:
1. **Google Web Search via Serper (`https://google.serper.dev/search`):**
   - Query 1: `facebook "{trade}" "{location}" 04`
   - Query 2: `facebook "{trade} services" "{location}" Australia`
2. **Google Maps / Places via Serper (`https://google.serper.dev/maps`):**
   - Query: `"{trade} in {location} {state}"`

### What It Reads and Stores
- **Serper Web Search:** Reads ONLY the search result title and Google snippet (`f"{title} {snippet}"`). It uses regular expressions (`AU_MOBILE_REGEX`, `AU_PHONE_REGEX`, and email regex) to extract phone numbers and email addresses directly from the Google snippet.
- **Serper Maps:** Reads structured JSON fields: `title`, `phoneNumber`, `website`, `address`, `rating`, `ratingCount`, and `cid`.
- **Does it visit Facebook pages?** **NO.** It never opens or requests the Facebook URLs returned in Google search results.
- **Defunct Method:** In `run_pipeline.py` (line 289), the pipeline attempts to call `FacebookLeadCollector.scrape_facebook_page(fb_url)`. **This method does not exist on `FacebookLeadCollector`**. It throws an `AttributeError`, which is caught by a broad `except Exception:` block and ignored.
- **Social Media Login Status:** **Confirmed 100% Zero-Login.** The codebase contains no credentials, no authentication cookies, and no browser automation frameworks (Puppeteer, Selenium, Playwright). It never logs in to Facebook, LinkedIn, Instagram, or any other platform.

### Quota, Usage & Depletion
- **Queries Per Business:** 0 per business. Serper queries are executed once per category/city batch (2 search queries + 1 maps query), yielding 10–20 results per query.
- **Free Quota:** Serper provides 2,500 free queries upon initial account registration.
- **What happens when quota runs out:** Serper returns HTTP 403 / 429. The collector code checks `if r.status_code != 200: continue` and returns an empty list (`[]`). When `SERPER_API_KEY` is missing (as is currently the case), it immediately returns `[]` without making network calls.

---

## 5. DEDUPLICATION ARCHITECTURE

### Deduplication Keys
Entity matching and deduplication are implemented in `app/resolve/entity_match.py:calculate_match_score`:
1. **Phone Match:** Normalized Australian E.164 phone (`normalize_au_phone`) exact match.
2. **Domain Match:** Extracted clean domain (`extract_domain`, protocol, `www.` and port stripped) exact match.
3. **ABN Match:** Numeric digits exact match (`re.sub(r"\s+", "", abn)`).
4. **Fuzzy Name + Geo Match:** `clean_biz_name()` strips corporate suffixes (`pty`, `ltd`) and trade-specific noise words (`plumbing`, `electrical`, etc.). Then:
   - `fuzz.token_sort_ratio >= 0.88` AND (identical postcode OR identical suburb); OR
   - `fuzz.token_sort_ratio >= 0.95` AND identical state.

### Where It Runs in the Pipeline
1. **In-Memory (Stage 2):** Runs during `resolve_and_deduplicate()` over the raw discovered list.
2. **Database Insertion (Stage 8):** In `run_pipeline.py` (lines 488–495) and `scripts/mass_lead_generator.py`, the code checks existing records before inserting:
   ```python
   existing_biz = None
   if lead.get("phone"):
       existing_biz = session.query(Business).filter(Business.phone == lead["phone"]).first()
   if not existing_biz and lead.get("business_name") and lead.get("postcode"):
       existing_biz = session.query(Business).filter(
           Business.business_name == lead["business_name"],
           Business.postcode == lead["postcode"],
       ).first()
   ```
   > [!WARNING]
   > **Database Insertion Discrepancy:** The Stage 8 database deduplication check does **not** check ABN or Website Domain! It only checks `phone` or `(business_name AND postcode)`.

### Existing Duplicates in the Database (`data/leads.db`)
Direct read-only inspection of the production SQLite database (`data/leads.db`) reveals several duplicate clusters that leaked past the insertion logic:
- **ABN Duplicates:** **3 distinct ABN groups involving 8 rows**:
  - `88913384554` ("Bakehouse Limited"): **4 identical duplicate rows** (IDs 558, 586, 610, 630). These were inserted without phone or postcode, bypassing the DB deduplication check.
  - `48749732817`: 2 rows ("Complete Plumbing & Drainage" and "Complete Plumbing & Gasfitting Centre").
  - `91954875144`: 2 rows ("G & M Searant Pty Ltd" and "G & A Bowman Plumbing Services").
- **Phone Duplicates:** **1 group involving 2 rows**.
- **Dummy Website Duplicates:** **44 rows** share the exact website string `'#'`.
- **Clean Domain Duplicates:** **11 domain groups involving 98 rows** (excluding `#` and NULL).
- **Exact Business Name Duplicates:** **9 name groups involving 23 rows**.
- **Name + Postcode Duplicates:** **0 groups**.

---

## 6. DATABASE ARCHITECTURE

### Database Specifications
- **Engine:** SQLite 3 via SQLAlchemy (`sqlite:///data/leads.db`).
- **File Size:** 978,944 bytes (~956 KB).
- **Tables & Row Counts:**
  - `businesses`: **1,166 rows** (Master lead catalog).
  - `evidence`: **2,362 rows** (Field-level provenance records).
  - `suppression`: **0 rows** (Empty; suppressions are currently read from `data/suppression.txt`).
  - `discovery_queue`: **0 rows** (Empty; scheduler queue has never been populated in this DB).

### Schema Indexes
- `businesses`: Indexes on `business_name`, `abn`, `suburb`, `postcode`, `phone`, `tier`, `trade`, `score`, `state`, composite `(phone, state)`, and composite `(business_name, postcode)`.
- `suppression`: Unique index on `identifier`.
- `evidence`: Index on `business_id`.

### Concurrency and Scale Evaluation
- **Concurrent Writers:** **SQLite cannot handle concurrent write workloads.** SQLite applies database-level locks on write transactions. When parallel threads or processes attempt simultaneous writes (e.g., multiple workers in `run_pipeline.py` or simultaneous cron jobs), SQLite throws `sqlite3.OperationalError: database is locked`.
- **Handling 500,000+ Rows:**
  - **Reads:** Indexed point-lookups (by phone, ABN, ID) remain fast.
  - **Memory & Deduplication Collapse:** At 500,000 rows, `session.query(Business).all()` loads all records into Python RAM, consuming ~2–4 GB.
  - **Bulk Match Bottleneck:** The $O(N^2)$ pairwise fuzzy matcher would attempt $(5 \times 10^5)^2$ comparisons, completely locking the CPU.
  - **Target Migration:** The repository contains a migration script (`scripts/migrate_sqlite_to_neon.py`) and Next.js Prisma schema (`frontend/prisma/schema.prisma`) targeting Neon PostgreSQL, which is required for 500k+ row scale and multi-client concurrent writes.

---

## 7. AUTOMATION & SCHEDULER

### Scheduler Architecture (`scheduler.py`)
- **Engine:** Python `APScheduler` library using `BlockingScheduler()`.
- **Configured Jobs:**
  1. `nightly_batch_discovery`: Runs daily at 2:00 AM via `CronTrigger(hour=2, minute=0)`. Calls `process_next_discovery_batch()`.
  2. `weekly_reverification`: Runs Sundays at 3:00 AM via `CronTrigger(day_of_week="sun", hour=3, minute=0)`. Calls `reverify_stale_records(days=60)`.
  3. `scheduled_export`: Runs Mondays at 6:00 AM via `CronTrigger(day_of_week="mon", hour=6, minute=0)`. Calls `scheduled_export_job()`.

### Continuous Operation & Laptop Dependency
- **Can it run continuously?** Only if the host machine stays awake and the foreground terminal process is kept alive.
- **Laptop Dependency:** **Yes.** If run on a local laptop, closing the lid, sleep mode, system hibernation, network disconnection, or process termination halts the scheduler entirely.
- **Service Wrappers:** There are no systemd service definitions, Docker containers, Windows Service configurations, or cloud serverless schedules (e.g. AWS EventBridge / GCP Cloud Scheduler) committed to this repository.

### Queue Design & Crash Recovery
- **Queue Implementation:** Backed by table `discovery_queue` with columns `(id, tile_name, state, trade, bbox, status, leads_found, last_run_at)`.
- **Status Lifecycle:** `pending` $\rightarrow$ `in_progress` $\rightarrow$ `completed`. When all tiles reach `completed`, the table resets all tiles back to `pending` to support cyclic scans.
- **Crash Recovery Flaw:** If the process terminates or unhandled network exceptions occur while a tile is `in_progress`, **the tile remains stuck in `in_progress` permanently**. There is no timeout watchdog, heartbeat, or startup reconciliation to reset orphaned `in_progress` jobs back to `pending`.

---

## 8. MEASURED THROUGHPUT & BOTTLENECKS

Data drawn from benchmark scripts (`run_tile_discovery_test.py`, `check_mp_pages.py`), script logs, and database timestamps:

| Stage | Measured Throughput | Primary Limiting Factor |
| :--- | :--- | :--- |
| **Directory Scraping (Master Plumbers)** | ~25–30 pages in 15–20 seconds (~400–600 businesses/min raw scrape speed). | Total directory size is finite (only ~150–200 plumbers listed in NSW). |
| **Serper / Google Places Discovery** | ~1–2 seconds per batch query (10–20 leads returned per call $\approx$ 600 leads/min). | Account API credit balance (2,500 free queries). Currently disabled (missing key). |
| **OpenStreetMap / Overpass Discovery** | 2.5s – 35.0s per tile; yields 0–15 leads per tile. | Public Overpass server load, frequent HTTP 429 throttling, and local 3s timeout. |
| **Website Crawling** | 10 worker threads; rate limited to 0.5s–1.0s per domain; max 4 pages per site. **Throughput: ~400–700 sites/hour**. | Connection timeouts on dead trade websites, slow shared hosting, per-domain polite delay. |
| **ABN Matching (Public Web Scraping)** | 8 worker threads; ~1.5s per business. **Throughput: ~120–200 lookups/minute**. | Dynamic HTML rendering on `abr.business.gov.au`, latency per search request. |
| **LLM Calls Per Lead** | Exactly **1 call per lead** having extracted About text. Leads without website or text = 0 calls. | Gemini Free Tier quota (15 requests/minute). |

### System Bottleneck
**Stage 4 (Website Crawling)** is the system's undisputed primary bottleneck. While discovery and ABN checks take seconds, crawling multiple pages per external tradie website across slow Australian residential/small-business hosting accounts takes between 4 and 8 seconds per business.

---

## 9. SCALE BREAKDOWN (200 $\rightarrow$ 100,000 $\rightarrow$ 1,000,000)

```
Scale Horizon Impact Matrix:
+-------------------+--------------------+-----------------------+------------------------+
| Metric / Layer    | 200 Leads (Current)| 100,000 Leads         | 1,000,000 Leads        |
+-------------------+--------------------+-----------------------+------------------------+
| Entity Match Dedup| ~0.04s in memory   | ~3-8 hours (O(N^2))   | FREEZES / OOM CRASH    |
| Database Engine   | SQLite (956 KB)    | SQLite (~100 MB) Locks| Crashes on concurrency |
| RAM Footprint     | < 100 MB           | ~1.5 - 2.5 GB         | Out of Memory (OOM)    |
| Serper API Cost   | $0 (Free trial)    | ~$250 - $400 USD      | ~$2,500 - $4,000 USD   |
| Public ABR Lookups| Functional         | IP Blocked / CAPTCHA  | IP Blocked / Banned    |
| Overpass OSM      | Functional         | Permanent HTTP 429    | Permanent HTTP 429     |
+-------------------+--------------------+-----------------------+------------------------+
```

### What breaks first:
1. **Deduplication Algorithm Complexity ($O(N^2)$):**
   `resolve_and_deduplicate` performs nested loops comparing every incoming lead against all accumulated golden records via fuzzy token ratio. For 100,000 leads, this requires $5 \times 10^9$ string comparisons in pure Python. The process will freeze for hours or crash.
2. **SQLite Database Locking:**
   Concurrent write attempts across multi-threaded workers will fail with `sqlite3.OperationalError: database is locked`. SQLite cannot sustain continuous parallel data pipelines.
3. **Memory Exhaustion on Database Querying:**
   Scripts routinely execute `session.query(Business).all()`. At 1,000,000 rows with joined `evidence` records, Python will exhaust available system RAM and terminate with `MemoryError`.
4. **Public Scraping IP Blocks (ABR & Overpass):**
   Without an official `ABN_GUID`, hammering `abr.business.gov.au` for 100,000 lookups will trigger automated Akamai/Cloudflare bot bans and IP blocks. Public Overpass servers ban IPs issuing high-concurrency requests.

---

## 10. TRADES TAXONOMY & GENERALIZATION

### How "Trade" is Assigned
1. **CLI / Pipeline Argument:** `run_pipeline.py` accepts `--trade <trade_name>` (defaults to `"plumber"`). The trade is injected into every record discovered during that run.
2. **ABR Search Templates (`app/collectors/abr_discovery.py`):** Expands trade names into Australian trade search templates (e.g. `mechanic` $\rightarrow$ `"Auto Repair"`, `"Motor Mechanic"`, `"Car Service"`).
3. **OSM Overpass Tag Mapping (`config.yaml`):** Maps 19 trades to OSM key-value pairs (e.g. `electrician` $\rightarrow$ `craft=electrician`, `shop=electrician`).
4. **Website Keyword Verification (`app/verify/website_verify.py`):** Verifies that crawled page text contains industry keywords for that trade (supports 19 trade dictionaries).
5. **Contractor Licence RegEx (`app/collectors/licence_nsw.py`):** Features specialized licence regex for plumbers, electricians, builders, roofers, painters, mechanics, and health practitioners (AHPRA).

### Performance Outside Plumbing
- **Plumbing:** Supported by both the dedicated `MasterPlumbersCollector` directory scraper and general discovery.
- **Supported Non-Plumbing Trades (19 Core Trades):** `electrician`, `builder`, `roofer`, `painter`, `mechanic`, `locksmith`, `landscaper`, `solar`, `dentist`, `physiotherapist`, `optometrist`, `accountant`, `lawyer`, `real_estate`, `cleaner`, `tiler`, `plasterer`, `concreter`, `hvac`. These work well via ABR discovery, phone verification, and website crawling.
- **Unlisted Categories:** Categories listed in `scripts/mass_lead_generator.py` that fall outside the core 19 (e.g. `cafe`, `bakery`, `barber`, `hair salon`, `restaurant`, `dog groomer`, `gym`) **have no trade keyword definitions in `website_verify.py`**. When crawled, they receive 0 points for the `trade_keyword_on_site` scoring metric.

---

## 11. COMPLIANCE & PRIVACY AUDIT

### Australian Spam Act 2003
- **Conspicuous Publication Rule:** The system strictly extracts email addresses that are publicly published on the business's own website (`extract_emails_from_html`) or directory listing. It never uses dictionary attacks, permutations, or unverified email guessing.
- **Suppression Enforcement:** `app/export.py:export_leads` loads suppression strings from `data/suppression.txt` and the `suppression` database table. Any lead matching a suppressed email, phone number, or domain is excluded from CSV/XLSX exports. Currently, `data/suppression.txt` contains 3 placeholder emails (`test@example.com`, `info@example.com`, `admin@example.com`).

### Crawling Etiquette & robots.txt
- **robots.txt Handling:** **NOT IMPLEMENTED.** `WebsiteCrawler` (`app/enrich/website_crawler.py`) does **not** fetch, parse, or adhere to `robots.txt` files on crawled websites.
- **User-Agent:** Identifies requests using:
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessLeadBot/1.0 (LeadGenResearch; contact@leadgen-au.org)`
- **Rate-Limiting:** Enforces an in-memory per-domain sleep (`_throttle`) preventing requests to the same domain faster than 0.5–1.0 seconds.

### Personal Data Stored
- Personal full names of sole traders and owners.
- Direct Australian mobile numbers (`+614...`).
- Residential or commercial street addresses.
- Contractor licence numbers and published emails.
- **Compliance Considerations:** Sole traders operating under their personal names are registered on the public Australian Business Register. However, AU mobile number phone numbers harvested from search snippets and labeled `"AU Mobile Number (+614)"` must be handled with care under Australian Privacy Principles (APPs) if utilized for unsolicited direct telemarketing (Do Not Call Register Act 2006 compliance is not automated in this system).

---

## 12. HONEST GAPS & UNBUILT COMPONENTS

A factual list of everything currently broken, mocked, or unbuilt in the repository:

1. **ABN Bulk Extract is Non-Existent:** No data ingest pipeline, download script, XML parser, or database table exists for bulk data.gov.au archives.
2. **Missing `scrape_facebook_page` Method:** `run_pipeline.py` attempts to call `FacebookLeadCollector.scrape_facebook_page()`, but the method does not exist in `app/collectors/facebook_lead_collector.py`, raising an unhandled `AttributeError` caught silently.
3. **No robots.txt Parsing:** The website crawler completely ignores `robots.txt` directives.
4. **NSW Licence Verification is Mocked:** `NSWLicenceChecker` does not query any public register API. It only tests if `https://verify.licence.nsw.gov.au/home` returns HTTP 200, then stamps all regex-valid strings as `"Current"`.
5. **No `.env` File in Production Workspace:** Environment variables (`SERPER_API_KEY`, `ABN_GUID`, `GEMINI_API_KEY`) are not set in `.env`. Serper discovery is non-functional, and ABN lookup runs exclusively on public web scraping.
6. **Failed Unit Test:** `test_fb_search_leads_returns_valid_structure` in `tests/test_facebook_collector.py` fails due to the unconfigured `SERPER_API_KEY`.
7. **Database Deduplication Leaks:** Duplicate ABNs (e.g. 4 copies of Bakehouse Limited) and dummy websites (`#`) exist in `data/leads.db` because Stage 8 insertion only checks `phone` or `(business_name AND postcode)`.
8. **Unscalable $O(N^2)$ Deduplication:** `app/resolve/entity_match.py` uses full nested pairwise iterations that cannot scale to large datasets.
9. **Scheduler Queue Uninitialized:** `discovery_queue` contains 0 records in SQLite. If `scheduler.py` runs and a batch fails mid-flight, tiles remain trapped in `in_progress` indefinitely with no recovery watchdog.
10. **State-Locked Association Directory:** `MasterPlumbersCollector` only supports New South Wales plumbing. There are no association scrapers for Victoria, Queensland, Western Australia, or South Australia, nor for master electricians or builders.
11. **Local Laptop Bound:** The scheduler runs only as a local foreground blocking process; there are no background daemon services or cloud triggers configured.
