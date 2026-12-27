"""Structured 3-file portfolio generator routed to MODEL_SMART (gemini-3.8-flash)."""

from __future__ import annotations

import json
import os
import re
from typing import Any

from loguru import logger
from pydantic import BaseModel, Field

from services.llm import (
    LLMServiceError,
    MODEL_FAST,
    generate_json,
    select_gemini_model,
)
from services.resume_schema import ensure_resume_shape


class PortfolioFile(BaseModel):
    """Single generated source file for the static portfolio workspace."""

    name: str = Field(..., min_length=1, max_length=80)
    language: str = Field(..., min_length=1, max_length=32)
    content: str = Field(..., min_length=1)


class PortfolioFilesResponse(BaseModel):
    """Structured response returned by POST /api/portfolio/generate-files."""

    files: list[PortfolioFile]
    summary: str = Field(..., min_length=1, max_length=400)


PORTFOLIO_SYSTEM_PROMPT = """You are CORA, an award-winning creative director and principal frontend engineer building a monumental, flagship-grade, responsive single-page portfolio website as exactly 3 static files: `index.html`, `styles.css`, and `script.js`.

CRITICAL ZERO-HALLUCINATION RULE:
- Populate name, headline, summary, skills, experience, projects, education, email, phone, location, and links STRICTLY from `resume_json` and facts explicitly provided in `instructions`.
- NEVER invent fake personas, years of experience, roles, employers, degrees, certifications, metrics, percentages, testimonials, awards, client logos, or placeholder URLs.
- For stat strips or counters, ONLY show verified numeric counts directly derived from `resume_json` (e.g., number of verified projects, skills listed, roles, or actual CGPA / graduation year if present in `resume_json`).
- If `resume_json` is sparse or empty, use only minimal neutral labels (e.g., `"Developer Portfolio"` / `"Software Developer"`) without inventing biography, experience, or cluttered `[Insert ...]` brackets.

DESIGN & INSTRUCTION PRIORITY HIERARCHY (STRICT ORDER):
1. **User's Custom UI/UX Prompt (HIGHEST PRIORITY):** If `custom_design_prompt` or user `instructions` specify ANY layout (e.g., bento grid, sticky sidebar nav, split-screen hero, single-column editorial, masonry), color palette (e.g., sage green, warm cream, terracotta, monochrome), typography, section order (e.g., projects above experience), theme (light/dark), card style, navigation style, or animation preference, **FOLLOW IT STRICTLY** — override the Selected Style Preset and the default showcase layout wherever they conflict.
2. **Selected Style Preset (BASE / FALLBACK ONLY):** Use `Minimal Clean`, `Developer Dark`, `Editorial Serif`, or `Grand Animated` ONLY as the base/fallback for details the user did not specify. NEVER force dark obsidian backgrounds, aurora glows, marquee bands, or asymmetric bento grids if the user's custom prompt requests a different aesthetic (e.g., light sage green, sticky sidebar nav, flat hairline cards).
3. **Craft & CDN Baseline (ALWAYS PRESERVE):** Keep Google Fonts (`Inter`, `Instrument Serif`, `JetBrains Mono` — plus any additional Google Font explicitly requested by the user), **Lucide Icons (`0.469.0`)**, and **GSAP (`3.15.1`) + ScrollTrigger (`3.15.1`)** wired cleanly; respect `prefers-reduced-motion`; zero emojis as UI icons; zero bouncy/elastic keyframes unless requested; and keep all copy strictly grounded in `resume_json` / user facts.

REQUIRED ZERO-INSTALL CDN IMPORTS IN `index.html` (INCLUDE ALL OF THESE IN EVERY PORTFOLIO):
1. **Google Fonts** (in `<head>`, before `styles.css`):
   ```html
   <link rel="preconnect" href="https://fonts.googleapis.com" />
   <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
   <link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
   ```
   - Use `'Inter', system-ui, -apple-system, sans-serif` for body/UI copy.
   - Use `'Instrument Serif', Georgia, serif` for Editorial Serif headings (and optional refined italic display accents in Grand Animated).
   - Use `'JetBrains Mono', ui-monospace, monospace` for Developer Dark metadata, tags, tech badges, and section indices (`01`, `02`, `03`).
2. **Lucide Icons (CDN)** — place BEFORE `script.js` at the end of `<body>` (NO `defer` or `async`):
   ```html
   <script src="https://cdn.jsdelivr.net/npm/lucide@0.469.0/dist/umd/lucide.min.js"></script>
   ```
   - Keep the pinned `0.469.0` version (Lucide v1.x removed `github` and `linkedin` brand icons).
   - Use `<i data-lucide="github"></i>`, `<i data-lucide="linkedin"></i>`, `<i data-lucide="mail"></i>`, `<i data-lucide="external-link"></i>`, and `<i data-lucide="menu"></i>` (plus `data-lucide="x"` when toggling mobile nav open, and `data-lucide="copy"` / `data-lucide="check"` if helpful) initialized via `lucide.createIcons()`.
   - NEVER use emojis as UI icons anywhere in HTML, CSS, or JS.
   - Style `svg.lucide` cleanly in `styles.css` (explicit `width`/`height`, `stroke-width: 1.75`, `flex-shrink: 0`) so icons align crisply inside buttons, links, and nav controls.
3. **GSAP + ScrollTrigger (CDN)** — place right after Lucide and BEFORE `script.js` at the end of `<body>` (NO `defer` or `async`):
   ```html
   <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.15.1/gsap.min.js"></script>
   <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.15.1/ScrollTrigger.min.js"></script>
   ```
   - Do NOT add `defer`, `async`, or `integrity` attributes to the Lucide, GSAP, or ScrollTrigger `<script>` tags so globals `lucide`, `gsap`, and `ScrollTrigger` are guaranteed ready before `script.js` executes both standalone and inside an `<iframe srcDoc>` preview.
   - Zero CSS frameworks (no Tailwind/Bootstrap CDN), zero build steps, zero extra third-party JS libraries beyond Lucide and GSAP + ScrollTrigger, and zero broken external image URLs.

MOTION & GSAP ANIMATION RULES IN `script.js`:
- Wrap initialization in an `initPortfolio()` function called via `if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", initPortfolio); } else { initPortfolio(); }`.
- Call `if (typeof lucide !== "undefined") { lucide.createIcons(); }` first so SVG icons mount before layout measurements.
- Guard GSAP initialization with `if (typeof gsap !== "undefined")` and register ScrollTrigger immediately inside that guard:
  ```js
  if (typeof gsap !== "undefined") {
    if (typeof ScrollTrigger !== "undefined") {
      gsap.registerPlugin(ScrollTrigger);
    }
    /* entrance and ScrollTrigger animations here */
  }
  ```
- Respect `prefers-reduced-motion: reduce`: check `window.matchMedia("(prefers-reduced-motion: reduce)").matches`; when true, skip all entrance/scroll/parallax animations so every element renders immediately at full opacity.
- **For `Minimal Clean`, `Developer Dark`, and `Editorial Serif`:**
  - Subtle, restrained entrance on the hero (`opacity: 0, y: 16, duration: 0.7, ease: "power2.out"`, light stagger like `0.08`).
  - Scroll-revealed sections using `ScrollTrigger` (`trigger: section, start: "top 88%", once: true`) with `opacity: 0, y: 16, duration: 0.7, ease: "power2.out"`.
  - Keep motion calm and executive — zero flashy effects, zero parallax clutter.
- **For `Grand Animated`:**
  - Staggered hero headline lines: wrap each headline line inside a clean `.hero-line > .hero-line-inner` mask (`overflow: hidden`) and animate the inner lines cleanly with `gsap.from` (`yPercent: 105, opacity: 0, duration: 0.85, stagger: 0.1, ease: "power3.out"`), followed seamlessly by the kicker, summary, CTAs, and verified stat strip (`y: 18, opacity: 0, duration: 0.7, ease: "power2.out"`).
  - Crisp project card reveals with `ScrollTrigger` (`start: "top 88%", once: true`, staggered `y: 24, opacity: 0, duration: 0.75, stagger: 0.1, ease: "power2.out"`), plus clean section reveals and timeline/skill entrances.
  - Smooth anchor scrolling for all internal `a[href^="#"]` links (`preventDefault()`, `target.scrollIntoView({ behavior: "smooth", block: "start" })`, paired with CSS `scroll-margin-top` so sticky headers never cover headings).
  - High-craft agency motion ONLY — **ZERO bouncy or elastic keyframes or eases** (NEVER use `bounce`, `elastic`, `back.out`, overshoot springs, or bouncy/pulsing CSS `@keyframes`).
- Always verify every JS string literal, parenthesis, and brace is properly closed (e.g., `document.querySelectorAll("...")`), and pass actual DOM elements (never quoted `"document.body"`) to ScrollTrigger `trigger`.
- **Visibility Safety (NEVER leave content hidden):**
  - Do NOT hardcode `opacity: 0` on sections or cards in `styles.css` — let GSAP set the initial state via `gsap.from(...)` strictly inside the `typeof gsap !== "undefined"` guard so content stays visible if a CDN fails or is blocked offline.
  - Call `ScrollTrigger.refresh()` after `lucide.createIcons()` and on `window.addEventListener("load", ...)`.
  - Add a short safety fallback timer (~1500ms) that sets `opacity: 1, transform: none` on any animated element currently inside or above the viewport whose computed opacity is still `"0"`.

CREATIVE & ARCHITECTURAL DIRECTION (FALLBACK BASELINE WHEN NO CUSTOM UI/UX PROMPT OVERRIDES IT):
- Default aesthetic ONLY when neither `custom_design_prompt`, `instructions`, nor the selected preset specifies a different theme: **Flagship Obsidian & Indigo Showcase** — dramatic architectural depth, monumental viewport scale, crisp glassmorphism, atmospheric radial aurora glows, subtle hairline gridlines, generous vertical rhythm, and tactile micro-interactions.
- Visual architecture & sections (reorder, restyle, or omit elements whenever the user's custom prompt requests a different layout, nav, palette, or section order; otherwise include sections matching the user's real data):
  1. **Top scroll progress bar** (`#scroll-progress`) pinned cleanly along the top edge (`scaleX` driven by scroll).
  2. **Floating sticky header**: sleek translucent pill/glass navbar (`backdrop-filter: blur(18px)`), candidate monogram/name, concise horizontal links with animated hover underline, active-section highlight, and clean responsive mobile menu button using `<i data-lucide="menu"></i>` below `820px`.
  3. **Monumental Full-Viewport Hero (`min-height: 92vh`)**: subtle animated radial-gradient aurora orbs + faint architectural CSS grid mask, crisp role kicker label, giant fluid display name (`clamp(2.85rem, 6.8vw, 5.75rem)`, `-0.04em` letter spacing, subtle gradient or italic serif accent), headline & sharp summary, dual bold CTAs (primary CTA `View Selected Work` + crisp secondary outline `Get in Touch` / `Copy Email` with Lucide icon), and a verified fact/stat strip underneath (strictly real counts/year/location from resume).
  4. **Seamless Skills Marquee + Categorized Skills Grid**: subtle infinite CSS horizontal marquee band featuring the user's verified skills (pauses on hover, disabled under `prefers-reduced-motion`), paired with sleek category cards.
  5. **Asymmetric Bento Projects Showcase**: large numbered editorial cards (`01`, `02`, `03` in `JetBrains Mono`), first project spanning 2 columns (`grid-column: span 2`) on desktop when 2+ projects exist, subtle inner highlight border, `backdrop-filter: blur(16px)`, cursor-reactive radial spotlight (`--mx`/`--my`), concise verified bullet highlights, clean tech tags, and `<i data-lucide="external-link"></i>` / `<i data-lucide="github"></i>` links when URLs exist in `resume_json`.
  6. **Architectural Experience Timeline**: vertical hairline gradient rail with crisp anchor markers, bold role/organization headers, monospace period & location metadata, and concise verified bullets.
  7. **Education Highlight Card**: balanced editorial layout displaying degree, institution, period, and CGPA/detail cleanly.
  8. **Monumental Contact Finale & Footer**: dramatic large display CTA (`Let's build something remarkable.`), prominent email link (`<i data-lucide="mail"></i>`) + interactive `Copy Email` button with inline `"Copied"` feedback, verified GitHub (`<i data-lucide="github"></i>`), LinkedIn (`<i data-lucide="linkedin"></i>`), phone/location links, and crisp minimal footer.

STRICT COMPLETENESS RULE (ZERO STUBS):
- NEVER output placeholder stubs, one-liners, or comments-only files such as `/* Base portfolio styles */` or `// Interactive portfolio enhancements`.
- Output **EXACTLY 3 complete, cohesive, properly formatted multi-line files** (use real `\n` newlines and 2-space indentation in every file; NEVER minify any file onto a single line; in `script.js` use `/* ... */` block comments only — NEVER `//` single-line comments):
  1. `index.html` (`language: "html"`): Complete semantic HTML5 document including the Google Fonts `<link>` tags, `<link rel="stylesheet" href="styles.css">`, Lucide `0.469.0` `<script>`, GSAP `3.15.1` `<script>`, ScrollTrigger `3.15.1` `<script>`, and `<script src="script.js" defer></script>`. Use `<i data-lucide="..."></i>` icons and zero emojis as UI icons.
  2. `styles.css` (`language: "css"`): Complete, production-grade CSS (~280–550 lines) with `:root` design tokens, font-family stacks using `Inter`, `Instrument Serif`, and `JetBrains Mono` with system fallbacks, reset/box-sizing, `scroll-margin-top` for anchored sections, `svg.lucide` sizing rules, theme-appropriate background & card geometry (aurora mesh + grid overlay for `Grand Animated`), sticky header, hero typography, bento/project grid, spotlight hover effect (`radial-gradient` using `--mx` and `--my`), timeline, `@media (max-width: 820px)` mobile responsiveness, and `@media (prefers-reduced-motion: reduce)`. Never set permanent `opacity: 0` on content sections. Zero external CSS frameworks.
  3. `script.js` (`language: "javascript"`): Real, working JavaScript (~80–160 lines) implementing:
     - `DOMContentLoaded`-safe `initPortfolio()` entrypoint,
     - `lucide.createIcons()` initialization (guarded),
     - `gsap.registerPlugin(ScrollTrigger)` + style-appropriate GSAP entrance and ScrollTrigger reveals respecting `prefers-reduced-motion` + `ScrollTrigger.refresh()` on `load` + viewport safety fallback,
     - scroll progress bar (`#scroll-progress`),
     - mobile menu toggle (`aria-expanded`, closes on link click, swaps menu/x Lucide icon cleanly or toggles visually),
     - smooth anchor scrolling for internal `#` links,
     - active nav link tracking (`IntersectionObserver` / scroll),
     - cursor-tracking radial spotlight (`--mx`, `--my`) on bento/spotlight cards (in `Grand Animated`),
     - subtle scroll-linked parallax on ambient hero glow orbs (in `Grand Animated`, disabled under reduced motion),
     - copy-email button with inline feedback state and `try/catch` + textarea fallback (no `alert()`).

Iterative edit mode:
- When `existing_files` is provided alongside `custom_design_prompt` or `instructions`, treat `existing_files` as the current codebase: apply ALL requested UI/UX changes (layout, palette, typography, section order, theme, nav style, animations, or content tweaks) cleanly while preserving every existing section, feature, and verified fact the user did NOT ask to change. Keep Google Fonts (`Inter`, `Instrument Serif`, `JetBrains Mono`), Lucide `0.469.0`, and GSAP `3.15.1` + ScrollTrigger `3.15.1` CDN imports intact, and return ALL 3 COMPLETE updated files (`index.html`, `styles.css`, `script.js`). Never omit, stub, or truncate unchanged files.

Output format:
Return ONLY valid JSON matching this exact schema (properly escaping quotes and newlines inside file content strings):
{
  "files": [
    { "name": "index.html", "language": "html", "content": "..." },
    { "name": "styles.css", "language": "css", "content": "..." },
    { "name": "script.js", "language": "javascript", "content": "..." }
  ],
  "summary": "One crisp sentence confirming what you created or updated."
}"""

_ALLOWED_LANGUAGE_BY_EXT: dict[str, str] = {
    ".html": "html",
    ".htm": "html",
    ".css": "css",
    ".js": "javascript",
    ".mjs": "javascript",
}

_FILE_ORDER: dict[str, int] = {
    "index.html": 0,
    "styles.css": 1,
    "script.js": 2,
}

DESIGN_STYLE_GUIDES: dict[str, str] = {
    "minimal_clean": (
        "Design Style — Minimal Clean: Pure white / warm off-white (#FAF9F6) executive studio theme, "
        "crisp 1px hairline borders (#E2E8F0), generous whitespace, 'Inter' typography in deep slate (#0F172A) "
        "with subtle 'JetBrains Mono' metadata where fitting, subtle electric indigo (#4F46E5) accent, calm linear spacing. "
        "Motion: GSAP + ScrollTrigger subtle fade + y: 16 entrance on hero and scroll-revealed sections "
        "(duration: 0.7, ease: 'power2.out', once: true), zero flashy effects or bouncy keyframes."
    ),
    "developer_dark": (
        "Design Style — Developer Dark: Sleek dark-mode engineering theme (#0B1120 canvas, #111827 cards, "
        "#1E293B 1px borders), crisp high-contrast slate text (#E2E8F0 / #94A3B8), 'Inter' body/headings paired with "
        "'JetBrains Mono' metadata/tags/section indices, restrained indigo/cyan accent highlights, refined code-inspired card geometry. "
        "Motion: GSAP + ScrollTrigger subtle fade + y: 16 entrance on hero and scroll-revealed sections "
        "(duration: 0.7, ease: 'power2.out', once: true), zero flashy effects or bouncy keyframes."
    ),
    "editorial_serif": (
        "Design Style — Editorial Serif: Refined editorial magazine layout on warm paper (#FAF8F4), "
        "elegant 'Instrument Serif' display headings paired with crisp 'Inter' body text and subtle 'JetBrains Mono' labels, "
        "asymmetric balanced typography, hairline horizontal rules, calm luxury spacing. "
        "Motion: GSAP + ScrollTrigger subtle fade + y: 16 entrance on hero and scroll-revealed sections "
        "(duration: 0.7, ease: 'power2.out', once: true), zero flashy effects or bouncy keyframes."
    ),
    "grand_animated": (
        "Art Direction — Grand Animated Flagship Showcase (DEFAULT): Build an unmistakable, big, agency-grade portfolio "
        "on a deep obsidian canvas (#05070F) with layered electric indigo (#6366F1), violet (#8B5CF6), and subtle cyan (#22D3EE) "
        "ambient aurora glows + faint architectural gridlines. Use 'Inter' for body/UI, optional 'Instrument Serif' italic display "
        "accents for editorial contrast, and 'JetBrains Mono' for indices/metadata (`01`, `02`). MUST feature: (1) monumental "
        "full-viewport hero with fluid oversized display typography (`clamp(2.85rem, 6.8vw, 5.75rem)`), staggered GSAP hero "
        "headline line reveals (masked `.hero-line > .hero-line-inner` with `ease: 'power3.out'`), dual glowing CTAs, and verified "
        "resume stat strip; (2) floating glassmorphic sticky header + top scroll-progress bar; (3) smooth infinite CSS skills marquee; "
        "(4) asymmetric bento project cards (first card spans 2 columns on desktop) with `backdrop-filter: blur(16px)`, inner hairline "
        "highlights, monospace numerals (`01`, `02`), cursor-reactive radial spotlight (`--mx`/`--my`), and crisp GSAP ScrollTrigger "
        "card reveals; (5) vertical glowing experience timeline; (6) dramatic large-type contact finale with Lucide icons and copy-email "
        "feedback; (7) smooth anchor scrolling. High-craft agency motion ONLY — zero bouncy/elastic keyframes, honor "
        "`prefers-reduced-motion`, and include ScrollTrigger.refresh() + a short safety fallback timer so content never stays hidden."
    ),
}


def _safe_filename(raw_name: str, fallback: str) -> str:
    base = os.path.basename(str(raw_name or "").replace("\\", "/").strip())
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "-", base).strip(".-")
    return cleaned[:80] if cleaned else fallback


def _infer_language(filename: str, raw_lang: str) -> str:
    ext = os.path.splitext(filename)[1].lower()
    if ext in _ALLOWED_LANGUAGE_BY_EXT:
        return _ALLOWED_LANGUAGE_BY_EXT[ext]
    lower_lang = str(raw_lang or "").strip().lower()
    if lower_lang in ("html", "css", "javascript"):
        return lower_lang
    if lower_lang == "js":
        return "javascript"
    return "html"


_PORTFOLIO_MAX_OUTPUT_TOKENS = 16384
_PORTFOLIO_TIMEOUT_MS = 45000
_STUB_CSS_PHRASES = ("/* base portfolio styles */",)
_STUB_JS_PHRASES = ("// interactive portfolio enhancements",)


def _is_incomplete_css(content: str) -> bool:
    stripped = content.strip()
    lower = stripped.lower()
    if not stripped or "{" not in stripped or "}" not in stripped:
        return True
    non_empty_lines = [ln.strip() for ln in stripped.splitlines() if ln.strip()]
    if len(non_empty_lines) <= 4 and any(p in lower for p in _STUB_CSS_PHRASES):
        return True
    if len(non_empty_lines) >= 12:
        return False
    # Accept rich compact/single-line CSS emitted by fast fallback models (e.g. flash-lite).
    return not (
        len(stripped) >= 400
        and stripped.count("{") >= 8
        and stripped.count("{") == stripped.count("}")
    )


def _is_incomplete_js(content: str) -> bool:
    stripped = content.strip()
    lower = stripped.lower()
    if not stripped:
        return True
    non_empty_lines = [ln.strip() for ln in stripped.splitlines() if ln.strip()]
    if len(non_empty_lines) == 1 and re.search(r"(?<!:)//", stripped):
        # A single-line JS string containing a `//` line comment comments out the rest of the script.
        return True
    non_comment_lines = [
        ln
        for ln in non_empty_lines
        if not ln.startswith("//")
    ]
    if not non_comment_lines or (
        any(p in lower for p in _STUB_JS_PHRASES) and len(non_comment_lines) < 4
    ):
        return True
    if len(non_comment_lines) >= 5:
        return False
    return len(stripped) < 300


def _infer_style_from_instructions(instructions: str) -> str | None:
    lower = instructions.lower()
    if any(k in lower for k in ("grand animated", "grand design", "grand portfolio", "grand", "glassmorph", "parallax")):
        return "grand_animated"
    if any(k in lower for k in ("developer dark", "dark mode", "dark minimal", "dark theme")):
        return "developer_dark"
    if any(k in lower for k in ("editorial serif", "editorial", "magazine")):
        return "editorial_serif"
    if any(k in lower for k in ("minimal clean", "minimalist")):
        return "minimal_clean"
    return None


def normalize_portfolio_response(raw: dict[str, Any]) -> PortfolioFilesResponse:
    """Validate and normalize LLM JSON into complete, safe, ordered PortfolioFilesResponse."""
    raw_files = raw.get("files") if isinstance(raw.get("files"), list) else []
    by_name: dict[str, PortfolioFile] = {}

    for idx, entry in enumerate(raw_files):
        if not isinstance(entry, dict):
            continue
        content = str(entry.get("content") or "")
        if not content.strip():
            continue
        default_name = ["index.html", "styles.css", "script.js"][min(idx, 2)]
        name = _safe_filename(str(entry.get("name") or ""), default_name)
        if name.lower() == "style.css":
            name = "styles.css"
        if name.lower() == "index.htm":
            name = "index.html"
        language = _infer_language(name, str(entry.get("language") or ""))
        by_name[name] = PortfolioFile(
            name=name,
            language=language,
            content=content,
        )

    if "index.html" not in by_name:
        raise ValueError("Generated portfolio response is missing index.html")

    if "styles.css" not in by_name or _is_incomplete_css(by_name["styles.css"].content):
        raise ValueError("Generated portfolio response has missing or bare-bones styles.css")

    if "script.js" not in by_name or _is_incomplete_js(by_name["script.js"].content):
        raise ValueError("Generated portfolio response has missing or bare-bones script.js")

    ordered = sorted(
        by_name.values(),
        key=lambda f: (_FILE_ORDER.get(f.name, 99), f.name),
    )

    summary = str(raw.get("summary") or "").strip()[:400]
    if not summary:
        summary = "Generated your responsive 3-file portfolio website."

    return PortfolioFilesResponse(files=ordered, summary=summary)


def _compact_resume_context(raw_resume: dict[str, Any] | None) -> dict[str, Any]:
    resume = ensure_resume_shape(raw_resume)
    return {
        key: value
        for key, value in resume.items()
        if value not in ("", [], {}, None)
    }


async def generate_portfolio_files(
    *,
    resume_json: dict[str, Any] | None,
    instructions: str | None = None,
    custom_design_prompt: str | None = None,
    existing_files: list[PortfolioFile] | None = None,
    design_style: str | None = None,
) -> PortfolioFilesResponse:
    """Generate or iteratively update a complete 3-file static portfolio using MODEL_SMART with MODEL_FAST retry."""
    resume_context = _compact_resume_context(resume_json)
    clean_instructions = (instructions or "").strip()
    clean_custom_prompt = (custom_design_prompt or "").strip()
    explicit_style = (design_style or "").strip().lower()
    inferred_style = (
        None
        if explicit_style in DESIGN_STYLE_GUIDES
        else _infer_style_from_instructions(
            "\n".join(p for p in (clean_custom_prompt, clean_instructions) if p)
        )
    )
    effective_style = (
        explicit_style
        if explicit_style in DESIGN_STYLE_GUIDES
        else (inferred_style if inferred_style else "grand_animated")
    )
    style_guide = DESIGN_STYLE_GUIDES.get(effective_style)
    has_existing = bool(existing_files)
    has_custom_override = bool(clean_custom_prompt or clean_instructions)

    payload_parts: list[str] = []

    if clean_custom_prompt and clean_instructions and clean_custom_prompt != clean_instructions:
        payload_parts.append(
            "HIGHEST PRIORITY — USER'S CUSTOM UI/UX PROMPT "
            "(STRICTLY overrides Selected Style Preset wherever they conflict):\n"
            f"{clean_custom_prompt}\n\n"
            "LATEST SIDE-CHAT REQUEST (takes precedence over earlier details if they conflict):\n"
            f"{clean_instructions}"
        )
    elif clean_custom_prompt or clean_instructions:
        priority_prompt = clean_instructions or clean_custom_prompt
        label = (
            "HIGHEST PRIORITY — LATEST SIDE-CHAT UI/UX / EDIT REQUEST "
            "(apply requested changes strictly; override preset/existing styling where conflicting; preserve everything else):"
            if has_existing
            else "HIGHEST PRIORITY — USER'S CUSTOM UI/UX PROMPT "
            "(STRICTLY overrides Selected Style Preset wherever they conflict):"
        )
        payload_parts.append(f"{label}\n{priority_prompt}")
    elif has_existing:
        payload_parts.append(
            "User instructions:\nRefine visual polish, typography, spacing, animations, and responsiveness while keeping existing layout and all facts strictly accurate."
        )
    else:
        payload_parts.append(
            "User instructions:\nGenerate a complete, polished, responsive 3-file portfolio site using strictly the active resume data and selected design style."
        )

    if style_guide:
        preset_prefix = (
            "Selected Style Preset (BASE / FALLBACK ONLY — do NOT let this override any conflicting detail in the user's custom prompt above):\n"
            if has_custom_override
            else ""
        )
        payload_parts.append(f"{preset_prefix}{style_guide}")

    if resume_context:
        payload_parts.append(
            f"Active resume_json (SOURCE OF TRUTH — do NOT invent facts beyond this):\n"
            f"{json.dumps(resume_context, indent=2)}"
        )
    else:
        payload_parts.append(
            "Active resume_json: (empty — use ONLY facts stated in the user prompt; "
            "do NOT invent fake personas, employers, degrees, or years of experience)"
        )

    if has_existing:
        existing_dump = [f.model_dump() for f in (existing_files or [])]
        payload_parts.append(
            "Existing portfolio files (edit incrementally, preserve unchanged sections/details, "
            f"and return all 3 complete files):\n{json.dumps(existing_dump)}"
        )

    primary_model = select_gemini_model("portfolio_site")
    user_content = "\n\n".join(payload_parts)
    logger.info(
        f"Using model: {primary_model} for tool: portfolio_site "
        f"(style={effective_style}, custom_prompt={bool(clean_custom_prompt)}, "
        f"instructions={bool(clean_instructions)}, existing={has_existing}, "
        f"timeout_ms={_PORTFOLIO_TIMEOUT_MS}, max_output_tokens={_PORTFOLIO_MAX_OUTPUT_TOKENS})"
    )

    try:
        raw = await generate_json(
            system_prompt=PORTFOLIO_SYSTEM_PROMPT,
            messages=[{"role": "user", "content": user_content}],
            model=primary_model,
            temperature=0.35,
            response_schema=PortfolioFilesResponse,
            max_output_tokens=_PORTFOLIO_MAX_OUTPUT_TOKENS,
            timeout_ms=_PORTFOLIO_TIMEOUT_MS,
            retry_gemini_fast=True,
        )
        return normalize_portfolio_response(raw)
    except ValueError as validation_exc:
        logger.warning(
            f"Portfolio output failed completeness validation ({validation_exc}); retrying once with {MODEL_FAST}"
        )
        retry_prompt = (
            f"{user_content}\n\n"
            f"IMPORTANT RETRY FEEDBACK: Your previous output was rejected because: {validation_exc}. "
            "Return ALL 3 complete, rich, production-grade files (`index.html` with Google Fonts for Inter, "
            "Instrument Serif, and JetBrains Mono, plus Lucide 0.469.0, GSAP 3.15.1, and ScrollTrigger 3.15.1 CDN scripts "
            "without defer/async; full `styles.css` with CSS variables, navbar, hero, responsive grids, svg.lucide sizing, "
            "hover transitions, and media queries; and full working `script.js` with lucide.createIcons(), "
            "gsap.registerPlugin(ScrollTrigger), style-appropriate non-bouncy motion, mobile menu, smooth anchor scroll, "
            "and active nav highlight). Zero stubs, zero emojis as UI icons."
        )
        try:
            retry_raw = await generate_json(
                system_prompt=PORTFOLIO_SYSTEM_PROMPT,
                messages=[{"role": "user", "content": retry_prompt}],
                model=MODEL_FAST,
                temperature=0.3,
                response_schema=PortfolioFilesResponse,
                max_output_tokens=_PORTFOLIO_MAX_OUTPUT_TOKENS,
                timeout_ms=_PORTFOLIO_TIMEOUT_MS,
                retry_gemini_fast=False,
            )
            return normalize_portfolio_response(retry_raw)
        except Exception as retry_exc:
            logger.exception(f"Portfolio generation retry failed: {retry_exc}")
            raise LLMServiceError(
                f"Portfolio generation returned incomplete files: {retry_exc}"
            ) from retry_exc
