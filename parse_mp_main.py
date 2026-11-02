import httpx
from bs4 import BeautifulSoup

headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AUBusinessBot/1.0"}
r = httpx.get("https://masterplumbers.com.au/directory/", headers=headers, timeout=20)
soup = BeautifulSoup(r.text, "html.parser")

# Find main content
main = soup.find("main") or soup.find("article") or soup.find("div", {"id": "content"}) or soup.body
if main:
    headings = [h.get_text(strip=True) for h in main.find_all(["h1", "h2", "h3", "h4", "h5"])]
    print("Headings:", headings[:15])
    # Look for form or inputs or script data
    inputs = [inp.get("name") for inp in main.find_all("input")]
    print("Inputs:", inputs)
    # Check if there is an iframe or js widget
    iframes = [ifr.get("src") for ifr in main.find_all("iframe")]
    print("Iframes:", iframes)
