"""LLM client wrapper with primary Gemini models and Groq fallback."""

from __future__ import annotations

import asyncio
import json
import os
import re
from contextvars import ContextVar
from functools import lru_cache
import time
from typing import Any

from google import genai
from google.genai import types
from groq import Groq
from loguru import logger

ROUTER_CHAT_MODEL = os.getenv("GEMINI_QUESTION_MODEL", "gemini-3.5-flash-lite")
SYNTHESIS_MODEL = os.getenv("GEMINI_REWRITE_MODEL", "gemini-3.8-flash")
GEMINI_TIMEOUT_MS = 12000
# `attempts` includes the original call, so 1 = max_retries=0 (instant fallback to Groq).
GEMINI_MAX_ATTEMPTS = 1
_last_llm_meta: ContextVar[tuple[str, int] | None] = ContextVar(
    "_last_llm_meta", default=None
)


def get_last_llm_meta() -> tuple[str, int]:
    """Return (provider, elapsed_ms) for the most recent LLM call in this async context."""
    return _last_llm_meta.get() or ("none", 0)
GROQ_FALLBACK_MODELS: tuple[str, ...] = tuple(
    dict.fromkeys(
        m
        for m in (
            os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip(),
            "openai/gpt-oss-120b",
            "llama-3.3-70b-versatile",
        )
        if m
    )
)

_PLACEHOLDER_PREFIXES = ("your_", "replace_", "changeme")


class LLMServiceError(RuntimeError):
    """Raised cleanly when all configured LLM providers fail or are unconfigured."""


def _is_configured_key(value: str | None) -> bool:
    if not value:
        return False
    cleaned = value.strip()
    if not cleaned:
        return False
    return not cleaned.lower().startswith(_PLACEHOLDER_PREFIXES)


@lru_cache(maxsize=1)
def _get_gemini_client() -> genai.Client | None:
    api_key = os.getenv("GEMINI_API_KEY")
    if not _is_configured_key(api_key):
        return None
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(
            timeout=GEMINI_TIMEOUT_MS,
            retry_options=types.HttpRetryOptions(
                attempts=GEMINI_MAX_ATTEMPTS,
                initial_delay=0.5,
                max_delay=1.5,
            ),
        ),
    )


@lru_cache(maxsize=1)
def _get_groq_client() -> Groq | None:
    api_key = os.getenv("GROQ_API_KEY")
    if not _is_configured_key(api_key):
        return None
    return Groq(api_key=api_key)


def _to_gemini_contents(messages: list[dict[str, str]]) -> list[types.Content]:
    contents: list[types.Content] = []
    for msg in messages:
        role = "model" if msg["role"] == "assistant" else "user"
        contents.append(
            types.Content(
                role=role,
                parts=[types.Part.from_text(text=msg["content"])],
            )
        )
    return contents


def _call_gemini_sync(
    *,
    model: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    temperature: float,
    json_mode: bool,
) -> str:
    client = _get_gemini_client()
    if client is None:
        raise LLMServiceError("GEMINI_API_KEY is not configured")

    config_kwargs: dict[str, Any] = {
        "system_instruction": system_prompt,
        "temperature": temperature,
    }
    if json_mode:
        config_kwargs["response_mime_type"] = "application/json"

    response = client.models.generate_content(
        model=model,
        contents=_to_gemini_contents(messages),
        config=types.GenerateContentConfig(**config_kwargs),
    )
    text = (getattr(response, "text", None) or "").strip()
    if not text:
        raise LLMServiceError(f"Empty response from Gemini model {model}")
    return text


def _call_groq_sync(
    *,
    model: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    temperature: float,
    json_mode: bool,
) -> str:
    client = _get_groq_client()
    if client is None:
        raise LLMServiceError("GROQ_API_KEY is not configured")

    groq_messages: list[dict[str, str]] = [
        {"role": "system", "content": system_prompt},
        *messages,
    ]
    kwargs: dict[str, Any] = {
        "model": model,
        "messages": groq_messages,
        "temperature": temperature,
    }
    if json_mode:
        kwargs["response_format"] = {"type": "json_object"}

    completion = client.chat.completions.create(**kwargs)
    text = (completion.choices[0].message.content or "").strip()
    if not text:
        raise LLMServiceError(f"Empty response from Groq model {model}")
    return text


async def generate_text(
    *,
    system_prompt: str,
    messages: list[dict[str, str]],
    model: str = ROUTER_CHAT_MODEL,
    temperature: float = 0.25,
    json_mode: bool = False,
) -> str:
    """Call Gemini first, falling back safely to Groq if Gemini fails or rate-limits."""
    if not messages:
        raise LLMServiceError("At least one message is required")

    total_start = time.perf_counter()
    try:
        text = await asyncio.to_thread(
            _call_gemini_sync,
            model=model,
            system_prompt=system_prompt,
            messages=messages,
            temperature=temperature,
            json_mode=json_mode,
        )
        _last_llm_meta.set(("gemini", int((time.perf_counter() - total_start) * 1000)))
        return text
    except Exception as exc:
        logger.warning(
            "Primary Gemini call failed; attempting Groq fallback",
            gemini_model=model,
            error_type=type(exc).__name__,
            elapsed_ms=int((time.perf_counter() - total_start) * 1000),
        )

    for groq_model in GROQ_FALLBACK_MODELS:
        groq_start = time.perf_counter()
        try:
            text = await asyncio.to_thread(
                _call_groq_sync,
                model=groq_model,
                system_prompt=system_prompt,
                messages=messages,
                temperature=temperature,
                json_mode=json_mode,
            )
            _last_llm_meta.set(("groq", int((time.perf_counter() - groq_start) * 1000)))
            return text
        except Exception as exc:
            logger.warning(
                "Groq fallback model failed",
                groq_model=groq_model,
                error_type=type(exc).__name__,
                elapsed_ms=int((time.perf_counter() - groq_start) * 1000),
            )

    _last_llm_meta.set(("error", int((time.perf_counter() - total_start) * 1000)))
    raise LLMServiceError("All LLM providers failed or are unavailable")


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    cleaned = raw_text.strip()
    fenced = re.match(r"^```(?:json)?\s*(.*?)\s*```$", cleaned, re.DOTALL | re.IGNORECASE)
    if fenced:
        cleaned = fenced.group(1).strip()

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start == -1 or end <= start:
            raise LLMServiceError("Model returned non-JSON output")
        try:
            parsed = json.loads(cleaned[start : end + 1])
        except json.JSONDecodeError as exc:
            raise LLMServiceError("Failed to parse model JSON output") from exc

    if not isinstance(parsed, dict):
        raise LLMServiceError("Expected a JSON object from model")
    return parsed


async def generate_json(
    *,
    system_prompt: str,
    messages: list[dict[str, str]],
    model: str = ROUTER_CHAT_MODEL,
    temperature: float = 0.1,
) -> dict[str, Any]:
    """Generate and parse a JSON object from the active LLM with Groq fallback."""
    raw = await generate_text(
        system_prompt=system_prompt,
        messages=messages,
        model=model,
        temperature=temperature,
        json_mode=True,
    )
    return _extract_json_object(raw)


def _extract_grounding_urls(response: Any) -> list[str]:
    """Extract verified web URIs strictly from Gemini grounding_metadata chunks."""
    urls: list[str] = []
    seen: set[str] = set()
    candidates = getattr(response, "candidates", None) or []
    for candidate in candidates:
        metadata = getattr(candidate, "grounding_metadata", None)
        if metadata is None:
            continue
        chunks = getattr(metadata, "grounding_chunks", None) or []
        for chunk in chunks:
            web = getattr(chunk, "web", None)
            uri = str(getattr(web, "uri", None) or "").strip() if web is not None else ""
            if uri.startswith(("https://", "http://")) and uri not in seen:
                seen.add(uri)
                urls.append(uri)
    return urls


def _call_gemini_grounded_sync(
    *,
    model: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    temperature: float,
) -> tuple[str, list[str]]:
    client = _get_gemini_client()
    if client is None:
        raise LLMServiceError("GEMINI_API_KEY is not configured")

    # Note: Do not set response_mime_type="application/json" alongside GoogleSearch tool,
    # as several Gemini models disallow combining structured MIME mode with search grounding.
    response = client.models.generate_content(
        model=model,
        contents=_to_gemini_contents(messages),
        config=types.GenerateContentConfig(
            system_instruction=system_prompt,
            temperature=temperature,
            tools=[types.Tool(google_search=types.GoogleSearch())],
        ),
    )
    text = (getattr(response, "text", None) or "").strip()
    if not text:
        raise LLMServiceError(f"Empty grounded response from Gemini model {model}")
    return text, _extract_grounding_urls(response)


async def generate_grounded_json(
    *,
    system_prompt: str,
    messages: list[dict[str, str]],
    model: str = SYNTHESIS_MODEL,
    temperature: float = 0.2,
) -> tuple[dict[str, Any], list[str]]:
    """Run Gemini with Google Search grounding and return (parsed_json, verified_urls)."""
    if not messages:
        raise LLMServiceError("At least one message is required")

    total_start = time.perf_counter()
    try:
        raw, grounded_urls = await asyncio.to_thread(
            _call_gemini_grounded_sync,
            model=model,
            system_prompt=system_prompt,
            messages=messages,
            temperature=temperature,
        )
        parsed = _extract_json_object(raw)
        _last_llm_meta.set(
            ("gemini-grounded", int((time.perf_counter() - total_start) * 1000))
        )
        return parsed, grounded_urls
    except Exception as exc:
        logger.warning(
            "Gemini Google Search grounded call failed",
            gemini_model=model,
            error_type=type(exc).__name__,
            elapsed_ms=int((time.perf_counter() - total_start) * 1000),
        )
        raise LLMServiceError(f"Grounded search failed: {type(exc).__name__}") from exc


def _call_gemini_image_sync(
    *,
    model: str,
    system_prompt: str,
    prompt_text: str,
    image_bytes: bytes,
    mime_type: str,
    temperature: float,
) -> str:
    client = _get_gemini_client()
    if client is None:
        raise LLMServiceError("GEMINI_API_KEY is not configured")

    content = types.Content(
        role="user",
        parts=[
            types.Part.from_text(text=prompt_text),
            types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
        ],
    )
    response = client.models.generate_content(
        model=model,
        contents=[content],
        config=types.GenerateContentConfig(
            system_instruction=system_prompt,
            temperature=temperature,
            response_mime_type="application/json",
        ),
    )
    text = (getattr(response, "text", None) or "").strip()
    if not text:
        raise LLMServiceError(f"Empty response from Gemini vision model {model}")
    return text


async def generate_json_from_image(
    *,
    system_prompt: str,
    prompt_text: str,
    image_bytes: bytes,
    mime_type: str,
    temperature: float = 0.05,
) -> dict[str, Any]:
    """Extract structured JSON from an image via Gemini multimodal models."""
    candidate_models = tuple(dict.fromkeys((SYNTHESIS_MODEL, ROUTER_CHAT_MODEL)))
    last_error: Exception | None = None

    for model in candidate_models:
        try:
            raw = await asyncio.to_thread(
                _call_gemini_image_sync,
                model=model,
                system_prompt=system_prompt,
                prompt_text=prompt_text,
                image_bytes=image_bytes,
                mime_type=mime_type,
                temperature=temperature,
            )
            return _extract_json_object(raw)
        except Exception as exc:
            last_error = exc
            logger.warning(
                "Gemini multimodal call failed",
                gemini_model=model,
                error_type=type(exc).__name__,
            )

    raise LLMServiceError("Image parsing model is currently unavailable") from last_error
