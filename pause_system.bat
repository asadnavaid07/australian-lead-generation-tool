@echo off
cd /d "%~dp0"
python -c "import json, os; os.makedirs('data', exist_ok=True); json.dump({'paused': True}, open('data/engine_state.json', 'w'))"
echo ===================================================
echo [PAUSED] Australian Lead Harvester is now on STANDBY.
echo Zero credits will be consumed.
echo Double-click 'resume_system.bat' to resume anytime.
echo ===================================================
pause
