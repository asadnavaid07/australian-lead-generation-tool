#!/usr/bin/env python3
"""
AusLeads Pro - Lightweight VPS Web Log Server & Monitor
Zero external dependencies (pure Python standard library).
Provides a real-time web terminal UI and JSON/raw API to monitor live harvester logs.

Usage:
    python scripts/log_server.py [--port 8080] [--token ausleads2026]
"""

import os
import sys
import json
import time
import socket
import argparse
import urllib.parse
from pathlib import Path
from http.server import HTTPServer, BaseHTTPRequestHandler
from socketserver import ThreadingMixIn

# Default settings
DEFAULT_PORT = 8080
DEFAULT_TOKEN = os.getenv("LOG_SERVER_TOKEN", "ausleads2026")
DEFAULT_LOG_FILE = "mass_lead_gen.log"

ALLOWED_LOG_FILES = [
    "mass_lead_gen.log",
    "pipeline.log",
    "supervisor.log",
    "harvester.log",
]

def tail_file(file_path: Path, max_lines: int = 150) -> list:
    """Efficiently read the last N lines from a file without loading entire file into memory."""
    if not file_path.exists():
        return [f"[SYSTEM] Log file '{file_path.name}' does not exist yet."]
    
    try:
        with open(file_path, "rb") as f:
            f.seek(0, os.SEEK_END)
            filesize = f.tell()
            if filesize == 0:
                return [f"[SYSTEM] Log file '{file_path.name}' is currently empty."]
            
            buffer_size = 8192
            lines = []
            remainder = b""
            pos = filesize
            
            while pos > 0 and len(lines) < max_lines:
                read_size = min(buffer_size, pos)
                pos -= read_size
                f.seek(pos)
                chunk = f.read(read_size) + remainder
                chunk_lines = chunk.split(b"\n")
                remainder = chunk_lines[0]
                new_lines = chunk_lines[1:]
                lines = new_lines + lines
            
            if remainder and len(lines) < max_lines:
                lines = [remainder] + lines
                
            decoded = [l.decode("utf-8", errors="replace").rstrip("\r") for l in lines[-max_lines:]]
            return decoded
    except Exception as e:
        return [f"[ERROR] Failed to read log file: {str(e)}"]

def get_process_status(target_file: str) -> dict:
    """Check if worker process seems active by log freshness and process listing."""
    log_path = Path(target_file)
    last_mod_sec_ago = None
    if log_path.exists():
        mtime = log_path.stat().st_mtime
        last_mod_sec_ago = int(time.time() - mtime)
    
    # Active if modified in the last 120 seconds
    is_active = (last_mod_sec_ago is not None and last_mod_sec_ago < 120)
    
    return {
        "active": is_active,
        "last_modified_seconds_ago": last_mod_sec_ago,
        "hostname": socket.gethostname(),
        "server_time": time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()),
    }

HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AusLeads VPS Live Log Console</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: #0c0e14;
      color: #d1d5db;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
    }
    header {
      background: #11141f;
      border-bottom: 1px solid #1f2434;
      padding: 12px 20px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      position: sticky;
      top: 0;
      z-index: 10;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .logo-badge {
      background: #2563eb;
      color: white;
      font-weight: 800;
      font-size: 13px;
      padding: 4px 8px;
      border-radius: 6px;
      letter-spacing: 0.5px;
    }
    .title-group h1 {
      font-size: 15px;
      font-weight: 600;
      color: #f3f4f6;
    }
    .title-group p {
      font-size: 11px;
      color: #9ca3af;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    select, input, button {
      background: #1a1e2e;
      border: 1px solid #2d334a;
      color: #e5e7eb;
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 12px;
      outline: none;
    }
    button {
      cursor: pointer;
      font-weight: 500;
      transition: background 0.15s;
    }
    button:hover {
      background: #252b40;
    }
    .btn-primary {
      background: #2563eb;
      border-color: #3b82f6;
      color: white;
    }
    .btn-primary:hover {
      background: #1d4ed8;
    }
    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .status-online {
      background: rgba(16, 185, 129, 0.15);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.3);
    }
    .status-idle {
      background: rgba(245, 158, 11, 0.15);
      color: #fbbf24;
      border: 1px solid rgba(245, 158, 11, 0.3);
    }
    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
    }
    .dot-green { background: #34d399; box-shadow: 0 0 8px #34d399; }
    .dot-yellow { background: #fbbf24; }
    main {
      flex: 1;
      padding: 16px 20px;
      display: flex;
      flex-direction: column;
    }
    .terminal-container {
      flex: 1;
      background: #080a0f;
      border: 1px solid #1a2030;
      border-radius: 8px;
      padding: 14px;
      font-family: "JetBrains Mono", "SF Mono", Consolas, Menlo, monospace;
      font-size: 12.5px;
      line-height: 1.6;
      overflow-y: auto;
      max-height: calc(100vh - 120px);
      white-space: pre-wrap;
      word-break: break-all;
    }
    .log-line {
      display: block;
      margin-bottom: 2px;
      padding: 1px 4px;
      border-radius: 3px;
    }
    .log-line:hover {
      background: rgba(255, 255, 255, 0.04);
    }
    .log-info { color: #93c5fd; }
    .log-warn { color: #fcd34d; font-weight: 500; }
    .log-err { color: #f87171; font-weight: 600; }
    .log-success { color: #86efac; font-weight: 500; }
    .log-system { color: #c084fc; font-style: italic; }
    .filter-bar {
      margin-bottom: 10px;
      display: flex;
      gap: 10px;
      align-items: center;
    }
    .search-input {
      flex: 1;
      max-width: 320px;
    }
    .auth-card {
      max-width: 380px;
      margin: 100px auto;
      background: #11141f;
      border: 1px solid #1f2434;
      border-radius: 10px;
      padding: 24px;
      text-align: center;
    }
    .auth-card h2 { font-size: 18px; margin-bottom: 8px; color: white; }
    .auth-card p { font-size: 13px; color: #9ca3af; margin-bottom: 20px; }
  </style>
</head>
<body>
  <div id="authOverlay" style="display: none;">
    <div class="auth-card">
      <h2>AusLeads VPS Access</h2>
      <p>Enter the security token to view live logs.</p>
      <input type="password" id="tokenInput" placeholder="Enter Token..." style="width: 100%; margin-bottom: 14px; padding: 10px;">
      <button class="btn-primary" style="width: 100%; padding: 10px;" onclick="saveToken()">Access Log Terminal</button>
    </div>
  </div>

  <div id="appContainer" style="display: flex; flex-direction: column; min-height: 100vh;">
    <header>
      <div class="brand">
        <div class="logo-badge">AL</div>
        <div class="title-group">
          <h1>AusLeads VPS Live Harvester Console</h1>
          <p id="metaInfo">Host: loading... | Updating every 2s</p>
        </div>
      </div>

      <div class="controls">
        <div id="statusBadge" class="status-badge status-idle">
          <span class="dot dot-yellow"></span>
          <span id="statusText">Checking...</span>
        </div>

        <select id="fileSelect" onchange="fetchLogs()">
          __FILE_OPTIONS__
        </select>

        <select id="linesSelect" onchange="fetchLogs()">
          <option value="50">Last 50 lines</option>
          <option value="150" selected>Last 150 lines</option>
          <option value="300">Last 300 lines</option>
          <option value="600">Last 600 lines</option>
        </select>

        <button id="toggleScrollBtn" onclick="toggleAutoScroll()">Auto-Scroll: ON</button>
        <button id="refreshBtn" onclick="fetchLogs()">Refresh</button>
      </div>
    </header>

    <main>
      <div class="filter-bar">
        <input type="text" id="searchInput" class="search-input" placeholder="Filter logs (e.g. 'electrician', 'ERROR', 'ABR')..." oninput="renderFilteredLines()">
        <span id="lineCountDisplay" style="font-size: 11px; color: #9ca3af;">0 lines</span>
      </div>

      <div class="terminal-container" id="terminal">
        <div style="color: #6b7280;">Connecting to VPS log stream...</div>
      </div>
    </main>
  </div>

  <script>
    let autoScroll = true;
    let rawLines = [];
    let pollInterval = null;

    function getToken() {
      const urlParams = new URLSearchParams(window.location.search);
      const urlToken = urlParams.get('token');
      if (urlToken) {
        localStorage.setItem('ausleads_vps_token', urlToken);
        return urlToken;
      }
      return localStorage.getItem('ausleads_vps_token') || '__DEFAULT_TOKEN__';
    }

    function saveToken() {
      const val = document.getElementById('tokenInput').value.trim();
      if (val) {
        localStorage.setItem('ausleads_vps_token', val);
        document.getElementById('authOverlay').style.display = 'none';
        document.getElementById('appContainer').style.display = 'flex';
        fetchLogs();
      }
    }

    function toggleAutoScroll() {
      autoScroll = !autoScroll;
      document.getElementById('toggleScrollBtn').innerText = 'Auto-Scroll: ' + (autoScroll ? 'ON' : 'OFF');
      if (autoScroll) scrollToBottom();
    }

    function scrollToBottom() {
      const term = document.getElementById('terminal');
      term.scrollTop = term.scrollHeight;
    }

    function colorizeLine(line) {
      if (line.includes('[ERROR]') || line.includes('Traceback') || line.includes('Exception')) {
        return '<span class="log-line log-err">' + escapeHtml(line) + '</span>';
      }
      if (line.includes('[WARNING]') || line.includes('[WARN]')) {
        return '<span class="log-line log-warn">' + escapeHtml(line) + '</span>';
      }
      if (line.includes('Successfully') || line.includes('Verified') || line.includes('golden records')) {
        return '<span class="log-line log-success">' + escapeHtml(line) + '</span>';
      }
      if (line.includes('[SYSTEM]')) {
        return '<span class="log-line log-system">' + escapeHtml(line) + '</span>';
      }
      return '<span class="log-line log-info">' + escapeHtml(line) + '</span>';
    }

    function escapeHtml(text) {
      return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    }

    function renderFilteredLines() {
      const term = document.getElementById('terminal');
      const q = document.getElementById('searchInput').value.toLowerCase();
      const filtered = q ? rawLines.filter(l => l.toLowerCase().includes(q)) : rawLines;
      
      document.getElementById('lineCountDisplay').innerText = filtered.length + ' of ' + rawLines.length + ' lines';
      
      if (filtered.length === 0) {
        term.innerHTML = '<div style="color: #6b7280; padding: 10px;">No matching log lines.</div>';
        return;
      }

      term.innerHTML = filtered.map(colorizeLine).join('');
      if (autoScroll) scrollToBottom();
    }

    async function fetchLogs() {
      const token = getToken();
      const file = document.getElementById('fileSelect').value;
      const lines = document.getElementById('linesSelect').value;

      try {
        const res = await fetch('/api/logs?file=' + encodeURIComponent(file) + '&lines=' + lines + '&token=' + encodeURIComponent(token));
        if (res.status === 401) {
          document.getElementById('authOverlay').style.display = 'block';
          document.getElementById('appContainer').style.display = 'none';
          return;
        }

        const data = await res.json();
        rawLines = data.lines || [];
        renderFilteredLines();

        // Update process status badge
        const badge = document.getElementById('statusBadge');
        const statusText = document.getElementById('statusText');
        if (data.status && data.status.active) {
          badge.className = 'status-badge status-online';
          badge.innerHTML = '<span class="dot dot-green"></span><span>HARVESTER ACTIVE</span>';
        } else {
          badge.className = 'status-badge status-idle';
          const ago = data.status && data.status.last_modified_seconds_ago !== null ? data.status.last_modified_seconds_ago + 's ago' : 'never';
          badge.innerHTML = '<span class="dot dot-yellow"></span><span>IDLE (Last log: ' + ago + ')</span>';
        }

        document.getElementById('metaInfo').innerText = 
          'Host: ' + (data.status ? data.status.hostname : 'VPS') + ' | Server: ' + (data.status ? data.status.server_time : '');
      } catch (err) {
        console.error('Fetch error:', err);
      }
    }

    // Start auto-polling every 2.5s
    fetchLogs();
    pollInterval = setInterval(fetchLogs, 2500);
  </script>
</body>
</html>
"""

class LogServerHandler(BaseHTTPRequestHandler):
    server_token = DEFAULT_TOKEN

    def log_message(self, format, *args):
        # Silence verbose standard logging of static polling requests
        pass

    def check_auth(self, query_params: dict) -> bool:
        if not self.server_token:
            return True
        token = query_params.get("token", [""])[0]
        if not token:
            auth_header = self.headers.get("Authorization", "")
            if auth_header.startswith("Bearer "):
                token = auth_header.split("Bearer ", 1)[1].strip()
        return token == self.server_token

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        # Health check
        if path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"status":"ok"}')
            return

        # API JSON Logs
        if path == "/api/logs":
            if not self.check_auth(query):
                self.send_response(401)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"error":"Unauthorized"}')
                return

            req_file = query.get("file", [DEFAULT_LOG_FILE])[0]
            if req_file not in ALLOWED_LOG_FILES and not os.path.basename(req_file) in ALLOWED_LOG_FILES:
                req_file = DEFAULT_LOG_FILE
            
            try:
                num_lines = int(query.get("lines", [150])[0])
            except ValueError:
                num_lines = 150

            log_path = Path(req_file)
            lines = tail_file(log_path, max_lines=min(num_lines, 1000))
            status = get_process_status(req_file)

            response = {
                "success": True,
                "file": req_file,
                "count": len(lines),
                "status": status,
                "lines": lines,
            }

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(json.dumps(response).encode("utf-8"))
            return

        # Plain text raw logs (for curl)
        if path == "/api/raw":
            if not self.check_auth(query):
                self.send_response(401)
                self.send_header("Content-Type", "text/plain")
                self.end_headers()
                self.wfile.write(b"Unauthorized")
                return

            req_file = query.get("file", [DEFAULT_LOG_FILE])[0]
            num_lines = int(query.get("lines", [100])[0])
            lines = tail_file(Path(req_file), max_lines=min(num_lines, 2000))
            raw_text = "\n".join(lines) + "\n"

            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write(raw_text.encode("utf-8"))
            return

        # Web Terminal UI
        if path in ["/", "/logs", "/console"]:
            file_options = ""
            for fname in ALLOWED_LOG_FILES:
                exists_tag = " [found]" if Path(fname).exists() else ""
                file_options += f'<option value="{fname}">{fname}{exists_tag}</option>\n'

            html = HTML_TEMPLATE.replace("__FILE_OPTIONS__", file_options)
            html = html.replace("__DEFAULT_TOKEN__", self.server_token or "")

            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(html.encode("utf-8"))
            return

        self.send_response(404)
        self.end_headers()
        self.wfile.write(b"Not Found")

class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True

def main():
    parser = argparse.ArgumentParser(description="AusLeads VPS Web Log Server")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="Port to bind (default: 8080)")
    parser.add_argument("--token", type=str, default=DEFAULT_TOKEN, help="Access token (default: ausleads2026)")
    parser.add_argument("--host", type=str, default="0.0.0.0", help="Host interface (default: 0.0.0.0)")
    args = parser.parse_args()

    LogServerHandler.server_token = args.token

    server = ThreadedHTTPServer((args.host, args.port), LogServerHandler)
    print("=" * 60)
    print(f"🚀 AusLeads VPS Web Log Console running on http://{args.host}:{args.port}")
    print(f"🔑 Secret Access Token: {args.token}")
    print(f"🌐 Access URL: http://<VPS-IP>:{args.port}/logs?token={args.token}")
    print(f"📡 API Endpoint: http://<VPS-IP>:{args.port}/api/logs?token={args.token}")
    print("=" * 60)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping log server...")
        server.server_close()

if __name__ == "__main__":
    main()
