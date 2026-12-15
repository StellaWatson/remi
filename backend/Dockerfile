# VoiceTodo API image. Railway (and any Docker host) builds this with the
# service root set to /backend.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY alembic.ini start.sh ./
COPY alembic ./alembic
COPY app ./app

RUN chmod +x start.sh && useradd --create-home --uid 10001 api
USER api

# Railway injects PORT; 8000 is the local default.
EXPOSE 8000
CMD ["./start.sh"]
