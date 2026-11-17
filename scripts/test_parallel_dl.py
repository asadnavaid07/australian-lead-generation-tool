import os
import sys
import time
import httpx
from concurrent.futures import ThreadPoolExecutor

url = "https://data.gov.au/data/dataset/5bd7fcab-e315-42cb-8daf-50b7efc2027e/resource/0ae4d427-6fa8-4d40-8e76-c6909b5a071b/download/public_split_1_10.zip"

# Test 4 chunks of 2MB
num_workers = 4
chunk_size = 2 * 1024 * 1024 # 2MB

def download_chunk(i):
    start = i * chunk_size
    end = start + chunk_size - 1
    headers = {"Range": f"bytes={start}-{end}"}
    t0 = time.time()
    with httpx.Client(follow_redirects=True, timeout=15) as client:
        r = client.get(url, headers=headers)
        return len(r.content), time.time() - t0

t_start = time.time()
with ThreadPoolExecutor(max_workers=num_workers) as executor:
    results = list(executor.map(download_chunk, range(num_workers)))

total_bytes = sum(b for b, _ in results)
total_time = time.time() - t_start
print(f"Downloaded {total_bytes / (1024*1024):.2f} MB with {num_workers} parallel threads in {total_time:.2f}s ({total_bytes / (1024*1024) / total_time:.2f} MB/s)")
