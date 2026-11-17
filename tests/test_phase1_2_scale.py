import os
import sys
import unittest
import urllib.parse
import pg8000.native
import dotenv

sys.path.insert(0, ".")
dotenv.load_dotenv()

from app.verify.phone_verify import is_au_mobile, verify_phone_number
from app.enrich.founder_extract import validate_person_name, verify_quote_in_text
from app.resolve.entity_match import PLATFORM_DOMAIN_BLOCKLIST
from scripts.abn_bulk_stream import derive_display_name


class TestPhase1And2Scale(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        db_url = os.getenv("DATABASE_URL")
        assert db_url, "DATABASE_URL must be defined in .env"
        p = urllib.parse.urlparse(db_url)
        cls.conn = pg8000.native.Connection(
            user=p.username,
            password=p.password,
            host=p.hostname,
            port=p.port or 5432,
            database=p.path[1:],
            ssl_context=True,
        )

    @classmethod
    def tearDownClass(cls):
        cls.conn.close()

    def test_database_connection_and_table_integrity(self):
        """Verify all 6 core tables exist in Neon Postgres."""
        tables = [r[0] for r in self.conn.run("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public';")]
        for t in ["businesses", "owners", "evidence", "job_queue", "quarantined_businesses", "stats_snapshot"]:
            self.assertIn(t, tables, f"Missing table: {t}")

    def test_deduplication_at_scale_zero_duplicates(self):
        """Verify 0 duplicate ABNs, 0 duplicate domains, and 0 duplicate AU mobiles across entire database."""
        abn_dups = self.conn.run("SELECT abn, count(*) FROM businesses WHERE abn IS NOT NULL GROUP BY abn HAVING count(*) > 1;")
        self.assertEqual(len(abn_dups), 0, f"Found duplicate ABNs: {abn_dups}")

        domain_dups = self.conn.run("SELECT domain, count(*) FROM businesses WHERE domain IS NOT NULL GROUP BY domain HAVING count(*) > 1;")
        self.assertEqual(len(domain_dups), 0, f"Found duplicate domains: {domain_dups}")

        mobile_dups = self.conn.run("SELECT phone_e164, count(*) FROM businesses WHERE phone_e164 IS NOT NULL AND has_mobile = true GROUP BY phone_e164 HAVING count(*) > 1;")
        self.assertEqual(len(mobile_dups), 0, f"Found duplicate mobiles: {mobile_dups}")

    def test_platform_domain_blocklist(self):
        """Ensure aggregator and social domains are strictly blocked from business domain fields."""
        for dom in ["google.com", "fresha.com", "facebook.com", "instagram.com", "truelocal.com.au"]:
            self.assertIn(dom, PLATFORM_DOMAIN_BLOCKLIST)
            in_db = self.conn.run(f"SELECT count(*) FROM businesses WHERE domain = '{dom}';")[0][0]
            self.assertEqual(in_db, 0, f"Blocked platform domain '{dom}' found in businesses table!")

    def test_au_mobile_strict_validation(self):
        """Test Australian mobile detection (04xx and +614xx)."""
        self.assertTrue(is_au_mobile("+61412345678"))
        self.assertTrue(is_au_mobile("0412345678"))
        self.assertTrue(is_au_mobile("0499 888 777"))
        # Landlines and 1300/1800 numbers MUST NOT be marked mobile
        self.assertFalse(is_au_mobile("0298949623"))
        self.assertFalse(is_au_mobile("+61298949623"))
        self.assertFalse(is_au_mobile("1300123456"))
        self.assertFalse(is_au_mobile("1800654321"))

    def test_owner_name_validation(self):
        """Test strict owner name validation (2-3 tokens, no stop words)."""
        self.assertTrue(validate_person_name("Dan Winning"))
        self.assertTrue(validate_person_name("Tim Von Behr"))
        self.assertTrue(validate_person_name("John Smith"))
        self.assertFalse(validate_person_name("Director"))
        self.assertFalse(validate_person_name("Sydney Plumbing Services"))
        self.assertFalse(validate_person_name("Plumber Dan"))

    def test_derive_display_name(self):
        """Test ATO format conversion to standard First + Last display name."""
        self.assertEqual(derive_display_name("AOUN, ANDREW"), "Andrew Aoun")
        self.assertEqual(derive_display_name("SUTTOR, BEN LINDON EAMES"), "Ben Suttor")
        self.assertEqual(derive_display_name("Luke Goodlet"), "Luke Goodlet")

    def test_stats_snapshots_exist(self):
        """Verify snapshots are recorded by system heartbeat."""
        cnt = self.conn.run("SELECT count(*) FROM stats_snapshot;")[0][0]
        self.assertGreater(cnt, 0, "No stats snapshots recorded!")


if __name__ == "__main__":
    unittest.main()
