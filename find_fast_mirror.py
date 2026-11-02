import httpx
import time

mirrors = [
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]

q = '[out:json][timeout:15];node["craft"="plumber"](-33.95,151.15,-33.80,151.30);out center tags;'
headers = {"User-Agent": "AUBusinessLeadBot/1.0 (TestingMirrors; mail@test.org)"}

for m in mirrors:
    t0 = time.time()
    try:
        r = httpx.post(m, data={"data": q}, headers=headers, timeout=12)
        elapsed = time.time() - t0
        print(f"{m} -> status {r.status_code} in {elapsed:.2f}s (len={len(r.text)})", flush=True)
    except Exception as e:
        print(f"{m} -> failed ({e})", flush=True)
