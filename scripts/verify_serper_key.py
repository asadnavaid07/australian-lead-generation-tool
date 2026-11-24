"""
Serper API Key Verification & Diagnostics Tool
===============================================
Tests your Serper API key with exactly 1 query to verify:
1. Key authenticity (not expired or invalid)
2. Active credit balance (detects if 0 credits or active)
3. Australian localization (gl=au, hl=en)
4. Data ingestion pipeline readiness
"""

import os
import sys
import json
import re
from pathlib import Path

# Add project root
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv
load_dotenv(override=True)

import httpx

def verify_serper():
    # Prioritize SERPER_API_KEY if defined and non-empty
    single_key = (os.getenv("SERPER_API_KEY") or "").strip()
    multi_keys = (os.getenv("SERPER_API_KEYS") or "").strip()
    raw_keys = single_key if single_key else multi_keys
    keys = [k.strip("'\"\r\n ") for k in re.split(r'[,;\n]', raw_keys) if k.strip("'\"\r\n ")]

    print("=" * 70)
    print("      SERPER API KEY & CREDIT SAFETY VERIFICATION")
    print("=" * 70)

    if not keys:
        print("\n❌ [ERROR] No SERPER_API_KEY or SERPER_API_KEYS found in your .env file!")
        print("\nACTION:")
        print("  1. Open your .env file (on VPS: nano .env)")
        print("  2. Add: SERPER_API_KEY=your_serper_key_here")
        print("  3. Run this script again: python scripts/verify_serper_key.py\n")
        return False

    print(f"\nFound {len(keys)} configured Serper key(s). Testing key #1...")
    
    for idx, key in enumerate(keys):
        masked = key[:6] + "..." + key[-4:] if len(key) > 10 else "***"
        print(f"\n--- Testing Key #{idx + 1}: [{masked}] ---")
        
        headers = {
            "X-API-KEY": key,
            "Content-Type": "application/json"
        }
        payload = json.dumps({
            "q": "electrician in Sydney NSW",
            "gl": "au",
            "hl": "en"
        })

        try:
            with httpx.Client(timeout=15) as client:
                resp = client.post("https://google.serper.dev/maps", headers=headers, content=payload)
                
                if resp.status_code == 200:
                    data = resp.json()
                    places = data.get("places", [])
                    print(f"✅ [SUCCESS] Key #{idx + 1} is ACTIVE and VALID!")
                    print(f"   HTTP Status: 200 OK")
                    print(f"   Sample search returned {len(places)} real Australian businesses from Google Maps.")
                    if places:
                        p1 = places[0]
                        print(f"   Example lead found: '{p1.get('title')}' | Phone: {p1.get('phoneNumber') or 'N/A'} | Suburb: {p1.get('address') or 'N/A'}")
                    print(f"   Credits consumed by this test: Exactly 1 credit.")
                    print("\n🎉 Your Serper API access is verified and ready for harvesting!")
                    return True

                elif resp.status_code == 400 and "not enough credits" in resp.text.lower():
                    print(f"⚠️  [EXHAUSTED] Key #{idx + 1} is valid, but has ZERO remaining search credits.")
                    print(f"   Response: {resp.text}")

                elif resp.status_code in (401, 403) or "unauthorized" in resp.text.lower() or "invalid api key" in resp.text.lower():
                    print(f"❌ [INVALID KEY] Key #{idx + 1} was REJECTED by Serper (Unauthorized / Invalid Key).")
                    print(f"   Please verify you copied the full key without missing characters.")

                else:
                    print(f"⚠️  [UNEXPECTED STATUS] HTTP {resp.status_code}: {resp.text[:250]}")

        except httpx.ConnectError as ce:
            print(f"❌ [NETWORK ERROR] Could not connect to google.serper.dev: {ce}")
        except httpx.TimeoutException:
            print("❌ [TIMEOUT] Request to Serper API timed out after 15 seconds.")
        except Exception as e:
            print(f"❌ [EXCEPTION] {type(e).__name__}: {e}")

    print("\n⚠️ None of the configured keys succeeded.")
    return False

if __name__ == "__main__":
    verify_serper()
