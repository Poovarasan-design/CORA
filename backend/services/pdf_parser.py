"""PDF text extraction and strict ResumeDocument JSON parsing."""

from __future__ import annotations

import asyncio
import io
import re
from typing import Any

from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader

from services.llm import SYNTHESIS_MODEL, generate_json, generate_json_from_image
from services.resume_schema import (
    ensure_resume_shape,
    normalize_bullet_list,
    normalize_entries_and_bullets,
)

MAX_PDF_BYTES = 5 * 1024 * 1024  # 5 MB
MIN_EXTRACTED_CHARS = 80
MIN_ALNUM_RATIO = 0.55
MAX_TEXT_CHARS = 18000
MIN_IMAGE_DIMENSION = 32

ALLOWED_IMAGE_EXTENSIONS: tuple[str, ...] = (".png", ".jpg", ".jpeg", ".webp")
ALLOWED_IMAGE_MIME_TYPES: set[str] = {
    "image/png",
    "image/jpeg",
    "image/webp",
}

_ALLOWED_PDF_CONTENT_TYPES = {
    "application/pdf",
    "application/x-pdf",
    "application/octet-stream",
    "",
}

_PIL_FORMAT_TO_MIME = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
}

_RESUME_SCHEMA_INSTRUCTION = """Return ONLY valid JSON matching this exact structure:
{
  "is_resume": true,
  "resume_json": {
    "candidateName": "UPPERCASE NAME OR EMPTY STRING",
    "headline": "Target role or headline if stated, else empty string",
    "email": "",
    "phone": "",
    "location": "",
    "links": ["github.com/...", "linkedin.com/in/..."],
    "summary": "Extracted summary or concise factual overview grounded only in the source",
    "skills": [{"category": "Category Name", "items": ["Skill1", "Skill2"]}],
    "experience": [{"id": "exp-1", "section": "experience", "title": "", "organization": "", "period": "", "location": ""}],
    "projects": [{"id": "proj-1", "section": "projects", "title": "", "organization": "", "period": ""}],
    "education": [{"degree": "", "institution": "", "period": "", "detail": ""}],
    "bullets": [{"id": "bullet-1", "entryId": "exp-1", "probeKey": "exp-1", "text": "", "sourceFact": "", "isLiveVerified": true}]
  },
  "verified_facts": ["short factual statement 1", "short factual statement 2"],
  "summary_message": "Speak directly to the user in SECOND PERSON ('I've extracted your resume...'), NEVER third person (no '[Name]'s resume', 'his/her experience'). Format concisely with Markdown: 1 short confirmation line, 1-2 crisp bullet points highlighting immediate wins or missing metrics/skills, and clear next steps (sharpen bullets, check ATS breakdown, or explore matching jobs). NEVER ask robotic export/format questions."
}"""

PDF_PARSE_SYSTEM_PROMPT = f"""You are CORA's resume parser.
Convert the extracted resume text strictly into the JSON schema below.

RULES:
1. Extract ONLY facts, metrics, tools, roles, dates, schools, and bullets explicitly present in the PDF text.
2. NEVER invent numbers, percentages, user counts, companies, or skills not in the text.
3. Preserve exact spelling of candidate name, email, phone, location, links, skills, experience, projects, and education.
4. Every bullet in `bullets` MUST have `entryId` matching an entry `id` in `experience` or `projects`, `sourceFact` containing the faithful original bullet/statement, and `isLiveVerified: true`.
5. Build `verified_facts` as a concise list of factual statements extracted from the resume.
6. Set `is_resume` to true if the text represents a resume/CV, else false.

{_RESUME_SCHEMA_INSTRUCTION}"""

IMAGE_PARSE_SYSTEM_PROMPT = f"""You are CORA's visual resume parser.
Read the uploaded resume image carefully and extract its contents strictly into the JSON schema below.

RULES:
1. Extract ONLY facts, metrics, tools, roles, dates, schools, and bullets clearly visible in the image.
2. NEVER invent numbers, percentages, user counts, companies, or skills not visible.
3. If the image is blank, unreadable, or does NOT look like a resume/CV, set `is_resume` to false and return empty fields.
4. Every bullet in `bullets` MUST have `entryId` matching an entry `id` in `experience` or `projects`, `sourceFact` containing the faithful visible statement, and `isLiveVerified` set to true.
5. Build `verified_facts` as a concise list of factual statements visible in the image.

{_RESUME_SCHEMA_INSTRUCTION}"""

PDF_MULTIMODAL_PARSE_SYSTEM_PROMPT = f"""You are CORA's visual PDF resume parser.
Read the uploaded PDF pages carefully (including graphic layouts, Canva-style columns, icons, or scanned pages) and extract resume contents strictly into the JSON schema below.

RULES:
1. Extract ONLY facts, metrics, tools, roles, dates, schools, and bullets clearly visible in the PDF.
2. NEVER invent numbers, percentages, user counts, companies, or skills not visible.
3. If the PDF is blank, unreadable, or does NOT look like a resume/CV, set `is_resume` to false and return empty fields.
4. Every bullet in `bullets` MUST have `entryId` matching an entry `id` in `experience` or `projects`, `sourceFact` containing the faithful visible statement, and `isLiveVerified: true`.
5. Build `verified_facts` as a concise list of factual statements visible in the PDF.

{_RESUME_SCHEMA_INSTRUCTION}"""


class PDFParseError(ValueError):
    """Domain error for invalid, oversized, empty, or scanned PDF uploads."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


def _is_low_quality_pdf_text(text: str) -> bool:
    """Return True if extracted PDF text is empty, too short, or mostly non-alphanumeric."""
    compact = re.sub(r"\s+", "", text or "")
    if len(compact) < MIN_EXTRACTED_CHARS:
        return True
    alnum_count = sum(1 for ch in compact if ch.isalnum())
    return (alnum_count / len(compact)) < MIN_ALNUM_RATIO


def _validate_and_read_pdf_text(
    file_bytes: bytes,
    filename: str,
    content_type: str | None = None,
) -> str:
    """Validate an uploaded PDF and return whatever text pypdf extracts (may be empty)."""
    clean_name = (filename or "").strip()
    if not clean_name.lower().endswith(".pdf"):
        raise PDFParseError("Only .pdf files are supported.", status_code=400)

    normalized_type = (content_type or "").split(";")[0].strip().lower()
    if normalized_type not in _ALLOWED_PDF_CONTENT_TYPES:
        raise PDFParseError("Invalid file type. Please upload a PDF.", status_code=400)

    if not file_bytes:
        raise PDFParseError("The uploaded PDF file is empty.", status_code=400)

    if len(file_bytes) > MAX_PDF_BYTES:
        raise PDFParseError(
            "PDF file exceeds the 5 MB size limit.",
            status_code=413,
        )

    if not file_bytes.lstrip()[:5].startswith(b"%PDF-"):
        raise PDFParseError(
            "The uploaded file does not appear to be a valid PDF.",
            status_code=400,
        )

    try:
        reader = PdfReader(io.BytesIO(file_bytes))
        if reader.is_encrypted:
            raise PDFParseError(
                "Password-protected PDFs are not supported. Please upload an unlocked PDF.",
                status_code=422,
            )

        page_texts: list[str] = []
        for page in reader.pages:
            extracted = (page.extract_text() or "").strip()
            if extracted:
                page_texts.append(extracted)
    except PDFParseError:
        raise
    except Exception as exc:
        raise PDFParseError(
            "Could not read this PDF. The file may be corrupted.",
            status_code=422,
        ) from exc

    return "\n\n".join(page_texts).strip()[:MAX_TEXT_CHARS]


def extract_text_from_pdf_bytes(
    file_bytes: bytes,
    filename: str,
    content_type: str | None = None,
) -> str:
    """Validate an uploaded PDF and extract selectable text via pypdf.PdfReader."""
    combined = _validate_and_read_pdf_text(file_bytes, filename, content_type)
    if _is_low_quality_pdf_text(combined):
        raise PDFParseError(
            "No readable selectable text was found in this PDF.",
            status_code=422,
        )
    return combined


def _normalize_parsed_resume(raw_resume: dict[str, Any]) -> dict[str, Any]:
    candidate = ensure_resume_shape(raw_resume)
    raw_bullets = [b for b in candidate["bullets"] if isinstance(b, dict)]

    exp_entries, exp_lifted = normalize_entries_and_bullets(
        candidate["experience"], "experience", raw_bullets
    )
    proj_entries, proj_lifted = normalize_entries_and_bullets(
        candidate["projects"], "projects", raw_bullets
    )

    valid_ids = {e["id"] for e in exp_entries} | {e["id"] for e in proj_entries}
    all_bullets = normalize_bullet_list(
        raw_bullets + exp_lifted + proj_lifted,
        valid_ids,
    )

    clean_skills: list[dict[str, Any]] = []
    for group in candidate["skills"]:
        if not isinstance(group, dict):
            continue
        items = [str(item).strip() for item in (group.get("items") or []) if str(item).strip()]
        if items:
            clean_skills.append(
                {
                    "category": str(group.get("category") or "Technical Skills"),
                    "items": items,
                }
            )

    clean_education: list[dict[str, str]] = []
    for edu in candidate["education"]:
        if not isinstance(edu, dict):
            continue
        degree = str(edu.get("degree") or "").strip()
        institution = str(edu.get("institution") or "").strip()
        if degree or institution:
            clean_education.append(
                {
                    "degree": degree or "Degree",
                    "institution": institution or "Institution",
                    "period": str(edu.get("period") or ""),
                    "detail": str(edu.get("detail") or ""),
                }
            )

    candidate["experience"] = exp_entries
    candidate["projects"] = proj_entries
    candidate["bullets"] = all_bullets
    candidate["skills"] = clean_skills
    candidate["education"] = clean_education
    return candidate


def _build_verified_facts(
    raw_facts: Any,
    resume_json: dict[str, Any],
) -> list[str]:
    facts: list[str] = []
    if isinstance(raw_facts, list):
        for item in raw_facts:
            text = str(item).strip()
            if text and text not in facts:
                facts.append(text)

    for bullet in resume_json.get("bullets", []):
        if isinstance(bullet, dict):
            fact = str(bullet.get("sourceFact") or bullet.get("text") or "").strip()
            if fact and fact not in facts:
                facts.append(fact)

    return facts


def _has_parsed_resume_content(resume_json: dict[str, Any]) -> bool:
    return bool(
        resume_json.get("candidateName")
        or resume_json.get("headline")
        or resume_json.get("summary")
        or resume_json.get("skills")
        or resume_json.get("experience")
        or resume_json.get("projects")
        or resume_json.get("education")
        or resume_json.get("bullets")
    )


def _finalize_parsed_resume(
    result: dict[str, Any],
    filename: str,
    *,
    reject_non_resume: bool = False,
    empty_error_message: str = (
        "This image appears blank, unreadable, or doesn't look like a resume. "
        "Please upload a clear resume image or PDF."
    ),
) -> dict[str, Any]:
    raw_resume = result.get("resume_json")
    if not isinstance(raw_resume, dict):
        raw_resume = {}

    normalized_resume = _normalize_parsed_resume(raw_resume)
    if reject_non_resume and (
        result.get("is_resume") is False
        or not _has_parsed_resume_content(normalized_resume)
    ):
        raise PDFParseError(
            empty_error_message,
            status_code=400,
        )

    verified_facts = _build_verified_facts(
        result.get("verified_facts"), normalized_resume
    )

    summary_message = str(result.get("summary_message") or "").strip()
    if not summary_message:
        exp_count = len(normalized_resume["experience"])
        proj_count = len(normalized_resume["projects"])
        skill_count = sum(
            len(g.get("items", [])) for g in normalized_resume["skills"]
        )
        bullet_count = len(normalized_resume["bullets"])
        win_hint = (
            "Add measurable outcomes (numbers, latency, %, or scale) to your strongest project or experience bullets."
            if bullet_count > 0
            else "Add 2–3 impact bullets under your experience or projects so recruiters see concrete outcomes."
        )
        summary_message = (
            f"I've extracted your resume from **{filename}** — **{exp_count}** experience, **{proj_count}** projects, and **{skill_count}** skills.\n\n"
            f"- **Quick win:** {win_hint}\n"
            f"- **Next steps:** Share your target role so we can **sharpen your bullets**, hover **ATS SCORE** above to inspect your breakdown, or open **Jobs** to explore matching roles."
        )

    return {
        "resume_json": normalized_resume,
        "verified_facts": verified_facts,
        "filename": filename,
        "summary_message": summary_message,
    }


def validate_image_upload(
    file_bytes: bytes,
    filename: str,
    content_type: str | None = None,
    *,
    subject: str = "resume",
) -> str:
    """Validate an uploaded PNG/JPG/JPEG/WebP image and return its canonical MIME type."""
    clean_name = (filename or "").strip().lower()
    ext_ok = clean_name.endswith(ALLOWED_IMAGE_EXTENSIONS)
    normalized_type = (content_type or "").split(";")[0].strip().lower()
    mime_ok = normalized_type in ALLOWED_IMAGE_MIME_TYPES or normalized_type == "image/jpg"

    if not ext_ok and not mime_ok:
        raise PDFParseError(
            "Unsupported file type. Please upload a PNG, JPG, JPEG, or WebP image."
            if subject != "resume"
            else "Unsupported file type. Please upload a PDF, PNG, JPG, JPEG, or WebP file.",
            status_code=400,
        )

    if normalized_type and normalized_type not in (
        ALLOWED_IMAGE_MIME_TYPES | {"image/jpg", "application/octet-stream"}
    ):
        raise PDFParseError(
            "Unsupported image format. Please upload a PNG, JPG, JPEG, or WebP image.",
            status_code=400,
        )

    if not file_bytes:
        raise PDFParseError("The uploaded image file is empty.", status_code=400)

    if len(file_bytes) > MAX_PDF_BYTES:
        raise PDFParseError(
            "Image file exceeds the 5 MB size limit.",
            status_code=413,
        )

    try:
        with Image.open(io.BytesIO(file_bytes)) as img:
            img_format = (img.format or "").upper()
            width, height = img.size
            img.verify()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise PDFParseError(
            "Could not read this image. The file may be corrupted or invalid.",
            status_code=400,
        ) from exc

    canonical_mime = _PIL_FORMAT_TO_MIME.get(img_format)
    if canonical_mime is None:
        raise PDFParseError(
            "Unsupported image format. Please upload a PNG, JPG, JPEG, or WebP image.",
            status_code=400,
        )

    if width < MIN_IMAGE_DIMENSION or height < MIN_IMAGE_DIMENSION:
        raise PDFParseError(
            f"This image is too small to read as a {subject}. Please upload a clearer image.",
            status_code=400,
        )

    return canonical_mime


def validate_resume_image(
    file_bytes: bytes,
    filename: str,
    content_type: str | None = None,
) -> str:
    """Validate an uploaded resume image and return its canonical MIME type."""
    return validate_image_upload(
        file_bytes,
        filename,
        content_type,
        subject="resume",
    )


async def parse_resume_pdf(
    file_bytes: bytes,
    filename: str,
    content_type: str | None = None,
) -> dict[str, Any]:
    """Extract PDF text with pypdf, falling back to Gemini multimodal for graphic/scanned PDFs."""
    extracted_text = await asyncio.to_thread(
        _validate_and_read_pdf_text,
        file_bytes,
        filename,
        content_type,
    )

    if not _is_low_quality_pdf_text(extracted_text):
        text_result = await generate_json(
            system_prompt=PDF_PARSE_SYSTEM_PROMPT,
            messages=[
                {
                    "role": "user",
                    "content": f"Filename: {filename}\n\nExtracted Resume Text:\n{extracted_text}",
                }
            ],
            model=SYNTHESIS_MODEL,
            temperature=0.05,
        )
        candidate = text_result.get("resume_json")
        normalized_candidate = (
            _normalize_parsed_resume(candidate)
            if isinstance(candidate, dict)
            else {}
        )
        if text_result.get("is_resume") is not False and _has_parsed_resume_content(
            normalized_candidate
        ):
            return _finalize_parsed_resume(text_result, filename)

    # Graphic, Canva-style, low-text, or non-alphanumeric PDF fallback via Gemini multimodal.
    multimodal_result = await generate_json_from_image(
        system_prompt=PDF_MULTIMODAL_PARSE_SYSTEM_PROMPT,
        prompt_text=(
            f"Filename: {filename}\n"
            "Extract all visible resume content from this PDF strictly into the JSON schema."
        ),
        image_bytes=file_bytes,
        mime_type="application/pdf",
        temperature=0.05,
    )

    return _finalize_parsed_resume(
        multimodal_result,
        filename,
        reject_non_resume=True,
        empty_error_message=(
            "Could not extract usable resume content from this PDF. "
            "It appears blank, unreadable, or doesn't look like a resume."
        ),
    )


async def extract_resume_from_image(
    file_bytes: bytes,
    filename: str,
    content_type: str | None = None,
) -> dict[str, Any]:
    """Validate an uploaded resume image and extract ResumeDocument JSON via Gemini multimodal."""
    canonical_mime = await asyncio.to_thread(
        validate_resume_image,
        file_bytes,
        filename,
        content_type,
    )

    result = await generate_json_from_image(
        system_prompt=IMAGE_PARSE_SYSTEM_PROMPT,
        prompt_text=(
            f"Filename: {filename}\n"
            "Extract all visible resume content strictly into the JSON schema."
        ),
        image_bytes=file_bytes,
        mime_type=canonical_mime,
        temperature=0.05,
    )

    return _finalize_parsed_resume(result, filename, reject_non_resume=True)


def is_allowed_image_upload(
    filename: str,
    content_type: str | None = None,
) -> bool:
    """Return True if the upload filename or MIME type represents a supported image."""
    clean_name = (filename or "").strip().lower()
    normalized_type = (content_type or "").split(";")[0].strip().lower()
    return clean_name.endswith(ALLOWED_IMAGE_EXTENSIONS) or (
        normalized_type in ALLOWED_IMAGE_MIME_TYPES
        or normalized_type == "image/jpg"
    )
