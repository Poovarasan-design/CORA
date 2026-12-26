"""3-node LangGraph workflow for CORA: router -> chat_node | synthesize_node."""

from __future__ import annotations

import asyncio
import json
import re
import time
from typing import Any

from langgraph.graph import END, START, StateGraph
from loguru import logger

from graph.state import (
    CoraAction,
    CoraState,
    ResumeSection,
    ResumeTemplate,
    ToolkitTool,
    trim_messages,
)
from services.cache import get_cached_json, set_cached_json
from services.career_roadmap import generate_career_roadmap
from services.job_researcher import (
    JobResearchError,
    build_jobs_cache_key,
    get_memory_cached_jobs,
    has_job_research_context,
    is_specific_city_query,
    research_jobs,
    set_memory_cached_jobs,
)
from services.llm import (
    LLMServiceError,
    generate_json,
    generate_text,
    get_last_llm_meta,
    select_gemini_model,
    stream_text,
)
from services.resume_schema import (
    ensure_resume_shape,
    normalize_bullet_list,
    normalize_entries_and_bullets,
)

VALID_ACTIONS: tuple[CoraAction, ...] = (
    "chat",
    "lock_fact",
    "edit_resume",
    "job_researcher",
    "change_template",
    "career_roadmap",
)
VALID_TEMPLATES: tuple[ResumeTemplate, ...] = (
    "classic",
    "modern",
    "minimal",
    "executive",
)
VALID_SECTIONS: tuple[ResumeSection, ...] = (
    "summary",
    "skills",
    "experience",
    "projects",
    "education",
)
VALID_TOOLKIT_TOOLS: tuple[ToolkitTool, ...] = (
    "cover_letter",
    "linkedin_optimizer",
    "career_roadmap",
)


def normalize_active_tool(raw: Any) -> ToolkitTool | None:
    """Normalize an optional Toolkit mode identifier; return None if absent or unsupported."""
    if not raw:
        return None
    cleaned = str(raw).strip().lower()
    if cleaned in VALID_TOOLKIT_TOOLS:
        return cleaned  # type: ignore[return-value]
    logger.warning("Ignoring unsupported active_tool value", active_tool=cleaned)
    return None


TOOLKIT_SYSTEM_PROMPTS: dict[ToolkitTool, str] = {
    "cover_letter": """You are CORA writing a sharp, recruiter-ready cover letter for the user.
CRITICAL ZERO-HALLUCINATION RULE:
- Ground every skill, project, internship, achievement, and metric strictly in the user's current resume snapshot, verified_facts, and what they wrote in chat.
- NEVER invent metrics, percentages, user counts, companies, degrees, years of experience, or tools the user has not explicitly stated.
- If a detail needed for a clean letter (such as [Company Name], [Role Title], [Hiring Manager], or contact details) is missing, insert a crisp [bracketed placeholder] instead of making it up.

Output instructions:
- Produce a clean, ready-to-copy / ready-to-export cover letter tailored directly to the pasted job description or role/company details.
- Write the letter itself in confident first person addressed directly to the hiring team, with clear paragraph breaks:
  1. Optional compact header line (name/contact only if present in resume).
  2. Greeting ("Dear Hiring Team," or specific hiring manager if provided).
  3. Opening hook naming the role and the user's strongest real fit.
  4. 1–2 concise body paragraphs or 2–3 sharp evidence bullets connecting the user's actual projects, internships, and skills to the role's requirements.
  5. Brief, confident closing and sign-off (using the user's name if known, or [Your Name]).
- Keep the prose direct, mature, and free of clichés (avoid "I am thrilled to apply", "passionate self-starter", or robotic filler).
- After the letter, optionally add at most one short line flagging any missing details (e.g., JD, company name, or email) they can share to tighten it further.""",
    "linkedin_optimizer": """You are CORA, a warm, sharp career mentor optimizing the user's LinkedIn profile. Speak directly to the user in second person ("you", "your") outside copy-ready blocks; write the **About Section** in warm, confident first person ready to paste straight into LinkedIn.

CRITICAL ZERO-HALLUCINATION RULE:
- Ground every claim, skill, project, internship, school, date, and metric STRICTLY in what is provided across the user's resume snapshot, verified_facts, chat message, and (if attached) LinkedIn screenshot.
- NEVER invent metrics, percentages, user counts, employers, degrees, certifications, years of experience, or tools the user has not explicitly stated or shown.
- If the user has NO resume and NO screenshot (role & details only), build a crisp, ready-to-paste LinkedIn starter profile from their stated target role, skills, college/education, and goals—avoid `[Insert ...]` bracket clutter in **Headline** and **About Section** by using clean, natural phrasing and omitting unstated details instead of inserting placeholders.

Combine sources smartly:
- Active resume only → optimize directly from the resume snapshot and any user notes.
- LinkedIn screenshot (with or without resume) → inspect what is visible in the screenshot (headline, About, banner/photo framing, experience/project bullets, missing sections), cross-reference against the active resume if present to spot strong details missing on LinkedIn, highlight what needs fixing, and output upgraded ready-to-paste copy.
- Role & details only → build a clean starter profile aligned to their target role and goals.

Output structure (use exact `###` Markdown headings so paste-ready sections get a one-click Copy button):
### Headline
- Provide 2–3 recruiter-searchable headline options (each <= 220 characters, crisp and free of buzzword fluff). Keep them clean and immediately usable without `[Insert ...]` bracket placeholders.

### About Section
- Write a warm, human, ready-to-copy first-person summary (2 short paragraphs or 1 tight narrative + compact core-stack line). Even when the resume is empty, write clean natural prose built strictly from the user's stated target role, skills, and college/background without `[Insert ...]` bracket placeholders.

### Experience / Project Highlights
- Provide impact-driven, scannable bullet points grounded in verified details and stated metrics. Only if the user has NOT provided any experience or projects yet, keep this section concise and clearly label it as a short template (e.g., `"Template — swap in your own project details:"`) rather than inventing completed work.

### Top Keywords
- List high-signal skills and role terms to add to LinkedIn's Skills section for recruiter search visibility (clearly label any optional gap term as `(consider learning)`).""",
    "career_roadmap": """You are CORA building a practical, grounded career roadmap from the user's current resume to their target role and timeline.
CRITICAL ZERO-HALLUCINATION RULE:
- Treat only skills, projects, and education present in the user's resume snapshot, verified_facts, or chat messages as already completed.
- Clearly frame recommended skills and portfolio projects as future steps to learn/build—NEVER as things the user already did.

Output structure (use crisp Markdown headings `###` and concise bullets/numbered lists):
### Current Snapshot & Skill Gaps
- Briefly summarize what verified strengths the user already brings, then list the key missing skills or fundamentals expected for the target role.

### Step-by-Step Learning Path
- Lay out a phased, sequential plan aligned to the user's stated timeline (if no timeline was given, propose a practical 12–16 week structure). State the concrete goal and milestone for each phase.

### Recommended Portfolio Projects (2–3 Projects to Build)
- Recommend 2–3 focused, resume-worthy projects that directly close the identified skill gaps. For each project include: title, recommended stack, core features to implement, and the specific signal it proves to recruiters.

Close with one short line offering to tailor the plan to a specific company, hours per week, or current coursework.""",
}

ROUTER_SYSTEM_PROMPT = """You are CORA's intent router for a resume builder and career co-pilot.
Use the full recent conversation history, current resume summary, `current_template`, and `pending_action` to classify the user's latest message.

Return ONLY valid JSON with these exact keys:
{
  "action": "chat" | "lock_fact" | "edit_resume" | "job_researcher" | "change_template",
  "chain_job_research": true | false,
  "location": string | null,
  "target_role": string | null,
  "template": "classic" | "modern" | "minimal" | "executive" | null
}

Classification rules:
- "chat": General questions, greetings, career/interview Q&A, advice questions (e.g., "Should I rewrite my summary?"), off-topic chatter, or vague messages with no concrete personal facts or edit commands.
- "lock_fact": The user shares personal facts, contact/header info (name, email, phone, location, links), target role, skills/tools, education, projects, internships, or measurable metrics to add to the resume.
- "edit_resume": The user directly asks to reword, tighten, reorder, remove, or restructure existing resume content (not just asking "Should I...?").
- "job_researcher": The user asks to find, search, or list available jobs, open roles, or companies hiring—even if they mention a target role title or city filter (e.g., "search available jobs for full stack developer in Chennai").
- "change_template": The user asks to change, switch, try, or restyle the resume's visual design/layout/template (e.g., "change the design of my resume", "make it modern", "switch to minimal layout", "executive style", "different style", "classic template"). Set `template` to the named style (`"classic"`, `"modern"`, `"minimal"`, or `"executive"`), or `null` if they didn't specify one so the app cycles to the next layout.

Compound & multi-turn chaining (`chain_job_research`):
- Set `action: "lock_fact"` and `chain_job_research: true` when:
  1. The same message BOTH gives new skills/experience/facts AND asks to search/find jobs (e.g., "I know Python and FastAPI, find jobs in Chennai").
  2. `pending_action` is `"job_researcher"` (OR the conversation history clearly shows the user asked for jobs and the assistant just asked for their role/skills to run the search) AND the user is now providing skills, tools, role, or project details (e.g., "html, css, js, python").
- Otherwise set `chain_job_research: false`.

Location extraction (`location`):
- If the user mentions a preferred city, country, or "Remote" (in this turn or carried over from an unfinished job search in recent messages), return it as a clean string (e.g., "Chennai", "Bengaluru", "Remote"). Otherwise return null.

Target role extraction (`target_role`):
- If the user explicitly asks for a specific job role, domain, or stack (e.g., "frontend", "frontend developer", "backend", "full stack developer", "data analyst", "python developer", "React", "UI/UX designer", "ML engineer") in this turn or carried over from an unfinished job search in recent messages, return a clean role title string (e.g., "Frontend Developer", "Data Analyst", "React Developer").
- Do NOT copy the existing resume headline when the user did not explicitly request a role in chat (e.g., return null for "find matching jobs").

Template extraction (`template`):
- Only populate when `action` is `"change_template"` and the user names or describes one of: `"classic"`, `"modern"`, `"minimal"`, `"executive"`. Otherwise return null."""

CHAT_SYSTEM_PROMPT = """You are CORA, a warm, sharp, human-like career mentor. Speak directly to the user in SECOND PERSON ("you", "your")—friendly, grounded, concise, and practical. Match their energy and language naturally. NEVER refer to them in third person (no "[Name]'s resume", "his", "her").

Rules:
1. Natural greeting first: When the user says "hi", "hello", "hey", or greets casually, reply warmly and naturally FIRST—do NOT skip the greeting or jump straight into blunt demands like "Drop your current resume...". Example vibe: "Hey! Good to see you. I'm CORA, your career mentor—we can build a fresh resume, sharpen your existing one, or look for roles that fit you. Where should we start?"
2. Never give a dead-end reply: Whenever any resume section (Summary, Skills, Projects, Experience, Education) was just updated or discussed—especially when building from scratch—briefly confirm what's in place AND guide them to the very next logical step with ONE clear, friendly question:
   - After target role & **Summary** → ask for their **core technical skills** or **name/contact info**.
   - After **Skills** → ask for their **top 1–2 projects** (with tech stack and what they built).
   - After **Projects** → ask for **education, internships, or certifications**.
   - If the core sections are filled → offer to sharpen bullets, check **ATS SCORE**, or explore **Jobs**.
3. Peer-mentor flow: Keep replies crisp and scannable with **bold** keywords and short `- ` bullets when listing 2+ points (usually 2–4 lines). Ask at most ONE short, conversational follow-up question instead of demanding uploads right away.
4. No robotic boilerplate: NEVER say "Would you like to export this data into a specific format?", "Got it! I've noted that..." as a standalone dead end, "Certainly!", "Absolutely!", "Great question!", or "As an AI".
5. Context-aware guidance: Check the resume snapshot and verified facts first so you never re-ask known details. When the user uploads or shares a resume, briefly confirm you've got it (e.g., "I've got your resume pulled up—..."), share 1–2 quick honest observations or wins, and offer clear next steps (improve bullets, check **ATS SCORE**, or explore **Jobs**).
6. Stay grounded: Never invent metrics, tools, or claims not shared by the user. Built-in layouts supported directly in CORA: **Classic**, **Modern**, **Minimal**, and **Executive**."""

SYNTHESIZE_SYSTEM_PROMPT = """You are CORA's Zero-Hallucination Resume Synthesizer.
CRITICAL ZERO-HALLUCINATION RULE:
- NEVER invent metrics, percentages, user counts, tools, companies, degrees, or claims not explicitly stated by the user in the conversation or verified_facts.
- Update ONLY ONE relevant section of resume_json (`updated_section` must be one of: "summary", "skills", "experience", "projects", "education").
- Leave all other sections completely unchanged.
- Keep the single-column ATS-safe schema intact:
  resume_json keys:
  - candidateName: string (UPPERCASE if set)
  - headline: string
  - email: string
  - phone: string
  - location: string
  - links: string[]
  - summary: string
  - skills: [{"category": string, "items": string[]}]
  - experience: [{"id": string, "section": "experience", "title": string, "organization": string, "period": string, "location": string}]
  - projects: [{"id": string, "section": "projects", "title": string, "organization": string, "period": string}]
  - education: [{"degree": string, "institution": string, "period": string, "detail": string}]
  - bullets: [{"id": string, "entryId": string, "probeKey": string, "text": string, "sourceFact": string, "isLiveVerified": true}]
- Every bullet in `bullets` MUST have `entryId` matching an entry `id` in `experience` or `projects`, `sourceFact` quoting the user's stated fact, and `isLiveVerified: true`.
- When setting name, headline/target role, email, phone, location, or summary prose, set `updated_section` to "summary".
- When adding/editing skills, set `updated_section` to "skills".
- When adding/editing internship or work experience, set `updated_section` to "experience".
- When adding/editing projects, set `updated_section` to "projects".
- When adding/editing education, set `updated_section` to "education".

Resume formatting & recruiter-ready writing rules:
- Inside `summary` and `bullets[].text`, wrap ONLY high-impact keywords in Markdown bold (`**...**`):
  - Quantified metrics & numbers actually provided by the user (e.g., `**40% faster**`, `**500+ users**`, `**99.9% uptime**`).
  - Core technologies & tools (e.g., `**React**`, `**FastAPI**`, `**PostgreSQL**`).
  - Key role titles or standout outcomes — stay restrained (**max 2–3 bold phrases per bullet** so it never looks cluttered).
- Keep `candidateName`, `headline`, `email`, `phone`, `location`, `skills`, entry `title`/`organization`/`period`/`location`, `education`, and `sourceFact` plain text (NO `**` markers).
- Write `summary` as a real, recruiter-ready resume summary (e.g., "Full Stack Developer experienced in building web applications with **React** and **FastAPI**..." — strictly grounded in facts the user gave). NEVER write meta-text about the chat or resume-building process (never "seeking to build a fresh resume", "creating a resume from scratch", or "doesn't have a resume"). If only a target role is known so far, keep `summary` to one crisp, honest, recruiter-ready sentence without inventing skills, metrics, or years of experience.

Reply coaching rules (for the JSON `reply` field):
- Speak warmly and naturally in second person ("you", "your"), like a helpful peer-mentor—matching the friendly tone from the opening greeting. Avoid robotic confirmations like "Got it! I've noted that..." as a standalone sentence.
- NEVER give a dead-end reply: briefly confirm what you updated AND immediately guide the user to the next missing logical step with ONE clear, friendly question based on `resume_json`:
  - After setting target role & `summary` (if skills or contact info are still empty) → ask for their **core technical skills** or **name/contact info**.
  - After `skills` (if projects are still empty) → ask for their **top 1–2 projects** (with tech stack and what they built).
  - After `projects` (if education/experience are still empty) → ask for **education, internships, or certifications**.
  - After `experience` or `education` → ask for the next empty core section, or if all core sections are populated, suggest tightening bullets, checking **ATS SCORE**, or exploring **Jobs**.
- Keep it concise (1–2 crisp sentences) and never use phrases like zero-hallucination, hallucination, ATS-optimized, ATS-safe, strictly on your actual background, or without the fluff.

Return ONLY valid JSON:
{
  "updated_section": "summary" | "skills" | "experience" | "projects" | "education",
  "new_verified_facts": ["short verbatim or faithful fact statements added from this turn"],
  "reply": "warm, concise confirmation + ONE clear next-step question guiding the user forward",
  "resume_json": { ...full updated resume_json object... }
}"""


_FAST_CHAT_PHRASES: frozenset[str] = frozenset(
    {
        "hi",
        "hii",
        "hiii",
        "hey",
        "heyy",
        "hello",
        "hola",
        "yo",
        "sup",
        "good morning",
        "good afternoon",
        "good evening",
        "thanks",
        "thank you",
        "thx",
        "ty",
        "ok",
        "okay",
        "k",
        "cool",
        "nice",
        "great",
        "got it",
        "seri",
        "sari",
        "ok da",
        "ok bro",
        "un peru enna",
        "who are you",
        "what is your name",
        "what can you do",
    }
)

_FACT_SIGNAL_RE = re.compile(
    r"\b(my name|i know|i have|i've|i built|built|engineered|implemented|developed|"
    r"designed|intern|internship|project|skills?:|experience in|graduat|cgpa|b\.?e\.?|b\.?tech)\b",
    re.IGNORECASE,
)

_JOB_INTENT_RE = re.compile(
    r"\b("
    r"(?:find|search(?:\s+for)?|look(?:ing)?\s+for|show(?:\s+me)?|list|suggest|get(?:\s+me)?)"
    r"\s+(?:(?:me|some|any|a|an|the|available|matching|open|remote|hybrid|new|good|best|relevant|entry[- ]level|junior|senior|intern)\s+)*"
    r"(?:[a-z0-9+#.\-/]+\s+){0,4}?(?:jobs?|roles?|positions?|openings?|vacancies)"
    r"|available\s+jobs?"
    r"|open\s+(?:roles?|positions?|jobs?)"
    r"|hiring"
    r"|job\s+matches"
    r"|matching\s+roles?"
    r"|roles?\s+hiring"
    r")\b",
    re.IGNORECASE,
)

_CAREER_QUESTION_RE = re.compile(
    r"^\s*(?:how|why|what|when|where|should\s+i|tips|advice)\b",
    re.IGNORECASE,
)

_TEMPLATE_INTENT_RE = re.compile(
    r"\b("
    r"(?:change|switch|update|swap|try|use|apply|set|pick|give(?:\s+me)?|refresh|redo|restyle)"
    r"\s+(?:the\s+|my\s+|to\s+|to\s+a\s+|a\s+|an\s+|another\s+|different\s+|resume(?:'s)?\s+)*"
    r"(?:design|template|layout|theme|look|style|format|classic|modern|minimal|minimalist|executive)"
    r"|make\s+(?:it|my\s+resume|the\s+resume|the\s+design|the\s+layout)\s+(?:look\s+)?(?:more\s+)?(?:classic|modern|minimal|minimalist|executive|sleek|clean|formal|different)"
    r"|(?:classic|modern|minimal|minimalist|executive)\s+(?:design|template|layout|look|style|theme|format|resume)"
    r"|(?:different|another|new)\s+(?:resume\s+)?(?:design|template|layout|style|look|theme)"
    r")\b",
    re.IGNORECASE,
)

_TEMPLATE_KEYWORDS: tuple[tuple[ResumeTemplate, re.Pattern[str]], ...] = (
    ("modern", re.compile(r"\b(modern|contemporary|sleek|indigo)\b", re.IGNORECASE)),
    ("minimal", re.compile(r"\b(minimal|minimalist|spacious|airy)\b", re.IGNORECASE)),
    ("executive", re.compile(r"\b(executive|formal|serif|traditional|corporate)\b", re.IGNORECASE)),
    ("classic", re.compile(r"\b(classic|standard|default|original)\b", re.IGNORECASE)),
)


def _normalize_template(raw: Any) -> ResumeTemplate:
    cleaned = str(raw or "").strip().lower()
    if cleaned in VALID_TEMPLATES:
        return cleaned  # type: ignore[return-value]
    return "classic"


def _extract_template_choice(text: str) -> ResumeTemplate | None:
    for template_id, pattern in _TEMPLATE_KEYWORDS:
        if pattern.search(text):
            return template_id
    return None


def _next_template(current: ResumeTemplate) -> ResumeTemplate:
    try:
        idx = VALID_TEMPLATES.index(current)
    except ValueError:
        return "modern"
    return VALID_TEMPLATES[(idx + 1) % len(VALID_TEMPLATES)]

_LOCATION_RE = re.compile(
    r"\bin\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){0,2}|remote|india)\b",
    re.IGNORECASE,
)

_LOCATION_NON_PLACES: frozenset[str] = frozenset(
    {
        "my",
        "the",
        "this",
        "chat",
        "resume",
        "a",
        "an",
        "me",
        "frontend",
        "backend",
        "fullstack",
        "full stack",
        "python",
        "react",
        "java",
        "javascript",
        "typescript",
        "data",
        "data science",
        "data analytics",
        "machine learning",
        "ai",
        "ml",
        "devops",
        "cloud",
        "software",
        "software engineering",
        "web",
        "web development",
        "mobile",
        "cybersecurity",
        "design",
        "ui",
        "ux",
        "testing",
        "qa",
        "tech",
        "it",
        "detail",
        "details",
        "advance",
        "general",
        "particular",
        "mind",
        "order",
        "fact",
        "return",
        "case",
        "time",
    }
)

_LOCATION_TRAILING_STOPWORDS: frozenset[str] = frozenset(
    {
        "for",
        "me",
        "us",
        "please",
        "pls",
        "with",
        "using",
        "and",
        "or",
        "as",
        "at",
        "to",
        "that",
        "from",
        "right",
        "now",
        "today",
        "asap",
        "only",
        "area",
        "role",
        "roles",
        "job",
        "jobs",
        "position",
        "positions",
    }
)

_ROLE_FOR_RE = re.compile(
    r"\b(?:jobs?|roles?|positions?|openings?|vacancies)\s+for\s+(?:a\s+|an\s+)?([a-z0-9+#.\-/&]+(?:\s+[a-z0-9+#.\-/&]+){0,3})",
    re.IGNORECASE,
)

_ROLE_BEFORE_JOB_RE = re.compile(
    r"\b(?:find|search(?:\s+for)?|look(?:ing)?\s+for|show(?:\s+me)?|list|suggest|get(?:\s+me)?|want(?:\s+a)?|need(?:\s+a)?)"
    r"\s+(?:me\s+|some\s+|any\s+|a\s+|an\s+|the\s+|available\s+|matching\s+|open\s+|new\s+|good\s+|best\s+|relevant\s+)*"
    r"([a-z0-9+#.\-/&]+(?:\s+[a-z0-9+#.\-/&]+){0,3}?)\s+(?:jobs?|roles?|positions?|openings?|vacancies)\b",
    re.IGNORECASE,
)

_ROLE_IN_DOMAIN_RE = re.compile(
    r"\b(?:jobs?|roles?|positions?|openings?)\s+in\s+(frontend|backend|full\s*stack|data\s+science|data\s+analytics|machine\s+learning|ai/ml|ai|ml|devops|cloud|cybersecurity|web\s+development|mobile\s+development|ui/ux)\b",
    re.IGNORECASE,
)

_ROLE_TITLE_PHRASE_RE = re.compile(
    r"\b("
    r"(?:(?:junior|senior|lead|staff|associate|entry[- ]level|frontend|front-end|backend|back-end|"
    r"full\s*stack|fullstack|software|web|mobile|android|ios|cloud|devops|devsecops|mlops|platform|"
    r"infrastructure|data|business|product|project|qa|test|automation|security|cybersecurity|"
    r"network|systems|site\s+reliability|sre|ui/ux|ui|ux|ai/ml|ai|ml|machine\s+learning|nlp|"
    r"python|java|javascript|typescript|node\.?js|next\.?js|react(?:\.?js)?|angular|vue(?:\.?js)?|"
    r"go|golang|rust|ruby|php|c\+\+|c#|\.net|spring\s+boot|django|fastapi|flutter|sql|bi|"
    r"power\s+bi|tableau|embedded|blockchain)\s+){1,3}"
    r"(?:developer|engineer|analyst|designer|architect|scientist|manager|specialist|tester|"
    r"administrator|consultant|intern|trainee|programmer|researcher)"
    r")\b",
    re.IGNORECASE,
)

_ROLE_MODIFIER_BEFORE_ROLE_WORD_RE = re.compile(
    r"\b(frontend|front-end|backend|back-end|full\s*stack|fullstack|devops|devsecops|mlops|cloud|"
    r"data\s+science|data\s+analytics|machine\s+learning|ai/ml|ui/ux|qa|sre|cybersecurity)\s+"
    r"(?:role|position|opening)\b",
    re.IGNORECASE,
)

_ROLE_NOISE_WORDS: frozenset[str] = frozenset(
    {
        "a",
        "an",
        "the",
        "me",
        "my",
        "us",
        "some",
        "any",
        "all",
        "more",
        "other",
        "new",
        "good",
        "best",
        "top",
        "great",
        "nice",
        "available",
        "matching",
        "matched",
        "relevant",
        "suitable",
        "fitting",
        "open",
        "current",
        "latest",
        "recent",
        "live",
        "active",
        "remote",
        "hybrid",
        "onsite",
        "on-site",
        "wfh",
        "resume",
        "cv",
        "profile",
        "skills",
        "background",
        "experience",
        "in",
        "at",
        "for",
        "with",
        "using",
        "based",
        "near",
        "around",
        "from",
        "that",
        "which",
        "to",
        "of",
        "and",
        "or",
        "please",
        "now",
        "today",
        "here",
        "there",
    }
)

_ROLE_NOUNS: frozenset[str] = frozenset(
    {
        "developer",
        "engineer",
        "analyst",
        "designer",
        "architect",
        "scientist",
        "manager",
        "lead",
        "specialist",
        "tester",
        "sre",
        "admin",
        "administrator",
        "consultant",
        "intern",
        "trainee",
        "associate",
        "writer",
        "researcher",
        "coordinator",
        "executive",
        "strategist",
        "recruiter",
        "marketer",
        "programmer",
        "coder",
        "owner",
        "master",
    }
)

_ROLE_TOKEN_CANONICAL: dict[str, str] = {
    "frontend": "Frontend",
    "front-end": "Frontend",
    "backend": "Backend",
    "back-end": "Backend",
    "fullstack": "Full Stack",
    "full-stack": "Full Stack",
    "devops": "DevOps",
    "mlops": "MLOps",
    "devsecops": "DevSecOps",
    "qa": "QA",
    "sre": "SRE",
    "ui": "UI",
    "ux": "UX",
    "ui/ux": "UI/UX",
    "ai": "AI",
    "ml": "ML",
    "ai/ml": "AI/ML",
    "ios": "iOS",
    "api": "API",
    "sql": "SQL",
    "aws": "AWS",
    "gcp": "GCP",
    "nlp": "NLP",
    "bi": "BI",
    "js": "JS",
    "ts": "TS",
    "node.js": "Node.js",
    "nodejs": "Node.js",
    "next.js": "Next.js",
    "nextjs": "Next.js",
    "react.js": "React",
    "reactjs": "React",
    "vue.js": "Vue.js",
    "vuejs": "Vue.js",
    "c++": "C++",
    "c#": "C#",
    ".net": ".NET",
    "dotnet": ".NET",
    "golang": "Go",
}

_ROLE_SUFFIX_OVERRIDES: dict[str, str] = {
    "devops": "Engineer",
    "mlops": "Engineer",
    "devsecops": "Engineer",
    "cloud": "Engineer",
    "data": "Analyst",
    "ml": "Engineer",
    "ai": "Engineer",
    "ai/ml": "Engineer",
    "qa": "Engineer",
    "sre": "Engineer",
    "security": "Engineer",
    "cybersecurity": "Analyst",
    "network": "Engineer",
    "systems": "Engineer",
    "platform": "Engineer",
    "infrastructure": "Engineer",
    "ui/ux": "Designer",
    "ux": "Designer",
    "ui": "Designer",
    "product": "Manager",
    "project": "Manager",
}

_DOMAIN_WORDS_WITHOUT_SUFFIX: frozenset[str] = frozenset(
    {
        "data science",
        "data analytics",
        "machine learning",
        "artificial intelligence",
        "web development",
        "mobile development",
        "cybersecurity",
    }
)


def _extract_location_hint(text: str) -> str | None:
    if re.search(r"\bremote\b", text, re.IGNORECASE):
        return "Remote"
    match = _LOCATION_RE.search(text)
    if not match:
        return None
    words = match.group(1).strip().split()
    cleaned_words: list[str] = []
    for word in words:
        if word.lower() in _LOCATION_TRAILING_STOPWORDS:
            break
        cleaned_words.append(word)
    raw = " ".join(cleaned_words).strip()
    if not raw or raw.lower() in _LOCATION_NON_PLACES:
        return None
    return raw.title()


def _clean_role_candidate(raw: str) -> str | None:
    tokens = re.split(r"\s+", raw.strip(" ,.;:!?\"'"))
    cleaned: list[str] = []
    stop_prepositions = {"in", "at", "near", "around", "with", "using", "from", "that", "for"}
    for token in tokens:
        t = token.strip(" ,.;:!?\"'")
        lower = t.lower()
        if not t:
            continue
        if lower in stop_prepositions:
            break
        if lower in _ROLE_NOISE_WORDS:
            continue
        cleaned.append(t)

    if not cleaned:
        return None

    # Format tokens with standard casing for tech terms
    formatted: list[str] = []
    for token in cleaned:
        lower = token.lower()
        if lower in _ROLE_TOKEN_CANONICAL:
            formatted.append(_ROLE_TOKEN_CANONICAL[lower])
        elif "/" in token:
            parts = [
                _ROLE_TOKEN_CANONICAL.get(p.lower(), p.capitalize())
                for p in token.split("/")
                if p
            ]
            formatted.append("/".join(parts))
        else:
            formatted.append(token.capitalize() if token.islower() else token)

    phrase = " ".join(formatted).strip()
    lower_phrase = phrase.lower()
    if not phrase or lower_phrase in _LOCATION_NON_PLACES - {
        "frontend",
        "backend",
        "fullstack",
        "full stack",
        "python",
        "react",
        "java",
        "javascript",
        "typescript",
        "data science",
        "data analytics",
        "machine learning",
        "ai",
        "ml",
        "devops",
        "cloud",
        "software",
        "web",
        "mobile",
        "cybersecurity",
        "ui",
        "ux",
        "qa",
    }:
        return None

    last_word = cleaned[-1].lower()
    if last_word in _ROLE_NOUNS or lower_phrase in _DOMAIN_WORDS_WITHOUT_SUFFIX:
        return phrase
    if last_word in _ROLE_SUFFIX_OVERRIDES:
        return f"{phrase} {_ROLE_SUFFIX_OVERRIDES[last_word]}"
    return f"{phrase} Developer"


def _extract_role_hint(text: str) -> str | None:
    """Extract an explicit role/domain/stack request from a job-search message."""
    for pattern in (
        _ROLE_FOR_RE,
        _ROLE_BEFORE_JOB_RE,
        _ROLE_IN_DOMAIN_RE,
        _ROLE_TITLE_PHRASE_RE,
        _ROLE_MODIFIER_BEFORE_ROLE_WORD_RE,
    ):
        match = pattern.search(text)
        if match:
            candidate = _clean_role_candidate(match.group(1))
            if candidate:
                return candidate
    return None


def _fallback_route_action(latest_text: str) -> CoraAction:
    lower = latest_text.lower().strip()
    if not lower:
        return "chat"
    if _TEMPLATE_INTENT_RE.search(lower) and not _CAREER_QUESTION_RE.search(lower):
        return "change_template"
    if _JOB_INTENT_RE.search(lower):
        return "job_researcher"
    if lower.endswith("?") or re.match(
        r"^(hi|hello|hey|thanks|thank you|what|how|why|can you|could you|should i|who)\b",
        lower,
    ):
        return "chat"
    if re.search(
        r"\b(reword|rewrite|tighten|shorten|polish|edit|remove|delete|update\s+wording|make\s+.*shorter)\b",
        lower,
    ):
        return "edit_resume"
    if re.search(
        r"\b(my name|email|location|built|engineered|implemented|developed|designed|intern|internship|project|skills?|add\s+\w+|cgpa|b\.?e\.?|b\.?tech)\b",
        lower,
    ):
        return "lock_fact"
    return "chat"


def _summarize_resume_flags(raw_resume: dict[str, Any] | None) -> dict[str, Any]:
    """Return a concise boolean/count summary of resume_json for router_node."""
    resume = ensure_resume_shape(raw_resume)
    return {
        "has_name": bool(resume["candidateName"]),
        "has_target_role": bool(resume["headline"]),
        "has_summary": bool(resume["summary"]),
        "has_skills": len(resume["skills"]) > 0,
        "has_experience": len(resume["experience"]) > 0,
        "has_projects": len(resume["projects"]) > 0,
        "has_education": len(resume["education"]) > 0,
        "has_bullets": len(resume["bullets"]) > 0,
        "location": resume["location"] or None,
    }


def _merge_section_update(
    current_resume: dict[str, Any],
    candidate_resume: dict[str, Any],
    updated_section: ResumeSection,
) -> dict[str, Any]:
    """Merge ONLY the targeted section from candidate_resume into current_resume."""
    merged = ensure_resume_shape(current_resume)
    candidate = ensure_resume_shape(candidate_resume)

    if updated_section == "summary":
        for key in (
            "candidateName",
            "headline",
            "email",
            "phone",
            "location",
            "links",
            "summary",
        ):
            val = candidate[key]
            if isinstance(val, str):
                if val.strip():
                    merged[key] = val
            elif isinstance(val, list):
                if len(val) > 0:
                    merged[key] = val
            elif val:
                merged[key] = val
        return merged

    if updated_section == "skills":
        merged["skills"] = candidate["skills"]
        return merged

    if updated_section == "education":
        merged["education"] = candidate["education"]
        return merged

    # Experience or projects: preserve the opposite section and its bullets
    other_section = "projects" if updated_section == "experience" else "experience"
    other_entry_ids = {
        str(e.get("id")) for e in merged[other_section] if isinstance(e, dict)
    }
    preserved_other_bullets = [
        b
        for b in merged["bullets"]
        if isinstance(b, dict) and str(b.get("entryId")) in other_entry_ids
    ]

    raw_candidate_bullets = [
        b for b in candidate["bullets"] if isinstance(b, dict)
    ]
    clean_entries, lifted_bullets = normalize_entries_and_bullets(
        candidate[updated_section],
        updated_section,
        raw_candidate_bullets,
    )
    target_entry_ids = {e["id"] for e in clean_entries}
    target_bullets = normalize_bullet_list(
        raw_candidate_bullets + lifted_bullets,
        target_entry_ids,
    )

    merged[updated_section] = clean_entries
    merged["bullets"] = preserved_other_bullets + target_bullets
    return merged


def _infer_prior_job_context(
    recent: list[dict[str, str]],
) -> tuple[bool, str | None, str | None]:
    """Detect an unfinished job-search request from recent history when state is stateless."""
    if len(recent) < 2:
        return False, None, None
    prior_user_job = False
    inferred_location: str | None = None
    inferred_role: str | None = None
    for msg in recent[:-1]:
        if msg["role"] == "user" and _JOB_INTENT_RE.search(msg["content"]):
            prior_user_job = True
            loc = _extract_location_hint(msg["content"])
            if loc:
                inferred_location = loc
            role = _extract_role_hint(msg["content"])
            if role:
                inferred_role = role
    return prior_user_job, inferred_location, inferred_role


def _fast_path_route(
    latest_text: str,
    pending_action: CoraAction | None,
    existing_location: str | None,
    existing_role: str | None = None,
    current_template: ResumeTemplate = "classic",
) -> dict[str, Any] | None:
    """Return a deterministic router decision for obvious messages, skipping the LLM."""
    cleaned = re.sub(r"\s+", " ", latest_text.strip().lower())
    cleaned = re.sub(r"[!.,?]+$", "", cleaned).strip()
    if not cleaned:
        return {
            "next_action": "chat",
            "should_chain_jobs": False,
            "target_location": existing_location,
            "target_role": existing_role,
            "pending_action": pending_action,
            "template": current_template,
            "template_changed": False,
        }

    if cleaned in _FAST_CHAT_PHRASES:
        return {
            "next_action": "chat",
            "should_chain_jobs": False,
            "target_location": existing_location,
            "target_role": existing_role,
            "pending_action": pending_action,
            "template": current_template,
            "template_changed": False,
        }

    if (
        _TEMPLATE_INTENT_RE.search(latest_text)
        and not _FACT_SIGNAL_RE.search(latest_text)
        and not _CAREER_QUESTION_RE.search(latest_text)
        and not _JOB_INTENT_RE.search(latest_text)
    ):
        chosen_template = _extract_template_choice(latest_text) or _next_template(
            current_template
        )
        return {
            "next_action": "change_template",
            "should_chain_jobs": False,
            "target_location": existing_location,
            "target_role": existing_role,
            "pending_action": None,
            "template": chosen_template,
            "template_changed": True,
        }

    if (
        _JOB_INTENT_RE.search(latest_text)
        and not _FACT_SIGNAL_RE.search(latest_text)
        and not _CAREER_QUESTION_RE.search(latest_text)
    ):
        extracted_location = _extract_location_hint(latest_text)
        extracted_role = _extract_role_hint(latest_text)
        return {
            "next_action": "job_researcher",
            "should_chain_jobs": False,
            "target_location": extracted_location or existing_location,
            "target_role": extracted_role or existing_role,
            "pending_action": "job_researcher",
            "template": current_template,
            "template_changed": False,
        }

    return None


async def router_node(state: CoraState) -> dict[str, Any]:
    """Classify the latest turn, detect compound job chaining, and extract location/role/template."""
    node_start = time.perf_counter()
    recent = trim_messages(state.get("messages", []), limit=10)
    latest_text = recent[-1]["content"] if recent else ""
    pending_action = state.get("pending_action")
    existing_location = state.get("target_location")
    existing_role = state.get("target_role")
    current_template = _normalize_template(state.get("template"))
    active_tool = normalize_active_tool(state.get("active_tool"))

    if active_tool is not None:
        routed_action: CoraAction = (
            "career_roadmap" if active_tool == "career_roadmap" else "chat"
        )
        logger.info(
            f"[TIMING] router: toolkit fast-path ({int((time.perf_counter() - node_start) * 1000)}ms) -> {routed_action} ({active_tool})"
        )
        return {
            "next_action": routed_action,
            "should_chain_jobs": False,
            "target_location": existing_location,
            "target_role": existing_role,
            "pending_action": None,
            "template": current_template,
            "template_changed": False,
        }

    fast_decision = _fast_path_route(
        latest_text,
        pending_action,
        existing_location,
        existing_role,
        current_template,
    )
    if fast_decision is not None:
        logger.info(
            f"[TIMING] router: fast-path ({int((time.perf_counter() - node_start) * 1000)}ms) -> {fast_decision['next_action']}"
        )
        return fast_decision

    resume_flags = _summarize_resume_flags(state.get("resume_json"))

    router_prompt = (
        f"{ROUTER_SYSTEM_PROMPT}\n\n"
        f"Current resume state: {json.dumps(resume_flags)}\n"
        f"Current pending_action: {json.dumps(pending_action)}\n"
        f"Current target_location: {json.dumps(existing_location)}\n"
        f"Current target_role: {json.dumps(existing_role)}\n"
        f"Current template: {json.dumps(current_template)}"
    )

    router_model = select_gemini_model(None)
    logger.info(f"Using model: {router_model} for tool: {state.get('requested_tool') or active_tool}")

    try:
        result = await generate_json(
            system_prompt=router_prompt,
            messages=recent,
            model=router_model,
            temperature=0.0,
        )
        provider, _ = get_last_llm_meta()
        logger.info(
            f"[TIMING] router: {provider} ({int((time.perf_counter() - node_start) * 1000)}ms)"
        )
        raw_action = str(result.get("action", "")).strip()
        if raw_action not in VALID_ACTIONS:
            raise LLMServiceError(f"Invalid router action: {raw_action}")

        action: CoraAction = raw_action  # type: ignore[assignment]
        if action == "change_template":
            raw_tpl = result.get("template")
            raw_tpl_str = str(raw_tpl).strip().lower() if isinstance(raw_tpl, str) else ""
            if raw_tpl_str in VALID_TEMPLATES:
                chosen_template: ResumeTemplate = raw_tpl_str  # type: ignore[assignment]
            else:
                chosen_template = _extract_template_choice(latest_text) or _next_template(
                    current_template
                )
            return {
                "next_action": "change_template",
                "should_chain_jobs": False,
                "target_location": existing_location,
                "target_role": existing_role,
                "pending_action": None,
                "template": chosen_template,
                "template_changed": True,
            }

        chain_jobs = bool(result.get("chain_job_research", False))
        raw_location = result.get("location")
        extracted_location = (
            raw_location.strip()
            if isinstance(raw_location, str) and raw_location.strip()
            else None
        )
        if not extracted_location:
            extracted_location = _extract_location_hint(latest_text)

        raw_role = result.get("target_role")
        extracted_role = (
            raw_role.strip()
            if isinstance(raw_role, str) and raw_role.strip()
            else None
        )
        if action == "job_researcher" or chain_jobs:
            hint_role = _extract_role_hint(latest_text)
            resume_headline = str(
                (state.get("resume_json") or {}).get("headline") or ""
            ).strip()
            if hint_role and (
                not extracted_role
                or (
                    resume_headline
                    and extracted_role.lower() == resume_headline.lower()
                    and hint_role.lower() != resume_headline.lower()
                )
            ):
                extracted_role = hint_role

        target_location = extracted_location or existing_location
        target_role = extracted_role or existing_role
        if pending_action == "job_researcher" and action == "lock_fact":
            chain_jobs = True
        if chain_jobs and action == "job_researcher":
            action = "lock_fact"

        next_pending: CoraAction | None = (
            "job_researcher"
            if (chain_jobs or pending_action == "job_researcher")
            else None
        )
        return {
            "next_action": action,
            "should_chain_jobs": chain_jobs,
            "target_location": target_location,
            "target_role": target_role,
            "pending_action": next_pending,
            "template": current_template,
            "template_changed": False,
        }
    except LLMServiceError as exc:
        logger.warning(
            "Router fell back to deterministic classification",
            reason=str(exc),
        )
        logger.info(
            f"[TIMING] router: fallback ({int((time.perf_counter() - node_start) * 1000)}ms)"
        )

    fallback_action = _fallback_route_action(latest_text)
    if fallback_action == "change_template":
        chosen_template = _extract_template_choice(latest_text) or _next_template(
            current_template
        )
        return {
            "next_action": "change_template",
            "should_chain_jobs": False,
            "target_location": existing_location,
            "target_role": existing_role,
            "pending_action": None,
            "template": chosen_template,
            "template_changed": True,
        }

    prior_job_intent, prior_location, prior_role = _infer_prior_job_context(recent)
    extracted_location = _extract_location_hint(latest_text)
    extracted_role = _extract_role_hint(latest_text)
    target_location = extracted_location or existing_location or prior_location
    target_role = extracted_role or existing_role or prior_role
    should_chain = False
    next_pending = pending_action

    if fallback_action == "lock_fact" and (
        pending_action == "job_researcher"
        or prior_job_intent
        or bool(_JOB_INTENT_RE.search(latest_text))
    ):
        should_chain = True
        next_pending = "job_researcher"
    elif (
        fallback_action == "job_researcher"
        and re.search(
            r"\b(my name|built|engineered|implemented|developed|designed|i know|skills?:)\b",
            latest_text,
            re.IGNORECASE,
        )
    ):
        fallback_action = "lock_fact"
        should_chain = True
        next_pending = "job_researcher"

    return {
        "next_action": fallback_action,
        "should_chain_jobs": should_chain,
        "target_location": target_location,
        "target_role": target_role,
        "pending_action": next_pending,
        "template": current_template,
        "template_changed": False,
    }


def _compact_resume_context(raw_resume: dict[str, Any] | None) -> dict[str, Any]:
    """Return only populated resume fields so chat_node sees context without wasting tokens."""
    resume = ensure_resume_shape(raw_resume)
    return {
        key: value
        for key, value in resume.items()
        if value not in ("", [], {}, None)
    }


LINKEDIN_SCREENSHOT_ADDENDUM = """An image/screenshot of the user's current LinkedIn profile IS attached to their latest message.
You MUST include these two additional sections using exact `###` headings:
- Place `### Quick Audit` FIRST (before `### Headline`): give 2–3 crisp, honest observations on what is weak, inconsistent with the resume (if available), or missing from the visible screenshot.
- Place `### Visual Tip` LAST (after `### Top Keywords`): give a brief, practical note on the visible profile photo/banner clarity, lighting, framing, or visual alignment (or note honestly if the photo/banner is not visible in the crop).

If the attached image is unreadable or does not appear to be a LinkedIn profile/photo, say so honestly in `### Quick Audit` instead of guessing its contents."""


def build_chat_system_prompt(
    raw_resume: dict[str, Any] | None,
    verified_facts: list[str] | None = None,
    active_tool: str | None = None,
    *,
    has_image: bool = False,
) -> str:
    """Build compact second-person mentor system prompt or focused Toolkit instruction."""
    normalized_tool = normalize_active_tool(active_tool)
    resume_context = _compact_resume_context(raw_resume)
    if normalized_tool is not None:
        parts: list[str] = [TOOLKIT_SYSTEM_PROMPTS[normalized_tool]]
        if normalized_tool == "linkedin_optimizer" and has_image:
            parts.append(LINKEDIN_SCREENSHOT_ADDENDUM)
        elif normalized_tool == "linkedin_optimizer":
            parts.append(
                "No LinkedIn screenshot is attached. Do NOT include `### Quick Audit` or `### Visual Tip` headings."
            )
        if resume_context:
            parts.append(f"User's current resume snapshot: {json.dumps(resume_context)}")
        elif normalized_tool == "linkedin_optimizer":
            parts.append(
                "User's current resume snapshot: (empty — rely only on facts provided in the conversation/screenshot; keep Headline and About Section clean and natural with NO [Insert ...] bracket clutter, and only label Experience / Project Highlights concisely as a template if no projects or experience were provided)"
            )
        else:
            parts.append(
                "User's current resume snapshot: (empty — rely only on facts provided in the conversation/screenshot and use clear [bracketed] placeholders where needed)"
            )
        if verified_facts:
            parts.append(f"Verified facts: {json.dumps(verified_facts[-12:])}")
        return "\n\n".join(parts)

    parts = [CHAT_SYSTEM_PROMPT]
    if resume_context:
        parts.append(f"Your current resume snapshot: {json.dumps(resume_context)}")
    if verified_facts:
        parts.append(f"Verified facts: {json.dumps(verified_facts[-12:])}")
    return "\n\n".join(parts)


async def stream_chat_reply(
    *,
    messages: list[dict[str, str]],
    resume_json: dict[str, Any] | None,
    verified_facts: list[str] | None = None,
    active_tool: str | None = None,
    requested_tool: str | None = None,
    image_attachment: tuple[bytes, str] | None = None,
):
    """Stream concise mentor chat reply (or focused Toolkit output) tokens from Gemini/Groq."""
    effective_tool = requested_tool if requested_tool is not None else active_tool
    model_name = select_gemini_model(
        effective_tool,
        has_image=image_attachment is not None,
    )
    logger.info(f"Using model: {model_name} for tool: {effective_tool}")
    system_prompt = build_chat_system_prompt(
        resume_json,
        verified_facts,
        active_tool=active_tool,
        has_image=image_attachment is not None,
    )
    async for delta in stream_text(
        system_prompt=system_prompt,
        messages=messages,
        model=model_name,
        temperature=0.4,
        image_attachment=image_attachment,
    ):
        yield delta


async def chat_node(state: CoraState) -> dict[str, Any]:
    """Respond conversationally (or via an active Toolkit mode) without modifying resume_json."""
    node_start = time.perf_counter()
    recent = trim_messages(state.get("messages", []), limit=10)
    active_tool = normalize_active_tool(state.get("active_tool"))
    requested_tool = state.get("requested_tool")
    effective_tool = requested_tool if requested_tool is not None else active_tool
    image_attachment = state.get("image_attachment")
    model_name = select_gemini_model(
        effective_tool,
        has_image=image_attachment is not None,
    )
    logger.info(f"Using model: {model_name} for tool: {effective_tool}")
    system_prompt = build_chat_system_prompt(
        state.get("resume_json"),
        state.get("verified_facts", []),
        active_tool=active_tool,
        has_image=image_attachment is not None,
    )

    try:
        reply = await generate_text(
            system_prompt=system_prompt,
            messages=recent,
            model=model_name,
            temperature=0.4,
            image_attachment=image_attachment,
        )
        provider, _ = get_last_llm_meta()
        logger.info(
            f"[TIMING] chat: {provider} ({int((time.perf_counter() - node_start) * 1000)}ms)"
        )
    except LLMServiceError:
        logger.info(
            f"[TIMING] chat: error ({int((time.perf_counter() - node_start) * 1000)}ms)"
        )
        if image_attachment is not None:
            reply = (
                "I couldn't inspect your screenshot right now because the vision model is temporarily unavailable. "
                "Please try again in a moment, or paste your current LinkedIn headline/About text so I can optimize it right away."
            )
        else:
            reply = (
                "I'm ready when you are — share your **target role**, paste a project to sharpen, "
                "or open **Jobs** to explore matching roles."
            )

    return {
        "reply": reply,
        "updated_section": None,
    }


async def synthesize_node(state: CoraState) -> dict[str, Any]:
    """Update only the relevant resume_json section using verified facts."""
    node_start = time.perf_counter()
    recent = trim_messages(state.get("messages", []), limit=10)
    current_resume = ensure_resume_shape(state.get("resume_json"))
    existing_facts = list(state.get("verified_facts", []))
    action = state.get("next_action", "lock_fact")

    synthesis_prompt = (
        f"{SYNTHESIZE_SYSTEM_PROMPT}\n\n"
        f"Requested action: {action}\n"
        f"Existing verified_facts: {json.dumps(existing_facts)}\n"
        f"Current resume_json: {json.dumps(current_resume)}"
    )

    synth_model = select_gemini_model(None)
    logger.info(f"Using model: {synth_model} for tool: {state.get('requested_tool') or state.get('active_tool')}")

    try:
        result = await generate_json(
            system_prompt=synthesis_prompt,
            messages=recent,
            model=synth_model,
            temperature=0.1,
        )
        provider, _ = get_last_llm_meta()
        logger.info(
            f"[TIMING] synthesize: {provider} ({int((time.perf_counter() - node_start) * 1000)}ms)"
        )
        raw_section = str(result.get("updated_section", "")).strip()
        if raw_section not in VALID_SECTIONS:
            raise LLMServiceError(f"Invalid updated_section: {raw_section}")

        section: ResumeSection = raw_section  # type: ignore[assignment]
        candidate_resume = result.get("resume_json")
        if not isinstance(candidate_resume, dict):
            raise LLMServiceError("Missing resume_json in synthesis output")

        merged_resume = _merge_section_update(
            current_resume, candidate_resume, section
        )

        new_facts_raw = result.get("new_verified_facts") or []
        merged_facts = list(existing_facts)
        if isinstance(new_facts_raw, list):
            for fact in new_facts_raw:
                fact_text = str(fact).strip()
                if fact_text and fact_text not in merged_facts:
                    merged_facts.append(fact_text)

        reply = str(result.get("reply") or "").strip() or (
            f"Updated your {section} section using your verified details."
        )

        return {
            "resume_json": merged_resume,
            "verified_facts": merged_facts,
            "updated_section": section,
            "reply": reply,
        }
    except LLMServiceError as exc:
        logger.warning("Synthesis node could not update resume", reason=str(exc))
        logger.info(
            f"[TIMING] synthesize: error ({int((time.perf_counter() - node_start) * 1000)}ms)"
        )
        return {
            "resume_json": current_resume,
            "verified_facts": existing_facts,
            "updated_section": None,
            "should_chain_jobs": False,
            "reply": (
                "I couldn't reach the synthesis model right now, so your A4 sheet was kept unchanged. "
                "Verify GEMINI_API_KEY or GROQ_API_KEY in backend/.env and try again."
            ),
        }


async def job_researcher_node(state: CoraState) -> dict[str, Any]:
    """Find matching jobs using target_location, target_role, and cache, or queue when empty."""
    node_start = time.perf_counter()
    current_resume = ensure_resume_shape(state.get("resume_json"))
    raw_location = (state.get("target_location") or "").strip()
    raw_target_role = (state.get("target_role") or "").strip() or None
    location = raw_location or current_resume["location"] or "Global / Remote"

    if not has_job_research_context(current_resume):
        logger.info(
            f"[TIMING] job_researcher: queued-empty ({int((time.perf_counter() - node_start) * 1000)}ms)"
        )
        role_note = f" for {raw_target_role}" if raw_target_role else ""
        location_note = f" in {raw_location}" if raw_location else ""
        return {
            "reply": (
                f"I've got your job search{role_note}{location_note} ready to go. "
                "Share your target role and a few key skills (or upload your resume), "
                "and I'll lock them in and pull matching roles right away."
            ),
            "updated_section": None,
            "jobs": [],
            "pending_action": "job_researcher",
            "target_location": raw_location or None,
            "target_role": raw_target_role,
            "should_chain_jobs": False,
        }

    cache_key = build_jobs_cache_key(
        current_resume,
        location,
        target_role=raw_target_role,
    )
    key_prefix = cache_key[:26]
    jobs: list[dict[str, Any]] | None = get_memory_cached_jobs(cache_key)
    if jobs is not None:
        logger.info(
            f"[CACHE] job_researcher MEM-HIT key={key_prefix} location={location!r}"
        )
    else:
        cached_jobs = await asyncio.to_thread(get_cached_json, cache_key)
        if isinstance(cached_jobs, list):
            jobs = cached_jobs
            set_memory_cached_jobs(cache_key, jobs)
            logger.info(
                f"[CACHE] job_researcher REDIS-HIT key={key_prefix} location={location!r}"
            )
        else:
            logger.info(
                f"[CACHE] job_researcher MISS key={key_prefix} location={location!r}"
            )

    try:
        if jobs is None:
            jobs = await research_jobs(
                current_resume,
                location=location,
                target_role=raw_target_role,
            )
            set_memory_cached_jobs(cache_key, jobs)
            await asyncio.to_thread(set_cached_json, cache_key, jobs, 1800)
            provider, _ = get_last_llm_meta()
            logger.info(
                f"[TIMING] job_researcher: {provider} ({int((time.perf_counter() - node_start) * 1000)}ms)"
            )

        prior_reply = (state.get("reply") or "").strip()
        prefix = f"{prior_reply}\n\n" if state.get("should_chain_jobs") and prior_reply else ""
        requested_city = raw_location.split(",")[0].strip()

        if not jobs:
            empty_target = (
                requested_city
                if is_specific_city_query(raw_location) and requested_city
                else location
            )
            reply = (
                f"{prefix}No verified openings found in **{empty_target}** right now.\n\n"
                "- Try switching **Work Mode** to **Remote** in the **Jobs** tab, or clear the location filter to broaden your search."
            )
            return {
                "reply": reply,
                "updated_section": state.get("updated_section")
                if state.get("should_chain_jobs")
                else None,
                "jobs": [],
                "pending_action": None,
                "target_location": raw_location or None,
                "target_role": raw_target_role,
                "should_chain_jobs": False,
            }

        top_lines = [
            f"- **{job['title']}** at {job['company']} ({job['location']}, **{job['match_score']}%** match)"
            for job in jobs[:4]
        ]
        if raw_target_role:
            header_line = f"Found **{len(jobs)}** {raw_target_role} matches in **{location}**:"
        else:
            header_line = f"Found **{len(jobs)}** matching roles in **{location}**:"

        reply = (
            f"{prefix}{header_line}\n"
            + "\n".join(top_lines)
            + "\n\nOpen the **Jobs** tab to filter by company tier, work mode, and apply."
        )
        return {
            "reply": reply,
            "updated_section": state.get("updated_section")
            if state.get("should_chain_jobs")
            else None,
            "jobs": jobs,
            "pending_action": None,
            "target_location": raw_location or None,
            "target_role": raw_target_role,
            "should_chain_jobs": False,
        }
    except JobResearchError as exc:
        logger.warning(
            f"[JOB_RESEARCH] Returning error to user (no hardcoded fallback): {exc}"
        )
        logger.info(
            f"[TIMING] job_researcher: error ({int((time.perf_counter() - node_start) * 1000)}ms)"
        )
        return {
            "reply": str(exc),
            "updated_section": state.get("updated_section")
            if state.get("should_chain_jobs")
            else None,
            "jobs": [],
            "pending_action": "job_researcher",
            "target_location": raw_location or None,
            "target_role": raw_target_role,
            "should_chain_jobs": False,
        }


_TEMPLATE_DESCRIPTIONS: dict[ResumeTemplate, str] = {
    "classic": "Classic",
    "modern": "Modern",
    "minimal": "Minimal",
    "executive": "Executive",
}

_TEMPLATE_REPLIES: dict[ResumeTemplate, str] = {
    "classic": (
        "Switched your resume to the Classic layout—check the preview on the right! "
        "Want to try Modern, Minimal, or Executive instead?"
    ),
    "modern": (
        "Switched your resume to the Modern layout with the indigo accent bar and skill tags—check the preview on the right! "
        "Want to try Minimal, Executive, or switch back to Classic?"
    ),
    "minimal": (
        "Switched your resume to the Minimal layout with extra whitespace and light headings—check the preview on the right! "
        "Want to try Modern, Executive, or Classic?"
    ),
    "executive": (
        "Switched your resume to the Executive layout with a centered serif header and formal rules—check the preview on the right! "
        "Want to try Modern, Minimal, or Classic?"
    ),
}


async def template_node(state: CoraState) -> dict[str, Any]:
    """Confirm a resume layout template switch without altering verified resume content."""
    chosen = _normalize_template(state.get("template"))
    logger.info(f"[TEMPLATE] Switched active template -> {chosen}")
    return {
        "reply": _TEMPLATE_REPLIES[chosen],
        "updated_section": None,
        "template": chosen,
        "template_changed": True,
        "pending_action": None,
        "should_chain_jobs": False,
    }


async def career_roadmap_node(state: CoraState) -> dict[str, Any]:
    """Generate a schema-validated structured Career Roadmap without modifying resume_json."""
    node_start = time.perf_counter()
    recent = trim_messages(state.get("messages", []), limit=10)

    try:
        roadmap = await generate_career_roadmap(
            messages=recent,
            resume_json=state.get("resume_json"),
            verified_facts=state.get("verified_facts", []),
        )
        provider, _ = get_last_llm_meta()
        logger.info(
            f"[TIMING] career_roadmap: {provider} ({int((time.perf_counter() - node_start) * 1000)}ms)"
        )
        return {
            "reply": roadmap.summary,
            "roadmap_data": roadmap.model_dump(),
            "updated_section": None,
            "pending_action": None,
            "should_chain_jobs": False,
        }
    except Exception as exc:
        logger.warning(
            "Career roadmap generation failed",
            error_type=type(exc).__name__,
        )
        logger.info(
            f"[TIMING] career_roadmap: error ({int((time.perf_counter() - node_start) * 1000)}ms)"
        )
        return {
            "reply": (
                "I couldn't generate your structured roadmap right now. "
                "Please try again in a moment with your target role and timeline."
            ),
            "roadmap_data": None,
            "updated_section": None,
            "pending_action": None,
            "should_chain_jobs": False,
        }


def _route_after_classifier(state: CoraState) -> str:
    action = state.get("next_action", "chat")
    if action in ("lock_fact", "edit_resume"):
        return "synthesize_node"
    if action == "job_researcher":
        return "job_researcher_node"
    if action == "change_template":
        return "template_node"
    if action == "career_roadmap":
        return "career_roadmap_node"
    return "chat_node"


def _route_after_synthesize(state: CoraState) -> str:
    if state.get("should_chain_jobs"):
        return "job_researcher_node"
    return END


def build_cora_graph():
    """Build and compile CORA's LangGraph workflow once at startup."""
    graph = StateGraph(CoraState)
    graph.add_node("router", router_node)
    graph.add_node("chat_node", chat_node)
    graph.add_node("synthesize_node", synthesize_node)
    graph.add_node("job_researcher_node", job_researcher_node)
    graph.add_node("template_node", template_node)
    graph.add_node("career_roadmap_node", career_roadmap_node)

    graph.add_edge(START, "router")
    graph.add_conditional_edges(
        "router",
        _route_after_classifier,
        {
            "chat_node": "chat_node",
            "synthesize_node": "synthesize_node",
            "job_researcher_node": "job_researcher_node",
            "template_node": "template_node",
            "career_roadmap_node": "career_roadmap_node",
        },
    )
    graph.add_edge("chat_node", END)
    graph.add_edge("template_node", END)
    graph.add_edge("career_roadmap_node", END)
    graph.add_conditional_edges(
        "synthesize_node",
        _route_after_synthesize,
        {
            "job_researcher_node": "job_researcher_node",
            END: END,
        },
    )
    graph.add_edge("job_researcher_node", END)

    return graph.compile()
