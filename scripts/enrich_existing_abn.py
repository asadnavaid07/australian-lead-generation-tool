import sys
import os
import sqlite3
import logging
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor, as_completed

# Ensure UTF-8 output on Windows
sys.stdout.reconfigure(encoding='utf-8')

# Ensure root workspace is in sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.collectors.abn_lookup import ABNLookupService, verify_business_abn
from app.scoring import calculate_lead_score

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("abn_enricher")

DB_PATH = "data/leads.db"


def enrich_database_with_abn():
    if not os.path.exists(DB_PATH):
        print(f"Error: Database {DB_PATH} does not exist.")
        return

    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()

    cursor.execute("SELECT * FROM businesses")
    rows = cursor.fetchall()
    total_records = len(rows)
    print(f"\n=======================================================")
    print(f"  AUSTRALIA ABN LOOKUP & FOUNDER ENRICHMENT ENGINE")
    print(f"  Total records in database: {total_records}")
    print(f"=======================================================\n")

    abn_service = ABNLookupService(min_similarity=0.82)

    businesses = [dict(r) for r in rows]

    def process_item(biz):
        try:
            res = verify_business_abn(biz, abn_service)
            return biz["id"], biz["business_name"], biz.get("founder_name"), res
        except Exception as e:
            logger.debug(f"Error checking {biz.get('business_name')}: {e}")
            return biz["id"], biz["business_name"], biz.get("founder_name"), None

    print(f"-> Querying Australian Business Register (abr.business.gov.au) with 8 workers...")
    matched_abn = 0
    new_founders = 0
    sole_traders = 0
    private_companies = 0
    other_entities = 0

    results = []
    with ThreadPoolExecutor(max_workers=8) as executor:
        futures = [executor.submit(process_item, b) for b in businesses]
        for i, f in enumerate(as_completed(futures), 1):
            biz_id, name, existing_founder, abn_res = f.result()
            results.append((biz_id, name, existing_founder, abn_res))
            if i % 25 == 0 or i == total_records:
                print(f"   [{i}/{total_records}] businesses queried...", flush=True)

    print("\n-> Updating database records, recalculating lead scores...")

    now_iso = datetime.utcnow().isoformat()

    for biz_id, name, existing_founder, abn_res in results:
        if not abn_res:
            continue

        abn = abn_res.get("abn")
        abn_status = abn_res.get("abn_status")
        entity_type = abn_res.get("entity_type", "Australian Entity")
        matched_abn += 1

        if "sole trader" in entity_type.lower() or "individual" in entity_type.lower():
            sole_traders += 1
        elif "company" in entity_type.lower() or "pty" in entity_type.lower():
            private_companies += 1
        else:
            other_entities += 1

        # Check for extracted founder
        founder_to_set = existing_founder
        founder_role_to_set = None
        founder_url_to_set = None

        if not existing_founder and abn_res.get("founder_name"):
            founder_to_set = abn_res["founder_name"]
            founder_role_to_set = abn_res.get("founder_role", "Sole Proprietor / Legal Owner")
            founder_url_to_set = abn_res.get("founder_source_url")
            new_founders += 1

            # Insert evidence for founder
            cursor.execute(
                """
                INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    biz_id,
                    "founder_name",
                    founder_to_set,
                    "abr_sole_trader_registry",
                    founder_url_to_set,
                    1.0,
                    now_iso,
                ),
            )

        # Insert evidence for ABN
        if abn_res.get("evidence"):
            ev = abn_res["evidence"]
            cursor.execute(
                """
                INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    biz_id,
                    "abn",
                    abn,
                    ev.get("source_name", "abn_lookup_public"),
                    ev.get("source_url", ""),
                    ev.get("confidence", 1.0),
                    now_iso,
                ),
            )

        # Fetch current full biz row to recalculate score
        cursor.execute("SELECT * FROM businesses WHERE id = ?", (biz_id,))
        current_biz = dict(cursor.fetchone())
        current_biz["abn"] = abn
        current_biz["abn_status"] = abn_status
        current_biz["entity_type"] = entity_type
        if founder_to_set:
            current_biz["founder_name"] = founder_to_set
            current_biz["founder_role"] = founder_role_to_set or current_biz.get("founder_role")
            current_biz["founder_source_url"] = founder_url_to_set or current_biz.get("founder_source_url")

        new_score, new_tier, _ = calculate_lead_score(current_biz)

        # Update businesses table
        cursor.execute(
            """
            UPDATE businesses
            SET abn = ?,
                abn_status = ?,
                entity_type = ?,
                founder_name = COALESCE(?, founder_name),
                founder_role = COALESCE(?, founder_role),
                founder_source_url = COALESCE(?, founder_source_url),
                score = ?,
                tier = ?,
                last_verified = ?
            WHERE id = ?
            """,
            (
                abn,
                abn_status,
                entity_type,
                founder_to_set,
                founder_role_to_set,
                founder_url_to_set,
                new_score,
                new_tier,
                now_iso,
                biz_id,
            ),
        )

    conn.commit()

    # Get final stats
    cursor.execute("SELECT COUNT(*), COUNT(abn), COUNT(founder_name) FROM businesses")
    final_total, final_abn, final_founders = cursor.fetchone()

    cursor.execute("SELECT tier, COUNT(*) FROM businesses GROUP BY tier")
    tier_dist = dict(cursor.fetchall())

    conn.close()

    print("\n" + "=" * 55)
    print("  ENRICHMENT COMPLETE — FINAL REPORT")
    print("=" * 55)
    print(f"  Total Businesses in DB:       {final_total}")
    print(f"  ABNs Successfully Matched:    {final_abn} ({final_abn/final_total*100:.1f}%)")
    print(f"  - Sole Traders / Individuals: {sole_traders}")
    print(f"  - Private Companies (Pty Ltd):{private_companies}")
    print(f"  - Other (Trusts/Partnerships):{other_entities}")
    print(f"  ---------------------------------------------------")
    print(f"  Total Owners/Founders Found:  {final_founders} ({final_founders/final_total*100:.1f}%)")
    print(f"    • Previously identified:    {final_founders - new_founders}")
    print(f"    • Newly identified by ABN:  {new_founders}")
    print(f"  ---------------------------------------------------")
    print(f"  New Lead Tiers Distribution:  {tier_dist}")
    print("=" * 55 + "\n")


if __name__ == "__main__":
    enrich_database_with_abn()
