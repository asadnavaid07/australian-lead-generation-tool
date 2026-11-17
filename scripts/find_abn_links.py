import httpx
from bs4 import BeautifulSoup

url = "https://data.gov.au/data/dataset/5bd7fcab-e315-42cb-8daf-50b7efc2027e"
headers = {"User-Agent": "Mozilla/5.0"}
resp = httpx.get(url, headers=headers, follow_redirects=True, timeout=20)
print("Status:", resp.status_code)
soup = BeautifulSoup(resp.text, "html.parser")
for a in soup.find_all("a", href=True):
    href = a["href"]
    text = a.get_text(strip=True)
    if any(k in href.lower() or k in text.lower() for k in ["zip", "xml", "part", "abr", "abn", "download", "dist"]):
        print(f"Text: {text} -> {href}")
