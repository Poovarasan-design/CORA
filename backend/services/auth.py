"""Optional Supabase JWT verification using the project's JWKS endpoint."""

from __future__ import annotations

import asyncio
import os
from typing import Any, Optional

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient
from loguru import logger

_bearer_scheme = HTTPBearer(auto_error=False)
_PLACEHOLDER_PREFIXES = ("your_", "replace_", "changeme")

_jwks_clients: dict[str, PyJWKClient] = {}
_missing_url_warned = False


def _get_supabase_url() -> str | None:
    raw = (os.getenv("SUPABASE_URL") or "").strip().rstrip("/")
    if not raw or "your-project-id" in raw or raw.lower().startswith(_PLACEHOLDER_PREFIXES):
        return None
    return raw


def _get_jwks_client(supabase_url: str) -> PyJWKClient:
    jwks_url = f"{supabase_url}/auth/v1/.well-known/jwks.json"
    client = _jwks_clients.get(jwks_url)
    if client is None:
        client = PyJWKClient(
            jwks_url,
            cache_jwk_set=True,
            lifespan=3600,
            timeout=5,
        )
        _jwks_clients[jwks_url] = client
    return client


def _verify_supabase_jwt_sync(token: str, supabase_url: str) -> dict[str, Any]:
    jwks_client = _get_jwks_client(supabase_url)
    signing_key = jwks_client.get_signing_key_from_jwt(token)
    decoded = jwt.decode(
        token,
        signing_key.key,
        algorithms=["RS256", "ES256", "EdDSA"],
        audience="authenticated",
        issuer=f"{supabase_url}/auth/v1",
    )
    return dict(decoded)


async def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> Optional[dict[str, Any]]:
    """Return decoded Supabase user claims when a valid Bearer token is sent, or None for guests."""
    global _missing_url_warned

    if credentials is None:
        return None

    supabase_url = _get_supabase_url()
    if supabase_url is None:
        if not _missing_url_warned:
            _missing_url_warned = True
            logger.warning(
                "SUPABASE_URL not configured; skipping JWT verification for local development"
            )
        return None

    if credentials.scheme.lower() != "bearer" or not credentials.credentials.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authorization header.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credentials.credentials.strip()
    try:
        return await asyncio.to_thread(_verify_supabase_jwt_sync, token, supabase_url)
    except (jwt.PyJWTError, jwt.PyJWKClientError) as exc:
        logger.warning(
            "Rejected invalid or expired Supabase JWT",
            error_type=type(exc).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


async def require_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> tuple[str, str]:
    """Require a valid Supabase Bearer JWT and return (user_id, access_token)."""
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    supabase_url = _get_supabase_url()
    if supabase_url is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase authentication is not configured.",
        )

    if credentials.scheme.lower() != "bearer" or not credentials.credentials.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authorization header.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credentials.credentials.strip()
    try:
        claims = await asyncio.to_thread(_verify_supabase_jwt_sync, token, supabase_url)
    except (jwt.PyJWTError, jwt.PyJWKClientError) as exc:
        logger.warning(
            "Rejected invalid or expired Supabase JWT",
            error_type=type(exc).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user_id = str(claims.get("sub") or "").strip()
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticated token is missing user identity.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user_id, token
