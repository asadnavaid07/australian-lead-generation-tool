import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()
db_url = os.getenv('DATABASE_URL')
p = urllib.parse.urlparse(db_url)
pg = pg8000.native.Connection(user=p.username, password=p.password, host=p.hostname, port=p.port or 5432, database=p.path[1:], ssl_context=True)
c1 = pg.run("SELECT COUNT(*) FROM businesses WHERE last_enriched_at IS NULL;")[0][0]
c2 = pg.run("SELECT COUNT(*) FROM businesses WHERE owner_verified = FALSE OR owner_verified IS NULL;")[0][0]
c3 = pg.run("SELECT COUNT(*) FROM businesses WHERE website IS NOT NULL AND website != '';")[0][0]
print(f'last_enriched_at IS NULL: {c1}')
print(f'owner_verified is FALSE/NULL: {c2}')
print(f'has website: {c3}')
pg.close()
