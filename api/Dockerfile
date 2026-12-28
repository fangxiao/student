FROM python:3.12-slim

WORKDIR /app

RUN pip install --no-cache-dir uv

COPY pyproject.toml ./
RUN uv sync --no-dev

COPY alembic.ini ./
COPY migrations ./migrations
COPY seeds ./seeds
COPY app ./app

EXPOSE 8100

CMD [".venv/bin/uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8100"]
