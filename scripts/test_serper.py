import os
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from dotenv import load_dotenv

sys.stdout.reconfigure(encoding='utf-8', errors='replace')
load_dotenv()

from app.collectors.facebook_lead_collector import FacebookLeadCollector

collector = FacebookLeadCollector()
print("API Key present:", bool(collector.api_key))
places = collector.search_serper_places(trade="electrician", location="Sydney", state="NSW", num_results=5)
print(f"Fetched {len(places)} real businesses directly from Google Maps via Serper!")
for p in places:
    print(f"-> Name: {p['business_name']}")
    print(f"   Phone: {p['phone']}")
    print(f"   Website: {p['website']}")
    print(f"   Address: {p.get('address')}")
    print()
