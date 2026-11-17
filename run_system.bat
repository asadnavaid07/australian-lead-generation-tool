@echo off
setlocal enabledelayedexpansion

echo =======================================================
echo   Australian Small Business Lead Generation Engine
echo   Continuous Autonomous 24/7 Operations
echo =======================================================

cd /d "%~dp0"

if not exist ".env" (
    echo [ERROR] .env file not found! Please create it with DATABASE_URL and ABN_GUID.
    exit /b 1
)

echo [1/4] Verifying Python environment...
python --version >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Python not found in PATH!
    exit /b 1
)

echo [2/4] Starting / Checking Streamlit Live Dashboard (Port 8501)...
netstat -ano | findstr :8501 >nul 2>&1
if %ERRORLEVEL% equ 0 (
    echo       Dashboard is already active on http://localhost:8501
) else (
    start "LeadGen-Dashboard" /min python -m streamlit run dashboard/app.py --server.port 8501 --server.headless true
    echo       Started Dashboard on http://localhost:8501
)

echo [3/4] Launching Background Google Places Harvester & Enrichment Workers...
start "LeadGen-Google-Serper-Harvester" /min python scripts/google_serper_harvester.py
start "LeadGen-Enrichment-Worker" /min python scripts/enrichment_worker.py

echo [4/4] Starting Keep-Awake Heartbeat and Neon Stats Snapshotter...
echo       System is RUNNING continuously. Press Ctrl+C in this window to stop monitor.
echo.
python scripts/system_heartbeat.py
