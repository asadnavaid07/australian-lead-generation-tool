import httpx
from bs4 import BeautifulSoup
import re

headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessBot/1.0"}

total_slugs = []
for page in range(1, 25):
    url = f"https://masterplumbers.com.au/directory/page/{page}/" if page > 1 else "https://masterplumbers.com.au/directory/"
    try:
        r = httpx.get(url, headers=headers, timeout=12)
        if r.status_code != 200:
            print(f"Page {page} status {r.status_code}, stopping.")
            break
        soup = BeautifulSoup(r.text, "html.parser")
        links = [a.get("href") for a in soup.find_all("a") if a.get("href") and "/master-plumber/" in a.get("href")]
        unique = list(dict.fromkeys(links))
        if not unique:
            print(f"Page {page} has 0 unique plumbers, stopping.")
            break
        total_slugs.extend(unique)
        print(f"Page {page}: found {len(unique)} plumbers (cumulative: {len(total_slugs)})")
    except Exception as e:
        print(f"Error page {page}: {e}")
        break

print(f"\nTOTAL MASTER PLUMBERS FOUND: {len(total_slugs)}")
