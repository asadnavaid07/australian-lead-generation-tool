# System Architecture & Technical Specification (`architecture.md`)

This document defines the system architecture, database contracts, lead distribution engine, and multi-user feedback loop for the **Australian Business Lead Intelligence Platform (`au-leads`)**.

This document serves as the primary technical specification for connecting the frontend client to the backend API and database.

---

## 1. Architectural Principles

1. **Centralized Single Source of Truth**:
   - Every raw and resolved lead discovered across all collectors (Master Plumbers NSW, OpenStreetMap Overpass, ABR public registers) is stored centrally in the database.
   - Leads are permanently preserved with their full provenance and verification audit trail (`evidence` records).

2. **Decoupled Search & Lead Distribution**:
   - Leads are not stored locally in user sessions or scattered across frontend state.
   - The central repository holds the master catalog of businesses.
   - Users query this catalog based on specific geographic, trade, and quality criteria.
   - When a user claims, unlocks, or exports leads, the system checks the user's tier quotas (Premium, Standard, Low) and fulfills the request accordingly.

3. **Multi-User Collaboration with Strict Constraints**:
   - Sales reps, SDRs, and account executives collaborate on the same central catalog.
   - **One Note Per User Per Lead**: A user can add or update at most **one** note corresponding to a specific lead (`UNIQUE(lead_id, user_id)` constraint).
   - **Global Access**: Any user can attach a note to any lead in the database.
   - **Admin Quality Preview**: All notes from different users on a specific lead are preserved and aggregated, allowing administrators to audit the real-world accuracy, contactability, and conversion quality of every lead.

4. **Three-Tier Enterprise Role Hierarchy**:
   - **Admin (Superuser)**: Full global authority over scrapers, system settings, global suppression lists, user roles, and master quotas. Can inspect activity across all teams.
   - **Manager (Team Lead)**:
     - **Global Catalog Discovery**: Can browse, filter, and inspect the master catalog to discover leads for their squad.
     - **Lead Assignment**: Can assign leads directly to their assigned sales reps (deducting from the rep's quota).
     - **Scoped Team Portal**: Management portal is strictly scoped to their assigned sales reps, their reps' claimed leads, pipeline stages, reassignments, and notes.
   - **Member (Sales Rep / SDR)**: Can search the catalog, claim leads up to their allocated monthly tier quota, manage their personal outreach pipeline, and maintain their single assessment note per lead.

---

## 2. High-Level System Architecture Diagram

```
+---------------------------------------------------------------------------------------+
|                               DATA INGESTION & PIPELINE                               |
|  - Master Plumbers NSW  - OpenStreetMap Overpass  - Australian Business Register (ABR)|
+---------------------------------------------------------------------------------------+
                                           |
                                           v
+---------------------------------------------------------------------------------------+
|                           CENTRAL DATABASE (PostgreSQL / SQLite)                      |
|                                                                                       |
|  [businesses]        Master lead catalog (scored, tiered, enriched)                   |
|  [evidence]          Verbatim provenance trail per field (source URL, timestamp)      |
|  [suppression]       Spam Act 2003 suppressions (email, phone, domain)                |
|  [users]             User accounts, roles (admin / manager / member), team quotas     |
|  [user_lead_actions] Claimed leads, outreach status, access timestamps               |
|  [lead_notes]        User notes (UNIQUE constraint on lead_id + user_id)              |
+---------------------------------------------------------------------------------------+
                                           ^
                                           |
+---------------------------------------------------------------------------------------+
|                          BACKEND API & QUERY FULFILLMENT LAYER                        |
|                                                                                       |
|  1. Search & Filter Engine  (Trade, Region, Suburb, Postcode, Quality Score)         |
|  2. Quota & Token Manager   (Validate & debit Premium / Standard / Low quotas)        |
|  3. Deduplication & Locking (Prevent conflicting outreach across team members)        |
|  4. Note & Audit Manager    (Upsert user note, aggregate team feedback for Admin)     |
+---------------------------------------------------------------------------------------+
                                           ^
                                           |  REST API / WebSockets
                                           v
+---------------------------------------------------------------------------------------+
|                              FRONTEND CLIENT (Next.js 14)                             |
|                                                                                       |
|  - Search & Discovery Tab    (Query central DB, preview leads, claim with quota)      |
|  - Lead Directory & Modals   (View business profile, verified founder, ABN)           |
|  - Note Add / Update System  (Add/Edit own note + inspect all team notes on lead)     |
|  - Admin Dashboard           (Audit provenance, review lead quality across team notes)|
+---------------------------------------------------------------------------------------+
```

---

## 3. Database Schema & Models

### 3.1 `businesses` Table (Master Catalog)
Stores the golden record for each discovered Australian enterprise:
```sql
CREATE TABLE businesses (
    id SERIAL PRIMARY KEY,
    business_name VARCHAR(255) NOT NULL,
    trading_name VARCHAR(255),
    abn VARCHAR(20) INDEX,
    abn_status VARCHAR(50),
    entity_type VARCHAR(100),
    trade VARCHAR(100) NOT NULL INDEX,
    state VARCHAR(20) NOT NULL INDEX,
    suburb VARCHAR(100) INDEX,
    postcode VARCHAR(10) INDEX,
    address TEXT,
    lat FLOAT,
    lon FLOAT,
    phone VARCHAR(50) INDEX,
    phone_valid BOOLEAN DEFAULT FALSE,
    website VARCHAR(500),
    website_live BOOLEAN DEFAULT FALSE,
    email_published VARCHAR(255),
    email_status VARCHAR(20) DEFAULT 'none', -- 'valid', 'risky', 'invalid', 'none'
    founder_name VARCHAR(255),
    founder_role VARCHAR(255),
    founder_source_url VARCHAR(500),
    licence_number VARCHAR(100),
    licence_status VARCHAR(50),
    score INTEGER DEFAULT 0 INDEX,
    tier VARCHAR(20) DEFAULT 'Low' INDEX,    -- 'Premium', 'Standard', 'Low'
    first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_verified TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### 3.2 `lead_notes` Table (Multi-User Feedback Loop)
Enforces **one note per user per lead**, while retaining all user notes for admin review:
```sql
CREATE TABLE lead_notes (
    id VARCHAR(64) PRIMARY KEY,
    lead_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_name VARCHAR(255) NOT NULL,
    user_role VARCHAR(20) NOT NULL,          -- 'admin', 'member'
    content TEXT NOT NULL,
    quality_tag VARCHAR(50) NOT NULL,        -- 'High Quality', 'Interested', 'Follow-up', 'Invalid Info', 'Not Interested', 'General'
    rating INTEGER CHECK (rating BETWEEN 1 AND 5), -- Optional 1-5 rating
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    -- Hard constraint: A user can only have ONE note per lead (upsert on duplicate)
    CONSTRAINT uq_lead_user_note UNIQUE (lead_id, user_id)
);

CREATE INDEX idx_lead_notes_lead ON lead_notes(lead_id);
CREATE INDEX idx_lead_notes_user ON lead_notes(user_id);
```

### 3.3 `user_lead_actions` Table (Claims & Quotas)
Tracks which user unlocked/claimed which lead and when:
```sql
CREATE TABLE user_lead_actions (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lead_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    tier VARCHAR(20) NOT NULL,               -- 'Premium', 'Standard', 'Low'
    action VARCHAR(50) DEFAULT 'used',       -- 'claimed', 'used', 'exported'
    outreach_status VARCHAR(50) DEFAULT 'New', -- 'New', 'Contacted', 'Follow-up', 'Converted', 'Not Interested'
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_user_claimed_lead UNIQUE (user_id, lead_id)
);
```

---

## 4. Search, Quota Fulfillment & Distribution Logic

### 4.1 Search Query Fulfillment Flow
When a user searches the catalog:
1. **Query Construction**:
   - User specifies: `trade` (e.g. `plumber`), `region/suburb` (e.g. `Eastern Suburbs`), `min_score` (e.g. `70`), `tier` (e.g. `Premium`), and boolean flags (e.g. `has_founder=true`).
2. **Database Filtering**:
   - Backend queries the central `businesses` table.
   - Suppressed entries (`suppression` table) are automatically excluded.
3. **Availability & Collision Check**:
   - For members, the system checks if the lead is already claimed by another teammate (or marks it as shared/claimed depending on team sharing settings).
4. **Quota Validation**:
   - Before revealing or claiming a batch of $N$ leads of tier $T$, the system verifies:
     $$\text{user.quota}[T].\text{used} + N \le \text{user.quota}[T].\text{total}$$
5. **Atomic Claim & Deduction**:
   - The transaction debits the user's quota and records the claim in `user_lead_actions`.
   - The verified leads are delivered to the user's workspace.

---

## 5. Note Management Logic

### 5.1 Business Rules
1. **Single Note Per User Per Lead**:
   - When User $U$ opens Lead $L$:
     - If a note by $U$ on $L$ already exists, the UI presents it in **Edit/Update** mode.
     - If no note exists by $U$ on $L$, the UI presents it in **Add Note** mode.
     - Submitting will perform an **UPSERT** (`INSERT INTO lead_notes ... ON CONFLICT(lead_id, user_id) DO UPDATE SET content = EXCLUDED.content, quality_tag = EXCLUDED.quality_tag, updated_at = CURRENT_TIMESTAMP`).
2. **Unrestricted Scope**:
   - A user can attach a note to any lead in the catalog (claimed, standard, or newly discovered). There is no limitation on which leads a user can annotate.
3. **Admin Feedback Aggregation**:
   - Admins can inspect all notes left by any user on any lead:
     $$\text{Notes}(L) = \{ \text{Note}_{U_1}, \text{Note}_{U_2}, \dots \}$$
   - This provides the Admin with an immediate qualitative audit trail:
     - Was the phone number answered by the listed founder?
     - Did the business convert or express interest?
     - Were the details outdated or inaccurate?
   - Aggregated note sentiment can inform manual score adjustments or lead tier updates.

---

## 6. REST API Specification (Frontend-to-Backend Contract)

### 6.1 Leads Endpoints
- `GET /api/leads`
  - Query parameters: `trade`, `state`, `suburb`, `tier`, `min_score`, `has_founder`, `page`, `page_size`.
  - Returns paginated list of matching leads.
- `GET /api/leads/:id`
  - Returns complete business details, including verification flags and evidence records.
- `POST /api/leads/:id/claim`
  - Body: `{ userId: string }`
  - Validates quota and marks lead as claimed/used by this user.

### 6.2 Notes Endpoints
- `GET /api/leads/:id/notes`
  - Returns all notes for lead `:id` across all users:
    ```json
    [
      {
        "id": "note_123",
        "leadId": 1,
        "userId": "usr_sarah",
        "userName": "Sarah Connor",
        "userRole": "member",
        "userAvatar": "https://...",
        "content": "Spoke directly with Jack Howard (owner). Very interested.",
        "qualityTag": "Interested",
        "rating": 5,
        "createdAt": "2026-11-04 14:20:00",
        "updatedAt": "2026-11-04 14:20:00"
      }
    ]
    ```
- `GET /api/leads/:id/notes/mine`
  - Returns the authenticated user's specific note for lead `:id` (or `null` if none).
- `PUT /api/leads/:id/notes/mine`
  - Body:
    ```json
    {
      "content": "Updated notes after follow-up call...",
      "qualityTag": "Interested",
      "rating": 5
    }
    ```
  - Performs upsert adhering to the `UNIQUE(lead_id, user_id)` constraint.
- `DELETE /api/leads/:id/notes/mine`
  - Deletes the authenticated user's note for this lead.

### 6.3 Admin Quality Review Endpoints
- `GET /api/admin/leads/reviewed`
  - Returns leads that have received user notes and ratings, sorted by recent activity or aggregate quality tags, enabling admins to review team feedback at a glance.
