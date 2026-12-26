"""Structured Career Roadmap schema, prompt, and generator for CORA."""

from __future__ import annotations

import json
import re
from typing import Any, Literal

from loguru import logger
from pydantic import BaseModel, Field

from services.llm import generate_json, select_gemini_model
from services.resume_schema import ensure_resume_shape

RoadmapTaskType = Literal["learn", "practice", "project"]


class RoadmapTask(BaseModel):
    """Single actionable milestone task inside a roadmap phase."""

    id: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=160)
    detail: str = Field(..., min_length=1, max_length=500)
    type: RoadmapTaskType = "learn"


class RoadmapPhase(BaseModel):
    """Sequential learning phase containing a goal and checklist tasks."""

    phase_title: str = Field(..., min_length=1, max_length=160)
    goal: str = Field(..., min_length=1, max_length=320)
    tasks: list[RoadmapTask] = Field(default_factory=list)


class RoadmapProject(BaseModel):
    """Recommended portfolio project targeting missing skills."""

    title: str = Field(..., min_length=1, max_length=140)
    tech_stack: list[str] = Field(default_factory=list)
    description: str = Field(..., min_length=1, max_length=420)
    highlights: list[str] = Field(default_factory=list)


class CareerRoadmapResponse(BaseModel):
    """Schema-validated response returned when active_tool == 'career_roadmap'."""

    target_role: str = Field(..., min_length=1, max_length=140)
    timeline: str = Field(..., min_length=1, max_length=100)
    summary: str = Field(..., min_length=1, max_length=600)
    existing_skills: list[str] = Field(default_factory=list)
    missing_skills: list[str] = Field(default_factory=list)
    phases: list[RoadmapPhase] = Field(default_factory=list)
    recommended_projects: list[RoadmapProject] = Field(default_factory=list)


CAREER_ROADMAP_SYSTEM_PROMPT = """You are CORA, a practical, encouraging career mentor building a personalized Career Roadmap as structured JSON.

CRITICAL ZERO-HALLUCINATION RULE:
- `existing_skills` MUST contain ONLY skills, languages, frameworks, or tools explicitly present in the user's current resume snapshot, verified_facts, or stated in their chat messages. If no skills were provided yet, return an empty list `[]`.
- NEVER claim the user already completed recommended skills, certifications, or portfolio projects.
- Treat `missing_skills`, `phases`, and `recommended_projects` strictly as prioritized future learning steps and projects to build.

Input handling:
- Active resume provided -> Compare the resume's skills, projects, and education directly against the user's target role and timeline to identify concrete gaps.
- No resume provided -> Build the roadmap from the target role, timeline, and skills/background shared in the user's message.

Output requirements (return ONLY valid JSON matching the schema):
- `target_role`: Clean target role title (e.g., "Full Stack Developer", "Backend SDE Fresher").
- `timeline`: Realistic timeframe aligned to the user's request (if omitted, use "12 Weeks").
- `summary`: Exactly 2 warm, encouraging, grounded sentences acknowledging where they are starting and how the roadmap bridges the gap.
- `existing_skills`: Verified skills from resume/message (deduplicated, concise).
- `missing_skills`: 5–8 prioritized high-impact skills or fundamentals to learn next.
- `phases`: 3–4 sequential phases. Each phase has:
  - `phase_title`: e.g., "Phase 1: Core Foundations (Weeks 1–2)"
  - `goal`: 1 crisp sentence describing the outcome of the phase.
  - `tasks`: 3–4 concrete tasks, each with unique stable `id` (e.g., "p1-t1", "p1-t2"), short `title`, actionable 1-sentence `detail`, and `type` ("learn", "practice", or "project").
- `recommended_projects`: 2–3 portfolio projects that directly close the `missing_skills`. Each has:
  - `title`: Crisp project name.
  - `tech_stack`: 3–6 technologies to use.
  - `description`: 1–2 sentences on what the project builds and why recruiters care.
  - `highlights`: 3–4 concrete features/milestones to build.

Return strictly valid JSON with keys:
{
  "target_role": string,
  "timeline": string,
  "summary": string,
  "existing_skills": string[],
  "missing_skills": string[],
  "phases": [
    {
      "phase_title": string,
      "goal": string,
      "tasks": [
        { "id": string, "title": string, "detail": string, "type": "learn" | "practice" | "project" }
      ]
    }
  ],
  "recommended_projects": [
    {
      "title": string,
      "tech_stack": string[],
      "description": string,
      "highlights": string[]
    }
  ]
}"""


def _dedupe_strings(items: Any, limit: int = 20) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    if not isinstance(items, list):
        return result
    for raw in items:
        text = str(raw or "").strip()
        key = text.lower()
        if text and key not in seen:
            seen.add(key)
            result.append(text)
            if len(result) >= limit:
                break
    return result


def normalize_career_roadmap(raw: dict[str, Any]) -> CareerRoadmapResponse:
    """Validate and sanitize LLM JSON into a strict CareerRoadmapResponse with unique task IDs."""
    used_ids: set[str] = set()
    raw_phases = raw.get("phases") if isinstance(raw.get("phases"), list) else []
    clean_phases: list[dict[str, Any]] = []

    for p_idx, phase in enumerate(raw_phases, start=1):
        if not isinstance(phase, dict):
            continue
        phase_title = str(phase.get("phase_title") or f"Phase {p_idx}").strip()[:160]
        goal = str(phase.get("goal") or "Build core fluency for this stage.").strip()[:320]
        raw_tasks = phase.get("tasks") if isinstance(phase.get("tasks"), list) else []
        clean_tasks: list[dict[str, str]] = []

        for t_idx, task in enumerate(raw_tasks, start=1):
            if not isinstance(task, dict):
                continue
            title = str(task.get("title") or "").strip()[:160]
            detail = str(task.get("detail") or title).strip()[:500]
            if not title:
                continue
            raw_id = re.sub(r"[^a-zA-Z0-9_-]+", "-", str(task.get("id") or "")).strip("-")
            task_id = raw_id[:64] if raw_id else f"p{p_idx}-t{t_idx}"
            if task_id in used_ids:
                suffix = 2
                base = task_id[:58]
                while f"{base}-{suffix}" in used_ids:
                    suffix += 1
                task_id = f"{base}-{suffix}"
            used_ids.add(task_id)

            raw_type = str(task.get("type") or "learn").strip().lower()
            task_type: RoadmapTaskType = (
                raw_type if raw_type in ("learn", "practice", "project") else "learn"  # type: ignore[assignment]
            )
            clean_tasks.append(
                {
                    "id": task_id,
                    "title": title,
                    "detail": detail,
                    "type": task_type,
                }
            )

        if clean_tasks:
            clean_phases.append(
                {
                    "phase_title": phase_title,
                    "goal": goal,
                    "tasks": clean_tasks,
                }
            )

    raw_projects = (
        raw.get("recommended_projects")
        if isinstance(raw.get("recommended_projects"), list)
        else []
    )
    clean_projects: list[dict[str, Any]] = []
    for proj in raw_projects[:4]:
        if not isinstance(proj, dict):
            continue
        title = str(proj.get("title") or "").strip()[:140]
        description = str(proj.get("description") or "").strip()[:420]
        if not title or not description:
            continue
        clean_projects.append(
            {
                "title": title,
                "tech_stack": _dedupe_strings(proj.get("tech_stack"), limit=8),
                "description": description,
                "highlights": _dedupe_strings(proj.get("highlights"), limit=6),
            }
        )

    payload = {
        "target_role": str(raw.get("target_role") or "Target Role").strip()[:140],
        "timeline": str(raw.get("timeline") or "12 Weeks").strip()[:100],
        "summary": str(raw.get("summary") or "").strip()[:600]
        or "Here is a structured roadmap tailored to your current background and target role.",
        "existing_skills": _dedupe_strings(raw.get("existing_skills"), limit=20),
        "missing_skills": _dedupe_strings(raw.get("missing_skills"), limit=15),
        "phases": clean_phases,
        "recommended_projects": clean_projects,
    }
    return CareerRoadmapResponse.model_validate(payload)


def _compact_resume_context(raw_resume: dict[str, Any] | None) -> dict[str, Any]:
    resume = ensure_resume_shape(raw_resume)
    return {
        key: value
        for key, value in resume.items()
        if value not in ("", [], {}, None)
    }


async def generate_career_roadmap(
    *,
    messages: list[dict[str, str]],
    resume_json: dict[str, Any] | None,
    verified_facts: list[str] | None = None,
) -> CareerRoadmapResponse:
    """Generate a schema-validated CareerRoadmapResponse via Gemini structured JSON output."""
    resume_context = _compact_resume_context(resume_json)
    prompt_parts = [CAREER_ROADMAP_SYSTEM_PROMPT]
    if resume_context:
        prompt_parts.append(f"User's active resume snapshot: {json.dumps(resume_context)}")
    else:
        prompt_parts.append(
            "User's active resume snapshot: (empty — extract only skills/background explicitly stated in the user's messages)"
        )
    if verified_facts:
        prompt_parts.append(f"Verified facts: {json.dumps(verified_facts[-12:])}")

    model_name = select_gemini_model("career_roadmap")
    logger.info(f"Using model: {model_name} for tool: career_roadmap")

    raw = await generate_json(
        system_prompt="\n\n".join(prompt_parts),
        messages=messages,
        model=model_name,
        temperature=0.25,
        response_schema=CareerRoadmapResponse,
    )
    return normalize_career_roadmap(raw)
