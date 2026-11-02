import httpx
from bs4 import BeautifulSoup

headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessBot/1.0"}
r = httpx.get("https://masterplumbers.com.au/directory/", headers=headers, timeout=20)
soup = BeautifulSoup(r.text, "html.parser")

# Find the form action and method
form = soup.find("form")
if form:
    print("Form action:", form.get("action"), "method:", form.get("method"))

# Find business card structure
h3s = soup.find_all("h3")
print("Total H3s:", len(h3s))
for h in h3s[:5]:
    parent = h.find_parent("div")
    print("\n--- Business:", h.get_text(strip=True))
    if parent:
        for p in parent.find_all(["p", "div", "a", "span"]):
            t = p.get_text(strip=True)
            if t and t != h.get_text(strip=True):
                print("   ", t, "| href:", p.get("href"))
