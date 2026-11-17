import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()
db_url = os.getenv('DATABASE_URL')
p = urllib.parse.urlparse(db_url)
pg = pg8000.native.Connection(user=p.username, password=p.password, host=p.hostname, port=p.port or 5432, database=p.path[1:], ssl_context=True)
pg.run("DELETE FROM owners WHERE display_name IN ('Dy Plumbers', 'Dial Up', 'John Doe');")
pg.run("UPDATE businesses SET owner_verified = FALSE, owner_display_name = NULL, owner_name_full = NULL WHERE owner_display_name IN ('Dy Plumbers', 'Dial Up', 'John Doe');")
print('Cleaned up placeholders.')
pg.close()
