import httpx
from bs4 import BeautifulSoup

headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessBot/1.0"}
url = "https://masterplumbers.com.au/master-plumber/alan-oxfords-plumbing-and-electrical/"
r = httpx.get(url, headers=headers, timeout=15)
soup = BeautifulSoup(r.text, "html.parser")

for a in soup.find_all("a"):
    href = a.get("href", "")
    text = a.get_text(strip=True)
    if "tel:" in href or "mailto:" in href or "http" in href and "masterplumbers" not in href:
        print(f"Link: '{text}' -> {href}")

# Find licence number
text = soup.get_text()
import re
lic_match = re.search(r"Contractors Licence\s*\|\s*([A-Za-z0-9]+)", text)
if lic_match:
    print("Found licence:", lic_match.group(1))

addr_match = re.search(r"Visit Website\s*\|\s*([^|\n]+)", text)
if addr_match:
    print("Found address:", addr_match.group(1))
