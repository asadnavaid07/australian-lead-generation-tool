@echo off
cd /d "%~dp0"
python -c "import json, os; os.makedirs('data', exist_ok=True); json.dump({'paused': False}, open('data/engine_state.json', 'w'))"
echo ===================================================
echo [RESUMED] Australian Lead Harvester is now ACTIVE!
echo Resuming from exact last position across Australia.
echo ===================================================
pause
