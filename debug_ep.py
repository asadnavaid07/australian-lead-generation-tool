import httpx

q = '[out:json];node["craft"="plumber"](-33.95,151.15,-33.80,151.30);out;'
headers = {"User-Agent": "AUBusinessBot/1.0 (Testing; test@example.com)"}

try:
    r = httpx.post("https://overpass-api.de/api/interpreter", data={"data": q}, headers=headers, timeout=10)
    print("overpass-api.de:", r.status_code, r.text[:200])
except Exception as e:
    print("overpass-api.de error:", e)

try:
    r = httpx.get(f"https://overpass-api.de/api/interpreter?data={q}", headers=headers, timeout=10)
    print("overpass-api.de GET:", r.status_code, r.text[:200])
except Exception as e:
    print("overpass-api.de GET error:", e)
