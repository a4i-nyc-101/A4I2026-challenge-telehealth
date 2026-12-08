FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY agents ./agents

ENV PORT=8080
EXPOSE 8080

# Serves both the interactive ADK Web UI (/) and ADK REST API (/run, /docs)
CMD ["sh", "-c", "adk web --host 0.0.0.0 --port ${PORT:-8080} /app/agents"]
