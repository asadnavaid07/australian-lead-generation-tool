import httpx
from bs4 import BeautifulSoup

headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessBot/1.0"}
r = httpx.get("https://masterplumbers.com.au/directory/", headers=headers, timeout=20)
soup = BeautifulSoup(r.text, "html.parser")

target = soup.find(text=lambda t: t and "A1 Pronto Plumbing" in t)
if target:
    parent = target.parent
    print("Found target parent:", parent.name, parent.attrs)
    # Go up 3 levels
    for i in range(4):
        print(f"Level {i}:", parent.name, parent.get("class"))
        print("  Snippet:", parent.get_text(separator=" | ", strip=True)[:250])
        parent = parent.parent
