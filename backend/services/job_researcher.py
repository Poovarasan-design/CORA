"""Fast job researcher with strict city matching, true company tiers, multi-source links & TTL cache."""

from __future__ import annotations

import hashlib
import json
import os
import re
import time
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

# Fast in-process TTL cache (survives even when Redis is disabled/slow)
_MEMORY_CACHE_TTL_SECONDS = 900
_MEMORY_CACHE_MAX_ENTRIES = 256
_JOBS_MEMORY_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}


def get_memory_cached_jobs(cache_key: str) -> list[dict[str, Any]] | None:
    """Return cached jobs from process memory if present and unexpired."""
    entry = _JOBS_MEMORY_CACHE.get(cache_key)
    if entry is None:
        return None
    expires_at, jobs = entry
    if time.monotonic() >= expires_at:
        _JOBS_MEMORY_CACHE.pop(cache_key, None)
        return None
    return jobs


def set_memory_cached_jobs(cache_key: str, jobs: list[dict[str, Any]]) -> None:
    """Store job results in the bounded process-memory TTL cache."""
    now = time.monotonic()
    if len(_JOBS_MEMORY_CACHE) >= _MEMORY_CACHE_MAX_ENTRIES:
        expired = [k for k, (exp, _) in _JOBS_MEMORY_CACHE.items() if now >= exp]
        for k in expired:
            _JOBS_MEMORY_CACHE.pop(k, None)
        if len(_JOBS_MEMORY_CACHE) >= _MEMORY_CACHE_MAX_ENTRIES:
            oldest_key = next(iter(_JOBS_MEMORY_CACHE))
            _JOBS_MEMORY_CACHE.pop(oldest_key, None)
    _JOBS_MEMORY_CACHE[cache_key] = (now + _MEMORY_CACHE_TTL_SECONDS, jobs)


# Strictly exclude Big Tech, IT MNCs, and late-stage unicorns from Startup / Tier-3 Local results.
_BIG_TECH_AND_UNICORNS: frozenset[str] = frozenset(
    {
        "google",
        "alphabet",
        "amazon",
        "aws",
        "microsoft",
        "meta",
        "facebook",
        "apple",
        "netflix",
        "tcs",
        "tata consultancy",
        "infosys",
        "wipro",
        "hcl",
        "hcltech",
        "cognizant",
        "cts",
        "accenture",
        "capgemini",
        "tech mahindra",
        "ibm",
        "oracle",
        "sap",
        "adobe",
        "salesforce",
        "walmart",
        "flipkart",
        "meesho",
        "groww",
        "clevertap",
        "swiggy",
        "zomato",
        "paytm",
        "phonepe",
        "razorpay",
        "cred",
        "zerodha",
        "ola",
        "uber",
        "freshworks",
        "zoho",
        "byju",
        "unacademy",
        "nykaa",
        "dream11",
        "chargebee",
        "postman",
        "browserstack",
        "atlassian",
        "stripe",
        "paypal",
        "intel",
        "nvidia",
        "cisco",
        "dell",
        "hp",
        "jpmorgan",
        "goldman sachs",
        "deloitte",
        "pwc",
        "ey",
        "kpmg",
        "dxc",
        "ltimindtree",
        "l&t",
        "mindtree",
        "mphasis",
        "hexaware",
        "persistent",
        "virtusa",
        "genpact",
        "uber",
        "airbnb",
        "linkedin",
        "salesforce",
        "servicenow",
        "vmware",
        "qualcomm",
        "samsung",
        "sony",
        "bosch",
        "siemens",
    }
)

# Concise, high-signal system prompt (trimmed for speed & strict accuracy)
JOB_RESEARCH_SYSTEM_PROMPT = """You are CORA's job researcher. Search across LinkedIn Jobs, Internshala, Naukri, Wellfound, Indeed, and company career pages to return matching roles as JSON ONLY.

JSON format:
{"jobs":[{"title":"","company":"","company_type":"tier1_mnc|tier2_midsize|tier3_local|startup","location":"","work_mode":"Remote|Hybrid|On-site","experience_level":"Intern|Fresher / Entry-level|0–2 yrs|2–5 yrs|Senior","job_type":"Full-time|Part-time|Internship|Contract","match_score":80,"matching_skills":[],"missing_skills":[],"reason":"","apply_url":""}]}

STRICT RULES:
1. EXACT LOCATION ONLY: If a specific city is requested and work_mode != "Remote", EVERY job's `location` MUST be that exact city. NEVER return jobs from Bangalore, Chennai, Madurai, or any other city as fallbacks. If no real openings/employers exist in that exact city for the role/filters, return {"jobs":[]}.
2. TRUE COMPANY TIERS:
   - `tier1_mnc`: Large global MNCs, Big Tech, major IT services.
   - `tier2_midsize`: Established mid-size product/service firms.
   - `tier3_local`: Genuine local IT firms, digital/web agencies, regional SMEs.
   - `startup`: Early/mid-stage startups ONLY.
   - NEVER label Big Tech, MNCs, or unicorns (Google, Amazon, TCS, Infosys, Wipro, Accenture, Meesho, Groww, CleverTap, Swiggy, Zomato, Razorpay, Flipkart, Zoho, Freshworks, etc.) as `startup` or `tier3_local`.
   - When `company_types` is empty ("All"), mix genuinely across tiers that actually operate in the exact city (up to 8 jobs). When non-empty, return ONLY those exact tiers.
3. HONEST SKILLS & SCORE: `matching_skills` = ONLY skills in the candidate's resume. `missing_skills` = 1–4 real gaps. `reason` = 1 crisp sentence.
4. ZERO FAKE URLs: Leave `apply_url` as `""` unless a live search tool directly returned that exact posting URL.
5. Respect `requested_target_role`, `work_mode`, `experience_level`, and `job_type` strictly."""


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


def _is_big_tech_or_unicorn(company: str) -> bool:
    norm = " ".join(re.sub(r"[^a-z0-9& ]+", " ", (company or "").lower()).split())
    if not norm:
        return False
    for brand in _BIG_TECH_AND_UNICORNS:
        if re.search(rf"\b{re.escape(brand)}\b", norm):
            return True
    return False


def _map_company_type(raw: Any, fallback: CompanyTier = "tier2_midsize") -> CompanyTier:
    text = " ".join(str(raw or "").lower().replace("_", " ").replace("-", " ").split())
    if not text:
        return fallback
    if any(k in text for k in ("tier 1", "tier1", "mnc", "big tech", "faang", "maang", "enterprise", "global tech", "fortune")):
        return "tier1_mnc"
    if any(k in text for k in ("startup", "seed", "series a", "series b", "early stage", "yc", "venture")):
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

_GENERIC_LOCATIONS: frozenset[str] = frozenset(
    {
        "",
        "remote",
        "hybrid",
        "anywhere",
        "global",
        "worldwide",
        "global / remote",
        "india / remote",
        "india",
        "usa",
        "united states",
        "uk",
        "united kingdom",
        "uae",
        "canada",
        "australia",
        "germany",
        "europe",
    }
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


def _extract_primary_city(location: str) -> str:
    return (location or "").split(",")[0].strip()


def is_specific_city_query(location: str | None) -> bool:
    """Return True if location targets a specific city (not Remote, country, or state)."""
    city = _extract_primary_city(location or "").lower()
    if not city or city in _GENERIC_LOCATIONS or city in _REGION_CITY_MAP:
        return False
    return True


def location_matches_request(requested_place: str, job_location: str) -> bool:
    """Return True if a job's location matches the requested city, alias, or state/region."""
    req = " ".join((requested_place or "").split()).strip().lower()
    job_loc = " ".join((job_location or "").split()).strip().lower()
    if not req or not job_loc:
        return False
    if re.search(rf"\b{re.escape(req)}\b", job_loc):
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
    experience_titles = sorted(
        {
            _norm_text(e.get("title") or e.get("role"))
            for e in resume.get("experience", [])[:8]
            if isinstance(e, dict) and _norm_text(e.get("title") or e.get("role"))
        }
    )
    projects = sorted(
        {
            _norm_text(p.get("title") or p.get("name"))
            for p in resume.get("projects", [])[:8]
            if isinstance(p, dict) and _norm_text(p.get("title") or p.get("name"))
        }
    )
    return {
        "headline": headline,
        "skills": sorted_skills,
        "experience_titles": experience_titles,
        "projects": projects,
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
    """Compute a deterministic SHA-256 cache key for (role, location, filters, resume)."""
    resume = ensure_resume_shape(resume_json)
    target_location = normalize_target_location(resume, location).lower()
    normalized_role = normalize_target_role(target_role).lower()
    normalized_tiers = sorted(normalize_company_types(company_types))
    resume_fingerprint = _build_resume_cache_fingerprint(resume)
    canonical_payload = {
        "role": normalized_role,
        "location": target_location,
        "company_type": normalized_tiers,
        "work_mode": work_mode,
        "experience": experience_level,
        "job_type": job_type,
        "resume": resume_fingerprint,
    }
    encoded = json.dumps(
        canonical_payload,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    digest = hashlib.sha256(encoded).hexdigest()
    return f"cora:jobs:v3:{digest}"


def _clean_search_title(title: str) -> str:
    return re.sub(r"\s*[—–-]\s*.*$", "", title).strip() or title.strip()


def _slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")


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
    clean_loc = _extract_primary_city(location)
    params: dict[str, str] = {"k": clean_title}
    if clean_loc and clean_loc.lower() not in {"global / remote", "global", "worldwide", "anywhere"}:
        params["l"] = clean_loc
    exp_map = {"intern": "0", "fresher": "0", "0-2": "1", "2-5": "3", "senior": "6"}
    if experience_level in exp_map:
        params["experience"] = exp_map[experience_level]
    return f"https://www.naukri.com/{role_slug}-jobs?{urlencode(params)}"


def _build_internshala_search_url(title: str, location: str, work_mode: str) -> str:
    clean_title = _clean_search_title(title)
    slug = _slugify(clean_title)
    if work_mode == "Remote":
        return (
            f"https://internshala.com/internships/work-from-home-internships/keywords-{slug}/"
            if slug
            else "https://internshala.com/internships/work-from-home-internships/"
        )
    city_slug = _slugify(_extract_primary_city(location))
    if slug and city_slug:
        return f"https://internshala.com/internships/keywords-{slug}/location-{city_slug}/"
    if slug:
        return f"https://internshala.com/internships/keywords-{slug}/"
    return "https://internshala.com/internships/"


def _build_wellfound_search_url(title: str, location: str) -> str:
    clean_title = _clean_search_title(title)
    query = clean_title
    city = _extract_primary_city(location)
    if city and city.lower() not in {"global / remote", "global", "worldwide", "anywhere"}:
        query = f"{clean_title} {city}"
    return f"https://wellfound.com/jobs?q={quote_plus(query)}"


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
    card_index: int = 0,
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
    is_intern = job_type == "Internship" or "intern" in title.lower()

    # Build a diversified rotation so cards never all point to Internshala (or any single board).
    if india_scope:
        if is_intern:
            rotation = ("linkedin", "internshala", "naukri", "indeed", "wellfound")
        elif company_type == "startup":
            rotation = ("wellfound", "linkedin", "indeed", "naukri")
        elif company_type == "tier3_local":
            rotation = ("indeed", "naukri", "linkedin", "wellfound")
        elif company_type == "tier2_midsize":
            rotation = ("naukri", "linkedin", "indeed", "wellfound")
        else:
            rotation = ("linkedin", "naukri", "indeed")
    else:
        if company_type == "startup":
            rotation = ("wellfound", "linkedin", "indeed")
        elif company_type == "tier3_local":
            rotation = ("indeed", "linkedin", "wellfound")
        else:
            rotation = ("linkedin", "indeed", "wellfound")

    platform = rotation[card_index % len(rotation)]
    if platform == "internshala":
        return (
            _build_internshala_search_url(title, search_location, work_mode),
            "search",
            "Internshala",
        )
    if platform == "naukri":
        return (
            _build_naukri_search_url(title, search_location, experience_level),
            "search",
            "Naukri",
        )
    if platform == "indeed":
        return _build_indeed_search_url(title, search_location), "search", "Indeed"
    if platform == "wellfound":
        return _build_wellfound_search_url(title, search_location), "search", "Wellfound"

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
    strict_city_mode = (
        requested_work_mode != "remote" and is_specific_city_query(default_location)
    )
    requested_city = _extract_primary_city(default_location)

    normalized: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str]] = set()

    for item in raw_jobs[:12]:
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        company = str(item.get("company") or "").strip()
        if not title or not company:
            continue
        dedupe_key = (title.lower(), company.lower())
        if dedupe_key in seen_keys:
            continue

        raw_location = str(item.get("location") or "").strip()
        location = raw_location or (
            "Remote" if requested_work_mode == "remote" else default_location
        )

        # HARD LOCATION GATE: Never leak jobs from other cities when a specific city was searched.
        if strict_city_mode:
            if not raw_location or not location_matches_request(requested_city, raw_location):
                continue

        default_tier: CompanyTier = (
            requested_company_types[0] if requested_company_types else "tier2_midsize"
        )
        company_type = _map_company_type(item.get("company_type"), fallback=default_tier)

        # TRUE COMPANY TIER ENFORCEMENT: never classify Big Tech / MNCs / unicorns as Startup or Tier-3 Local.
        if _is_big_tech_or_unicorn(company) and company_type in {"startup", "tier3_local"}:
            if allowed_tiers and "tier1_mnc" not in allowed_tiers and "tier2_midsize" not in allowed_tiers:
                continue
            company_type = "tier1_mnc"

        if allowed_tiers and company_type not in allowed_tiers:
            continue

        work_mode = _map_work_mode(
            item.get("work_mode"),
            location,
            requested_work_mode=requested_work_mode,
        )
        if strict_city_mode and requested_work_mode == "all" and work_mode == "Remote":
            # Only show Remote roles if user explicitly chose Remote or searched a generic/remote location.
            if not location_matches_request(requested_city, location):
                continue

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
            card_index=len(normalized),
        )

        seen_keys.add(dedupe_key)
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
    """Return strictly location-matched, tier-accurate job opportunities (empty list if none)."""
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

    strict_city_mode = (
        work_mode != "remote" and is_specific_city_query(target_location)
    )
    requested_city = _extract_primary_city(target_location)

    # Compact prompt payload (faster token processing & lower latency)
    compact_resume = {
        "headline": resume["headline"],
        "skills": resume_skills[:20],
        "experience": [
            e.get("title") or ""
            for e in resume["experience"][:4]
            if isinstance(e, dict)
        ],
        "projects": [
            p.get("title") or ""
            for p in resume["projects"][:4]
            if isinstance(p, dict)
        ],
    }

    lines = [
        f"Location: {target_location}",
        f"Target Role: {normalized_role or resume['headline'] or 'Infer from skills'}",
        (
            f"Company Tiers (STRICT): {', '.join(COMPANY_TYPE_LABELS[t] for t in normalized_tiers)}"
            if normalized_tiers
            else "Company Tiers: Balanced mix across Tier-1/MNC, Tier-2/Mid-size, Tier-3/Local & SME, and Startups operating in this exact location"
        ),
        f"Work Mode: {WORK_MODE_LABELS.get(work_mode, 'All')}",
        f"Experience: {EXPERIENCE_LEVEL_LABELS.get(experience_level, 'All')}",
        f"Job Type: {JOB_TYPE_LABELS.get(job_type, 'All')}",
    ]
    if strict_city_mode:
        lines.append(
            f"EXACT CITY REQUIRED: Return ONLY jobs physically in {requested_city}. If none exist, return {{\"jobs\":[]}}. Do NOT return Bangalore, Chennai, Madurai, or Remote jobs."
        )
    lines.append(f"Profile: {json.dumps(compact_resume)}")
    user_content = "\n".join(lines)

    logger.info(
        f"[JOB_RESEARCH] Calling LLM location={target_location!r} strict_city={strict_city_mode} "
        f"role={normalized_role!r} tiers={normalized_tiers!r} work_mode={work_mode!r} "
        f"exp={experience_level!r} job_type={job_type!r}"
    )

    use_grounding = os.getenv("ENABLE_JOB_SEARCH_GROUNDING", "true").strip().lower() not in {
        "0",
        "false",
        "no",
        "off",
    }

    result: dict[str, Any] | None = None
    verified_urls: list[str] = []
    grounded_failed = False
    if use_grounding:
        try:
            result, verified_urls = await generate_grounded_json(
                system_prompt=JOB_RESEARCH_SYSTEM_PROMPT,
                messages=[{"role": "user", "content": user_content}],
                model=SYNTHESIS_MODEL,
                temperature=0.15,
            )
            logger.info(
                f"[JOB_RESEARCH] Grounded search succeeded verified_urls={len(verified_urls)}"
            )
        except LLMServiceError as exc:
            grounded_failed = True
            logger.info(
                f"[JOB_RESEARCH] Grounded search failed; jumping to fallback: {exc}"
            )

    if result is None:
        try:
            # Avoid a redundant second Gemini call when grounding already failed on Gemini.
            result = await generate_json(
                system_prompt=JOB_RESEARCH_SYSTEM_PROMPT,
                messages=[{"role": "user", "content": user_content}],
                model=SYNTHESIS_MODEL,
                temperature=0.15,
                skip_gemini=grounded_failed,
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

    # In strict city / filter mode, an empty list is an honest valid result (do not throw 502).
    if not jobs and not strict_city_mode and not normalized_tiers:
        if isinstance(result.get("jobs"), list):
            return []
        raise JobResearchError(
            "Could not parse job matches from the current profile. Try adjusting your filters.",
            status_code=502,
        )

    return jobs
