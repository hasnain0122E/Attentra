"""Environment and database connection helpers."""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

REPO_ROOT = Path(__file__).resolve().parents[2]

# Prisma-only query parameters that libpq/psycopg rejects.
_PRISMA_PARAMS = {"pgbouncer", "connection_limit", "pool_timeout", "schema", "socket_timeout", "statement_cache_size"}


def load_env() -> None:
    """Load .env, then .env.local (which wins), like the npm scripts."""
    try:
        from dotenv import load_dotenv
    except ImportError:  # pragma: no cover
        return
    load_dotenv(REPO_ROOT / ".env")
    load_dotenv(REPO_ROOT / ".env.local", override=True)


def libpq_url(url: str) -> str:
    """Drop Prisma-specific query parameters so psycopg accepts the URL."""
    parts = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k not in _PRISMA_PARAMS]
    return urlunsplit(parts._replace(query=urlencode(query)))


def database_url() -> str | None:
    load_env()
    url = os.environ.get("DATABASE_URL", "").strip()
    return libpq_url(url) if url else None


def connect(read_only: bool = True):
    import psycopg

    url = database_url()
    if not url:
        raise SystemExit("DATABASE_URL is not set (checked the environment, .env and .env.local).")
    conn = psycopg.connect(url, connect_timeout=15)
    if read_only:
        conn.read_only = True
    return conn


def git_sha() -> str:
    if os.environ.get("GITHUB_SHA"):
        return os.environ["GITHUB_SHA"]
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=REPO_ROOT, text=True).strip()
    except Exception:
        return "unknown"
