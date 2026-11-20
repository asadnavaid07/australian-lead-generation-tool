#!/usr/bin/env bash
# Start AusLeads VPS Log Server as a background daemon
PORT=${1:-8080}
TOKEN=${2:-ausleads2026}

# Kill any previous instance running on this port
pkill -f "scripts/log_server.py" 2>/dev/null || true

echo "Starting AusLeads Log Server on port $PORT..."
nohup python3 scripts/log_server.py --port "$PORT" --token "$TOKEN" > log_server.out 2>&1 &

sleep 1
if pgrep -f "scripts/log_server.py" > /dev/null; then
    echo "✅ AusLeads Log Server is RUNNING (PID: $(pgrep -f "scripts/log_server.py"))"
    echo "🔗 URL: http://$(curl -s ifconfig.me):$PORT/logs?token=$TOKEN"
else
    echo "❌ Failed to start log server. Check log_server.out:"
    cat log_server.out
fi
