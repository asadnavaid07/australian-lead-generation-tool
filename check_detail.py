import httpx
from bs4 import BeautifulSoup

headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessBot/1.0"}
url = "https://masterplumbers.com.au/master-plumber/alan-oxfords-plumbing-and-electrical/"
r = httpx.get(url, headers=headers, timeout=15)
soup = BeautifulSoup(r.text, "html.parser")

print("Title:", soup.title.string)
# Print text contents
for p in soup.find_all(["p", "div", "a", "span", "li"]):
    t = p.get_text(separator=" | ", strip=True)
    if any(k in t.lower() for k in ["phone", "email", "address", "website", "suburb", "postcode", "licence", "abn"]):
        if len(t) < 150:
            print(" ->", t)
