"""ATS-safe single-column PDF generator built with ReportLab."""

from __future__ import annotations

import io
import re
from html import escape
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer

from services.resume_schema import ensure_resume_shape


def sanitize_pdf_filename(
    requested_filename: str | None,
    candidate_name: str | None = None,
) -> str:
    """Return a clean, header-safe `<name>.pdf` filename."""
    base = (requested_filename or "").strip()
    if not base and candidate_name:
        base = f"{candidate_name.strip()}-resume"
    if not base:
        base = "cora-resume"

    if base.lower().endswith(".pdf"):
        base = base[:-4]

    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", base).strip("-._")
    if not cleaned:
        cleaned = "cora-resume"
    return f"{cleaned[:80]}.pdf"


_BOLD_MD_RE = re.compile(r"\*\*([^\n]+?)\*\*")


def _xml(text: Any) -> str:
    return escape(str(text or ""), quote=False)


def _rich_xml(text: Any) -> str:
    """Escape XML safely and convert **bold** markers to ReportLab <b> tags."""
    escaped = escape(str(text or ""), quote=False)

    def _replace_bold(match: re.Match[str]) -> str:
        inner = match.group(1)
        if not inner.strip():
            return ""
        return f"<b>{inner}</b>"

    formatted = _BOLD_MD_RE.sub(_replace_bold, escaped)
    return formatted.replace("**", "").replace("\n", "<br/>")


def has_exportable_content(resume_json: dict[str, Any] | None) -> bool:
    """Return True if the resume has any verified content worth exporting."""
    resume = ensure_resume_shape(resume_json)
    return bool(
        resume["candidateName"]
        or resume["headline"]
        or resume["summary"]
        or resume["skills"]
        or resume["experience"]
        or resume["projects"]
        or resume["education"]
        or resume["bullets"]
    )


def generate_ats_pdf(
    resume_json: dict[str, Any],
    template: str = "classic",
) -> bytes:
    """Render an ATS-safe, single-column A4 PDF styled for the selected template."""
    resume = ensure_resume_shape(resume_json)
    tpl = str(template or "classic").strip().lower()
    if tpl not in {"classic", "modern", "minimal", "executive"}:
        tpl = "classic"

    buffer = io.BytesIO()

    if tpl == "minimal":
        h_margin, v_margin = 18 * mm, 16 * mm
    elif tpl == "executive":
        h_margin, v_margin = 16 * mm, 14 * mm
    else:
        h_margin, v_margin = 14 * mm, 12 * mm

    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=h_margin,
        rightMargin=h_margin,
        topMargin=v_margin,
        bottomMargin=v_margin,
        title=resume["candidateName"] or "CORA ATS-Safe Resume",
        author=resume["candidateName"] or "CORA Resume Architect",
    )

    slate_dark = colors.HexColor("#0F172A")
    slate_mid = colors.HexColor("#334155")
    slate_muted = colors.HexColor("#475569")
    slate_soft = colors.HexColor("#64748B")
    slate_light = colors.HexColor("#94A3B8")
    rule_color = colors.HexColor("#CBD5E1")
    rule_light = colors.HexColor("#E2E8F0")
    indigo = colors.HexColor("#4F46E5")

    if tpl == "modern":
        name_font, body_font, bold_font = "Helvetica-Bold", "Helvetica", "Helvetica-Bold"
        name_size, name_color = 16, slate_dark
        headline_color, contact_color = indigo, slate_muted
        section_color, section_rule_color, section_rule_thickness = indigo, rule_light, 0.75
        section_space_before, section_space_after = 9, 3
        header_align = 0
        body_size, body_leading = 9.1, 12.9
    elif tpl == "minimal":
        name_font, body_font, bold_font = "Helvetica", "Helvetica", "Helvetica-Bold"
        name_size, name_color = 17, slate_dark
        headline_color, contact_color = slate_soft, slate_soft
        section_color, section_rule_color, section_rule_thickness = slate_light, rule_light, 0.35
        section_space_before, section_space_after = 11, 4
        header_align = 0
        body_size, body_leading = 9.0, 13.6
    elif tpl == "executive":
        name_font, body_font, bold_font = "Times-Bold", "Times-Roman", "Times-Bold"
        name_size, name_color = 17, slate_dark
        headline_color, contact_color = slate_mid, slate_muted
        section_color, section_rule_color, section_rule_thickness = slate_dark, slate_mid, 0.6
        section_space_before, section_space_after = 9, 3
        header_align = 1  # Centered
        body_size, body_leading = 9.5, 13.2
    else:  # classic
        name_font, body_font, bold_font = "Helvetica-Bold", "Helvetica", "Helvetica-Bold"
        name_size, name_color = 15, slate_dark
        headline_color, contact_color = slate_mid, slate_muted
        section_color, section_rule_color, section_rule_thickness = slate_mid, rule_color, 0.5
        section_space_before, section_space_after = 7, 2
        header_align = 0
        body_size, body_leading = 9.2, 12.8

    style_name = ParagraphStyle(
        "CoraName",
        fontName=name_font,
        fontSize=name_size,
        leading=name_size + 4,
        textColor=name_color,
        alignment=header_align,
        spaceAfter=2,
    )
    style_headline = ParagraphStyle(
        "CoraHeadline",
        fontName=body_font if tpl == "minimal" else bold_font,
        fontSize=10,
        leading=13,
        textColor=headline_color,
        alignment=header_align,
        spaceAfter=2,
    )
    style_contact = ParagraphStyle(
        "CoraContact",
        fontName=body_font,
        fontSize=8.5,
        leading=11.5,
        textColor=contact_color,
        alignment=header_align,
        spaceAfter=4,
    )
    style_section_title = ParagraphStyle(
        "CoraSectionTitle",
        fontName=body_font if tpl == "minimal" else bold_font,
        fontSize=8.2 if tpl == "minimal" else 8.5,
        leading=11,
        textColor=section_color,
        spaceBefore=section_space_before,
        spaceAfter=section_space_after,
    )
    style_body = ParagraphStyle(
        "CoraBody",
        fontName=body_font,
        fontSize=body_size,
        leading=body_leading,
        textColor=slate_dark,
        spaceAfter=2.5 if tpl == "minimal" else 2,
    )
    style_entry_header = ParagraphStyle(
        "CoraEntryHeader",
        fontName=body_font,
        fontSize=body_size + 0.3,
        leading=body_leading + 0.4,
        textColor=slate_dark,
        spaceBefore=5 if tpl == "minimal" else 3.5,
        spaceAfter=1.5,
    )
    style_bullet = ParagraphStyle(
        "CoraBullet",
        fontName=body_font,
        fontSize=body_size,
        leading=body_leading - 0.1,
        textColor=slate_dark,
        leftIndent=12,
        bulletIndent=2,
        spaceAfter=2 if tpl == "minimal" else 1.5,
    )

    story: list[Any] = []

    def add_section_heading(label: str) -> None:
        heading_text = " ".join(label.upper()) if tpl == "minimal" else label.upper()
        story.append(Paragraph(_xml(heading_text), style_section_title))
        if tpl != "minimal":
            story.append(
                HRFlowable(
                    width="100%",
                    thickness=section_rule_thickness,
                    color=section_rule_color,
                    spaceBefore=0,
                    spaceAfter=4,
                )
            )
        else:
            story.append(
                HRFlowable(
                    width="100%",
                    thickness=section_rule_thickness,
                    color=section_rule_color,
                    spaceBefore=0,
                    spaceAfter=5,
                )
            )

    # 1. Header
    if tpl == "modern":
        story.append(
            HRFlowable(
                width="100%",
                thickness=2.8,
                color=indigo,
                spaceBefore=0,
                spaceAfter=8,
            )
        )

    if resume["candidateName"]:
        story.append(Paragraph(_xml(resume["candidateName"]), style_name))
    if resume["headline"]:
        story.append(Paragraph(_xml(resume["headline"]), style_headline))

    contact_parts = [
        part
        for part in (
            resume["email"],
            resume["phone"],
            resume["location"],
            *resume["links"],
        )
        if part and str(part).strip()
    ]
    if contact_parts:
        story.append(
            Paragraph(
                _xml(" | ".join(str(p).strip() for p in contact_parts)),
                style_contact,
            )
        )

    if tpl == "executive":
        story.append(
            HRFlowable(
                width="100%",
                thickness=1.2,
                color=slate_dark,
                spaceBefore=2,
                spaceAfter=2,
            )
        )
        story.append(
            HRFlowable(
                width="100%",
                thickness=0.4,
                color=slate_muted,
                spaceBefore=0,
                spaceAfter=6,
            )
        )
    elif tpl == "minimal":
        story.append(Spacer(1, 4))
    else:
        story.append(
            HRFlowable(
                width="100%",
                thickness=0.75,
                color=rule_light if tpl == "modern" else slate_mid,
                spaceBefore=1,
                spaceAfter=4,
            )
        )

    # 2. Summary
    if resume["summary"]:
        add_section_heading("Summary")
        story.append(Paragraph(_rich_xml(resume["summary"]), style_body))

    # 3. Technical Skills
    skills = [
        g
        for g in resume["skills"]
        if isinstance(g, dict) and g.get("items")
    ]
    if skills:
        add_section_heading("Technical Skills")
        for group in skills:
            category = _xml(group.get("category") or "Skills")
            clean_items = [str(x).strip() for x in group.get("items", []) if str(x).strip()]
            if not clean_items:
                continue
            if tpl == "modern":
                items_str = " · ".join(_xml(x) for x in clean_items)
                story.append(
                    Paragraph(
                        f'<font color="#4F46E5"><b>{category}:</b></font> {items_str}',
                        style_body,
                    )
                )
            else:
                items_str = _xml(", ".join(clean_items))
                story.append(
                    Paragraph(f"<b>{category}:</b> {items_str}", style_body)
                )

    bullets = [b for b in resume["bullets"] if isinstance(b, dict)]

    # 4. Experience
    experience = [e for e in resume["experience"] if isinstance(e, dict)]
    if experience:
        add_section_heading("Experience")
        for exp in experience:
            title = _xml(exp.get("title") or "")
            org = _xml(exp.get("organization") or "")
            period = _xml(exp.get("period") or "")
            location = _xml(exp.get("location") or "")
            meta = " | ".join(p for p in (period, location) if p)
            header_line = f"<b>{title}</b>"
            if org:
                header_line += f" — {org}"
            if meta:
                header_line += f' <font color="#475569">({meta})</font>'
            story.append(Paragraph(header_line, style_entry_header))

            entry_id = str(exp.get("id") or "")
            for b in bullets:
                if str(b.get("entryId") or "") == entry_id and b.get("text"):
                    story.append(
                        Paragraph(
                            _rich_xml(b["text"]),
                            style_bullet,
                            bulletText="\u2022",
                        )
                    )

    # 5. Projects
    projects = [p for p in resume["projects"] if isinstance(p, dict)]
    if projects:
        add_section_heading("Projects")
        for proj in projects:
            title = _xml(proj.get("title") or "")
            org = _xml(proj.get("organization") or "")
            period = _xml(proj.get("period") or "")
            header_line = f"<b>{title}</b>"
            if org:
                header_line += f" — {org}"
            if period:
                header_line += f' <font color="#475569">({period})</font>'
            story.append(Paragraph(header_line, style_entry_header))

            entry_id = str(proj.get("id") or "")
            for b in bullets:
                if str(b.get("entryId") or "") == entry_id and b.get("text"):
                    story.append(
                        Paragraph(
                            _rich_xml(b["text"]),
                            style_bullet,
                            bulletText="\u2022",
                        )
                    )

    # 6. Education
    education = [edu for edu in resume["education"] if isinstance(edu, dict)]
    if education:
        add_section_heading("Education")
        for edu in education:
            degree = _xml(edu.get("degree") or "")
            institution = _xml(edu.get("institution") or "")
            detail = _xml(edu.get("detail") or "")
            period = _xml(edu.get("period") or "")
            line = f"<b>{degree}</b>"
            if institution:
                line += f" — {institution}"
            if detail:
                line += f" ({detail})"
            if period:
                line += f' <font color="#475569">| {period}</font>'
            story.append(Paragraph(line, style_body))

    if len(story) <= 1:
        story.append(Spacer(1, 6))
        story.append(Paragraph("No resume content provided yet.", style_body))

    doc.build(story)
    pdf_bytes = buffer.getvalue()
    buffer.close()
    return pdf_bytes
