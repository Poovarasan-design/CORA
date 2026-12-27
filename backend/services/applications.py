"""Supabase PostgREST CRUD service for CORA's Job Application Tracker."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, Literal, Optional
from uuid import UUID

import httpx
from loguru import logger
from pydantic import BaseModel, Field, field_validator

ApplicationStatus = Literal["Saved", "Applied", "Interview", "Offer", "Rejected"]

_PLACEHOLDER_PREFIXES = ("your_", "replace_", "changeme")


class ApplicationStoreError(RuntimeError):
    """Raised when the Supabase job_applications store encounters an error."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


def _validate_safe_url(value: str | None) -> str:
    cleaned = (value or "").strip()
    if not cleaned:
        return ""
    lower = cleaned.lower()
    if not (lower.startswith("http://") or lower.startswith("https://")):
        raise ValueError("Job URL must start with http:// or https://.")
    return cleaned[:1000]


def _normalize_optional_date(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    try:
        datetime.strptime(cleaned, "%Y-%m-%d")
    except ValueError as exc:
        raise ValueError("Applied date must use YYYY-MM-DD format.") from exc
    return cleaned


class JobApplicationCreate(BaseModel):
    """Payload accepted by POST /api/applications."""

    company: str = Field(..., min_length=1, max_length=160)
    role: str = Field(..., min_length=1, max_length=200)
    location: str = Field(default="", max_length=200)
    job_url: str = Field(default="", max_length=1000)
    status: ApplicationStatus = "Saved"
    applied_date: Optional[str] = Field(default=None, max_length=32)
    salary: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=4000)

    @field_validator("company", "role")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be empty.")
        return cleaned

    @field_validator("location", "salary", "notes")
    @classmethod
    def _strip_optional(cls, value: str) -> str:
        return value.strip()

    @field_validator("job_url")
    @classmethod
    def _check_url(cls, value: str) -> str:
        return _validate_safe_url(value)

    @field_validator("applied_date")
    @classmethod
    def _check_date(cls, value: Optional[str]) -> Optional[str]:
        return _normalize_optional_date(value)


class JobApplicationUpdate(BaseModel):
    """Payload accepted by PATCH /api/applications/{app_id}."""

    company: Optional[str] = Field(default=None, min_length=1, max_length=160)
    role: Optional[str] = Field(default=None, min_length=1, max_length=200)
    location: Optional[str] = Field(default=None, max_length=200)
    job_url: Optional[str] = Field(default=None, max_length=1000)
    status: Optional[ApplicationStatus] = None
    applied_date: Optional[str] = Field(default=None, max_length=32)
    salary: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = Field(default=None, max_length=4000)

    @field_validator("company", "role")
    @classmethod
    def _strip_if_present(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be empty.")
        return cleaned

    @field_validator("location", "salary", "notes")
    @classmethod
    def _strip_optional_if_present(cls, value: Optional[str]) -> Optional[str]:
        return value.strip() if value is not None else None

    @field_validator("job_url")
    @classmethod
    def _check_url_if_present(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        return _validate_safe_url(value)

    @field_validator("applied_date")
    @classmethod
    def _check_date_if_present(cls, value: Optional[str]) -> Optional[str]:
        return _normalize_optional_date(value)


class JobApplicationRecord(BaseModel):
    """Serialized job application returned by the API."""

    id: str
    user_id: str
    company: str
    role: str
    location: str = ""
    job_url: str = ""
    status: ApplicationStatus = "Saved"
    applied_date: Optional[str] = None
    salary: str = ""
    notes: str = ""
    created_at: str
    updated_at: Optional[str] = None


def _get_supabase_rest_config(access_token: str) -> tuple[str, dict[str, str]]:
    url = (os.getenv("SUPABASE_URL") or "").strip().rstrip("/")
    anon_key = (os.getenv("SUPABASE_ANON_KEY") or "").strip()
    if (
        not url
        or "your-project-id" in url
        or url.lower().startswith(_PLACEHOLDER_PREFIXES)
        or not anon_key
        or anon_key.lower().startswith(_PLACEHOLDER_PREFIXES)
    ):
        raise ApplicationStoreError(
            "Supabase is not configured on the server.",
            status_code=503,
        )
    headers = {
        "apikey": anon_key,
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    return f"{url}/rest/v1/job_applications", headers


def _handle_postgrest_error(response: httpx.Response, action: str) -> None:
    if response.status_code in (401, 403):
        raise ApplicationStoreError(
            "Not authorized to access job applications.",
            status_code=response.status_code,
        )
    body_text = ""
    try:
        err_json = response.json()
        code = str(err_json.get("code") or "")
        msg = str(err_json.get("message") or "")
        body_text = f"{code}: {msg}".strip(": ")
        if code in ("PGRST205", "42P01"):
            raise ApplicationStoreError(
                "The job_applications table does not exist yet. Run backend/supabase_schema.sql in your Supabase SQL Editor.",
                status_code=503,
            )
    except ApplicationStoreError:
        raise
    except Exception:
        body_text = response.text[:240]
    logger.warning(
        f"Supabase job_applications {action} failed",
        status_code=response.status_code,
        detail=body_text,
    )
    raise ApplicationStoreError(
        f"Unable to {action} job application right now.",
        status_code=502,
    )


def _validate_app_uuid(app_id: str) -> str:
    try:
        return str(UUID(app_id.strip()))
    except ValueError as exc:
        raise ApplicationStoreError("Invalid application ID.", status_code=400) from exc


def _row_to_record(row: dict[str, Any]) -> JobApplicationRecord:
    return JobApplicationRecord(
        id=str(row["id"]),
        user_id=str(row["user_id"]),
        company=str(row.get("company") or ""),
        role=str(row.get("role") or ""),
        location=str(row.get("location") or ""),
        job_url=str(row.get("job_url") or ""),
        status=row.get("status") or "Saved",
        applied_date=row.get("applied_date"),
        salary=str(row.get("salary") or ""),
        notes=str(row.get("notes") or ""),
        created_at=str(row.get("created_at") or ""),
        updated_at=row.get("updated_at"),
    )


async def list_applications(user_id: str, access_token: str) -> list[JobApplicationRecord]:
    """Fetch all job applications owned by user_id, newest first."""
    endpoint, headers = _get_supabase_rest_config(access_token)
    params = {
        "user_id": f"eq.{user_id}",
        "select": "*",
        "order": "created_at.desc",
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(endpoint, headers=headers, params=params)
    except httpx.HTTPError as exc:
        logger.warning("Supabase request failed while listing applications", error_type=type(exc).__name__)
        raise ApplicationStoreError("Unable to reach Supabase right now.", status_code=503) from exc

    if response.status_code >= 400:
        _handle_postgrest_error(response, "load")

    rows = response.json()
    if not isinstance(rows, list):
        return []
    return [_row_to_record(row) for row in rows if isinstance(row, dict)]


async def create_application(
    user_id: str,
    access_token: str,
    payload: JobApplicationCreate,
) -> JobApplicationRecord:
    """Create a new job application owned strictly by user_id."""
    endpoint, headers = _get_supabase_rest_config(access_token)
    now_iso = datetime.now(timezone.utc).isoformat()
    body: dict[str, Any] = {
        "user_id": user_id,
        "company": payload.company,
        "role": payload.role,
        "location": payload.location,
        "job_url": payload.job_url,
        "status": payload.status,
        "applied_date": payload.applied_date,
        "salary": payload.salary,
        "notes": payload.notes,
        "created_at": now_iso,
        "updated_at": now_iso,
    }
    req_headers = {**headers, "Prefer": "return=representation"}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(endpoint, headers=req_headers, json=body)
    except httpx.HTTPError as exc:
        logger.warning("Supabase request failed while creating application", error_type=type(exc).__name__)
        raise ApplicationStoreError("Unable to reach Supabase right now.", status_code=503) from exc

    if response.status_code >= 400:
        _handle_postgrest_error(response, "save")

    rows = response.json()
    if not isinstance(rows, list) or not rows:
        raise ApplicationStoreError("Supabase did not return the saved application.", status_code=502)
    return _row_to_record(rows[0])


async def update_application(
    user_id: str,
    access_token: str,
    app_id: str,
    payload: JobApplicationUpdate,
) -> JobApplicationRecord:
    """Partially update an existing application owned strictly by user_id."""
    clean_id = _validate_app_uuid(app_id)
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise ApplicationStoreError("No fields provided to update.", status_code=400)
    updates["updated_at"] = datetime.now(timezone.utc).isoformat()

    endpoint, headers = _get_supabase_rest_config(access_token)
    params = {
        "id": f"eq.{clean_id}",
        "user_id": f"eq.{user_id}",
    }
    req_headers = {**headers, "Prefer": "return=representation"}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.patch(endpoint, headers=req_headers, params=params, json=updates)
    except httpx.HTTPError as exc:
        logger.warning("Supabase request failed while updating application", error_type=type(exc).__name__)
        raise ApplicationStoreError("Unable to reach Supabase right now.", status_code=503) from exc

    if response.status_code >= 400:
        _handle_postgrest_error(response, "update")

    rows = response.json()
    if not isinstance(rows, list) or not rows:
        raise ApplicationStoreError("Application not found.", status_code=404)
    return _row_to_record(rows[0])


async def delete_application(
    user_id: str,
    access_token: str,
    app_id: str,
) -> None:
    """Delete an application owned strictly by user_id."""
    clean_id = _validate_app_uuid(app_id)
    endpoint, headers = _get_supabase_rest_config(access_token)
    params = {
        "id": f"eq.{clean_id}",
        "user_id": f"eq.{user_id}",
    }
    req_headers = {**headers, "Prefer": "return=representation"}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.delete(endpoint, headers=req_headers, params=params)
    except httpx.HTTPError as exc:
        logger.warning("Supabase request failed while deleting application", error_type=type(exc).__name__)
        raise ApplicationStoreError("Unable to reach Supabase right now.", status_code=503) from exc

    if response.status_code >= 400:
        _handle_postgrest_error(response, "delete")

    rows = response.json()
    if not isinstance(rows, list) or not rows:
        raise ApplicationStoreError("Application not found.", status_code=404)
