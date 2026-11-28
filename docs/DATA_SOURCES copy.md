# Data Sources & Attributions

## 1. Australian Business Register (ABR) ABN Bulk Extract
- **Provider:** Australian Taxation Office (ATO) / Australian Business Register (ABR)
- **Dataset:** ABN Bulk Extract
- **Dataset ID:** `5bd7fcab-e315-42cb-8daf-50b7efc2027e`
- **Landing Page:** https://data.gov.au/data/dataset/5bd7fcab-e315-42cb-8daf-50b7efc2027e
- **Direct Downloads:**
  - Part 1: `https://data.gov.au/data/dataset/5bd7fcab-e315-42cb-8daf-50b7efc2027e/resource/0ae4d427-6fa8-4d40-8e76-c6909b5a071b/download/public_split_1_10.zip`
  - Part 2: `https://data.gov.au/data/dataset/5bd7fcab-e315-42cb-8daf-50b7efc2027e/resource/635fcb95-7864-4509-9fa7-a62a6e32b62d/download/public_split_11_20.zip`
- **Licence:** Creative Commons Attribution 3.0 Australia (CC BY 3.0 AU)
- **Attribution Statement:** Data sourced from the Australian Business Register (ABR), Australian Taxation Office, licensed under CC BY 3.0 AU.
- **Usage:** Ingested into a local read-only SQLite database (`data/abn_register.db`) for matching Australian businesses, verifying active status, and extracting registered entity / sole trader owner names.
