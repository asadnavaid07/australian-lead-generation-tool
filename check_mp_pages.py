import httpx
from bs4 import BeautifulSoup

headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessBot/1.0"}
r = httpx.get("https://masterplumbers.com.au/directory/", headers=headers, timeout=20)
soup = BeautifulSoup(r.text, "html.parser")

links = [a.get("href") for a in soup.find_all("a") if a.get("href") and "/master-plumber/" in a.get("href")]
unique_links = list(dict.fromkeys(links))
print("Plumber detail links on page 1:", len(unique_links))
for l in unique_links[:10]:
    print(" -", l)

# Check pagination
pagination_links = [a.get("href") for a in soup.find_all("a") if a.get("href") and ("page" in a.get("href") or "paged" in a.get("href"))]
print("\nPagination links:", list(dict.fromkeys(pagination_links)))
