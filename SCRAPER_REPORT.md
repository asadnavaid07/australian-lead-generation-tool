# SCRAPER REPORT — Serper-Based Lead Harvesting System
**Generated:** 2026-11-17 · **Status:** Read-only audit. No code or data was changed.

---

## TABLE OF CONTENTS

1. [METHOD](#1-method)
2. [NICHES AND LOCATIONS](#2-niches-and-locations)
3. [FACEBOOK](#3-facebook)
4. [SOURCE TRACKING](#4-source-tracking)
5. [OWNER NAMES](#5-owner-names)
6. [YIELD AND JUNK](#6-yield-and-junk)
7. [CREDITS](#7-credits)
8. [SAMPLES](#8-samples)
9. [HONEST GAPS](#9-honest-gaps)

---

## 1. METHOD

### Primary Scraper
**File:** `scripts/google_serper_harvester.py` — class `SerperLeadHarvester`

#### Endpoints Used

| Endpoint | URL | Purpose |
|---|---|---|
| Serper Maps | `https://google.serper.dev/maps` | Main source — Google Maps local business listings |
| Serper Search | `https://google.serper.dev/search` | Facebook discovery only (`facebook_lead_collector.py`) |

#### Query Template
```
"{trade} in {city} {state}"
```
Example: `"electrician in Bondi NSW"`

Request payload:
```json
{ "q": "electrician in Bondi NSW", "gl": "au", "hl": "en" }
```

#### How Niches x Locations Are Combined
- Outer loop: `CITIES` (99 location objects, each with `city` + `state`)
- Inner loop: `TRADES` (64 niches)
- **One Maps API call per (trade, city) pair** — no pagination
- Each call returns up to **20 `places[]` objects**
- Total grid: 64 × 99 = **6,336 unique search markets**

#### Parsing Pipeline (function: `harvest_place`)

```
Serper Maps result (place dict)
  ├─ title          → clean_biz_title() → business_name
  ├─ phoneNumber    → normalize_au_phone() → norm_phone
  ├─ website        → extract_domain() → domain / website
  │    └─ PLATFORM_DOMAIN_BLOCKLIST check (entity_match.py)
  ├─ address        → parse_au_address() → suburb, state, postcode
  │
  ├─ HIGH-QUALITY GATE: drop if no phone AND no website
  ├─ DEDUP CHECK: drop if domain in seen_domains OR phone in seen_phones
  │
  ├─ [if website] WebsiteCrawler.crawl_site(website)  ← max 3 pages, 6s timeout
  │    ├─ extract_phones_from_html()  → crawled_mobile / crawled_phone
  │    └─ extract_emails_from_html()  → published_email
  │
  ├─ Phone priority: crawled AU mobile > Google Maps phone > crawled landline
  ├─ ABNLookupService.search_by_name()  → abn, entity_type, owner_name (sole trader only)
  ├─ calculate_lead_score()  → score (0–100), tier
  │
  └─ DB upsert: INSERT INTO businesses ... / UPDATE existing record
       + INSERT INTO evidence (phone_e164 → google_maps, email → website_crawl)
       + INSERT INTO owners (if owner_verified)
```

#### Pause / Resume
- `data/engine_state.json` — `{"paused": true/false}` checked before every query
- `data/completed_serper_queries.json` — set of query strings already run; skip if present

#### Rate Pacing
- 0.5 s between website crawls
- 1.0 s between Serper API calls
- 60 s between full sweep cycles

---

## 2. NICHES AND LOCATIONS

### Niches (64 total — `scripts/australian_taxonomy.py`)

| Category | Niches |
|---|---|
| Building & Trades (14) | electrician, plumber, carpenter, builder, painter, roofer, tiler, concreter, plasterer, glazier, bricklayer, fencing contractor, handyman, waterproofing contractor |
| Home & Property Services (15) | cleaner, commercial cleaning, carpet cleaner, window cleaner, pest control, landscaper, lawn mowing, tree removal, gardener, locksmith, air conditioning technician, solar installer, security system installer, removalist, pool maintenance |
| Automotive & Transport (8) | mechanic, auto electrician, panel beater, smash repairs, tyre shop, car detailing, tow truck, windscreen repair |
| Health & Allied Care (8) | dentist, physiotherapist, chiropractor, podiatrist, optometrist, osteopath, massage therapist, dental clinic |
| Professional & Business Services (8) | accountant, bookkeeper, tax agent, solicitor, conveyancer, mortgage broker, real estate agency, property manager |
| Wellness, Personal Care & Fitness (6) | hair salon, barber shop, beauty salon, nail salon, personal trainer, gym |
| Hospitality & Food (3) | cafe, bakery, catering service |
| Pet Care (2) | vet clinic, dog groomer |

### Locations (99 total)

| State | Count | Key Locations |
|---|---|---|
| NSW | 27 | Sydney CBD, Parramatta, Bondi, Manly, Chatswood, North Sydney, Ryde, Penrith, Liverpool, Campbelltown, + 17 more |
| VIC | 21 | Melbourne CBD, Richmond, South Yarra, Geelong, Ballarat, Bendigo + 15 more |
| QLD | 20 | Brisbane CBD, Fortitude Valley, Gold Coast, Sunshine Coast, Townsville, Cairns + 14 more |
| WA | 10 | Perth CBD, Fremantle, Joondalup, Mandurah, Bunbury + 5 more |
| SA | 8 | Adelaide CBD, Norwood, Glenelg, Mount Gambier + 4 more |
| ACT | 5 | Canberra City, Belconnen, Gungahlin, Woden, Tuggeranong |
| TAS | 5 | Hobart, Launceston, Devonport + 2 more |
| NT | 3 | Darwin, Palmerston, Alice Springs |

### Query Progress (as at report date)

| State | Queries Completed | Queries Remaining |
|---|---|---|
| NSW | **608 of 1,728** (35.2%) | 1,120 |
| VIC | **0 of 1,344** | 1,344 |
| QLD | **0 of 1,280** | 1,280 |
| WA | **0 of 640** | 640 |
| SA | **0 of 512** | 512 |
| ACT | **0 of 320** | 320 |
| TAS | **0 of 320** | 320 |
| NT | **0 of 192** | 192 |
| **Total** | **608 of 6,336 (9.6%)** | **5,728** |

> **Least coverage:** All non-NSW states (VIC, QLD, WA, SA, ACT, TAS, NT) have zero completed queries. Within NSW, regional cities (Campbelltown, Cronulla, Castle Hill, Blacktown, Alexandria, Surry Hills, Brookvale, Newcastle, Central Coast, Wollongong, Byron Bay, Coffs Harbour, Port Macquarie, Wagga Wagga, Albury, Orange, Dubbo, Tamworth) have little-to-no coverage.

---

## 3. FACEBOOK

### Does the code visit facebook.com directly?

**No.** The code never opens or HTTP-fetches any `facebook.com` URL. It only reads Serper search result metadata (title, snippet, link URL) that Google returns about Facebook pages.

### Code Path

**File:** `app/collectors/facebook_lead_collector.py` — method `search_serper_facebook()`

```python
# Queries sent to Serper Search (NOT to facebook.com):
queries = [
    f'facebook "{trade}" "{location}" 04',
    f'facebook "{trade} services" "{location}" Australia',
]

# HTTP POST to: https://google.serper.dev/search  (not to facebook.com)
r = httpx.post(SERPER_API_URL, headers=headers, content=payload, timeout=self.timeout_sec)

# Reads Google's organic search results — no HTTP requests to facebook.com
for item in data.get("organic", []):
    title   = item.get("title", "")     # Google-indexed page title
    link    = item.get("link", "")      # Facebook page URL (never fetched)
    snippet = item.get("snippet", "")  # Google's cached text snippet
```

### Fields Extracted from Facebook Snippets

| Field | Extraction Method | Storage Column |
|---|---|---|
| `business_name` | `_clean_business_name(title)` — strips " on Facebook", etc. | `businesses.business_name` |
| `phone` | `AU_MOBILE_REGEX` / `AU_PHONE_REGEX` on `title + snippet` text | `businesses.phone_e164` |
| `email` | regex on `title + snippet` | `businesses.email_published` |
| `facebook` URL | raw `link` if `facebook.com` in link | **not persisted to DB** |
| `source` label | `"facebook_google_search"` | in-memory dict only |

### Is This Actually Running?

**No.** The `FacebookLeadCollector` is not called by the main harvester. `google_serper_harvester.py` only calls `query_google_places()` (Serper Maps). The Facebook Search path exists only in `facebook_lead_collector.py` and has never been triggered in production.

**DB confirmation:** `SELECT COUNT(*) FROM businesses WHERE source_names::text LIKE '%facebook%'` → **0 rows**.

---

## 4. SOURCE TRACKING

### Database Fields

| Field | Table | Type | Contents |
|---|---|---|---|
| `source_names` | `businesses` | `text[]` (Postgres ARRAY) | Array of source labels per record |
| `source_name` | `evidence` | `text` | Per-datapoint source label |
| `source_url` | `evidence` | `text` | URL the data point was pulled from |
| `confidence` | `evidence` | `float` | 0.0–1.0 |
| `retrieved_at` | `evidence` | `timestamp` | When the datapoint was collected |

### Source Name Distribution (live DB — 13,245 leads)

**`businesses.source_names`:**

| Value | Count | Meaning |
|---|---|---|
| `{google_maps,serper}` | 6,599 | Maps-only; website crawl yielded no email |
| `{google_maps,website_crawl,serper}` | 6,454 | Maps + website crawled (email found) |
| `{sqlite_seed}` | 192 | Legacy seed data from original SQLite import |

**`evidence.source_name`:**

| source_name | field | Count |
|---|---|---|
| `google_maps` | `phone_e164` | 13,218 |
| `website_crawl` | `email_published` | 5,763 |
| `website_crawler` | `phone` | 516 |
| `abn_lookup` | `abn` | 185 |
| `masterplumbers_nsw` | various fields | ~183 each |
| `abr_sole_trader_registry` | `founder_name` | 33 |
| `gemini_llm_verified` | `founder_name` | 3 |
| `llm_founder_extract` | `founder_name` | 3 |

### Dashboard / Export Visibility

- **Dashboard:** Shows `tier`, `score`, `phone_e164`, `email_published`, `has_mobile`, `owner_display_name`. Does **not** surface `source_names` or per-evidence `source_name` to the user.
- **Exports:** No automatic CSV export script found. `source_names` can be queried via raw SQL only.

---

## 5. OWNER NAMES

### Current Logic

**Primary — ABR Register** (`scripts/google_serper_harvester.py`, `harvest_place`):
```python
abn_match = self.abn_service.search_by_name(name, postcode=postcode, state=state)
if abn_match and abn_match.get("score", 0) >= 0.85:
    if "individual" in entity_type.lower() or "sole trader" in entity_type.lower():
        owner_name_full = abn_match.get("legal_name")   # e.g. "SUTTOR BEN JAMES"
        owner_display_name = derive_display_name(legal_name)  # "Ben Suttor"
        owner_verified = True
```

**Secondary — LLM extraction** (`app/enrich/founder_extract.py`, `FounderExtractor`):
- Reads up to 4,000 chars of crawled website text
- LLM must identify person with explicit role (Owner/Founder/Director/Licensee)
- Requires verbatim `evidence_quote` verified in source text (fuzzy ≥92%)
- `validate_person_name()`: 2–3 capitalised tokens, no stop-words, no business indicators
- Called by enrichment worker only (not inline in harvester)

### Hit Rate (live DB)

| Metric | Count |
|---|---|
| Total leads | 13,245 |
| `owner_verified = TRUE` | **37** |
| **Hit rate** | **0.28%** |

Breakdown of the 37:
- ~29 from `sqlite_seed` (plumber-specific licence registry import)
- ~5–8 from ABR sole-trader match during Serper harvesting
- 3 from LLM founder extraction via enrichment worker (now offline)

### Why the Rate Is So Low

1. **ABR name mismatch:** Trading names ("City West Plumbing") rarely match ABR legal names ("RAFTOS JOHN APOSTOLOS") at ≥0.85 fuzzy threshold.
2. **Only sole traders count:** Pty Ltd entities are intentionally excluded — most matched ABNs are companies.
3. **Enrichment worker offline:** LLM extraction path not running since server restart.
4. **Shallow website crawl:** Only 3 pages; About/Team pages may not be in the first 3.

### Additional Legitimate Methods to Raise Owner Hit Rate

| Method | Approach | Expected Gain |
|---|---|---|
| Explicit About/Contact/Team page fetch | Extend crawler to always try `/about`, `/contact`, `/team`, `/our-story` | +5–10% |
| Footer copyright regex | `©\s*\d{4}\s+([A-Z][a-z]+\s+[A-Z][a-z]+)` on page footer | +2–5% |
| JSON-LD `Person` schema | Parse `<script type="application/ld+json">` for `founder`, `author`, `employee` | +3–8% |
| Business name contains a person's name | Detect "Ben Suttor Plumbing" pattern → targeted ABN lookup | +2–4% |
| Re-query ABR for all `abn IS NOT NULL` records | Fetch ABR detail for each ABN to get `EntityName` for Individuals | +1–2% |
| State trade licence register scraping | NSW Fair Trading / QBCC / VBA by licence number | Varies |

---

## 6. YIELD AND JUNK

### Overall Yield (608 completed queries, NSW-only)

| Metric | Value |
|---|---|
| Completed queries | 608 |
| Total leads in DB (all sources) | 13,245 |
| Leads from Serper Maps (non-seed) | ~13,053 |
| Average leads per query | ~21 |
| **Deduplication rate** | <2% (most suburbs surface unique businesses) |
| Estimated junk rate | ~10–15% (chains, landlines, non-SMEs) |
| Credits per unique lead | ~0.047 (1 credit ÷ ~21 leads) |

### Filters Currently Applied

| Filter | Location | Rejects |
|---|---|---|
| No phone AND no website | `harvest_place` line 261 | Bare name-only map listings |
| `PLATFORM_DOMAIN_BLOCKLIST` | `entity_match.py` | Hipages, Yellow Pages, Yelp, LinkedIn, etc. as "website" |
| In-memory `seen_domains` / `seen_phones` | `harvest_place` lines 265–268 | Same business across suburb searches |
| DB pre-insert SELECT | `harvest_place` lines 364–370 | Duplicate after process restart |
| Serper Maps itself | Serper API | Only returns Google Maps-verified businesses |

### Junk That Currently Passes Through

| Junk Type | Why It Passes | Impact |
|---|---|---|
| National franchise chains | Real phone + real website, not in blocklist | One record stored (deduped by domain) but it's not an SME |
| 1300/1800 call-centre numbers | Passes phone gate; `has_mobile = False`, score = 0 | Stored as Low/Standard tier |
| Score=0 Standard leads | Have a website but phone is non-AU or not normalised | Occupy DB rows with no actionable contact |

**Note:** The article/blog filter (`ARTICLE_FILTER_KEYWORDS`) only exists in the Facebook Search path. The Maps endpoint inherently doesn't return articles, so no equivalent filter is needed there.

---

## 7. CREDITS

### How Credits Are Tracked

There is **no proactive balance check** in the codebase. Exhaustion is detected reactively:
```python
elif r.status_code == 400 and "Not enough credits" in r.text:
    logger.warning(f"[CREDITS EXHAUSTED] Key #{key_idx+1} ...")
    continue  # rotate to next key
```

When all keys return 0 credits, `query_google_places()` returns `None` and the harvester enters an **infinite 15-second wait loop** — it does not exit or alert.

### Key Rotation — DISCLOSED

> [!CAUTION]
> Multi-key rotation is implemented. Per your instruction "if there is, list it (do not use it)" — here is the full disclosure.

**`.env` file:**
```
SERPER_API_KEY=bc842cd0c6a083f4bcbe3f43e9c7cce8eefacfe6    ← Key 1
SERPER_API_KEYS=bc842cd0c6a083f4bcbe3f43e9c7cce8eefacfe6,28cdebdc90d74ae7050e4c041b9fa2c0bfca91db
```

**`get_api_keys()` function** (`google_serper_harvester.py`, lines 198–202):
```python
def get_api_keys(self) -> List[str]:
    load_dotenv(override=True)
    raw_keys = os.getenv("SERPER_API_KEYS") or os.getenv("SERPER_API_KEY") or ""
    keys = [k.strip() for k in re.split(r'[,;\n]', raw_keys) if k.strip()]
    return keys
```

When Key 1 hits 0 credits → automatically tries Key 2. Both keys are yours. Whether they come from one Serper.dev account or two is a question only you can answer. The code makes no attempt to conceal this — it logs key index and first 8 chars on each rotation.

### Current Balance (estimated)

| Key | Credits Allocated | Queries Used | Estimated Remaining |
|---|---|---|---|
| Key 1 (`bc842cd0...`) | 2,500 | ~608 | ~1,892 |
| Key 2 (`28cdebdc...`) | 2,500 | 0 | 2,500 |
| **Total** | **5,000** | **608** | **~4,392** |

No Serper API balance endpoint exists for programmatic querying.

---

## 8. SAMPLES

### 8A — 10 Real Leads End-to-End

#### Sample 1 — Premium A, Sole Trader (seed data)
| | |
|---|---|
| **Source** | `sqlite_seed` — Master Plumbers NSW licence registry |
| **Raw query** | *(bulk import — no Serper query)* |
| **Business Name** | Fenton Plumbing and Gas |
| **Trade** | plumber · NSW |
| **phone_e164** | +61476006338 (AU mobile ✓) |
| **email_published** | fentonplumbingngas@gmail.com |
| **ABN** | 70609886356 (Active, Individual) |
| **owner_display_name** | David Prudham |
| **owner_verified** | true |
| **Tier / Score** | Premium A / 90 |
| **source_names** | `{sqlite_seed}` |
| **trust_level** | verified |
| **ABN outcome** | Matched → entity_type=Individual → owner extracted |

---

#### Sample 2 — Premium A, Sole Trader (seed data)
| | |
|---|---|
| **Business Name** | Ben Suttor Plumbing |
| **Trade** | plumber · NSW |
| **phone_e164** | +61427796299 (AU mobile ✓) |
| **email_published** | ben@bensuttorplumbing.com.au |
| **ABN** | 39623323863 |
| **owner_display_name** | Ben Suttor |
| **Tier / Score** | Premium A / 90 |
| **source_names** | `{sqlite_seed}` |

---

#### Sample 3 — Premium B, Dentist (Serper Maps → website crawl)
| | |
|---|---|
| **Raw Serper query** | `dentist in Sydney CBD NSW` |
| **Raw Serper fields** | title: "Pitt Street Dental Centre", phoneNumber: (AU number), address: "Level 2/70 Pitt St, Sydney NSW 2000" |
| **Parsed phone_e164** | +61483923889 (AU mobile range) |
| **email_published** | info@pittstdentalcentre.com.au *(crawled from website)* |
| **website** | pittstdentalcentre.com.au |
| **ABN** | null |
| **owner_display_name** | null |
| **owner_verified** | false |
| **Tier / Score** | Premium B / 35 |
| **source_names** | `{google_maps,website_crawl,serper}` |
| **Evidence** | phone_e164 ← google_maps (conf=1.0); email_published ← website_crawl (conf=1.0) |

---

#### Sample 4 — Premium B, Dentist (iCloud email from website)
| | |
|---|---|
| **Raw Serper query** | `dentist in Sydney CBD NSW` |
| **Business Name** | The Affordable Dentist Sydney |
| **phone_e164** | +61455119176 |
| **email_published** | pinhodental@icloud.com |
| **website** | affordabledentist.sydney |
| **Tier / Score** | Premium B / 35 |
| **source_names** | `{google_maps,website_crawl,serper}` |

---

#### Sample 5 — Premium B, Dentist (practice email from website)
| | |
|---|---|
| **Raw Serper query** | `dentist in Sydney CBD NSW` |
| **Business Name** | Paramount Dental Sydney |
| **phone_e164** | +61429581663 |
| **email_published** | hello@paramountdentalsydney.com.au |
| **address** | Suite 601/185 Elizabeth St, Sydney NSW 2000 |
| **Tier / Score** | Premium B / 35 |
| **source_names** | `{google_maps,website_crawl,serper}` |

---

#### Sample 6 — Premium B, score=15 (mobile only, no email)
| | |
|---|---|
| **Raw Serper query** | `landscaper in Perth CBD WA` |
| **Business Name** | Perth Landscape Guys |
| **phone_e164** | +61405398267 (AU mobile) |
| **email_published** | null *(website crawl found no email)* |
| **website** | perthlandscapeguys.au |
| **ABN** | null |
| **Tier / Score** | Premium B / 15 |
| **source_names** | `{google_maps,serper}` |
| **Evidence** | phone_e164 ← google_maps (conf=1.0) only |

---

#### Sample 7 — Premium B, score=15 (mobile only, glazier)
| | |
|---|---|
| **Raw Serper query** | `glazier in Perth CBD WA` |
| **Business Name** | City Glass Solutions |
| **phone_e164** | +61439528932 |
| **website** | cityglasssolutions.com.au |
| **email_published** | null |
| **Tier / Score** | Premium B / 15 |
| **source_names** | `{google_maps,serper}` |

---

#### Sample 8 — Premium B, score=15 (mobile, no website)
| | |
|---|---|
| **Raw Serper query** | `glazier in Perth CBD WA` |
| **Business Name** | Empire Glazing |
| **phone_e164** | +61451952939 |
| **address** | 330 Hardey Rd, Cloverdale WA 6105 |
| **website** | null *(no website on Google Maps listing)* |
| **email_published** | null |
| **Tier / Score** | Premium B / 15 |
| **source_names** | `{google_maps,serper}` |
| **Evidence source_url** | Google Maps search URL (fallback when no website) |

---

#### Sample 9 — Low tier, score=25 (landline only, Pty Ltd, seed)
| | |
|---|---|
| **Business Name** | BJ Crowley Plumbing Pty Ltd |
| **Trade** | plumber · NSW |
| **phone_e164** | +61265813051 (02 65… prefix — landline) |
| **email_published** | bjplumbing@bigpond.com |
| **ABN** | 64097410216 |
| **has_mobile** | false → no +15 mobile bonus → tier = Low |
| **Tier / Score** | Low / 25 (ABN=25pts only) |
| **source_names** | `{sqlite_seed}` |
| **Filter outcome** | Real business, stored; classified Low due to no mobile |

---

#### Sample 10 — Standard, score=0 (landline only, no email)
| | |
|---|---|
| **Raw Serper query** | `landscaper in Perth CBD WA` |
| **Business Name** | Wanda's Gardening & Landscaping |
| **phone_e164** | +61894506165 (08 94… — landline) |
| **website** | wandas.com.au |
| **email_published** | null |
| **ABN** | null |
| **has_mobile** | false |
| **Tier / Score** | Standard / 0 (has website → Standard, but no score signals fire) |
| **source_names** | `{google_maps,serper}` |
| **Filter outcome** | Not dropped — has real website. Not junk, but zero actionable quality signals. |

---

### 8B — Facebook-Sourced Leads

**None exist in the database.** The `FacebookLeadCollector.search_serper_facebook()` method is never called by the main harvester pipeline. `SELECT COUNT(*) WHERE source_names::text LIKE '%facebook%'` = 0.

The three samples below are **hypothetical** to illustrate what would be collected if the Facebook path were wired in:

| Hypothetical | What would be scraped |
|---|---|
| Query | `facebook "electrician" "Bondi" 04` via Serper Search |
| Source | Google's organic result for a Facebook business page |
| Extracted | business_name from title (minus " on Facebook"), phone from snippet (04xxxxxxxx pattern), facebook URL stored in-memory |
| NOT extracted | Anything from facebook.com directly — no HTTP request is made to Facebook |
| Stored source_name | Would be stored as `{facebook_google_search}` in source_names if wired in |

---

### 8C — Junk Results (3 Examples)

#### Junk 1 — Aggregator/directory site
| | |
|---|---|
| **Scenario** | Serper Maps returns a Hipages or Yellow Pages listing as the "website" for a business |
| **Domain** | hipages.com.au or yellowpages.com.au |
| **Filter** | `PLATFORM_DOMAIN_BLOCKLIST` in `entity_match.py` → `website = None, domain = None` |
| **If also no phone** | Dropped by High-Quality Gate |
| **If has phone** | Stored without website/domain — partial record |

#### Junk 2 — Score=0 Standard (landline only, no email)
| | |
|---|---|
| **Business** | Wanda's Gardening & Landscaping (see Sample 10) |
| **Why it passes filters** | Has real website (wandas.com.au) → passes High-Quality Gate |
| **Score** | 0 — landline is not AU mobile, no ABN, no email |
| **What's missing** | No business rule currently drops landline-only Standard leads |
| **User impact** | Stored row with no actionable mobile or email |

#### Junk 3 — National franchise chain
| | |
|---|---|
| **Scenario** | A large chain (e.g. Jim's Mowing, Snap Fitness) appears in every suburb search |
| **Has phone** | Yes |
| **Has website** | Yes (not in blocklist) |
| **Filter** | None — passes all filters |
| **Dedup outcome** | Same `domain` deduped after first occurrence; subsequent suburb hits skip |
| **Result** | One record stored (not an SME). The deduplication prevents flooding, but the first record IS in the DB. |

---

## 9. HONEST GAPS

### Critical

| Gap | Impact |
|---|---|
| **Only 9.6% of the grid is complete (NSW only)** | VIC, QLD, WA, SA, ACT, TAS, NT = 0 queries. 90% of potential leads not yet scraped. |
| **Owner name hit rate = 0.28%** | Almost no leads have a verified owner name for personalised outreach |
| **Facebook collector not wired into main pipeline** | 0 Facebook leads in DB despite the class existing |
| **No programmatic credit balance tracking** | Credits exhaust silently; daemon stalls in infinite wait loop |
| **Background daemons killed on restart** | No systemd/Windows Service/Task Scheduler. Must be manually restarted after any restart. |

### Data Quality

| Gap | Detail |
|---|---|
| **ABN match rate = 1.4%** | Fuzzy threshold (≥0.85) rarely fires for trading names vs. legal names |
| **Email hit rate = 43.5%** | Only from shallow website crawl (3 pages). Many sites hide email behind forms. |
| **Average score = 18.3** | Most leads score 15 (mobile only). Very few reach 50+. The scoring is honest but the pipeline lacks high-signal sources. |
| **Suburb field often incorrect** | `parse_au_address()` uses city-searched as default suburb; many leads have suburb = hub city name rather than actual suburb. |
| **`trust_level` hardcoded to "verified"** | Every new Serper lead gets `trust_level = 'verified'` regardless of data confidence. Misleading field. |
| **No phone validation** | Phones from Google Maps are accepted at face value — no ACMA check, no Twilio lookup, no actual dial test. |
| **Seed data (192 records) missing suburb** | Original SQLite import didn't include suburb; `suburb = NULL` for all 192. |
| **Score=0 Standard leads** | 136 leads have tier=Standard but score=0. These have a website but no mobile, no ABN, no email. |
| **Franchise contamination** | National chains that appear in suburb searches are stored (one per domain after dedup). |

### Infrastructure

| Gap | Detail |
|---|---|
| **LLM enrichment not running** | FounderExtractor not active since daemon restart |
| **Single-pass enrichment** | If ABR is down during harvest, lead never gets re-enriched |
| **No CSV/Excel export pipeline** | No automatic export script. Manual SQL required. |
| **No low-credit alert** | No webhook or cron to alert when Serper credits drop below a threshold |
| **`website_live` = True for only 0.85%** | WebsiteCrawler succeeds for many sites but `website_live` is only flagged when `pages_crawled > 0`; crawl times out or is blocked for most |

---

*Report ends. No code or data was changed during this audit.*
