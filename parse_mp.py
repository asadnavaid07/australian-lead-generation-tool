import httpx
from bs4 import BeautifulSoup
import re

headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessBot/1.0"}
r = httpx.get("https://masterplumbers.com.au/directory/", headers=headers, timeout=20)
soup = BeautifulSoup(r.text, "html.parser")

# Find listing items or cards
print("Looking for items...")
# Find all links or text
entries = []
# Check for common classes or tags
for tag in soup.find_all(True):
    cls = tag.get("class", [])
    if any("card" in c or "item" in c or "member" in c or "directory" in c for c in cls):
        text = tag.get_text(separator=" ", strip=True)
        if len(text) > 30 and ("NSW" in text or "Phone" in text or "plumb" in text.lower()):
            entries.append((tag.name, cls, text[:150]))

print(f"Candidate elements: {len(entries)}")
for e in entries[:5]:
    print(e)
