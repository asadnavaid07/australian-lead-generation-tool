import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()
db_url = os.getenv('DATABASE_URL')
p = urllib.parse.urlparse(db_url)
pg = pg8000.native.Connection(user=p.username, password=p.password, host=p.hostname, port=p.port or 5432, database=p.path[1:], ssl_context=True)

total = pg.run('SELECT COUNT(*) FROM businesses;')[0][0]
has_web = pg.run("SELECT COUNT(*) FROM businesses WHERE website IS NOT NULL AND website != '';")[0][0]
has_mob = pg.run('SELECT COUNT(*) FROM businesses WHERE has_mobile = TRUE;')[0][0]
has_owner = pg.run('SELECT COUNT(*) FROM businesses WHERE owner_verified = TRUE;')[0][0]
has_abn = pg.run('SELECT COUNT(*) FROM businesses WHERE abn IS NOT NULL;')[0][0]

q_sole_trades = pg.run("SELECT COUNT(*) FROM businesses WHERE website IS NOT NULL AND (entity_type ILIKE '%sole%' OR entity_type ILIKE '%individual%' OR trade IN ('plumber','electrician','carpenter','builder','painter','roofer','tiler','concreter','plasterer','glazier','bricklayer','handyman'));")[0][0]
q_mob_no_owner = pg.run("SELECT COUNT(*) FROM businesses WHERE website IS NOT NULL AND has_mobile = TRUE AND (owner_verified = FALSE OR owner_verified IS NULL);")[0][0]

print(f'Total: {total}')
print(f'Has Website: {has_web}')
print(f'Has Mobile: {has_mob}')
print(f'Has Owner: {has_owner}')
print(f'Has ABN: {has_abn}')
print(f'Queue (a) Trades/Sole traders with website: {q_sole_trades}')
print(f'Queue (b) Mobile with website but no owner: {q_mob_no_owner}')
pg.close()
