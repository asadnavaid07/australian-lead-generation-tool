import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scripts.google_serper_harvester import SerperLeadHarvester

harvester = SerperLeadHarvester()
print("Harvester initialized.")
places = harvester.query_google_places("electrician", "Adelaide", "SA")
print(f"Fetched {len(places)} places from Serper Google Maps.")
for p in places[:3]:
    harvester.harvest_place(p, "electrician", "Adelaide", "SA")

print("Test complete!")
