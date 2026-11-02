import httpx
import time
import json

headers = {
    "User-Agent": "AUBusinessLeadCollector/1.0 (LeadGenResearch; contact@leadgen-au.org)",
    "Referer": "https://leadgen-au.org",
    "Accept": "application/json",
}

# 20 Focused high-density tiles across NSW
tiles = [
    ("Sydney CBD & Surry Hills", [-33.90, 151.18, -33.85, 151.24]),
    ("Sydney North Shore (North Sydney / Chatswood)", [-33.84, 151.16, -33.77, 151.22]),
    ("Sydney Eastern Suburbs (Bondi / Randwick)", [-33.94, 151.22, -33.87, 151.28]),
    ("Sydney Inner West (Newtown / Marrickville / Ashfield)", [-33.92, 151.12, -33.87, 151.18]),
    ("Sydney Parramatta & Westmead", [-33.84, 150.97, -33.79, 151.04]),
    ("Sydney Ryde & Macquarie Park", [-33.82, 151.08, -33.76, 151.15]),
    ("Sydney Bankstown & Canterbury", [-33.95, 151.00, -33.90, 151.10]),
    ("Sydney Blacktown & Seven Hills", [-33.80, 150.87, -33.74, 150.95]),
    ("Sydney Penrith & St Marys", [-33.78, 150.67, -33.73, 150.78]),
    ("Sydney Liverpool & Casula", [-33.96, 150.88, -33.90, 150.95]),
    ("Sydney Campbelltown", [-34.09, 150.78, -34.02, 150.86]),
    ("Sydney Sutherland Shire & Cronulla", [-34.07, 151.05, -34.01, 151.16]),
    ("Sydney Northern Beaches (Brookvale / Manly)", [-33.81, 151.24, -33.73, 151.31]),
    ("Sydney Hills District (Castle Hill / Baulkham Hills)", [-33.76, 150.96, -33.70, 151.03]),
    ("Sydney Hornsby & Asquith", [-33.72, 151.08, -33.67, 151.13]),
    ("Central Coast (Gosford / Erina)", [-33.45, 151.30, -33.40, 151.39]),
    ("Newcastle (City / Hamilton / Merewether)", [-32.95, 151.72, -32.90, 151.79]),
    ("Wollongong (City / Fairy Meadow)", [-34.45, 150.86, -34.39, 150.92]),
    ("Byron Bay & Tweed", [-28.67, 153.58, -28.62, 153.64]),
    ("Port Macquarie", [-31.46, 152.88, -31.41, 152.94]),
]

all_elements = []

for name, (min_lat, min_lon, max_lat, max_lon) in tiles:
    q = f"""[out:json][timeout:35];
    (
      node["craft"="plumber"]({min_lat},{min_lon},{max_lat},{max_lon});
      way["craft"="plumber"]({min_lat},{min_lon},{max_lat},{max_lon});
      node["shop"="plumber"]({min_lat},{min_lon},{max_lat},{max_lon});
      way["shop"="plumber"]({min_lat},{min_lon},{max_lat},{max_lon});
      node["craft"="gasfitter"]({min_lat},{min_lon},{max_lat},{max_lon});
      way["craft"="gasfitter"]({min_lat},{min_lon},{max_lat},{max_lon});
    );
    out center tags;"""
    
    t0 = time.time()
    try:
        r = httpx.post("https://overpass-api.de/api/interpreter", data={"data": q}, headers=headers, timeout=40)
        if r.status_code == 200:
            elems = r.json().get("elements", [])
            named = [e for e in elems if "name" in e.get("tags", {})]
            print(f"[{name}] {len(named)} named businesses in {time.time()-t0:.1f}s", flush=True)
            for x in named:
                x["_tile"] = name
            all_elements.extend(named)
        elif r.status_code == 429:
            print(f"[{name}] 429 rate limit, sleeping 5s...", flush=True)
            time.sleep(5)
        else:
            print(f"[{name}] Status {r.status_code} in {time.time()-t0:.1f}s", flush=True)
    except Exception as ex:
        print(f"[{name}] Error: {ex}", flush=True)
    time.sleep(1.0)

print(f"\nTOTAL NAMED TRADES RETRIEVED: {len(all_elements)}", flush=True)
# Deduplicate by name
unique = {}
for e in all_elements:
    nm = e["tags"].get("name", "").strip().lower()
    if nm and nm not in unique:
        unique[nm] = e
print(f"UNIQUE BUSINESSES: {len(unique)}", flush=True)

with open("data/raw_osm_leads.json", "w", encoding="utf-8") as f:
    json.dump(all_elements, f, indent=2)
