FROM oven/bun:1.5.0-slim AS frontend-build

WORKDIR /app

COPY package.json bun.lock /app/
COPY frontend/package.json /app/frontend/
COPY packages/react-email/package.json /app/packages/react-email/

RUN bun install --frozen-lockfile --filter frontend

WORKDIR /app/frontend

# Solo lo necesario para compilar la SPA; editar tests de Playwright no invalida la caché
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json frontend/tsconfig.build.json frontend/tsconfig.node.json ./
COPY frontend/public ./public
COPY frontend/src ./src

ARG VITE_API_URL=
ARG VITE_APP_VERSION=

RUN bun run build


FROM python:3.14-slim AS python-build

# strip (binutils) queda solo en esta etapa para limpiar símbolos de depuración de los .so
RUN apt-get update \
    && apt-get install -y --no-install-recommends binutils \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.9.26 /uv /bin/uv

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

WORKDIR /app

RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    --mount=type=bind,source=backend/pyproject.toml,target=backend/pyproject.toml \
    uv sync --frozen --no-install-workspace --no-dev --package app

# pyproject.toml se conserva en /app/backend para que fastapi-cli lea [tool.fastapi].entrypoint
COPY ./backend/scripts/prestart.sh /app/backend/scripts/prestart.sh
COPY ./backend/pyproject.toml ./backend/alembic.ini /app/backend/
COPY ./backend/app /app/backend/app
COPY --from=frontend-build /app/backend/app/frontend /app/backend/app/frontend

# Quita extras de fastapi[standard] que solo se usan fuera del contenedor (fastapi deploy, OTLP)
# y limpia símbolos DWARF de las librerías nativas antes de copiar .venv a runtime
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    uv sync --frozen --no-dev --package app \
    && uv pip uninstall \
        agent-detector \
        charset-normalizer \
        detect-installer \
        fastar \
        fastapi-cloud-cli \
        googleapis-common-protos \
        httpcore2 \
        httpx2 \
        opentelemetry-exporter-http-transport \
        opentelemetry-exporter-otlp-common \
        opentelemetry-exporter-otlp-proto-common \
        opentelemetry-exporter-otlp-proto-http \
        opentelemetry-proto \
        opentelemetry-sdk \
        opentelemetry-semantic-conventions \
        protobuf \
        requests \
        rignore \
        truststore \
    && find /app/.venv -type f -name "*.so*" -exec strip --strip-unneeded {} + \
    && python -m compileall -q /app/backend/app


FROM python:3.14-slim AS runtime

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PATH="/app/.venv/bin:$PATH"

RUN useradd --system --create-home app

COPY --from=python-build /app/.venv /app/.venv
COPY --from=python-build /app/backend /app/backend

WORKDIR /app/backend

USER app

CMD ["fastapi", "run", "--workers", "4"]
