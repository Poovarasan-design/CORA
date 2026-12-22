"""Fault-tolerant Upstash Redis JSON cache helper."""

from __future__ import annotations

import json
import os
from typing import Any

from loguru import logger
from upstash_redis import Redis

_PLACEHOLDER_PREFIXES = ("your_", "replace_", "changeme")

_redis_client: Redis | None = None
_redis_init_done = False


def _is_configured(value: str | None) -> bool:
    if not value:
        return False
    cleaned = value.strip()
    return bool(cleaned) and not cleaned.lower().startswith(_PLACEHOLDER_PREFIXES)


def _get_client() -> Redis | None:
    """Initialize and memoize the Upstash Redis client, logging once if disabled."""
    global _redis_client, _redis_init_done
    if _redis_init_done:
        return _redis_client

    _redis_init_done = True
    url = os.getenv("UPSTASH_REDIS_REST_URL")
    token = os.getenv("UPSTASH_REDIS_REST_TOKEN")

    if not (_is_configured(url) and _is_configured(token)):
        logger.warning(
            "Upstash Redis cache disabled: UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN not configured"
        )
        return None

    try:
        _redis_client = Redis.from_env()
        return _redis_client
    except Exception as exc:
        logger.warning(
            "Upstash Redis cache disabled: client initialization failed",
            error_type=type(exc).__name__,
        )
        return None


def get_cached_json(key: str) -> dict[str, Any] | list[Any] | None:
    """Fetch and decode a JSON payload from Upstash Redis, returning None on miss or error."""
    key_prefix = key[:22]
    client = _get_client()
    if client is None:
        logger.info(f"[CACHE] DISABLED key={key_prefix}")
        return None

    try:
        raw = client.get(key)
        if raw is None:
            logger.info(f"[CACHE] MISS key={key_prefix}")
            return None
        if isinstance(raw, (dict, list)):
            logger.info(f"[CACHE] HIT key={key_prefix}")
            return raw
        if isinstance(raw, bytes):
            raw = raw.decode("utf-8")
        if isinstance(raw, str):
            parsed = json.loads(raw)
            if isinstance(parsed, (dict, list)):
                logger.info(f"[CACHE] HIT key={key_prefix}")
                return parsed
        logger.info(f"[CACHE] MISS key={key_prefix} reason=invalid_payload")
        return None
    except Exception as exc:
        logger.warning(
            f"[CACHE] ERROR get key={key_prefix} error_type={type(exc).__name__}; continuing without cache"
        )
        return None


def set_cached_json(
    key: str,
    value: dict[str, Any] | list[Any],
    ttl_seconds: int = 3600,
) -> bool:
    """Serialize and store a JSON payload in Upstash Redis with a TTL."""
    key_prefix = key[:22]
    client = _get_client()
    if client is None:
        return False

    try:
        payload = json.dumps(value)
        client.set(key, payload, ex=ttl_seconds)
        logger.info(f"[CACHE] SET key={key_prefix} ttl={ttl_seconds}s")
        return True
    except Exception as exc:
        logger.warning(
            f"[CACHE] ERROR set key={key_prefix} error_type={type(exc).__name__}; continuing without cache"
        )
        return False
