# Australian Lead Generation & Owner Intelligence Agent
# Portable Python 3.12 Environment for 24/7 VPS & Cloud Deployment

FROM python:3.12-slim

# Prevent Python from writing .pyc files & enable unbuffered standard out
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DEBIAN_FRONTEND=noninteractive

WORKDIR /app

# Install system dependencies (curl for container healthcheck)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    sqlite3 \
    && rm -rf /var/lib/apt/lists/*

# Install python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy source tree
COPY . .

# Ensure data directory exists
RUN mkdir -p data/abn_cache data/exports

# Expose Streamlit dashboard port
EXPOSE 8501

# Healthcheck endpoint for container orchestration
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD curl -f http://localhost:8501/_stcore/health || exit 1

# Default command: Streamlit Dashboard
CMD ["streamlit", "run", "dashboard/app.py", "--server.port=8501", "--server.address=0.0.0.0"]
