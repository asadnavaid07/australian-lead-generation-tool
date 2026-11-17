import os, urllib.parse, pg8000.native
from dotenv import load_dotenv
load_dotenv()
db_url = os.getenv('DATABASE_URL')
p = urllib.parse.urlparse(db_url)
pg = pg8000.native.Connection(user=p.username, password=p.password, host=p.hostname, port=p.port or 5432, database=p.path[1:], ssl_context=True)
cols = pg.run("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'owners';")
print('OWNERS COLS:', cols)
q_cols = pg.run("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'job_queue';")
print('JOB QUEUE COLS:', q_cols)
pg.close()
