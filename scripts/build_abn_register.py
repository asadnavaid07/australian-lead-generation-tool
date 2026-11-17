import os
import sys
import re
import json
import time
import zipfile
import sqlite3
import xml.etree.ElementTree as ET
from pathlib import Path
import httpx

DATA_DIR = Path("data")
DB_PATH = DATA_DIR / "abn_register.db"
CACHE_DIR = DATA_DIR / "abn_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

PART1_URL = "https://data.gov.au/data/dataset/5bd7fcab-e315-42cb-8daf-50b7efc2027e/resource/0ae4d427-6fa8-4d40-8e76-c6909b5a071b/download/public_split_1_10.zip"
PART2_URL = "https://data.gov.au/data/dataset/5bd7fcab-e315-42cb-8daf-50b7efc2027e/resource/635fcb95-7864-4509-9fa7-a62a6e32b62d/download/public_split_11_20.zip"

def normalize_name(name: str) -> str:
    if not name:
        return ""
    clean = re.sub(r"[^\w\s]", " ", name.lower())
    clean = re.sub(r"\b(pty|ltd|proprietary|limited|and|&|the)\b", " ", clean)
    return re.sub(r"\s+", " ", clean).strip()

def init_db():
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.execute("PRAGMA journal_mode = WAL;")
    cur.execute("PRAGMA synchronous = OFF;")
    cur.execute("PRAGMA cache_size = -100000;")
    
    cur.execute("""
        CREATE TABLE IF NOT EXISTS abn_records (
            abn TEXT PRIMARY KEY,
            entity_name TEXT,
            normalized_name TEXT,
            entity_type TEXT,
            status TEXT,
            state TEXT,
            postcode TEXT,
            trading_names TEXT
        );
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS abn_trading_names (
            abn TEXT,
            trading_name TEXT,
            normalized_name TEXT,
            state TEXT,
            postcode TEXT
        );
    """)
    cur.execute("CREATE INDEX IF NOT EXISTS idx_abn_norm ON abn_records(normalized_name);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_abn_geo ON abn_records(state, postcode);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_trading_norm ON abn_trading_names(normalized_name);")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_trading_geo ON abn_trading_names(state, postcode);")
    
    cur.execute("""
        CREATE TABLE IF NOT EXISTS ingest_progress (
            filename TEXT PRIMARY KEY,
            records_parsed INTEGER,
            active_added INTEGER,
            completed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    conn.commit()
    return conn

def download_file_resumable(url: str, dest_path: Path):
    temp_path = dest_path.with_suffix(".part")
    existing_bytes = temp_path.stat().st_size if temp_path.exists() else 0
    
    headers = {"User-Agent": "Mozilla/5.0"}
    if existing_bytes > 0:
        headers["Range"] = f"bytes={existing_bytes}-"
        print(f"Resuming download from byte {existing_bytes} for {dest_path.name}...")
    else:
        print(f"Starting fresh download for {dest_path.name}...")

    with httpx.stream("GET", url, headers=headers, follow_redirects=True, timeout=60.0) as resp:
        if resp.status_code not in (200, 206):
            raise RuntimeError(f"Download failed with status {resp.status_code}")
        
        mode = "ab" if existing_bytes > 0 and resp.status_code == 206 else "wb"
        with open(temp_path, mode) as f:
            downloaded = existing_bytes
            t_last = time.time()
            bytes_last = downloaded
            for chunk in resp.iter_bytes(chunk_size=1024 * 512):
                if chunk:
                    f.write(chunk)
                    downloaded += len(chunk)
                    now = time.time()
                    if now - t_last >= 5.0:
                        speed = (downloaded - bytes_last) / (now - t_last) / (1024 * 1024)
                        print(f"  [{dest_path.name}] {downloaded / (1024*1024):.1f} MB downloaded ({speed:.2f} MB/s)...", flush=True)
                        t_last = now
                        bytes_last = downloaded

    temp_path.rename(dest_path)
    print(f"Downloaded {dest_path.name} ({dest_path.stat().st_size / (1024*1024):.1f} MB) successfully.", flush=True)

def parse_xml_stream(xml_file, conn):
    cur = conn.cursor()
    batch_records = []
    batch_trading = []
    
    count = 0
    active_count = 0
    t0 = time.time()

    context = ET.iterparse(xml_file, events=("end",))
    
    for event, elem in context:
        if elem.tag.endswith("ABR"):
            count += 1
            abn_elem = elem.find("ABN")
            if abn_elem is not None and abn_elem.attrib.get("status") == "ACT":
                abn = abn_elem.text.strip() if abn_elem.text else ""
                
                # Entity Type
                ent_type_elem = elem.find("EntityType/EntityTypeText")
                ent_type = ent_type_elem.text.strip() if ent_type_elem is not None and ent_type_elem.text else ""
                
                # Check for LegalEntity (Individual / Sole Trader) or MainEntity (Company / Org)
                entity_name = ""
                legal = elem.find("LegalEntity")
                if legal is not None:
                    given = legal.findtext("IndividualName/GivenName", "")
                    family = legal.findtext("IndividualName/FamilyName", "")
                    entity_name = f"{given} {family}".strip()
                    addr = legal.find("BusinessAddress/AddressDetails")
                else:
                    main = elem.find("MainEntity")
                    if main is not None:
                        entity_name = main.findtext("NonIndividualName/NonIndividualNameText", "").strip()
                        addr = main.find("BusinessAddress/AddressDetails")
                    else:
                        addr = None

                state = addr.findtext("State", "").strip() if addr is not None else ""
                postcode = addr.findtext("Postcode", "").strip() if addr is not None else ""

                # Trading / Other names
                trading_list = []
                for other in elem.findall("OtherEntity"):
                    t_name = other.findtext("NonIndividualName/NonIndividualNameText", "").strip()
                    if t_name and t_name not in trading_list:
                        trading_list.append(t_name)
                        batch_trading.append((abn, t_name, normalize_name(t_name), state, postcode))

                norm_name = normalize_name(entity_name)
                trading_str = json.dumps(trading_list) if trading_list else None

                batch_records.append((
                    abn, entity_name, norm_name, ent_type, "Active", state, postcode, trading_str
                ))
                active_count += 1

                if len(batch_records) >= 10000:
                    cur.executemany("""
                        INSERT OR REPLACE INTO abn_records (
                            abn, entity_name, normalized_name, entity_type, status, state, postcode, trading_names
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);
                    """, batch_records)
                    if batch_trading:
                        cur.executemany("""
                            INSERT INTO abn_trading_names (
                                abn, trading_name, normalized_name, state, postcode
                            ) VALUES (?, ?, ?, ?, ?);
                        """, batch_trading)
                    conn.commit()
                    batch_records.clear()
                    batch_trading.clear()
                    
                    rate = active_count / (time.time() - t0)
                    print(f"    Processed {count:,} ABRs | {active_count:,} Active stored ({rate:.0f} recs/sec)...", flush=True)

            elem.clear()

    if batch_records:
        cur.executemany("""
            INSERT OR REPLACE INTO abn_records (
                abn, entity_name, normalized_name, entity_type, status, state, postcode, trading_names
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);
        """, batch_records)
        if batch_trading:
            cur.executemany("""
                INSERT INTO abn_trading_names (
                    abn, trading_name, normalized_name, state, postcode
                ) VALUES (?, ?, ?, ?, ?);
            """, batch_trading)
        conn.commit()

    return count, active_count

def process_zip(zip_path: Path, conn):
    cur = conn.cursor()
    print(f"\nProcessing {zip_path.name}...", flush=True)
    with zipfile.ZipFile(zip_path, "r") as z:
        for filename in sorted(z.namelist()):
            if not filename.endswith(".xml"):
                continue
            cur.execute("SELECT records_parsed FROM ingest_progress WHERE filename = ?;", (filename,))
            row = cur.fetchone()
            if row:
                print(f"  Skipping {filename} (already ingested: {row[0]:,} records)", flush=True)
                continue

            print(f"  Streaming XML {filename} directly from zip...", flush=True)
            with z.open(filename) as xml_file:
                parsed, active = parse_xml_stream(xml_file, conn)
                cur.execute("INSERT OR REPLACE INTO ingest_progress (filename, records_parsed, active_added) VALUES (?, ?, ?);",
                            (filename, parsed, active))
                conn.commit()
                print(f"  Finished {filename}: {parsed:,} parsed, {active:,} active ABNs indexed.", flush=True)

if __name__ == "__main__":
    print("=== ABR Bulk Register Builder (SQLite) ===", flush=True)
    conn = init_db()
    
    zip1 = CACHE_DIR / "public_split_1_10.zip"
    if not zip1.exists():
        download_file_resumable(PART1_URL, zip1)
    process_zip(zip1, conn)

    zip2 = CACHE_DIR / "public_split_11_20.zip"
    if not zip2.exists():
        download_file_resumable(PART2_URL, zip2)
    process_zip(zip2, conn)

    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) FROM abn_records;")
    total_active = cur.fetchone()[0]
    print(f"\nAll ABN records ingested! Total Active ABNs in database: {total_active:,}", flush=True)
    conn.close()
