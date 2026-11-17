import os, httpx, json, re
from dotenv import load_dotenv
load_dotenv()
from app.enrich.contact_extract import AU_PHONE_REGEX, AU_MOBILE_REGEX, normalize_au_phone

headers = {'X-API-KEY': os.getenv('SERPER_API_KEY'), 'Content-Type': 'application/json'}

queries = [
    'bakery Sydney "04"',
    'cafe Sydney "04"',
    'barber Sydney "04"',
    'gym Melbourne "04"',
    'mechanic Brisbane "04"'
]

for q in queries:
    payload = json.dumps({'q': q, 'gl': 'au', 'hl': 'en', 'num': 10})
    r = httpx.post('https://google.serper.dev/search', headers=headers, content=payload, timeout=10)
    data = r.json()
    items = data.get('organic', [])
    phones_found = []
    for it in items:
        text = it.get('title', '') + ' ' + it.get('snippet', '')
        for m in AU_MOBILE_REGEX.findall(text):
            norm = normalize_au_phone(m)
            if norm:
                phones_found.append((it.get('title')[:35], norm))
    print(f"Query: {q} -> Found {len(phones_found)} AU mobile numbers:")
    for title, ph in phones_found[:3]:
        print(f"   {title} -> {ph}")
