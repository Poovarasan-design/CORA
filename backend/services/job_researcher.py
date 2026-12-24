"""Job researcher service matching resume_json against balanced Tier-1/2/3 & Startup roles."""

from __future__ import annotations

import hashlib
import json
import os
import re
from typing import Any, Literal
from urllib.parse import quote_plus, urlencode, urlparse

from loguru import logger

from services.llm import (
    SYNTHESIS_MODEL,
    LLMServiceError,
    generate_grounded_json,
    generate_json,
)
from services.resume_schema import ensure_resume_shape

CompanyTier = Literal["tier1_mnc", "tier2_midsize", "tier3_local", "startup"]
WorkModeFilter = Literal["all", "remote", "hybrid", "onsite"]
ExperienceLevelFilter = Literal["all", "intern", "fresher", "0-2", "2-5", "senior"]
JobTypeFilter = Literal["all", "full-time", "part-time", "internship", "contract"]

COMPANY_TYPE_LABELS: dict[CompanyTier, str] = {
    "tier1_mnc": "Tier-1 / MNC",
    "tier2_midsize": "Tier-2 / Mid-size",
    "tier3_local": "Tier-3 / Local",
    "startup": "Startup",
}

WORK_MODE_LABELS: dict[str, str] = {
    "remote": "Remote",
    "hybrid": "Hybrid",
    "onsite": "On-site",
}

EXPERIENCE_LEVEL_LABELS: dict[str, str] = {
    "intern": "Intern",
    "fresher": "Fresher / Entry-level",
    "0-2": "0–2 yrs",
    "2-5": "2–5 yrs",
    "senior": "Senior",
}

JOB_TYPE_LABELS: dict[str, str] = {
    "full-time": "Full-time",
    "part-time": "Part-time",
    "internship": "Internship",
    "contract": "Contract",
}

JOB_RESEARCH_SYSTEM_PROMPT = """You are CORA's global career and job-market researcher.
Given a candidate's verified resume JSON, preferred location (anywhere worldwide), optional `requested_target_role`, and user-controlled filters (`company_types`, `work_mode`, `experience_level`, `job_type`), propose realistic, relevant job opportunities.

CRITICAL RULES:
1. Return ONLY valid JSON in this exact shape (replace every placeholder value — never copy example strings):
{
  "jobs": [
    {
      "title": "<Role title matching candidate, filters, and requested_target_role>",
      "company": "<Real company likely hiring for this role>",
      "company_type": "tier1_mnc" | "tier2_midsize" | "tier3_local" | "startup",
      "location": "<Company's actual hiring city/country or Remote>",
      "work_mode": "Remote" | "Hybrid" | "On-site",
      "experience_level": "Intern" | "Fresher / Entry-level" | "0–2 yrs" | "2–5 yrs" | "Senior",
      "job_type": "Full-time" | "Part-time" | "Internship" | "Contract",
      "match_score": 82,
      "matching_skills": ["<Skill verified in candidate resume>"],
      "missing_skills": ["<Relevant skill not yet in resume>"],
      "reason": "One concise sentence explaining why this candidate fits the role.",
      "apply_url": "<ONLY if returned directly by live search results; otherwise omit or empty string>"
    }
  ]
}
2. DO NOT BIAS ONLY TOWARD FAMOUS MNCs:
   - When `company_types` is empty (meaning "All"), return 7 to 8 jobs with a BALANCED mix across ALL tiers:
     - 2 jobs with `"company_type": "tier1_mnc"` (large global MNCs, Big Tech, or major IT enterprises)
     - 2 jobs with `"company_type": "tier2_midsize"` (mid-size product companies, established regional IT firms, or growing service providers)
     - 2 jobs with `"company_type": "tier3_local"` (smaller local IT companies, digital/web agencies, regional software firms, or SMEs)
     - 1 to 2 jobs with `"company_type": "startup"` (early-stage, seed, or funded startups hiring regionally or remotely)
   - When `company_types` is non-empty, return 5 to 7 jobs STRICTLY belonging to the requested `company_types` values only.
3. RESPECT ALL ACTIVE FILTERS:
   - If `work_mode` is not `"all"`, every returned job must match that work mode (`Remote`, `Hybrid`, or `On-site`).
   - If `experience_level` is not `"all"`, tailor titles, seniority, and `experience_level` to match it.
   - If `job_type` is not `"all"`, tailor `job_type` and role titles to match it.
4. `match_score` must be an integer reflecting honest skill overlap: between 60 and 98 for resume-inferred best-fit roles, or between 25 and 95 when evaluating an explicit `requested_target_role` where the candidate may have partial overlap or major skill gaps.
5. `matching_skills` must ONLY include skills/tools actually present in the candidate's resume (transferable verified skills are fine; return an empty list if none genuinely apply).
6. `missing_skills` must list 1 to 4 high-value, realistic keywords for that role that are NOT yet in the resume.
7. Keep `reason` to 1 natural, specific sentence (no buzzwords or filler).
8. WORLDWIDE GEOGRAPHIC HONESTY (CRITICAL):
   - Support ANY city, state, country, or `"Remote"` anywhere in the world (e.g., Theni, Madurai, Chennai, Bengaluru, London, Dubai, New York, Toronto, Berlin, Singapore, Sydney, etc.).
   - NEVER invent or stamp the requested city onto a company unless that company genuinely has an office or active hiring hub there (e.g., NEVER output "Zoho Corporation · Theni", "Razorpay · Theni", or "Amazon · Theni").
   - Always set `location` to the company's ACTUAL likely hiring city/country (or `"Remote"`).
   - If the requested location is a smaller city/town (Tier-2/Tier-3) with fewer big MNC offices, actively look for real local IT firms/agencies/SMEs in that EXACT city for `"tier3_local"` entries, and transparently include nearby regional hubs and `"Remote"` roles labeled with their real locations for other tiers.
9. HARD RULE — NEVER FABRICATE DIRECT URLs:
   - Never guess, construct, or hallucinate a job posting URL. Leave `apply_url` as `""` unless a live search tool directly returned that exact job posting link. The backend will attach verified working search links when no direct URL is provided.
10. HARD RULE — EXPLICIT TARGET ROLE OVERRIDES RESUME ROLE (CRITICAL):
   - When `requested_target_role` is non-empty, EVERY single returned job `title` MUST directly match `requested_target_role` (or a closely aligned specialization of it).
   - Score `match_score` honestly against the candidate's actual overlapping skills and list missing target-role skills in `missing_skills`. Briefly mention both transferable overlap and key gaps in `reason`.
   - When `requested_target_role` is null/empty, infer the best-fitting roles from the resume."""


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
    return (location or "").strip() or resume["location"] or "Global / Remote"


def normalize_target_role(target_role: str | None = None) -> str:
    """Return a whitespace-normalized explicit target role string, or empty string."""
    return " ".join((target_role or "").split()).strip()


def normalize_company_types(raw_types: list[str] | None) -> list[CompanyTier]:
    """Deduplicate and validate requested company tier filter values."""
    if not raw_types:
        return []
    valid = set(COMPANY_TYPE_LABELS.keys())
    result: list[CompanyTier] = []
    for item in raw_types:
        mapped = _map_company_type(item)
        if mapped in valid and mapped not in result:
            result.append(mapped)
    return result


def _map_company_type(raw: Any, fallback: CompanyTier = "tier2_midsize") -> CompanyTier:
    text = " ".join(str(raw or "").lower().replace("_", " ").replace("-", " ").split())
    if not text:
        return fallback
    if any(k in text for k in ("tier 1", "tier1", "mnc", "big tech", "faang", "maang", "enterprise", "global tech", "fortune")):
        return "tier1_mnc"
    if any(k in text for k in ("startup", "seed", "series a", "series b", "early stage", "yc", "scale up", "venture")):
        return "startup"
    if any(k in text for k in ("tier 3", "tier3", "local", "sme", "smb", "agency", "studio", "boutique", "small")):
        return "tier3_local"
    if any(k in text for k in ("tier 2", "tier2", "mid size", "midsize", "mid market", "regional", "service", "product")):
        return "tier2_midsize"
    return fallback


def _map_work_mode(
    raw: Any,
    location: str,
    requested_work_mode: WorkModeFilter = "all",
) -> Literal["Remote", "Hybrid", "On-site"]:
    if requested_work_mode in WORK_MODE_LABELS:
        return WORK_MODE_LABELS[requested_work_mode]  # type: ignore[return-value]
    text = str(raw or "").strip().lower()
    if "remote" in text or "wfh" in text or "work from home" in text or "anywhere" in text:
        return "Remote"
    if "hybrid" in text:
        return "Hybrid"
    if "on-site" in text or "onsite" in text or "office" in text or "in-person" in text:
        return "On-site"
    if "remote" in location.lower():
        return "Remote"
    return "On-site"


def _map_experience_level(
    raw: Any,
    title: str,
    requested_exp: ExperienceLevelFilter = "all",
) -> str:
    if requested_exp in EXPERIENCE_LEVEL_LABELS:
        return EXPERIENCE_LEVEL_LABELS[requested_exp]
    text = f"{raw or ''} {title}".strip().lower()
    if "intern" in text or "trainee" in text:
        return "Intern"
    if any(k in text for k in ("fresher", "entry", "graduate", "new grad", "junior")):
        return "Fresher / Entry-level"
    if any(k in text for k in ("senior", "staff", "principal", "lead", "architect", "5+", "6+", "7+")):
        return "Senior"
    if any(k in text for k in ("2–5", "2-5", "mid", "ii", "3+", "4+")):
        return "2–5 yrs"
    return "0–2 yrs"


def _map_job_type(
    raw: Any,
    title: str,
    requested_job_type: JobTypeFilter = "all",
    requested_exp: ExperienceLevelFilter = "all",
) -> Literal["Full-time", "Part-time", "Internship", "Contract"]:
    if requested_job_type in JOB_TYPE_LABELS:
        return JOB_TYPE_LABELS[requested_job_type]  # type: ignore[return-value]
    text = f"{raw or ''} {title}".strip().lower()
    if "intern" in text or requested_exp == "intern":
        return "Internship"
    if "part-time" in text or "part time" in text:
        return "Part-time"
    if any(k in text for k in ("contract", "freelance", "temp", "consultant")):
        return "Contract"
    return "Full-time"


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
            "theni",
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

_INDIA_TERMS: frozenset[str] = frozenset(
    {"india", "bharat"}
    | {term for cities in _REGION_CITY_MAP.values() for term in cities}
)


def _is_india_location(location: str) -> bool:
    lower = " ".join((location or "").lower().split())
    if not lower:
        return False
    for term in _INDIA_TERMS:
        if re.search(rf"\b{re.escape(term)}\b", lower):
            return True
    return False


def _pick_indeed_domain(location: str) -> str:
    lower = (location or "").lower()
    if _is_india_location(location):
        return "in.indeed.com"
    if re.search(r"\b(uk|united kingdom|england|scotland|wales|london|manchester|birmingham|edinburgh|bristol)\b", lower):
        return "uk.indeed.com"
    if re.search(r"\b(uae|united arab emirates|dubai|abu dhabi|sharjah)\b", lower):
        return "ae.indeed.com"
    if re.search(r"\b(canada|toronto|vancouver|montreal|ottawa|calgary)\b", lower):
        return "ca.indeed.com"
    if re.search(r"\b(australia|sydney|melbourne|brisbane|perth|adelaide)\b", lower):
        return "au.indeed.com"
    if re.search(r"\b(singapore)\b", lower):
        return "sg.indeed.com"
    if re.search(r"\b(germany|deutschland|berlin|munich|münchen|frankfurt|hamburg)\b", lower):
        return "de.indeed.com"
    return "www.indeed.com"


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
    company_types: list[str] | None = None,
    work_mode: WorkModeFilter = "all",
    experience_level: ExperienceLevelFilter = "all",
    job_type: JobTypeFilter = "all",
) -> str:
    """Compute a deterministic SHA-256 cache key for location + role + filters + resume."""
    resume = ensure_resume_shape(resume_json)
    target_location = normalize_target_location(resume, location).lower()
    normalized_role = normalize_target_role(target_role).lower()
    normalized_tiers = sorted(normalize_company_types(company_types))
    resume_fingerprint = _build_resume_cache_fingerprint(resume)
    canonical_payload = {
        "location": target_location,
        "target_role": normalized_role,
        "company_types": normalized_tiers,
        "work_mode": work_mode,
        "experience_level": experience_level,
        "job_type": job_type,
        "resume": resume_fingerprint,
    }
    encoded = json.dumps(
        canonical_payload,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    digest = hashlib.sha256(encoded).hexdigest()
    return f"cora:jobs:v2:{digest}"


def _clean_search_title(title: str) -> str:
    return re.sub(r"\s*[—–-]\s*.*$", "", title).strip() or title.strip()


def _slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return cleaned


def _build_linkedin_search_url(
    title: str,
    location: str,
    work_mode: str = "On-site",
    experience_level: ExperienceLevelFilter = "all",
    job_type: str = "Full-time",
) -> str:
    clean_title = _clean_search_title(title)
    clean_loc = location.strip()
    if clean_loc.lower() in {"global / remote", "global", "worldwide", "anywhere"}:
        clean_loc = "Worldwide"
    params: dict[str, str] = {
        "keywords": clean_title,
        "location": clean_loc or "Worldwide",
    }
    wt_map = {"On-site": "1", "Remote": "2", "Hybrid": "3"}
    if work_mode in wt_map:
        params["f_WT"] = wt_map[work_mode]
    jt_map = {
        "Full-time": "F",
        "Part-time": "P",
        "Internship": "I",
        "Contract": "C",
    }
    if job_type in jt_map:
        params["f_JT"] = jt_map[job_type]
    exp_map = {"intern": "1", "fresher": "2", "0-2": "3", "2-5": "4", "senior": "5"}
    if experience_level in exp_map:
        params["f_E"] = exp_map[experience_level]
    return f"https://www.linkedin.com/jobs/search/?{urlencode(params)}"


def _build_indeed_search_url(title: str, location: str) -> str:
    clean_title = _clean_search_title(title)
    clean_loc = location.strip()
    if clean_loc.lower() in {"global / remote", "global", "worldwide", "anywhere"}:
        clean_loc = "Remote"
    domain = _pick_indeed_domain(clean_loc)
    params = {"q": clean_title, "l": clean_loc or "Remote"}
    return f"https://{domain}/jobs?{urlencode(params)}"


def _build_naukri_search_url(
    title: str,
    location: str,
    experience_level: ExperienceLevelFilter = "all",
) -> str:
    clean_title = _clean_search_title(title)
    role_slug = _slugify(clean_title) or "software"
    clean_loc = location.split(",")[0].strip()
    params: dict[str, str] = {"k": clean_title}
    if clean_loc and clean_loc.lower() not in {"global / remote", "global", "worldwide", "anywhere"}:
        params["l"] = clean_loc
    exp_map = {"intern": "0", "fresher": "0", "0-2": "1", "2-5": "3", "senior": "6"}
    if experience_level in exp_map:
        params["experience"] = exp_map[experience_level]
    return f"https://www.naukri.com/{role_slug}-jobs?{urlencode(params)}"


def _build_internshala_search_url(title: str, work_mode: str) -> str:
    clean_title = _clean_search_title(title)
    slug = _slugify(clean_title)
    if work_mode == "Remote" and not slug:
        return "https://internshala.com/internships/work-from-home-internships/"
    if work_mode == "Remote" and slug:
        return f"https://internshala.com/internships/work-from-home-internships/keywords-{slug}/"
    if slug:
        return f"https://internshala.com/internships/keywords-{slug}/"
    return "https://internshala.com/internships/"


def _build_wellfound_search_url(title: str) -> str:
    clean_title = _clean_search_title(title)
    return f"https://wellfound.com/jobs?q={quote_plus(clean_title)}"


def _normalize_url_key(url: str) -> str:
    return (url or "").strip().split("#", 1)[0].rstrip("/").lower()


def _is_verified_direct_url(candidate_url: str, verified_url_keys: set[str]) -> bool:
    if not candidate_url or not verified_url_keys:
        return False
    cleaned = candidate_url.strip()
    if not cleaned.startswith(("https://", "http://")):
        return False
    if _normalize_url_key(cleaned) not in verified_url_keys:
        return False
    parsed = urlparse(cleaned)
    if not parsed.netloc:
        return False
    # Reject bare homepages so direct links point to an actual posting/page.
    if len(parsed.path.strip("/")) < 2 and not parsed.query:
        return False
    return True


def _resolve_apply_link(
    *,
    raw_url: Any,
    verified_url_keys: set[str],
    title: str,
    location: str,
    company_type: CompanyTier,
    work_mode: str,
    experience_level: ExperienceLevelFilter,
    job_type: str,
    effective_target_location: str,
) -> tuple[str, Literal["direct", "search"], str]:
    candidate_url = str(raw_url or "").strip()
    if _is_verified_direct_url(candidate_url, verified_url_keys):
        return candidate_url, "direct", "Direct"

    search_location = (
        "Remote"
        if work_mode == "Remote" and "remote" not in location.lower()
        else location
    )
    india_scope = _is_india_location(location) or _is_india_location(effective_target_location)

    if (job_type == "Internship" or "intern" in title.lower()) and india_scope:
        return _build_internshala_search_url(title, work_mode), "search", "Internshala"

    if company_type == "startup":
        return _build_wellfound_search_url(title), "search", "Wellfound"

    if company_type == "tier3_local":
        return _build_indeed_search_url(title, search_location), "search", "Indeed"

    if company_type == "tier2_midsize" and india_scope:
        return (
            _build_naukri_search_url(title, search_location, experience_level),
            "search",
            "Naukri",
        )

    return (
        _build_linkedin_search_url(
            title,
            search_location,
            work_mode=work_mode,
            experience_level=experience_level,
            job_type=job_type,
        ),
        "search",
        "LinkedIn",
    )


def _normalize_jobs(
    raw_jobs: Any,
    resume_skills: list[str],
    default_location: str,
    *,
    target_role: str | None = None,
    requested_company_types: list[CompanyTier] | None = None,
    requested_work_mode: WorkModeFilter = "all",
    requested_experience_level: ExperienceLevelFilter = "all",
    requested_job_type: JobTypeFilter = "all",
    verified_urls: list[str] | None = None,
) -> list[dict[str, Any]]:
    if not isinstance(raw_jobs, list):
        return []

    has_explicit_role = bool(normalize_target_role(target_role))
    min_score = 25 if has_explicit_role else 60
    resume_skill_lookup = {s.lower(): s for s in resume_skills}
    allowed_tiers = set(requested_company_types or [])
    verified_url_keys = {_normalize_url_key(u) for u in (verified_urls or []) if u}
    normalized: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str]] = set()

    for item in raw_jobs[:10]:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        company = str(item.get("company") or "").strip()
        if not title or not company:
            continue
        dedupe_key = (title.lower(), company.lower())
        if dedupe_key in seen_keys:
            continue
        seen_keys.add(dedupe_key)

        location = str(item.get("location") or "").strip() or (
            "Remote" if requested_work_mode == "remote" else default_location
        )
        default_tier: CompanyTier = (
            requested_company_types[0] if requested_company_types else "tier2_midsize"
        )
        company_type = _map_company_type(item.get("company_type"), fallback=default_tier)
        work_mode = _map_work_mode(
            item.get("work_mode"),
            location,
            requested_work_mode=requested_work_mode,
        )
        experience_level = _map_experience_level(
            item.get("experience_level"),
            title,
            requested_exp=requested_experience_level,
        )
        job_type = _map_job_type(
            item.get("job_type"),
            title,
            requested_job_type=requested_job_type,
            requested_exp=requested_experience_level,
        )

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

        apply_url, link_type, apply_source = _resolve_apply_link(
            raw_url=item.get("apply_url"),
            verified_url_keys=verified_url_keys,
            title=title,
            location=location,
            company_type=company_type,
            work_mode=work_mode,
            experience_level=requested_experience_level,
            job_type=job_type,
            effective_target_location=default_location,
        )

        normalized.append(
            {
                "title": title,
                "company": company,
                "company_type": company_type,
                "company_type_label": COMPANY_TYPE_LABELS[company_type],
                "location": location,
                "work_mode": work_mode,
                "experience_level": experience_level,
                "job_type": job_type,
                "match_score": match_score,
                "matching_skills": matching_skills[:6],
                "missing_skills": missing_skills[:5],
                "reason": reason,
                "apply_url": apply_url,
                "link_type": link_type,
                "apply_source": apply_source,
            }
        )

    if allowed_tiers:
        filtered = [job for job in normalized if job["company_type"] in allowed_tiers]
        if filtered:
            return filtered[:8]

    return normalized[:8]


async def research_jobs(
    resume_json: dict[str, Any] | None,
    location: str | None = None,
    target_role: str | None = None,
    company_types: list[str] | None = None,
    work_mode: WorkModeFilter = "all",
    experience_level: ExperienceLevelFilter = "all",
    job_type: JobTypeFilter = "all",
) -> list[dict[str, Any]]:
    """Return balanced, filter-matched job opportunities derived from resume_json."""
    resume = ensure_resume_shape(resume_json)
    if not has_job_research_context(resume):
        raise JobResearchError(
            "Add your target role, skills, or a project in chat (or upload a PDF) before searching for jobs.",
            status_code=400,
        )

    target_location = normalize_target_location(resume, location)
    normalized_role = normalize_target_role(target_role)
    normalized_tiers = normalize_company_types(company_types)
    resume_skills = _extract_resume_skills(resume)

    active_filters = {
        "company_types": normalized_tiers,  # [] means balanced mix across all tiers
        "company_type_labels": (
            [COMPANY_TYPE_LABELS[t] for t in normalized_tiers]
            if normalized_tiers
            else ["Balanced mix: Tier-1 / MNC, Tier-2 / Mid-size, Tier-3 / Local & SME, Startup"]
        ),
        "work_mode": WORK_MODE_LABELS.get(work_mode, "All"),
        "experience_level": EXPERIENCE_LEVEL_LABELS.get(experience_level, "All"),
        "job_type": JOB_TYPE_LABELS.get(job_type, "All"),
    }

    prompt_payload = {
        "preferred_location": target_location,
        "requested_target_role": normalized_role or None,
        "filters": active_filters,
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

    instructions: list[str] = []
    if normalized_role:
        instructions.append(
            f"Requested Target Role (HARD OVERRIDE — EVERY returned job title must match this role, NOT the resume's current role): {normalized_role}"
        )
    if normalized_tiers:
        labels = ", ".join(COMPANY_TYPE_LABELS[t] for t in normalized_tiers)
        instructions.append(
            f"Company Type Filter (STRICT): Only return jobs matching: {labels}."
        )
    else:
        instructions.append(
            "Company Type Mix (BALANCED): Return 7-8 jobs including 2 Tier-1/MNC, 2 Tier-2/Mid-size, 2 Tier-3/Local & SME, and 1-2 Startups."
        )
    if work_mode != "all":
        instructions.append(f"Work Mode Filter (STRICT): {WORK_MODE_LABELS[work_mode]}.")
    if experience_level != "all":
        instructions.append(
            f"Experience Level Filter (STRICT): {EXPERIENCE_LEVEL_LABELS[experience_level]}."
        )
    if job_type != "all":
        instructions.append(f"Job Type Filter (STRICT): {JOB_TYPE_LABELS[job_type]}.")

    user_content = "\n".join(instructions) + f"\nCandidate Resume Profile:\n{json.dumps(prompt_payload)}"

    logger.info(
        f"[JOB_RESEARCH] Calling LLM location={target_location!r} target_role={normalized_role!r} "
        f"tiers={normalized_tiers!r} work_mode={work_mode!r} exp={experience_level!r} job_type={job_type!r} "
        f"headline={resume['headline']!r} skills_count={len(resume_skills)}"
    )

    use_grounding = os.getenv("ENABLE_JOB_SEARCH_GROUNDING", "true").strip().lower() not in {
        "0",
        "false",
        "no",
        "off",
    }

    result: dict[str, Any] | None = None
    verified_urls: list[str] = []
    if use_grounding:
        try:
            result, verified_urls = await generate_grounded_json(
                system_prompt=JOB_RESEARCH_SYSTEM_PROMPT,
                messages=[{"role": "user", "content": user_content}],
                model=SYNTHESIS_MODEL,
                temperature=0.2,
            )
            logger.info(
                f"[JOB_RESEARCH] Grounded search succeeded verified_urls={len(verified_urls)}"
            )
        except LLMServiceError as exc:
            logger.info(
                f"[JOB_RESEARCH] Grounded search unavailable; falling back to JSON synthesis: {exc}"
            )

    if result is None:
        try:
            result = await generate_json(
                system_prompt=JOB_RESEARCH_SYSTEM_PROMPT,
                messages=[{"role": "user", "content": user_content}],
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
        requested_company_types=normalized_tiers,
        requested_work_mode=work_mode,
        requested_experience_level=experience_level,
        requested_job_type=job_type,
        verified_urls=verified_urls,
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
            "Could not generate structured job matches from the current profile. Try adjusting your filters or adding a few more skills.",
            status_code=502,
        )

    return jobs
