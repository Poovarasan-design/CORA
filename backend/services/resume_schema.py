"""Shared resume JSON normalization helpers matching the frontend ResumeDocument schema."""

from __future__ import annotations

from copy import deepcopy
from time import time_ns
from typing import Any


def ensure_resume_shape(raw_resume: dict[str, Any] | None) -> dict[str, Any]:
    """Return a complete ResumeDocument-compatible dict with all expected keys."""
    base = deepcopy(raw_resume) if isinstance(raw_resume, dict) else {}
    return {
        "candidateName": str(base.get("candidateName") or ""),
        "headline": str(base.get("headline") or ""),
        "email": str(base.get("email") or ""),
        "phone": str(base.get("phone") or ""),
        "location": str(base.get("location") or ""),
        "links": [str(x) for x in (base.get("links") or []) if x],
        "summary": str(base.get("summary") or ""),
        "skills": list(base.get("skills") or []),
        "experience": list(base.get("experience") or []),
        "projects": list(base.get("projects") or []),
        "education": list(base.get("education") or []),
        "bullets": list(base.get("bullets") or []),
    }


def normalize_entries_and_bullets(
    entries: list[Any],
    section: str,
    existing_bullets: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Normalize experience/project entries and lift any nested bullet items."""
    clean_entries: list[dict[str, Any]] = []
    extra_bullets: list[dict[str, Any]] = []

    for idx, raw_entry in enumerate(entries):
        if not isinstance(raw_entry, dict):
            continue
        entry_id = str(raw_entry.get("id") or f"{section}-{time_ns()}-{idx}")
        clean_entry: dict[str, Any] = {
            "id": entry_id,
            "section": section,
            "title": str(raw_entry.get("title") or "Software Engineering"),
            "organization": str(raw_entry.get("organization") or "Independent"),
            "period": str(raw_entry.get("period") or "2026"),
        }
        if raw_entry.get("location"):
            clean_entry["location"] = str(raw_entry["location"])
        clean_entries.append(clean_entry)

        nested_bullets = raw_entry.get("bullets")
        if isinstance(nested_bullets, list):
            for b_idx, b_item in enumerate(nested_bullets):
                text = (
                    str(b_item.get("text") or "").strip()
                    if isinstance(b_item, dict)
                    else str(b_item).strip()
                )
                if not text:
                    continue
                already_present = any(
                    b.get("entryId") == entry_id and b.get("text") == text
                    for b in existing_bullets
                )
                if not already_present:
                    extra_bullets.append(
                        {
                            "id": f"bullet-{time_ns()}-{idx}-{b_idx}",
                            "entryId": entry_id,
                            "probeKey": entry_id,
                            "text": text,
                            "sourceFact": (
                                str(b_item.get("sourceFact") or text)
                                if isinstance(b_item, dict)
                                else text
                            ),
                            "isLiveVerified": True,
                        }
                    )

    return clean_entries, extra_bullets


def normalize_bullet_list(
    raw_bullets: list[Any],
    valid_entry_ids: set[str],
) -> list[dict[str, Any]]:
    """Normalize bullets whose entryId belongs to `valid_entry_ids`."""
    normalized: list[dict[str, Any]] = []
    for idx, b in enumerate(raw_bullets):
        if not isinstance(b, dict):
            continue
        entry_id = str(b.get("entryId") or "")
        if entry_id not in valid_entry_ids:
            continue
        text = str(b.get("text") or "").strip()
        if not text:
            continue
        normalized.append(
            {
                "id": str(b.get("id") or f"bullet-{time_ns()}-{idx}"),
                "entryId": entry_id,
                "probeKey": str(b.get("probeKey") or entry_id),
                "text": text,
                "sourceFact": str(b.get("sourceFact") or text),
                "isLiveVerified": True,
            }
        )
    return normalized
