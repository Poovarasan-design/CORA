"""FastAPI entry point for CORA's zero-hallucination resume architect backend."""

from __future__ import annotations

import asyncio
import base64
import binascii
import json
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal, Optional

import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from loguru import logger
from pydantic import BaseModel, Field
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

_BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(_BACKEND_DIR / ".env")

# Ensure `backend/` imports resolve cleanly whether invoked as `uvicorn main:app`
# from `backend/` or `uvicorn backend.main:app` from the repository root.
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from graph.state import (  # noqa: E402
    CoraAction,
    ResumeSection,
    ResumeTemplate,
    trim_messages,
)
from graph.workflow import (  # noqa: E402
    build_cora_graph,
    career_roadmap_node,
    job_researcher_node,
    normalize_active_tool,
    router_node,
    stream_chat_reply,
    synthesize_node,
    template_node,
)
from services.applications import (  # noqa: E402
    ApplicationStoreError,
    JobApplicationCreate,
    JobApplicationRecord,
    JobApplicationUpdate,
    create_application,
    delete_application,
    list_applications,
    update_application,
)
from services.auth import get_optional_user, require_user  # noqa: E402
from services.cache import get_cached_json, set_cached_json  # noqa: E402
from services.career_roadmap import CareerRoadmapResponse  # noqa: E402
from services.job_researcher import (  # noqa: E402
    CompanyTier,
    ExperienceLevelFilter,
    JobResearchError,
    JobTypeFilter,
    WorkModeFilter,
    build_jobs_cache_key,
    get_memory_cached_jobs,
    has_job_research_context,
    is_specific_city_query,
    research_jobs,
    set_memory_cached_jobs,
)
from services.llm import LLMServiceError  # noqa: E402
from services.pdf_exporter import (  # noqa: E402
    generate_ats_pdf,
    has_exportable_content,
    sanitize_pdf_filename,
)
from services.pdf_parser import (  # noqa: E402
    MAX_PDF_BYTES,
    PDFParseError,
    extract_resume_from_image,
    is_allowed_image_upload,
    parse_resume_pdf,
    validate_image_upload,
)
from services.portfolio_generator import (  # noqa: E402
    PortfolioFile,
    PortfolioFilesResponse,
    generate_portfolio_files,
)

MAX_BASE64_IMAGE_CHARS = ((MAX_PDF_BYTES + 2) // 3) * 4 + 256
_MIME_TO_EXT: dict[str, str] = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
}


def _decode_chat_image(
    image_data: str | None,
    mime_type: str | None,
) -> tuple[bytes, str] | None:
    """Decode and strictly validate an optional base64 image payload from ChatRequest."""
    if not image_data or not image_data.strip():
        return None

    raw = image_data.strip()
    inferred_mime = (mime_type or "").split(";")[0].strip().lower()
    if raw.startswith("data:"):
        header, sep, b64_part = raw.partition(",")
        if not sep:
            raise HTTPException(status_code=400, detail="Invalid image data URL.")
        meta = header[5:].split(";")[0].strip().lower()
        if meta and not inferred_mime:
            inferred_mime = meta
        raw = b64_part

    compact = "".join(raw.split())
    if len(compact) > MAX_BASE64_IMAGE_CHARS:
        raise HTTPException(
            status_code=413,
            detail="Image file exceeds the 5 MB size limit.",
        )

    try:
        decoded = base64.b64decode(compact, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(
            status_code=400,
            detail="Invalid base64 image payload.",
        ) from exc

    ext = _MIME_TO_EXT.get(inferred_mime, ".png")
    try:
        canonical_mime = validate_image_upload(
            decoded,
            filename=f"attachment{ext}",
            content_type=inferred_mime or None,
            subject="image",
        )
    except PDFParseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return decoded, canonical_mime

# Ensure UTF-8 output on Windows consoles/pipes so serialized loguru JSON never raises cp1252 errors
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

logger.remove()
logger.add(
    sys.stdout,
    level="INFO",
    serialize=True,
    backtrace=False,
    diagnose=False,
)


def _get_allowed_origins() -> list[str]:
    default_origins = ["http://localhost:5173", "http://127.0.0.1:5173"]
    raw = os.getenv("ALLOWED_ORIGINS", "")
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return origins or default_origins


class ChatTurnMessage(BaseModel):
    """Single message turn submitted from the frontend chat panel."""

    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=8000)


class ChatRequest(BaseModel):
    """Payload accepted by POST /api/v1/chat."""

    messages: list[ChatTurnMessage] = Field(..., min_length=1)
    resume_json: dict[str, Any] = Field(default_factory=dict)
    verified_facts: list[str] = Field(default_factory=list)
    target_location: str | None = Field(default=None, max_length=160)
    template: ResumeTemplate = "classic"
    active_tool: Optional[str] = Field(default=None, max_length=64)
    image_data: Optional[str] = Field(default=None)
    mime_type: Optional[str] = Field(default=None, max_length=64)


class JobOpportunity(BaseModel):
    """Single matched job opportunity returned by job research."""

    title: str
    company: str
    company_type: CompanyTier = "tier2_midsize"
    company_type_label: str = "Tier-2 / Mid-size"
    location: str
    work_mode: Literal["Remote", "Hybrid", "On-site"] = "On-site"
    experience_level: str = "0–2 yrs"
    job_type: Literal["Full-time", "Part-time", "Internship", "Contract"] = "Full-time"
    match_score: int
    matching_skills: list[str]
    missing_skills: list[str]
    reason: str
    apply_url: str
    link_type: Literal["direct", "search"] = "search"
    apply_source: str = "LinkedIn"


class ChatResponse(BaseModel):
    """Structured response returned by POST /api/v1/chat."""

    reply: str
    resume_json: dict[str, Any]
    verified_facts: list[str]
    updated_section: ResumeSection | None
    action_taken: CoraAction
    jobs: list[JobOpportunity] = Field(default_factory=list)
    target_location: str | None = None
    template: ResumeTemplate | None = None
    roadmap_data: CareerRoadmapResponse | None = None
    completed_task_ids: list[str] = Field(default_factory=list)


class ParsePdfResponse(BaseModel):
    """Structured response returned by POST /api/v1/parse-pdf."""

    resume_json: dict[str, Any]
    verified_facts: list[str]
    filename: str
    summary_message: str


class ExportPdfRequest(BaseModel):
    """Payload accepted by POST /api/v1/export-pdf."""

    resume_json: dict[str, Any] = Field(default_factory=dict)
    filename: str | None = None
    template: ResumeTemplate = "classic"


class ResearchJobsRequest(BaseModel):
    """Payload accepted by POST /api/v1/research-jobs."""

    resume_json: dict[str, Any] = Field(default_factory=dict)
    location: str | None = Field(default=None, max_length=160)
    role: str | None = Field(default=None, max_length=120)
    company_types: list[CompanyTier] = Field(default_factory=list)
    work_mode: WorkModeFilter = "all"
    experience_level: ExperienceLevelFilter = "all"
    job_type: JobTypeFilter = "all"


class ResearchJobsResponse(BaseModel):
    """Structured response returned by POST /api/v1/research-jobs."""

    jobs: list[JobOpportunity]
    cached: bool = False
    exact_location: str | None = None


class PortfolioGenerateRequest(BaseModel):
    """Payload accepted by POST /api/portfolio/generate-files."""

    resume_json: dict[str, Any] = Field(default_factory=dict)
    instructions: Optional[str] = Field(default=None, max_length=2000)
    custom_design_prompt: Optional[str] = Field(default=None, max_length=2000)
    existing_files: list[PortfolioFile] = Field(default_factory=list)
    design_style: Optional[str] = Field(default=None, max_length=64)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Compile the LangGraph workflow once at startup."""
    logger.info("CORA backend starting up", app="CORA", version="0.1.0")
    app.state.cora_graph = build_cora_graph()
    logger.info("CORA LangGraph workflow compiled")
    yield
    logger.info("CORA backend shutting down", app="CORA")


limiter = Limiter(key_func=get_remote_address)

app = FastAPI(
    title="CORA API",
    description="Context-Oriented Resume Architect — Zero-Hallucination Backend",
    version="0.1.0",
    lifespan=lifespan,
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", tags=["Health"])
async def health_check() -> dict[str, str]:
    """Return service health status for readiness and uptime checks."""
    return {"status": "ok"}


@app.post("/api/v1/chat", response_model=ChatResponse, tags=["Chat"])
@limiter.limit("20/minute")
async def chat_endpoint(
    payload: ChatRequest,
    request: Request,
    _user: Optional[dict[str, Any]] = Depends(get_optional_user),
) -> ChatResponse:
    """Route and synthesize a single CORA conversational turn."""
    cora_graph = getattr(request.app.state, "cora_graph", None)
    if cora_graph is None:
        raise HTTPException(
            status_code=503,
            detail="CORA workflow is still initializing. Please try again.",
        )

    trimmed = trim_messages(
        [msg.model_dump() for msg in payload.messages],
        limit=10,
    )
    if not trimmed:
        raise HTTPException(
            status_code=400,
            detail="At least one non-empty message is required.",
        )

    requested_tool = (payload.active_tool or "").strip().lower() or None
    active_tool = normalize_active_tool(payload.active_tool)
    image_attachment = _decode_chat_image(payload.image_data, payload.mime_type)

    try:
        result = await cora_graph.ainvoke(
            {
                "messages": trimmed,
                "resume_json": payload.resume_json,
                "verified_facts": payload.verified_facts,
                "updated_section": None,
                "next_action": "chat",
                "reply": "",
                "jobs": [],
                "pending_action": None,
                "target_location": (payload.target_location or "").strip() or None,
                "target_role": None,
                "should_chain_jobs": False,
                "template": payload.template,
                "template_changed": False,
                "active_tool": active_tool,
                "requested_tool": requested_tool,
                "image_attachment": image_attachment,
                "roadmap_data": None,
            }
        )
    except Exception as exc:
        logger.error(
            "Chat workflow execution failed",
            error_type=type(exc).__name__,
        )
        raise HTTPException(
            status_code=500,
            detail="Unable to process chat request right now.",
        ) from exc

    raw_jobs = result.get("jobs") or []
    validated_jobs: list[JobOpportunity] = []
    if isinstance(raw_jobs, list):
        for job in raw_jobs:
            if not isinstance(job, dict):
                continue
            try:
                validated_jobs.append(JobOpportunity(**job))
            except Exception:
                continue

    return ChatResponse(
        reply=str(result.get("reply") or ""),
        resume_json=dict(result.get("resume_json") or payload.resume_json),
        verified_facts=list(
            result.get("verified_facts") or payload.verified_facts
        ),
        updated_section=result.get("updated_section"),
        action_taken=result.get("next_action", "chat"),
        jobs=validated_jobs,
        target_location=(
            str(result.get("target_location")).strip() or None
            if result.get("target_location") is not None
            else None
        ),
        template=(
            result.get("template")
            if result.get("template_changed")
            or result.get("next_action") == "change_template"
            else None
        ),
        roadmap_data=(
            CareerRoadmapResponse.model_validate(result["roadmap_data"])
            if result.get("roadmap_data")
            else None
        ),
        completed_task_ids=list(result.get("completed_task_ids") or []),
    )


@app.post("/api/v1/chat/stream", tags=["Chat"])
@limiter.limit("20/minute")
async def chat_stream_endpoint(
    payload: ChatRequest,
    request: Request,
    _user: Optional[dict[str, Any]] = Depends(get_optional_user),
) -> StreamingResponse:
    """Stream SSE deltas for conversational turns and emit final structured ChatResponse."""
    cora_graph = getattr(request.app.state, "cora_graph", None)
    if cora_graph is None:
        raise HTTPException(
            status_code=503,
            detail="CORA workflow is still initializing. Please try again.",
        )

    trimmed = trim_messages(
        [msg.model_dump() for msg in payload.messages],
        limit=10,
    )
    if not trimmed:
        raise HTTPException(
            status_code=400,
            detail="At least one non-empty message is required.",
        )

    requested_tool = (payload.active_tool or "").strip().lower() or None
    active_tool = normalize_active_tool(payload.active_tool)
    image_attachment = _decode_chat_image(payload.image_data, payload.mime_type)

    initial_state: dict[str, Any] = {
        "messages": trimmed,
        "resume_json": payload.resume_json,
        "verified_facts": payload.verified_facts,
        "updated_section": None,
        "next_action": "chat",
        "reply": "",
        "jobs": [],
        "pending_action": None,
        "target_location": (payload.target_location or "").strip() or None,
        "target_role": None,
        "should_chain_jobs": False,
        "template": payload.template,
        "template_changed": False,
        "active_tool": active_tool,
        "requested_tool": requested_tool,
        "image_attachment": image_attachment,
        "roadmap_data": None,
    }

    async def event_generator():
        try:
            route = await router_node(initial_state)  # type: ignore[arg-type]
            next_action = route.get("next_action", "chat")

            if next_action == "chat":
                chunks: list[str] = []
                try:
                    async for delta in stream_chat_reply(
                        messages=trimmed,
                        resume_json=payload.resume_json,
                        verified_facts=payload.verified_facts,
                        active_tool=active_tool,
                        requested_tool=requested_tool,
                        image_attachment=image_attachment,
                    ):
                        chunks.append(delta)
                        yield f"data: {json.dumps({'type': 'delta', 'text': delta})}\n\n"
                except LLMServiceError:
                    fallback = (
                        "I couldn't inspect your screenshot right now because the vision model is temporarily unavailable. "
                        "Please try again in a moment, or paste your current LinkedIn headline/About text so I can optimize it right away."
                        if image_attachment is not None
                        else (
                            "I'm ready when you are — share your **target role**, paste a project to sharpen, "
                            "or open **Jobs** to explore matching roles."
                        )
                    )
                    chunks = [fallback]
                    yield f"data: {json.dumps({'type': 'delta', 'text': fallback})}\n\n"

                final_payload = ChatResponse(
                    reply="".join(chunks),
                    resume_json=dict(payload.resume_json),
                    verified_facts=list(payload.verified_facts),
                    updated_section=None,
                    action_taken="chat",
                    jobs=[],
                    target_location=route.get("target_location"),
                    template=None,
                ).model_dump()
                yield f"data: {json.dumps({'type': 'done', **final_payload})}\n\n"
                return

            status_map = {
                "lock_fact": "Updating your resume...",
                "edit_resume": "Polishing wording...",
                "job_researcher": "Searching exact-location openings...",
                "change_template": "Switching template...",
                "career_roadmap": "Building your career roadmap...",
            }
            yield f"data: {json.dumps({'type': 'status', 'label': status_map.get(next_action, 'Working...')})}\n\n"

            merged_state: dict[str, Any] = {**initial_state, **route}
            if next_action in ("lock_fact", "edit_resume"):
                update = await synthesize_node(merged_state)  # type: ignore[arg-type]
                merged_state = {**merged_state, **update}
                if merged_state.get("should_chain_jobs"):
                    yield f"data: {json.dumps({'type': 'status', 'label': 'Searching exact-location openings...'})}\n\n"
                    jobs_update = await job_researcher_node(merged_state)  # type: ignore[arg-type]
                    merged_state = {**merged_state, **jobs_update}
            elif next_action == "job_researcher":
                update = await job_researcher_node(merged_state)  # type: ignore[arg-type]
                merged_state = {**merged_state, **update}
            elif next_action == "change_template":
                update = await template_node(merged_state)  # type: ignore[arg-type]
                merged_state = {**merged_state, **update}
            elif next_action == "career_roadmap":
                update = await career_roadmap_node(merged_state)  # type: ignore[arg-type]
                merged_state = {**merged_state, **update}
            result = merged_state
            raw_jobs = result.get("jobs") or []
            validated_jobs: list[JobOpportunity] = []
            if isinstance(raw_jobs, list):
                for job in raw_jobs:
                    if not isinstance(job, dict):
                        continue
                    try:
                        validated_jobs.append(JobOpportunity(**job))
                    except Exception:
                        continue

            final_payload = ChatResponse(
                reply=str(result.get("reply") or ""),
                resume_json=dict(result.get("resume_json") or payload.resume_json),
                verified_facts=list(
                    result.get("verified_facts") or payload.verified_facts
                ),
                updated_section=result.get("updated_section"),
                action_taken=result.get("next_action", "chat"),
                jobs=validated_jobs,
                target_location=(
                    str(result.get("target_location")).strip() or None
                    if result.get("target_location") is not None
                    else None
                ),
                template=(
                    result.get("template")
                    if result.get("template_changed")
                    or result.get("next_action") == "change_template"
                    else None
                ),
                roadmap_data=(
                    CareerRoadmapResponse.model_validate(result["roadmap_data"])
                    if result.get("roadmap_data")
                    else None
                ),
                completed_task_ids=list(result.get("completed_task_ids") or []),
            ).model_dump()
            yield f"data: {json.dumps({'type': 'done', **final_payload})}\n\n"
        except Exception as exc:
            logger.error("Chat stream failed", error_type=type(exc).__name__)
            yield f"data: {json.dumps({'type': 'error', 'detail': 'Unable to process chat request right now.'})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/v1/parse-pdf", response_model=ParsePdfResponse, tags=["PDF"])
@limiter.limit("10/minute")
async def parse_pdf_endpoint(
    request: Request,
    file: UploadFile = File(...),
    _user: Optional[dict[str, Any]] = Depends(get_optional_user),
) -> ParsePdfResponse:
    """Extract ResumeDocument JSON from an uploaded PDF or image (PNG, JPG, JPEG, WebP)."""
    filename = file.filename or "resume.pdf"
    try:
        file_bytes = await file.read(MAX_PDF_BYTES + 1)
        if len(file_bytes) > MAX_PDF_BYTES:
            raise PDFParseError(
                "Uploaded file exceeds the 5 MB size limit.",
                status_code=413,
            )

        is_pdf = filename.lower().endswith(".pdf") or (
            (file.content_type or "").split(";")[0].strip().lower()
            == "application/pdf"
        )
        if is_pdf:
            parsed = await parse_resume_pdf(
                file_bytes=file_bytes,
                filename=filename,
                content_type=file.content_type,
            )
        elif is_allowed_image_upload(filename, file.content_type):
            parsed = await extract_resume_from_image(
                file_bytes=file_bytes,
                filename=filename,
                content_type=file.content_type,
            )
        else:
            raise PDFParseError(
                "Unsupported file type. Please upload a PDF, PNG, JPG, JPEG, or WebP resume.",
                status_code=400,
            )
        return ParsePdfResponse(**parsed)
    except PDFParseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except LLMServiceError as exc:
        logger.warning(
            "Resume LLM parsing failed",
            filename=filename,
            error_type=type(exc).__name__,
        )
        raise HTTPException(
            status_code=503,
            detail="The resume parser is temporarily unavailable. Please try again in a moment.",
        ) from exc
    except Exception as exc:
        logger.error(
            "Unexpected error parsing uploaded resume",
            filename=filename,
            error_type=type(exc).__name__,
        )
        raise HTTPException(
            status_code=500,
            detail="Unable to parse this file right now.",
        ) from exc
    finally:
        await file.close()


@app.post("/api/v1/export-pdf", tags=["PDF"])
@limiter.limit("15/minute")
async def export_pdf_endpoint(
    payload: ExportPdfRequest,
    request: Request,
    _user: Optional[dict[str, Any]] = Depends(get_optional_user),
) -> StreamingResponse:
    """Generate and stream an ATS-safe single-column A4 PDF from resume_json."""
    if not has_exportable_content(payload.resume_json):
        raise HTTPException(
            status_code=400,
            detail="Add at least one verified section before exporting to PDF.",
        )

    try:
        raw_template = payload.template or str(
            payload.resume_json.get("template") or "classic"
        )
        pdf_bytes = generate_ats_pdf(payload.resume_json, template=raw_template)
    except Exception as exc:
        logger.error(
            "ATS PDF generation failed",
            error_type=type(exc).__name__,
        )
        raise HTTPException(
            status_code=500,
            detail="Unable to generate PDF right now.",
        ) from exc

    clean_filename = sanitize_pdf_filename(
        payload.filename,
        str(payload.resume_json.get("candidateName") or ""),
    )
    return StreamingResponse(
        iter([pdf_bytes]),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{clean_filename}"',
        },
    )


@app.post("/api/v1/research-jobs", response_model=ResearchJobsResponse, tags=["Jobs"])
@limiter.limit("10/minute")
async def research_jobs_endpoint(
    payload: ResearchJobsRequest,
    request: Request,
    _user: Optional[dict[str, Any]] = Depends(get_optional_user),
) -> ResearchJobsResponse:
    """Return balanced, filter-matched job opportunities derived from resume_json."""
    if not has_job_research_context(payload.resume_json):
        raise HTTPException(
            status_code=400,
            detail="Add your target role, skills, or a project in chat (or upload a PDF) before searching for jobs.",
        )

    cache_key = build_jobs_cache_key(
        payload.resume_json,
        payload.location,
        target_role=payload.role,
        company_types=payload.company_types,
        work_mode=payload.work_mode,
        experience_level=payload.experience_level,
        job_type=payload.job_type,
    )
    key_prefix = cache_key[:26]
    exact_loc = (
        payload.location.split(",")[0].strip()
        if payload.location and payload.work_mode != "remote" and is_specific_city_query(payload.location)
        else None
    )

    mem_cached = get_memory_cached_jobs(cache_key)
    if mem_cached is not None:
        logger.info(f"[CACHE] research-jobs MEM-HIT key={key_prefix}")
        return ResearchJobsResponse(
            jobs=[JobOpportunity(**job) for job in mem_cached],
            cached=True,
            exact_location=exact_loc,
        )

    headline = str(payload.resume_json.get("headline") or "")
    cached_jobs = await asyncio.to_thread(get_cached_json, cache_key)
    if isinstance(cached_jobs, list):
        try:
            validated = [JobOpportunity(**job) for job in cached_jobs]
            set_memory_cached_jobs(cache_key, cached_jobs)
            logger.info(
                f"[CACHE] research-jobs REDIS-HIT key={key_prefix} location={payload.location!r} "
                f"role={payload.role!r} headline={headline!r}"
            )
            return ResearchJobsResponse(
                jobs=validated,
                cached=True,
                exact_location=exact_loc,
            )
        except Exception:
            logger.warning(
                f"[CACHE] research-jobs cached entry failed validation; recomputing key={key_prefix}"
            )
    else:
        logger.info(
            f"[CACHE] research-jobs MISS key={key_prefix} location={payload.location!r} "
            f"role={payload.role!r} tiers={payload.company_types!r} work_mode={payload.work_mode!r} "
            f"exp={payload.experience_level!r} job_type={payload.job_type!r} headline={headline!r}"
        )

    try:
        jobs = await research_jobs(
            payload.resume_json,
            location=payload.location,
            target_role=payload.role,
            company_types=payload.company_types,
            work_mode=payload.work_mode,
            experience_level=payload.experience_level,
            job_type=payload.job_type,
        )
        set_memory_cached_jobs(cache_key, jobs)
        await asyncio.to_thread(set_cached_json, cache_key, jobs, 1800)
        return ResearchJobsResponse(
            jobs=[JobOpportunity(**job) for job in jobs],
            cached=False,
            exact_location=exact_loc,
        )
    except JobResearchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        logger.error(
            "Unexpected error researching jobs",
            error_type=type(exc).__name__,
        )
        raise HTTPException(
            status_code=500,
            detail="Unable to match jobs right now.",
        ) from exc


@app.get("/api/v1/locations", tags=["Jobs"])
@limiter.limit("30/minute")
async def locations_autocomplete_endpoint(
    request: Request,
    q: str = Query(default="", max_length=120),
) -> dict[str, list[str]]:
    """Return live worldwide location suggestions via Photon OpenStreetMap API."""
    query = q.strip()
    if len(query) < 2:
        return {"suggestions": []}

    try:
        async with httpx.AsyncClient(
            timeout=5.0,
            headers={"User-Agent": "CORA-Resume-Architect/1.0"},
        ) as client:
            response = await client.get(
                "https://photon.komoot.io/api/",
                params={"q": query, "limit": 8, "lang": "en"},
            )
            response.raise_for_status()
            payload = response.json()
    except Exception as exc:
        logger.warning(
            "Location autocomplete lookup failed",
            query=query,
            error_type=type(exc).__name__,
        )
        return {"suggestions": []}

    features = payload.get("features") if isinstance(payload, dict) else None
    if not isinstance(features, list):
        return {"suggestions": []}

    suggestions: list[str] = []
    seen_labels: set[str] = set()
    for feature in features:
        if not isinstance(feature, dict):
            continue
        props = feature.get("properties")
        if not isinstance(props, dict):
            continue
        parts: list[str] = []
        primary = props.get("name") or props.get("city")
        for raw_val in (primary, props.get("state"), props.get("country")):
            text = str(raw_val).strip() if raw_val else ""
            if text and text.lower() not in {p.lower() for p in parts}:
                parts.append(text)
        if not parts:
            continue
        label = ", ".join(parts)
        lower_label = label.lower()
        if lower_label not in seen_labels:
            seen_labels.add(lower_label)
            suggestions.append(label)

    return {"suggestions": suggestions}


@app.post(
    "/api/portfolio/generate-files",
    response_model=PortfolioFilesResponse,
    tags=["Portfolio"],
)
@limiter.limit("10/minute")
async def generate_portfolio_files_endpoint(
    payload: PortfolioGenerateRequest,
    request: Request,
    _user: Optional[dict[str, Any]] = Depends(get_optional_user),
) -> PortfolioFilesResponse:
    """Generate or iteratively update a 3-file static portfolio site from resume_json."""
    try:
        return await generate_portfolio_files(
            resume_json=payload.resume_json,
            instructions=payload.instructions,
            custom_design_prompt=payload.custom_design_prompt,
            existing_files=payload.existing_files,
            design_style=payload.design_style,
        )
    except LLMServiceError as exc:
        logger.exception(f"Portfolio generation failed: {exc}")
        raise HTTPException(
            status_code=503,
            detail="Portfolio generator is temporarily unavailable. Please try again in a moment.",
        ) from exc
    except Exception as exc:
        logger.exception(f"Unexpected error generating portfolio files: {exc}")
        raise HTTPException(
            status_code=500,
            detail="Unable to generate portfolio files right now.",
        ) from exc


@app.get(
    "/api/applications",
    response_model=list[JobApplicationRecord],
    tags=["Applications"],
)
@limiter.limit("60/minute")
async def list_applications_endpoint(
    request: Request,
    auth: tuple[str, str] = Depends(require_user),
) -> list[JobApplicationRecord]:
    """Fetch all job applications for the authenticated user, ordered by created_at desc."""
    user_id, access_token = auth
    try:
        return await list_applications(user_id=user_id, access_token=access_token)
    except ApplicationStoreError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post(
    "/api/applications",
    response_model=JobApplicationRecord,
    status_code=201,
    tags=["Applications"],
)
@limiter.limit("30/minute")
async def create_application_endpoint(
    payload: JobApplicationCreate,
    request: Request,
    auth: tuple[str, str] = Depends(require_user),
) -> JobApplicationRecord:
    """Create a new job application scoped strictly to the authenticated user."""
    user_id, access_token = auth
    try:
        return await create_application(
            user_id=user_id,
            access_token=access_token,
            payload=payload,
        )
    except ApplicationStoreError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.patch(
    "/api/applications/{app_id}",
    response_model=JobApplicationRecord,
    tags=["Applications"],
)
@limiter.limit("60/minute")
async def update_application_endpoint(
    app_id: str,
    payload: JobApplicationUpdate,
    request: Request,
    auth: tuple[str, str] = Depends(require_user),
) -> JobApplicationRecord:
    """Update status, notes, applied_date, salary, or details for a user-owned application."""
    user_id, access_token = auth
    try:
        return await update_application(
            user_id=user_id,
            access_token=access_token,
            app_id=app_id,
            payload=payload,
        )
    except ApplicationStoreError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.delete(
    "/api/applications/{app_id}",
    tags=["Applications"],
)
@limiter.limit("30/minute")
async def delete_application_endpoint(
    app_id: str,
    request: Request,
    auth: tuple[str, str] = Depends(require_user),
) -> dict[str, str]:
    """Delete a job application owned by the authenticated user."""
    user_id, access_token = auth
    try:
        await delete_application(
            user_id=user_id,
            access_token=access_token,
            app_id=app_id,
        )
        return {"deleted": app_id}
    except ApplicationStoreError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
