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

from app.enrich.website_crawler import WebsiteCrawler
from app.enrich.founder_extract import FounderExtractor
from app.llm import GeminiProvider
from app.scoring import calculate_lead_score

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("gemini_founder_enricher")

DB_PATH = "data/leads.db"


def enrich_founders_with_gemini():
    if not os.path.exists(DB_PATH):
        print(f"Error: Database {DB_PATH} not found.")
        return

    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()

    # Select leads that don't have a verified founder yet but have a website
    cursor.execute(
        """
        SELECT id, business_name, website, entity_type, phone, email_published
        FROM businesses
        WHERE (founder_name IS NULL OR founder_name = '')
          AND website IS NOT NULL
          AND website != ''
        """
    )
    targets = [dict(r) for r in cursor.fetchall()]
    total_targets = len(targets)

    print(f"\n=======================================================")
    print(f"  GEMINI LLM FOUNDER & DECISION MAKER EXTRACTION")
    print(f"  Model: gemini-3.5-flash-lite (Active & Live)")
    print(f"  Candidate websites to scan: {total_targets}")
    print(f"=======================================================\n")

    if not targets:
        print("All businesses already have verified founders or lack websites.")
        conn.close()
        return

    crawler = WebsiteCrawler(max_pages_per_site=2, timeout_sec=4)
    extractor = FounderExtractor(GeminiProvider(model="gemini-3.5-flash-lite"))

    def process_lead(lead):
        biz_id = lead["id"]
        name = lead["business_name"]
        url = lead["website"]

        try:
            crawl_data = crawler.crawl_site(url)
            about_text = crawl_data.get("about_text", "").strip()

            if not about_text or len(about_text) < 40:
                return biz_id, name, None

            founder_res = extractor.extract_founder(about_text, url, name)
            return biz_id, name, founder_res
        except Exception as e:
            logger.debug(f"Error processing {name}: {e}")
            return biz_id, name, None

    print(f"-> Concurrently scanning {total_targets} websites with 6 workers...\n", flush=True)

    newly_found = 0
    now_iso = datetime.utcnow().isoformat()

    with ThreadPoolExecutor(max_workers=6) as executor:
        futures = [executor.submit(process_lead, lead) for lead in targets]
        for i, f in enumerate(as_completed(futures), 1):
            biz_id, name, founder_res = f.result()

            if founder_res and founder_res.get("founder_name"):
                fname = founder_res["founder_name"]
                frole = founder_res.get("founder_role", "Owner/Founder")
                furl = founder_res.get("founder_source_url", "")
                quote = founder_res.get("evidence_quote", "")
                newly_found += 1

                print(f"  ★ [FOUND] {name} -> {fname} ({frole})", flush=True)

                # Insert evidence
                cursor.execute(
                    """
                    INSERT INTO evidence (business_id, field, value, source_name, source_url, confidence, retrieved_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (biz_id, "founder_name", fname, "gemini_llm_verified", furl, 0.95, now_iso),
                )

                # Update business record
                cursor.execute(
                    """
                    UPDATE businesses
                    SET founder_name = ?,
                        founder_role = ?,
                        founder_source_url = ?,
                        last_verified = ?
                    WHERE id = ?
                    """,
                    (fname, frole, furl, now_iso, biz_id),
                )

                # Recalculate lead score
                cursor.execute("SELECT * FROM businesses WHERE id = ?", (biz_id,))
                updated_biz = dict(cursor.fetchone())
                new_score, new_tier, _ = calculate_lead_score(updated_biz)

                cursor.execute("UPDATE businesses SET score = ?, tier = ? WHERE id = ?", (new_score, new_tier, biz_id))
                conn.commit()

            if i % 15 == 0 or i == total_targets:
                print(f"  -> Progress: [{i}/{total_targets}] websites analyzed (Found so far: {newly_found})...", flush=True)

    conn.commit()

    # Final summary
    cursor.execute("SELECT COUNT(*), COUNT(founder_name) FROM businesses")
    total_biz, total_founders = cursor.fetchone()
    conn.close()

    print("\n" + "=" * 55)
    print("  GEMINI EXTRACTION COMPLETE — SUMMARY")
    print("=" * 55)
    print(f"  Websites Analyzed:             {total_targets}")
    print(f"  New Founders Extracted:        {newly_found}")
    print(f"  Total Verified Founders in DB: {total_founders} ({total_founders/total_biz*100:.1f}%)")
    print("=" * 55 + "\n")


if __name__ == "__main__":
    enrich_founders_with_gemini()
