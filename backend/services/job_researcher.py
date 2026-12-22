"""Job researcher service matching resume_json against target opportunities."""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any
from urllib.parse import urlencode

from loguru import logger

from services.llm import SYNTHESIS_MODEL, LLMServiceError, generate_json
from services.resume_schema import ensure_resume_shape

JOB_RESEARCH_SYSTEM_PROMPT = """You are CORA's career and job-market researcher.
Given a candidate's verified resume JSON, preferred location, and optional `requested_target_role`, propose 5 to 6 realistic, relevant job opportunities.

CRITICAL RULES:
1. Return ONLY valid JSON in this exact shape (replace every placeholder value — never copy example strings):
{
  "jobs": [
    {
      "title": "<Role title matching this candidate and requested_target_role>",
      "company": "<Real company likely hiring for this role>",
      "location": "<Company's actual hiring city or Remote>",
      "match_score": 82,
      "matching_skills": ["<Skill verified in candidate resume>"],
      "missing_skills": ["<Relevant skill not yet in resume>"],
      "reason": "One concise sentence explaining why this candidate fits the role."
    }
  ]
}
2. Generate between 5 and 6 jobs.
3. `match_score` must be an integer reflecting honest skill overlap: between 60 and 98 for resume-inferred best-fit roles, or between 25 and 95 when evaluating an explicit `requested_target_role` where the candidate may have partial overlap or major skill gaps.
4. `matching_skills` must ONLY include skills/tools actually present in the candidate's resume (transferable verified skills are fine; return an empty list if none genuinely apply).
5. `missing_skills` must list 1 to 4 high-value, realistic keywords for that role that are NOT yet in the resume.
6. Keep `reason` to 1 natural, specific sentence (no buzzwords or filler).
7. STRICT GEOGRAPHIC HONESTY (CRITICAL):
   - NEVER invent or stamp the requested city onto a company unless that company is genuinely known to have an office or active hiring hub in that city (e.g., NEVER output "Zoho Corporation · Theni", "Razorpay · Theni", "TCS · Theni", or "Amazon Web Services · Theni / Remote").
   - Always set `location` to the company's ACTUAL likely hiring city (e.g., "Chennai", "Madurai", "Coimbatore", "Bengaluru", "Hyderabad", or "Remote"). When a state/region is requested (e.g., "Tamil Nadu"), prefer actual hiring hubs inside that state (e.g., "Chennai", "Coimbatore", "Madurai") plus "Remote".
   - If the requested location is a smaller city/town with few or no realistic matches for the target role (e.g., DevOps/SRE or product roles in Theni), transparently return "Remote" roles and the closest major tech hubs (e.g., "Madurai", "Coimbatore", "Chennai", "Bengaluru") labeled with their real locations.
8. HARD RULE — EXPLICIT TARGET ROLE OVERRIDES RESUME ROLE (CRITICAL):
   - When `requested_target_role` is non-empty (e.g., "Backend Developer"), EVERY single returned job `title` MUST directly match `requested_target_role` (e.g., "Backend Developer", "Backend Engineer", "Python Backend Engineer", "Node.js / Go Backend Developer").
   - NEVER return titles from the candidate's current resume domain (e.g., do NOT return DevOps Engineer, SRE, Cloud Engineer, Frontend Developer, or Fullstack Developer roles when `requested_target_role` is "Backend Developer").
   - Score `match_score` honestly against the candidate's actual overlapping skills (e.g., Python, Docker, SQL, AWS, Linux, Kubernetes) and put the missing target-role skills (skill gaps, e.g., REST APIs, Node.js, FastAPI, PostgreSQL, system design, message queues) in `missing_skills`. Briefly mention both transferable overlap and key gaps in `reason`.
   - When `requested_target_role` is null/empty, infer the best-fitting roles from the resume as usual."""


class JobResearchError(ValueError):
    """Raised when job research cannot run due to empty input or LLM unavailability."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


def has_job_research_context(resume_json: dict[str, Any] | None) -> bool:
    """Return True if resume_json has enough verified context to match jobs."""
    resume = ensure_resume_shape(resume_json)
    return bool(
        resume["headline"]
        or resume["summary"]
        or resume["skills"]
        or resume["experience"]
        or resume["projects"]
        or resume["bullets"]
    )


def normalize_target_location(
    resume_json: dict[str, Any] | None,
    location: str | None = None,
) -> str:
    """Resolve the canonical location string for job matching and cache keys."""
    resume = ensure_resume_shape(resume_json)
    return (location or "").strip() or resume["location"] or "India / Remote"


def normalize_target_role(target_role: str | None = None) -> str:
    """Return a whitespace-normalized explicit target role string, or empty string."""
    return " ".join((target_role or "").split()).strip()


_REGION_CITY_MAP: dict[str, frozenset[str]] = {
    "tamil nadu": frozenset(
        {
            "tamil nadu",
            "chennai",
            "madras",
            "coimbatore",
            "madurai",
            "tiruchirappalli",
            "trichy",
            "salem",
            "erode",
            "vellore",
            "hosur",
            "tirunelveli",
            "thoothukudi",
            "tuticorin",
            "thanjavur",
            "kanchipuram",
            "chengalpattu",
            "nagercoil",
            "karaikudi",
            "dindigul",
            "karur",
            "tiruppur",
        }
    ),
    "karnataka": frozenset(
        {
            "karnataka",
            "bengaluru",
            "bangalore",
            "mysuru",
            "mysore",
            "mangaluru",
            "mangalore",
            "hubballi",
            "hubli",
            "belagavi",
            "belgaum",
            "manipal",
        }
    ),
    "maharashtra": frozenset(
        {
            "maharashtra",
            "mumbai",
            "bombay",
            "pune",
            "nagpur",
            "nashik",
            "thane",
            "navi mumbai",
            "aurangabad",
            "kolhapur",
        }
    ),
    "telangana": frozenset(
        {"telangana", "hyderabad", "secunderabad", "warangal", "nizamabad"}
    ),
    "andhra pradesh": frozenset(
        {
            "andhra pradesh",
            "visakhapatnam",
            "vizag",
            "vijayawada",
            "guntur",
            "tirupati",
            "amaravati",
            "nellore",
            "kakinada",
        }
    ),
    "kerala": frozenset(
        {
            "kerala",
            "kochi",
            "cochin",
            "thiruvananthapuram",
            "trivandrum",
            "kozhikode",
            "calicut",
            "thrissur",
            "kottayam",
        }
    ),
    "delhi ncr": frozenset(
        {
            "delhi ncr",
            "ncr",
            "delhi",
            "new delhi",
            "gurugram",
            "gurgaon",
            "noida",
            "greater noida",
            "faridabad",
            "ghaziabad",
        }
    ),
    "ncr": frozenset(
        {
            "delhi ncr",
            "ncr",
            "delhi",
            "new delhi",
            "gurugram",
            "gurgaon",
            "noida",
            "greater noida",
            "faridabad",
            "ghaziabad",
        }
    ),
    "uttar pradesh": frozenset(
        {
            "uttar pradesh",
            "noida",
            "greater noida",
            "lucknow",
            "kanpur",
            "agra",
            "varanasi",
            "prayagraj",
            "ghaziabad",
        }
    ),
    "gujarat": frozenset(
        {"gujarat", "ahmedabad", "gandhinagar", "surat", "vadodara", "rajkot"}
    ),
    "west bengal": frozenset(
        {"west bengal", "kolkata", "calcutta", "howrah", "durgapur", "siliguri"}
    ),
    "rajasthan": frozenset(
        {"rajasthan", "jaipur", "udaipur", "jodhpur", "kota", "ajmer"}
    ),
    "madhya pradesh": frozenset(
        {"madhya pradesh", "indore", "bhopal", "gwalior", "jabalpur"}
    ),
    "punjab": frozenset(
        {"punjab", "chandigarh", "mohali", "ludhiana", "amritsar", "jalandhar"}
    ),
    "haryana": frozenset(
        {"haryana", "gurugram", "gurgaon", "faridabad", "panchkula", "hisar"}
    ),
    "odisha": frozenset({"odisha", "bhubaneswar", "cuttack", "rourkela"}),
}

_CITY_ALIAS_GROUPS: tuple[frozenset[str], ...] = (
    frozenset({"bengaluru", "bangalore"}),
    frozenset({"chennai", "madras"}),
    frozenset({"mumbai", "bombay"}),
    frozenset({"kolkata", "calcutta"}),
    frozenset({"kochi", "cochin"}),
    frozenset({"thiruvananthapuram", "trivandrum"}),
    frozenset({"gurugram", "gurgaon"}),
    frozenset({"tiruchirappalli", "trichy"}),
    frozenset({"mysuru", "mysore"}),
    frozenset({"visakhapatnam", "vizag"}),
    frozenset({"thoothukudi", "tuticorin"}),
    frozenset({"delhi", "new delhi"}),
)


def location_matches_request(requested_place: str, job_location: str) -> bool:
    """Return True if a job's location falls inside the requested city, alias, or state/region."""
    req = " ".join((requested_place or "").split()).strip().lower()
    job_loc = " ".join((job_location or "").split()).strip().lower()
    if not req or not job_loc:
        return False
    if req in job_loc:
        return True

    region_terms = _REGION_CITY_MAP.get(req)
    if region_terms:
        for term in region_terms:
            if re.search(rf"\b{re.escape(term)}\b", job_loc):
                return True
        return False

    for aliases in _CITY_ALIAS_GROUPS:
        if req in aliases:
            for alias in aliases:
                if re.search(rf"\b{re.escape(alias)}\b", job_loc):
                    return True
            return False

    return False


def _norm_text(value: Any) -> str:
    return " ".join(str(value or "").split()).strip().lower()


def _extract_resume_skills(resume: dict[str, Any]) -> list[str]:
    skills: list[str] = []
    seen: set[str] = set()
    for group in resume.get("skills", []):
        if isinstance(group, str):
            text = group.strip()
            if text and text.lower() not in seen:
                seen.add(text.lower())
                skills.append(text)
            continue
        if not isinstance(group, dict):
            continue
        items = group.get("items", [])
        if isinstance(items, str):
            items = [part.strip() for part in items.split(",")]
        for item in items:
            text = str(item).strip()
            if text and text.lower() not in seen:
                seen.add(text.lower())
                skills.append(text)
    return skills


def _build_resume_cache_fingerprint(resume: dict[str, Any]) -> dict[str, Any]:
    """Build a deterministic canonical fingerprint from the candidate's actual resume content."""
    headline = _norm_text(resume.get("headline"))
    sorted_skills = sorted(
        {_norm_text(skill) for skill in _extract_resume_skills(resume) if _norm_text(skill)}
    )

    experience_titles: list[str] = []
    for entry in resume.get("experience", [])[:10]:
        if isinstance(entry, str):
            title = _norm_text(entry)
            if title:
                experience_titles.append(title)
        elif isinstance(entry, dict):
            title = _norm_text(entry.get("title") or entry.get("role"))
            org = _norm_text(entry.get("organization") or entry.get("company"))
            combined = f"{title}@{org}" if org else title
            if combined:
                experience_titles.append(combined)

    projects_fingerprint: list[dict[str, Any]] = []
    for proj in resume.get("projects", [])[:10]:
        if isinstance(proj, str):
            title = _norm_text(proj)
            if title:
                projects_fingerprint.append({"title": title, "tech": []})
        elif isinstance(proj, dict):
            title = _norm_text(proj.get("title") or proj.get("name"))
            org = _norm_text(proj.get("organization") or proj.get("context"))
            raw_tech = (
                proj.get("tech")
                or proj.get("technologies")
                or proj.get("stack")
                or []
            )
            if isinstance(raw_tech, str):
                tech_list = sorted(
                    {_norm_text(t) for t in raw_tech.split(",") if _norm_text(t)}
                )
            elif isinstance(raw_tech, list):
                tech_list = sorted({_norm_text(t) for t in raw_tech if _norm_text(t)})
            else:
                tech_list = []
            if title or org or tech_list:
                projects_fingerprint.append(
                    {"title": title, "org": org, "tech": tech_list}
                )

    education_entries: list[str] = []
    for edu in resume.get("education", [])[:6]:
        if isinstance(edu, dict):
            degree = _norm_text(edu.get("degree"))
            institution = _norm_text(edu.get("institution"))
            label = f"{degree}@{institution}" if institution else degree
            if label:
                education_entries.append(label)
        elif isinstance(edu, str) and _norm_text(edu):
            education_entries.append(_norm_text(edu))

    summary = _norm_text(resume.get("summary"))
    bullets = sorted(
        {
            _norm_text(b.get("text"))
            for b in resume.get("bullets", [])
            if isinstance(b, dict) and _norm_text(b.get("text"))
        }
    )

    return {
        "headline": headline,
        "skills": sorted_skills,
        "experience_titles": sorted(experience_titles),
        "projects": sorted(
            projects_fingerprint,
            key=lambda p: (p.get("title", ""), p.get("org", ""), tuple(p.get("tech", []))),
        ),
        "education": sorted(education_entries),
        "summary": summary,
        "bullets": bullets,
    }


def build_jobs_cache_key(
    resume_json: dict[str, Any] | None,
    location: str | None = None,
    target_role: str | None = None,
) -> str:
    """Compute a deterministic SHA-256 cache key for location + target_role + resume content."""
    resume = ensure_resume_shape(resume_json)
    target_location = normalize_target_location(resume, location).lower()
    normalized_role = normalize_target_role(target_role).lower()
    resume_fingerprint = _build_resume_cache_fingerprint(resume)
    canonical_payload = {
        "location": target_location,
        "target_role": normalized_role,
        "resume": resume_fingerprint,
    }
    encoded = json.dumps(
        canonical_payload,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    digest = hashlib.sha256(encoded).hexdigest()
    return f"cora:jobs:{digest}"


def _build_linkedin_search_url(title: str, location: str) -> str:
    clean_title = re.sub(r"\s*[—–-]\s*.*$", "", title).strip() or title.strip()
    params = {
        "keywords": clean_title,
        "location": location.strip() or "India",
    }
    return f"https://www.linkedin.com/jobs/search/?{urlencode(params)}"


def _normalize_jobs(
    raw_jobs: Any,
    resume_skills: list[str],
    default_location: str,
    target_role: str | None = None,
) -> list[dict[str, Any]]:
    if not isinstance(raw_jobs, list):
        return []

    has_explicit_role = bool(normalize_target_role(target_role))
    min_score = 25 if has_explicit_role else 60
    resume_skill_lookup = {s.lower(): s for s in resume_skills}
    normalized: list[dict[str, Any]] = []

    for item in raw_jobs[:6]:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        company = str(item.get("company") or "").strip()
        if not title or not company:
            continue

        location = str(item.get("location") or "").strip() or "Remote"

        try:
            score_val = int(round(float(item.get("match_score", 75))))
        except (TypeError, ValueError):
            score_val = 55 if has_explicit_role else 75
        match_score = max(min_score, min(98, score_val))

        raw_matching = item.get("matching_skills")
        matching_skills: list[str] = []
        if isinstance(raw_matching, list):
            for skill in raw_matching:
                s = str(skill).strip()
                if not s:
                    continue
                canonical = resume_skill_lookup.get(s.lower(), s)
                if canonical not in matching_skills:
                    matching_skills.append(canonical)
        if not matching_skills and resume_skills and not has_explicit_role:
            matching_skills = resume_skills[:4]

        raw_missing = item.get("missing_skills")
        missing_skills: list[str] = []
        if isinstance(raw_missing, list):
            for skill in raw_missing:
                s = str(skill).strip()
                if s and s.lower() not in resume_skill_lookup and s not in missing_skills:
                    missing_skills.append(s)

        reason = str(item.get("reason") or "").strip() or (
            f"Matches your background in {', '.join(matching_skills[:3]) or 'software engineering'}."
        )

        normalized.append(
            {
                "title": title,
                "company": company,
                "location": location,
                "match_score": match_score,
                "matching_skills": matching_skills[:6],
                "missing_skills": missing_skills[:5],
                "reason": reason,
                "apply_url": _build_linkedin_search_url(title, location),
            }
        )

    return normalized


async def research_jobs(
    resume_json: dict[str, Any] | None,
    location: str | None = None,
    target_role: str | None = None,
) -> list[dict[str, Any]]:
    """Return 5-6 matching job opportunities derived from resume_json and optional target_role."""
    resume = ensure_resume_shape(resume_json)
    if not has_job_research_context(resume):
        raise JobResearchError(
            "Add your target role, skills, or a project in chat (or upload a PDF) before searching for jobs.",
            status_code=400,
        )

    target_location = normalize_target_location(resume, location)
    normalized_role = normalize_target_role(target_role)
    resume_skills = _extract_resume_skills(resume)

    prompt_payload = {
        "preferred_location": target_location,
        "requested_target_role": normalized_role or None,
        "headline": resume["headline"],
        "summary": resume["summary"],
        "skills": resume["skills"],
        "experience": resume["experience"],
        "projects": resume["projects"],
        "education": resume["education"],
        "bullets": [
            {"entryId": b.get("entryId"), "text": b.get("text")}
            for b in resume["bullets"]
            if isinstance(b, dict) and b.get("text")
        ],
    }

    user_content = (
        f"Requested Target Role (HARD OVERRIDE — EVERY returned job title must match this role, NOT the resume's current role): {normalized_role}\n"
        f"Candidate Resume Profile:\n{json.dumps(prompt_payload)}"
        if normalized_role
        else f"Candidate Resume Profile:\n{json.dumps(prompt_payload)}"
    )

    logger.info(
        f"[JOB_RESEARCH] Calling LLM location={target_location!r} target_role={normalized_role!r} "
        f"headline={resume['headline']!r} skills_count={len(resume_skills)} "
        f"exp_count={len(resume['experience'])} proj_count={len(resume['projects'])} "
        f"edu_count={len(resume['education'])} bullets_count={len(prompt_payload['bullets'])}"
    )

    try:
        result = await generate_json(
            system_prompt=JOB_RESEARCH_SYSTEM_PROMPT,
            messages=[
                {
                    "role": "user",
                    "content": user_content,
                }
            ],
            model=SYNTHESIS_MODEL,
            temperature=0.2,
        )
    except LLMServiceError as exc:
        logger.warning(
            f"[JOB_RESEARCH] LLM call failed (no hardcoded fallback): {exc}"
        )
        raise JobResearchError(
            "Unable to fetch matching jobs right now. Please try again in a moment.",
            status_code=503,
        ) from exc

    jobs = _normalize_jobs(
        result.get("jobs"),
        resume_skills,
        target_location,
        target_role=normalized_role or None,
    )
    if not jobs:
        raw_jobs = result.get("jobs")
        logger.warning(
            f"[JOB_RESEARCH] LLM response failed to parse into valid jobs (no hardcoded fallback): "
            f"result_keys={list(result.keys()) if isinstance(result, dict) else type(result).__name__} "
            f"raw_jobs_type={type(raw_jobs).__name__} "
            f"raw_jobs_len={len(raw_jobs) if isinstance(raw_jobs, list) else 0}"
        )
        raise JobResearchError(
            "Could not generate structured job matches from the current profile. Try adding a few more skills or project details.",
            status_code=502,
        )

    return jobs
