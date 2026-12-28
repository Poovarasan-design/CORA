# CORA — Context-Oriented Resume Architect

> **"Get interviewed first. Hired second."**

CORA is a full-stack, zero-hallucination AI resume architect, career toolkit, portfolio generator, and job-search workspace. It pairs a streaming conversational mentor with a live single-column A4 resume studio, real-time ATS scoring, multimodal PDF/image parsing, a dedicated Career Toolkit (**Cover Letter**, **LinkedIn Optimizer**, **Career Roadmap**, **Job Application Tracker**), a VS Code–style **AI Portfolio Workspace**, and exact-location job matching—built end-to-end on a lightweight, ₹0-friendly cloud stack.

Every generated or refined bullet point traces strictly back to a verified fact shared in chat, parsed from an uploaded file, or edited directly by the user (`isLiveVerified: true`, `sourceFact`).

---

## Table of Contents

- [Core Features](#core-features)
  - [Conversational Resume Architect](#conversational-resume-architect)
  - [Live Split-Screen Studio & Inline Editing](#live-split-screen-studio--inline-editing)
  - [4 ATS-Safe Single-Column Templates](#4-ats-safe-single-column-templates)
  - [Multimodal Resume Parsing & ATS Scoring](#multimodal-resume-parsing--ats-scoring)
  - [Career Toolkit](#career-toolkit)
  - [VS Code–Style AI Portfolio Workspace](#vs-code-style-ai-portfolio-workspace)
  - [Integrated Job Research & Matching](#integrated-job-research--matching)
  - [Multi-Format Exports](#multi-format-exports)
  - [Auth, Guest Mode & Library Drawer](#auth-guest-mode--library-drawer)
- [What Makes CORA Different](#what-makes-cora-different)
- [System Architecture](#system-architecture)
- [Tech Stack & Technologies Used](#tech-stack--technologies-used)
- [API Reference](#api-reference)
- [Project Structure](#project-structure)
- [Local Setup & Installation](#local-setup--installation)
- [Environment Variables](#environment-variables)
- [Database Schema (Supabase + RLS)](#database-schema-supabase--rls)
- [Client-Side Storage (Guest Mode)](#client-side-storage-guest-mode)
- [Design System & Accessibility](#design-system--accessibility)
- [Security & Reliability Guardrails](#security--reliability-guardrails)
- [Local Hardware & Dev Philosophy](#local-hardware--dev-philosophy)
- [Documentation](#documentation)

---

## Core Features

### Conversational Resume Architect
- **Streaming Co-Pilot Chat:** Real-time Server-Sent Events (`SSE`) streaming via `POST /api/v1/chat/stream` with live status indicators (`Updating your resume...`, `Polishing wording...`, `Searching exact-location openings...`, `Switching template...`, `Building your career roadmap...`).
- **Second-Person Peer Mentor:** Guides users naturally section by section (target role & summary → skills → projects → experience & education → bullet refinement & job search) without dead-end replies or robotic phrasing.
- **Message Actions:** Copy any response, **edit and resend** earlier user messages cleanly, and click suggested follow-up chips to accelerate drafting.
- **Multimodal & Flexible Inputs:** Start from scratch, click a starter prompt, upload a resume PDF or image, attach a LinkedIn screenshot straight in chat, paste raw resume text in a dedicated modal, or load a built-in sample student profile.

### Live Split-Screen Studio & Inline Editing
- **Desktop:** Full-viewport 2-pane studio (`Session` on the left, `Resume Builder` on the right) with independent scrolling so the outer window never scrolls.
- **Mobile & Tablet:** Responsive tab switcher with safe-area padding and an unseen-update indicator dot when CORA modifies the resume while the user is reading chat.
- **Section Highlighting & Inline Edit:** Automatically highlights whichever resume section (`summary`, `skills`, `experience`, `projects`, `education`) was just updated. Click any field on the A4 sheet—name, headline, contact details, links, summary, skills, experience, projects, education, and bullets—to edit inline.
- **Restrained Markdown Bold:** Renders `**...**` emphasis for quantified metrics and core technologies consistently across the live preview, 2× PNG export, and server-side ReportLab PDF export.

### 4 ATS-Safe Single-Column Templates
Switch visually with the template toolbar **or** in plain English via chat (e.g., *"make it modern"*, *"switch to executive"*, *"try another layout"*):

| Template | Visual Style | Typography |
| :--- | :--- | :--- |
| **Classic** | Balanced, traditional single-column layout with crisp slate rules | Plus Jakarta Sans / Inter (`Helvetica` in PDF) |
| **Modern** | Electric Indigo (`#4F46E5`) top accent bar, indigo section titles, and styled skill tags | Inter (`Helvetica` in PDF) |
| **Minimal** | Extra whitespace, generous margins, and letter-spaced light headings | Inter (`Helvetica` in PDF) |
| **Executive** | Centered formal header with double horizontal rule and serif hierarchy | Instrument Serif / Georgia (`Times-Roman` in PDF) |

### Multimodal Resume Parsing & ATS Scoring
- **Hybrid File Parsing (`POST /api/v1/parse-pdf`):** Accepts **PDF** (`.pdf`), **PNG**, **JPG/JPEG**, and **WebP** files up to **5 MB**. PDFs are extracted first with `pypdf`; scanned, image-based, or graphic multi-column PDFs automatically escalate to **Gemini multimodal vision**.
- **Live `ATS SCORE` Badge:** Always-visible top-bar badge with a hover/click breakdown popover computing a weighted score (0–100):
  - **Keywords (40%):** Headline, summary depth, and skill coverage.
  - **Formatting (35%):** Single-column safety plus contact, link, and section completeness.
  - **Impact (25%):** Bullet count, strong action verbs, and quantified metrics.
  - Honest status labels: `Strong Match` (≥ 80), `Good Fit` (≥ 60), `Needs Impact` (≥ 35), or `Getting Started` (< 35).

### Career Toolkit
Accessible directly from the **Toolkit** menu in the chat pane, each mode activates specialized prompts, structured rendering, and smart model routing:

1. **Cover Letter**
   - Generates a sharp, recruiter-ready cover letter strictly grounded in your active resume, verified facts, and pasted job description (or role/company details).
   - Inserts crisp `[bracketed placeholders]` for missing details instead of inventing claims.
   - Directly reachable in one click from any card in the **Job Application Tracker**.
2. **LinkedIn Optimizer**
   - Works from your **active resume**, a **LinkedIn profile screenshot** attached via the `+` menu (`PNG`, `JPG/JPEG`, `WebP` ≤ 5 MB), or just your **target role & details**.
   - Outputs structured `###` sections—each with a one-click **Copy** button: `### Headline`, `### About Section`, `### Experience / Project Highlights`, and `### Top Keywords` (plus `### Quick Audit` and `### Visual Tip` automatically when a screenshot is attached).
3. **Career Roadmap**
   - Returns schema-validated structured JSON (`CareerRoadmapResponse`) via the LangGraph `career_roadmap_node`.
   - Renders inside an interactive **`CareerRoadmapCard`** featuring a live **readiness progress bar**, `Already Have` vs `To Learn` skill gap tags, **collapsible learning phases**, interactive task checkboxes (`Learn` / `Practice` / `Project` badges), recommended portfolio projects to build, and plain-text copy/export.
   - Persists progress in Supabase (`public.career_roadmaps`) for signed-in users or `localStorage` for guests.
4. **Job Application Tracker**
   - Built into the **Jobs** tab as `Search Jobs` / `Applications` sub-tabs (and launchable from the Toolkit menu).
   - Tracks statuses across **`Saved`**, **`Applied`**, **`Interview`**, **`Offer`**, and **`Rejected`** with summary counters (`Total`, `Applied`, `Interview`, `Offer`), search bar, status filters, inline status selector, and a full Add/Edit modal (company, role, location, validated `http(s)` job URL, applied date, salary/CTC, and notes).
   - One-click **`+ Track`** saves matches directly from **Search Jobs**, and one-click **Cover Letter** drafts a tailored cover letter for any tracked application.
   - Backed by authenticated Supabase CRUD endpoints (`/api/applications`) with automatic Guest Mode `localStorage` persistence.

### VS Code–Style AI Portfolio Workspace
A dedicated **Portfolio** tab in the right pane (`PortfolioWorkspace.tsx`) paired with a compact onboarding card (`PortfolioOnboardingCard.tsx`):

- **3-File Static Site Generation (`POST /api/portfolio/generate-files`):** Generates complete, unstubbed **`index.html`**, **`styles.css`**, and **`script.js`** grounded strictly in your resume or manually entered details, and supports **iterative side-chat editing**.
- **Custom UI/UX Prompt Priority:** Your custom UI/UX prompt (layout, color palette, typography, section order, theme, nav style) **strictly overrides** the base preset wherever they conflict.
- **4 Optional Base Style Presets:**
  - **Grand Animated** *(default)* — Flagship obsidian & electric-indigo showcase with masked hero reveals, skills marquee, asymmetric bento project cards, cursor-tracking spotlight, vertical experience timeline, and scroll-progress bar.
  - **Minimal Clean** — Warm off-white studio with `1px` hairline borders and restrained motion.
  - **Developer Dark** — Slate engineering surfaces with `JetBrains Mono` metadata and indigo/cyan highlights.
  - **Editorial Serif** — Warm paper magazine layout with `Instrument Serif` display typography.
- **Zero-Install CDN Baseline (in every generated portfolio):** Google Fonts (`Inter`, `Instrument Serif`, `JetBrains Mono`), pinned **Lucide Icons (`0.469.0`)**, and **GSAP (`3.15.1`) + ScrollTrigger (`3.15.1`)**, honoring `prefers-reduced-motion` with viewport visibility safety fallbacks and zero bouncy keyframes.
- **Interactive IDE Features:**
  - **Live Preview** inside a sandboxed `<iframe srcDoc>` (with CSS and JS inlined automatically).
  - **Code View** with multi-file tabs, close buttons, line numbers, and lightweight syntax highlighting for HTML, CSS, and JavaScript.
  - **Collapsible Explorer Sidebar** (`portfolio/` file tree).
  - **`Copy File`**, **`Regenerate`**, and zero-dependency client-side **`Download ZIP`** (`downloadZip.ts`, CRC32 + STORE + UTF-8 filenames).

### Integrated Job Research & Matching
- Search directly from the **Jobs → Search Jobs** sub-tab or via chat (e.g., *"find frontend developer jobs in Chennai"*).
- **Rich Filters:** Role/keywords, worldwide location autocomplete, company tiers (`Tier-1 / MNC`, `Tier-2 / Mid-size`, `Tier-3 / Local & SME`, `Startups`), work mode (`Remote`, `Hybrid`, `On-site`), experience level (`Intern`, `Fresher / Entry-level`, `0–2 yrs`, `2–5 yrs`, `Senior`), and job type (`Full-time`, `Part-time`, `Internship`, `Contract`).
- **Match Analysis Cards:** Displays match percentage, fit rationale, matching skills from your resume, missing skill gaps, **`+ Track`** to save into Applications, and **Tailor Resume** to send role context back to chat.

### Multi-Format Exports
- **ATS-Safe PDF (`.pdf`):**
  - *Client-side:* Vector browser print (`window.print()`) with `@media print` / `@page { size: A4; margin: 0; }` CSS rules producing selectable-text A4 PDFs with sanitized filenames.
  - *Server-side:* `POST /api/v1/export-pdf` generates a matching single-column A4 PDF via **ReportLab** across all 4 templates.
- **High-Res PNG Snapshot (`.png`):** Custom 2× A4 HTML5 Canvas 2D renderer (`1588px` wide × dynamic height) with zero screenshot library dependencies.
- **Static Portfolio ZIP (`.zip`):** Pure-TypeScript ZIP archive containing `index.html`, `styles.css`, and `script.js`.
- **Career Roadmap Plain-Text:** Copies formatted checklist text including completion marks (`[x]` / `[ ]`).

### Auth, Guest Mode & Library Drawer
- **Supabase Email/Password Auth:** Full Sign In / Sign Up flow syncing chat sessions (`sessions`), saved/uploaded resumes (`library_items`), career roadmaps (`career_roadmaps`), and job applications (`job_applications`) across devices.
- **Guest Mode:** Start immediately without signing up; all workspace state persists locally in `localStorage`.
- **Slide-Over Menu & Library Drawer:** Manage chat history, reopen or delete saved resumes/uploaded files, and preview Library entries on hover on desktop.

---

## What Makes CORA Different

1. **Zero-Hallucination Fact-Locking Engine** — Every resume bullet records a `sourceFact` alongside `isLiveVerified: true`. Prompts forbid inventing metrics, tools, companies, or degrees, and section-isolated merging (`_merge_section_update`) guarantees editing one section never overwrites another.
2. **6-Node LangGraph Workflow with Fast-Path Routing & Chaining** — Compiled once at startup: `router` → `chat_node` | `synthesize_node` | `job_researcher_node` | `template_node` | `career_roadmap_node`. Regex fast paths bypass LLMs for greetings, template switches, Toolkit turns, and pure job searches; compound/pending intents chain `synthesize_node` → `job_researcher_node` in one turn.
3. **Two-Tier Gemini Model Routing + Groq Fallback** — `select_gemini_model()` routes heavy Toolkit and vision requests (`cover_letter`, `linkedin_optimizer`, `career_roadmap`, `portfolio_site`, image attachments) to `MODEL_SMART` (`gemini-3.8-flash`) and fast routing/chat/synthesis/job calls to `MODEL_FAST` (`gemini-3.5-flash-lite`, omitting deprecated sampling params). Text/JSON/streaming calls fail over instantly (10 s timeout, `attempts=1`) to **Groq** (`openai/gpt-oss-120b` → `llama-3.3-70b-versatile`).
4. **Hybrid Text + Vision Document Pipeline** — PDFs are read with `pypdf` and automatically escalated to Gemini multimodal vision when text extraction looks scanned or garbled (`< 80` chars or `< 55%` alphanumeric). Images are integrity-checked with Pillow (`≥ 32×32px`).
5. **Strict Anti-Hallucination Job Research** — Hard city gating with regional/alias normalization (e.g., Bengaluru/Bangalore, Chennai/Madras, Gurugram/Gurgaon, Kochi/Cochin), curated Big Tech/unicorn tier enforcement so MNCs never appear under `Startup` or `Tier-3`, and zero fake URLs (only `grounding_metadata` links earn the `Direct` badge; otherwise clean search URLs rotate across LinkedIn, Naukri, Internshala, regional Indeed, and Wellfound).
6. **Two-Tier Deterministic Caching** — Bounded L1 in-memory TTL cache (15 min, 256 entries) + L2 **Upstash Redis** cache (30 min) keyed by a SHA-256 fingerprint of role, location, filters, and resume skills.
7. **Worldwide Live City Autocomplete** — `GET /api/v1/locations` proxies **Photon OpenStreetMap** with debouncing, abort cancellation, keyboard combobox navigation, and a `Remote` option—no paid Google Places key needed.
8. **Custom-Prompt-First Portfolio IDE** — Generates complete, CDN-ready 3-file static sites with strict completeness validation (`_is_incomplete_css`, `_is_incomplete_js`), automatic `MODEL_FAST` retry, sandboxed live preview, syntax-highlighted tabs, and zero-dependency ZIP downloads.
9. **Closed-Loop Job Tracking → Cover Letter Workflow** — Save jobs with `+ Track`, manage stages across `Saved → Applied → Interview → Offer → Rejected`, and generate grounded cover letters straight from any tracked application.
10. **Lightweight, No-Docker Local Development** — Zero Docker Desktop, local Postgres, local Redis, or GTK/WeasyPrint headaches on everyday Windows/macOS/Linux laptops.

---

## System Architecture

```mermaid
flowchart LR
    U["User Browser (React 19 + Vite)"] -->|"SSE / REST"| API["FastAPI Backend + SlowAPI"]
    U -->|"Auth & RLS Sync"| SB["Supabase (Auth + PostgreSQL)"]
    U -->|"Guest Fallback"| LS["Browser localStorage"]

    API -->|"JWKS JWT Check"| SB
    API -->|"Applications CRUD"| SB
    API -->|"Location Autocomplete"| OSM["Photon OpenStreetMap API"]
    API -->|"PDF / Image Parse"| PARSER["pypdf + Pillow + Gemini Vision"]
    API -->|"Server-Side PDF"| RL["ReportLab A4 Exporter"]
    API -->|"3-File Static Site"| PG["Portfolio Generator (MODEL_SMART)"]
    API -->|"L1 Memory + L2 Cache"| RD["Upstash Redis"]

    API --> LG["LangGraph StateGraph (6 Nodes)"]
    LG --> R["router_node (Fast-Path + LLM)"]
    R --> C["chat_node (Chat / Cover Letter / LinkedIn)"]
    R --> S["synthesize_node (Section-Isolated Merge)"]
    R --> J["job_researcher_node (Grounded + Strict Gates)"]
    R --> T["template_node (4 ATS Templates)"]
    R --> RM["career_roadmap_node (Structured JSON)"]
    S -->|"Compound / Pending Chain"| J

    C & S & J & R & RM & PG --> LLM["LLM Router: Gemini (Fast/Smart) -> Groq Fallback"]
```

---

## Tech Stack & Technologies Used

### Frontend (`/frontend`)
| Technology | Version / Package | Purpose |
| :--- | :--- | :--- |
| **React** | `^19.3.1` | Component UI and interactive split-screen studio state |
| **TypeScript** | `~7.0.2` | End-to-end static typing across resume, roadmap, portfolio, and tracker schemas |
| **Vite** | `^8.4.0` | Dev server and production bundler |
| **Tailwind CSS** | `^4.3.5` (`@tailwindcss/vite`) | Design tokens, layout styling, and `@media print` A4 stylesheet |
| **Lucide React** | `^1.87.0` | Crisp, minimal executive iconography |
| **Supabase JS** | `^2.120.0` | Email/password auth and cloud sync (`sessions`, `library_items`, `career_roadmaps`) |
| **Oxlint** | `^1.94.0` | Fast linting |
| **HTML5 Canvas 2D** | Native Web API | 2× A4 PNG resume renderer (`exportResumePng.ts`) |
| **Pure-TS ZIP Builder** | Native Web API (`downloadZip.ts`) | Zero-dependency CRC32 STORE ZIP export for generated portfolios |
| **Google Fonts** | Web Fonts | `Inter`, `Plus Jakarta Sans`, `Instrument Serif`, `JetBrains Mono` |

### Generated Portfolio CDN Stack (Zero-Install Output)
| Library | Version | Purpose |
| :--- | :--- | :--- |
| **Google Fonts** | CDN | `Inter`, `Instrument Serif`, `JetBrains Mono` |
| **Lucide Icons** | `0.469.0` (pinned) | Crisp SVG icons including `github` and `linkedin` brand icons |
| **GSAP + ScrollTrigger** | `3.15.1` | Smooth entrance & scroll-reveal animations respecting `prefers-reduced-motion` |

### Backend (`/backend`)
| Technology | Version / Package | Purpose |
| :--- | :--- | :--- |
| **Python** | `3.11+` | Backend runtime |
| **FastAPI** | `0.165.1` | Async REST + SSE streaming API framework |
| **Uvicorn** | `0.55.0` | ASGI server |
| **Pydantic v2** | `2.14.4` | Request/response, roadmap, portfolio, and application schema validation |
| **LangGraph** | `1.3.4` | 6-node stateful agent orchestration (`StateGraph`) |
| **google-genai** | `3.7.0` | Two-tier Gemini LLM (`MODEL_FAST` / `MODEL_SMART`), streaming, vision, Google Search grounding |
| **groq** | `1.7.0` | Low-latency fallback LLM (`openai/gpt-oss-120b` → `llama-3.3-70b-versatile`) |
| **pypdf** | `7.4.1` | Selectable-text extraction and PDF encryption/validity checks |
| **Pillow** | `13.0.0` | Image format verification, integrity checks, and dimension validation |
| **ReportLab** | `5.1.3` | Pure-Python single-column A4 PDF generation across all 4 templates |
| **SlowAPI** | `0.1.10` | Per-endpoint IP rate limiting |
| **Upstash Redis** | `1.10.0` | Fault-tolerant REST-based L2 JSON cache |
| **Supabase Python / PyJWT** | `2.34.1` / `2.15.1` | JWKS JWT verification (`RS256`, `ES256`, `EdDSA`) for optional and required auth |
| **HTTPX** | `0.28.1` | Async HTTP client for Photon OSM autocomplete and Supabase PostgREST CRUD |
| **Loguru** | `0.8.0` | Structured JSON logging with timing, model routing, and cache-hit observability |
| **python-dotenv / python-multipart** | `1.2.4` / `0.0.34` | `.env` configuration and multipart file uploads |

### External Services
- **Google Gemini API** — Fast/Smart routing, SSE chat, synthesis, multimodal PDF/image & LinkedIn screenshot vision, structured roadmap & portfolio generation, Google Search grounding.
- **Groq API** — Automatic fallback provider for text, JSON, and streaming uptime.
- **Supabase** — Managed PostgreSQL with Row Level Security (RLS) and Email/Password authentication.
- **Upstash Redis** — Serverless HTTP Redis caching for job research queries.
- **Photon OpenStreetMap API** (`photon.komoot.io`) — Free, key-less worldwide location autocomplete.

---

## API Reference

All endpoints are served from FastAPI (`backend/main.py`) with per-IP rate limiting via `slowapi`. Routes marked **Optional JWT** allow guest access when no `Authorization: Bearer <token>` header is sent; routes marked **Required JWT** enforce `require_user`.

| Method | Endpoint | Rate Limit | Auth | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/health` | — | Public | Readiness and uptime check (`{"status": "ok"}`). |
| `POST` | `/api/v1/chat` | `20/min` | Optional JWT | Runs the 6-node LangGraph workflow for one turn (supports `active_tool` and optional base64 `image_data` / `mime_type`). Returns `ChatResponse` including optional `roadmap_data` and `jobs`. |
| `POST` | `/api/v1/chat/stream` | `20/min` | Optional JWT | Streams SSE events (`status`, `delta`, `done`, `error`) and emits the final structured `ChatResponse` payload on `done`. |
| `POST` | `/api/v1/parse-pdf` | `10/min` | Optional JWT | Parses uploaded **PDF, PNG, JPG, JPEG, or WebP** resumes (≤ 5 MB) via `pypdf` + automatic Gemini multimodal fallback. |
| `POST` | `/api/v1/export-pdf` | `15/min` | Optional JWT | Generates and streams an ATS-safe single-column A4 PDF via ReportLab (`classic`, `modern`, `minimal`, `executive`). |
| `POST` | `/api/v1/research-jobs` | `10/min` | Optional JWT | Returns strictly location-matched, tier-enforced job matches with skill-gap analysis and L1/L2 caching. |
| `GET` | `/api/v1/locations?q=...` | `30/min` | Public | Returns worldwide location suggestions from Photon OpenStreetMap API. |
| `POST` | `/api/portfolio/generate-files` | `10/min` | Optional JWT | Generates or iteratively edits a complete 3-file static portfolio (`index.html`, `styles.css`, `script.js`), honoring `custom_design_prompt`, `instructions`, `existing_files`, and `design_style`. |
| `GET` | `/api/applications` | `60/min` | Required JWT | Lists all job applications owned by the authenticated user (`created_at desc`). |
| `POST` | `/api/applications` | `30/min` | Required JWT | Creates a new job application (`201 Created`) scoped to `auth.uid()`. |
| `PATCH` | `/api/applications/{app_id}` | `60/min` | Required JWT | Partially updates status, notes, applied date, salary, URL, or details for an owned application. |
| `DELETE` | `/api/applications/{app_id}` | `30/min` | Required JWT | Deletes an application owned by the authenticated user. |

---

## Project Structure

```text
CORA/
├── backend/
│   ├── graph/
│   │   ├── __init__.py
│   │   ├── state.py                # CoraState TypedDict, Toolkit/template/action types, trim_messages()
│   │   └── workflow.py             # 6-node LangGraph StateGraph & Toolkit system prompts
│   ├── services/
│   │   ├── __init__.py
│   │   ├── applications.py         # Supabase PostgREST CRUD service for Job Application Tracker
│   │   ├── auth.py                 # JWKS JWT verification (get_optional_user / require_user)
│   │   ├── cache.py                # Fault-tolerant Upstash Redis REST JSON cache
│   │   ├── career_roadmap.py       # Pydantic schema & structured Career Roadmap generator
│   │   ├── job_researcher.py       # Strict city gating, company tiers, multi-board links, L1 TTL cache
│   │   ├── llm.py                  # Two-tier Gemini (Fast/Smart) + Groq fallback wrapper
│   │   ├── pdf_exporter.py         # ReportLab single-column A4 PDF generator (4 templates)
│   │   ├── pdf_parser.py           # pypdf + Pillow validation + Gemini multimodal fallback parser
│   │   ├── portfolio_generator.py  # 3-file static portfolio generator (CDN/GSAP, custom prompt priority)
│   │   └── resume_schema.py        # Shared ResumeDocument shape & bullet normalization helpers
│   ├── .env.example                # Backend environment variable template
│   ├── __init__.py
│   ├── main.py                     # FastAPI entrypoint, 12 endpoints, CORS, rate limiting, logging
│   ├── requirements.txt            # Pinned Python dependencies
│   └── supabase_schema.sql         # PostgreSQL schema & RLS policies (4 tables)
├── docs/
│   └── cora-implementation-plan.pdf # Original implementation plan document
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── AuthForm.tsx                # Email/password Sign In & Sign Up form
│   │   │   ├── AuthGate.tsx                # Entry gate with "Continue as Guest"
│   │   │   ├── CareerRoadmapCard.tsx       # Interactive roadmap phases, checkboxes & progress bar
│   │   │   ├── CoPilotPane.tsx             # Streaming chat, Toolkit menu, screenshot upload, edit-resend
│   │   │   ├── CoraLogo.tsx                # Brand SVG mark
│   │   │   ├── DownloadMenu.tsx            # Keyboard-accessible PDF / PNG export dropdown
│   │   │   ├── JobApplicationTracker.tsx   # Application pipeline tracker, filters & add/edit modal
│   │   │   ├── Navbar.tsx                  # Top bar, ATS SCORE popover, account menu & auth modal
│   │   │   ├── PortfolioOnboardingCard.tsx # Resume confirmation or manual details + custom UI/UX prompt
│   │   │   ├── PortfolioWorkspace.tsx      # VS Code-style code tabs, syntax highlight, Explorer, iframe preview
│   │   │   └── ResumeBuilderPane.tsx       # Live A4 sheet, inline editing, 4 templates, Jobs & Portfolio tabs
│   │   ├── data/
│   │   │   └── mockCoraData.ts             # Starter/sample profile, text parser & playbook presets
│   │   ├── lib/
│   │   │   ├── atsScore.ts                 # Live Keywords/Formatting/Impact ATS scorer
│   │   │   ├── downloadZip.ts              # Zero-dependency CRC32 STORE ZIP builder
│   │   │   ├── exportResumePng.ts          # 2x A4 HTML5 Canvas 2D PNG renderer
│   │   │   ├── formatResumeText.tsx        # Safe Markdown **bold** segment parser/renderer
│   │   │   ├── jobApplications.ts          # REST API client + Guest Mode localStorage helpers
│   │   │   └── supabase.ts                 # Conditional Supabase browser client
│   │   ├── types/
│   │   │   └── cora.ts                     # Shared TypeScript interfaces
│   │   ├── App.tsx                         # Studio orchestration, SSE client, History/Library drawer
│   │   ├── index.css                       # Tailwind v4 theme tokens, animations & @media print rules
│   │   └── main.tsx                        # React root entrypoint
│   ├── .env.example                # Frontend environment variable template
│   ├── .gitignore
│   ├── .oxlintrc.json
│   ├── README.md                   # Frontend quick-reference
│   ├── index.html                  # Inline SVG favicon, title & Google Fonts
│   ├── package.json                # NPM scripts and dependencies
│   ├── tsconfig.json
│   ├── tsconfig.app.json
│   ├── tsconfig.node.json
│   └── vite.config.ts              # Vite + React + Tailwind v4 config
├── .gitignore
├── agents.md                       # Project constitution & design guidelines
└── README.md
```

---

## Local Setup & Installation

### Prerequisites
- **Python 3.11+**
- **Node.js 20+** and **npm**
- At least one LLM API key (**Gemini** or **Groq**; Gemini is recommended for vision, grounding, and portfolio generation)
- *(Optional)* **Supabase** project (for cloud auth, sync, and server-side Job Application Tracker CRUD)
- *(Optional)* **Upstash Redis** instance (for persistent L2 job-search caching)

### 1. Clone the repository
```bash
git clone https://github.com/Poovarasan-design/CORA.git
cd CORA
```

### 2. Configure & Run the Backend (FastAPI)

**Windows (PowerShell):**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit backend/.env with your API keys
uvicorn main:app --reload --port 8000
```

**macOS / Linux:**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit backend/.env with your API keys
uvicorn main:app --reload --port 8000
```

Verify the backend is running at `http://localhost:8000/health` (interactive OpenAPI docs at `http://localhost:8000/docs`).

### 3. Configure & Run the Frontend (React + Vite)

In a separate terminal:
```bash
cd frontend
npm install
cp .env.example .env   # Windows PowerShell: Copy-Item .env.example .env
# Edit frontend/.env (defaults to http://localhost:8000)
npm run dev
```

Open `http://localhost:5173`. Sign in (when Supabase is configured) or click **Continue as Guest** to start immediately with `localStorage` persistence.

### 4. Useful Frontend Scripts
```bash
npm run build   # Type-check with TypeScript and build production bundle
npm run lint    # Run oxlint checks
npm run preview # Preview the production build locally
```

---

## Environment Variables

> **Never commit `.env` files or API keys.** `.env`, `.env.*` (except `.env.example`), and `required_api.txt` are excluded in `.gitignore`.

### Backend (`backend/.env`)

| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | Recommended | — | Google Gemini API key (primary LLM, vision, LinkedIn screenshot audit, Google Search grounding, portfolio generator) |
| `GROQ_API_KEY` | Recommended | — | Groq API key (automatic fallback LLM for text, JSON, and streaming) |
| `GEMINI_FAST_MODEL` | Optional | `gemini-3.5-flash-lite` | Fast model for routing, mentor chat, synthesis, job research, and retry fallback |
| `GEMINI_SMART_MODEL` | Optional | `gemini-3.8-flash` | Smart model for Cover Letter, LinkedIn Optimizer, Career Roadmap, Portfolio Workspace, and vision calls |
| `GEMINI_QUESTION_MODEL` | Optional | `GEMINI_FAST_MODEL` | Default model alias for router/chat helpers |
| `GEMINI_REWRITE_MODEL` | Optional | `GEMINI_FAST_MODEL` | Default model alias for synthesis/grounded/parser helpers |
| `GROQ_MODEL` | Optional | `openai/gpt-oss-120b` | Primary Groq fallback model (falls back next to `llama-3.3-70b-versatile`) |
| `ENABLE_JOB_SEARCH_GROUNDING` | Optional | `true` | Enables Gemini Google Search grounding for verified direct apply URLs |
| `ALLOWED_ORIGINS` | Optional | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated CORS allowed origins |
| `SUPABASE_URL` | Optional | — | Enables JWKS JWT verification and PostgREST Job Application Tracker API |
| `SUPABASE_ANON_KEY` | Optional | — | Supabase project anon key (sent with the caller's Bearer JWT so RLS applies) |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional | — | Reserved server-side Supabase key (never expose to frontend) |
| `UPSTASH_REDIS_REST_URL` | Optional | — | Enables Upstash Redis L2 job-search caching |
| `UPSTASH_REDIS_REST_TOKEN` | Optional | — | Upstash Redis REST authentication token |

### Frontend (`frontend/.env`)

| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `VITE_API_URL` | Optional | `http://localhost:8000` | Base URL of the FastAPI backend |
| `VITE_SUPABASE_URL` | Optional | — | Supabase project URL for authentication and cloud sync |
| `VITE_SUPABASE_ANON_KEY` | Optional | — | Public Supabase anon key (safe with RLS enabled) |

---

## Database Schema (Supabase + RLS)

Run [`backend/supabase_schema.sql`](backend/supabase_schema.sql) in the Supabase SQL Editor to create all 4 tables, indexes, and strict per-user Row Level Security policies:

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| **`public.sessions`** | `id`, `user_id`, `title`, `messages` (JSONB), `resume_json` (JSONB), `verified_facts` (JSONB), `updated_at` | Stores conversational resume sessions, indexed by `(user_id, updated_at desc)` |
| **`public.library_items`** | `id`, `user_id`, `title`, `subtitle`, `resume_json` (JSONB), `verified_facts` (JSONB), `source` (`'generated' \| 'uploaded_pdf'`), `updated_at` | Stores saved generated resumes and uploaded PDF/image extracts |
| **`public.career_roadmaps`** | `id`, `user_id`, `target_role`, `roadmap_data` (JSONB), `completed_task_ids` (JSONB), `updated_at` | Stores generated Career Roadmaps and interactive checklist progress |
| **`public.job_applications`** | `id`, `user_id`, `company`, `role`, `location`, `job_url`, `status` (`'Saved' \| 'Applied' \| 'Interview' \| 'Offer' \| 'Rejected'`), `applied_date`, `salary`, `notes`, `created_at`, `updated_at` | Powers the Job Application Tracker API (`/api/applications`) |

- **Row Level Security (RLS):** Every table enforces `SELECT`, `INSERT`, `UPDATE`, and `DELETE` policies strictly scoped to `auth.uid() = user_id`.

---

## Client-Side Storage (Guest Mode)

When signed out (or when Supabase is unconfigured), CORA stores workspace state locally in the browser:

| Key | Purpose |
| :--- | :--- |
| `cora.chat_history.v1` | Saved chat sessions and associated resume drafts |
| `cora.library_items.v1` | Saved generated resumes and uploaded PDF/image extracts |
| `cora.career_roadmaps.v1` | Generated Career Roadmaps and completed task IDs |
| `cora.portfolio_files.v1` | Generated 3-file static portfolio (`index.html`, `styles.css`, `script.js`) |
| `cora.portfolio_messages.v1` | Portfolio Workspace side-chat editing history |
| `cora.resume_template.v1` | Selected resume template (`classic`, `modern`, `minimal`, `executive`) |
| `cora_job_applications` | Tracked job applications in Guest Mode |

---

## Design System & Accessibility

CORA follows a restrained, **Minimalist Paper Studio** aesthetic:

| Token | Value | Usage |
| :--- | :--- | :--- |
| **Warm Paper (`--color-paper`)** | `#FAF9F6` | App shell, navbar, calm workspace background |
| **Sand (`--color-sand`)** | `#F3EFEA` | Preview frame behind the A4 sheet |
| **Deep Slate (`--color-slate-deep`)** | `#0F172A` | Primary headings, active controls, user actions |
| **Electric Indigo (`--color-indigo-electric`)** | `#4F46E5` | Primary actions, Modern template accent, progress & focus highlights |
| **Verified Emerald (`--color-emerald-verified`)** | `#10B981` | Verified facts, `ATS-Safe` badge, matching skills, completed roadmap tasks |

- **Accessibility & Polish:** Keyboard-navigable tabs, radio groups, dropdown menus, and location combobox (`role="combobox"` / `aria-activedescendant`), focus-visible rings, live status announcements (`aria-live="polite"`), accessible modal dialogs, and full `@media (prefers-reduced-motion: reduce)` support.

---

## Security & Reliability Guardrails

- **Rate Limiting:** Per-IP limits enforced across chat, parsing, export, job research, autocomplete, portfolio generation, and applications CRUD via `slowapi`.
- **Upload & Image Validation:** Enforces 5 MB limit, `%PDF-` magic-byte checks, encrypted/corrupt PDF handling, MIME/extension allowlists, base64 validation for chat attachments, and Pillow image integrity + minimum dimensions (`≥ 32×32px`).
- **Strict Auth Boundary:** Validates Supabase Bearer tokens via cached JWKS keys (`lifespan=3600s`, `RS256`/`ES256`/`EdDSA`). Read/write CRUD routes under `/api/applications` require valid authentication (`require_user`) and forward the caller's token under RLS.
- **Safe Rendering & Sandboxing:** Escapes dynamic text for ReportLab XML, validates `http://`/`https://` job URLs on both frontend and backend, renders Markdown without `dangerouslySetInnerHTML`, and previews generated portfolios inside `<iframe sandbox="allow-scripts">`.
- **Fault-Tolerant Fallbacks:** Redis outages, Photon timeouts, Gemini rate limits, or incomplete portfolio generations degrade cleanly with targeted retries instead of crashing the studio.

---

## Local Hardware & Dev Philosophy

CORA is engineered to run smoothly on everyday laptops (including older hardware like an HP Pavilion g6):
- **No Docker Desktop** required locally.
- **No local PostgreSQL or Redis** daemons—connects to cloud URLs or degrades gracefully to guest/in-memory mode.
- **No GTK / WeasyPrint** dependency headaches on Windows—PDF export uses clean browser `@media print` A4 stylesheets on the frontend and pure-Python **ReportLab** on the backend.

---

## Documentation

- [`agents.md`](agents.md) — Project constitution, zero-hallucination rules, and design standards.
- [`docs/cora-implementation-plan.pdf`](docs/cora-implementation-plan.pdf) — Original CORA implementation plan.
- [`frontend/README.md`](frontend/README.md) — Frontend quick-reference and scripts.
