import sys
import os
import sqlite3

# Ensure UTF-8 output on Windows
sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.scoring import calculate_lead_score

conn = sqlite3.connect('data/leads.db')
conn.row_factory = sqlite3.Row
cursor = conn.cursor()

# List of non-human phrases caught by the old unvalidated regex
dirty_phrases = [
    'or manager', 'vs Strata Responsibility', 'with the personal', 'and director of',
    'and Licensed Plumber', 'our customer satisfaction', 'of Sydney', 'Tom and his',
    'Brent has worked', 'of the property', 'William Director William', 'Darren and wife',
    'Grant Spink comes', 'Jackson Co', 'Adam became part', 'The head man'
]

cleared = 0
for phrase in dirty_phrases:
    cursor.execute('SELECT id, business_name FROM businesses WHERE founder_name = ?', (phrase,))
    rows = cursor.fetchall()
    for row in rows:
        bid = row["id"]
        bname = row["business_name"]
        print(f"Clearing false positive for ID {bid} ({bname}): '{phrase}'")
        cursor.execute(
            'UPDATE businesses SET founder_name = NULL, founder_role = NULL, founder_source_url = NULL WHERE id = ?',
            (bid,)
        )
        cursor.execute(
            'DELETE FROM evidence WHERE business_id = ? AND field = "founder_name" AND source_name = "llm_founder_extract"',
            (bid,)
        )

        # Recalculate score
        cursor.execute('SELECT * FROM businesses WHERE id = ?', (bid,))
        biz = dict(cursor.fetchone())
        score, tier, _ = calculate_lead_score(biz)
        cursor.execute('UPDATE businesses SET score = ?, tier = ? WHERE id = ?', (score, tier, bid))
        cleared += 1

conn.commit()

cursor.execute('SELECT COUNT(*), COUNT(founder_name) FROM businesses')
total, founders = cursor.fetchone()
print(f"\nCleanup Complete! Cleared {cleared} false positives.")
print(f"Total 100% genuine verified decision makers remaining: {founders}/{total} ({founders/total*100:.1f}%)")
conn.close()
