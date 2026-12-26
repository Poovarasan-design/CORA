"""Shared LangGraph state definitions and message normalization helpers."""

from __future__ import annotations

from typing import Annotated, Any, Literal, TypedDict

from langgraph.graph import add_messages

ResumeSection = Literal["summary", "skills", "experience", "projects", "education"]
ResumeTemplate = Literal["classic", "modern", "minimal", "executive"]
ToolkitTool = Literal["cover_letter", "linkedin_optimizer", "career_roadmap"]
CoraAction = Literal[
    "chat",
    "lock_fact",
    "edit_resume",
    "job_researcher",
    "change_template",
    "career_roadmap",
]


class CoraState(TypedDict):
    """State passed through CORA's LangGraph workflow."""

    messages: Annotated[list[dict], add_messages]
    resume_json: dict[str, Any]
    verified_facts: list[str]
    updated_section: ResumeSection | None
    next_action: CoraAction
    reply: str
    jobs: list[dict[str, Any]]
    pending_action: CoraAction | None
    target_location: str | None
    target_role: str | None
    should_chain_jobs: bool
    template: ResumeTemplate
    template_changed: bool
    active_tool: ToolkitTool | None
    requested_tool: str | None
    image_attachment: tuple[bytes, str] | None
    roadmap_data: dict[str, Any] | None


def trim_messages(messages: list[Any], limit: int = 10) -> list[dict[str, str]]:
    """Return the last `limit` messages normalized to `{role, content}` dicts."""
    recent = messages[-limit:] if limit > 0 else messages
    normalized: list[dict[str, str]] = []

    for msg in recent:
        if isinstance(msg, dict):
            raw_role = str(msg.get("role", "user")).lower()
            content = str(msg.get("content", "")).strip()
        else:
            raw_type = str(getattr(msg, "type", "human")).lower()
            raw_role = "assistant" if raw_type in {"ai", "assistant"} else "user"
            raw_content = getattr(msg, "content", "")
            content = str(raw_content).strip()

        if not content:
            continue

        role = "assistant" if raw_role in {"assistant", "ai", "model"} else "user"
        normalized.append({"role": role, "content": content})

    return normalized
