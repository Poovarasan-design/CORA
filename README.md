# CORA — Context-Oriented Resume Architect

> **"Get interviewed first. Hired second."**

CORA is a full-stack, zero-hallucination AI resume architect and career co-pilot. It pairs a conversational mentor with a live, single-column A4 resume studio, real-time ATS scoring, multimodal resume parsing, multi-template exports, and exact-location job matching—built end-to-end on a lightweight, ₹0-friendly cloud stack.

Every generated or refined bullet point traces strictly back to a verified fact shared in chat, parsed from an uploaded file, or edited directly by the user (`isLiveVerified: true`, `sourceFact`).

---

## Table of Contents

- [Core Features](#core-features)
- [Special Features & What Makes CORA Different](#special-features--what-makes-cora-different)
- [System Architecture](#system-architecture)
- [Tech Stack & Technologies Used](#tech-stack--technologies-used)
- [API Reference](#api-reference)
- [Project Structure](#project-structure)
- [Local Setup & Installation](#local-setup--installation)
- [Environment Variables](#environment-variables)
- [Database Schema (Supabase + RLS)](#database-schema-supabase--rls)
- [Design System & Accessibility](#design-system--accessibility)
- [Security & Reliability Guardrails](#security--reliability-guardrails)
- [Local Hardware & Dev Philosophy](#local-hardware--dev-philosophy)

---

## Core Features

### Conversational Resume Architect
- **Streaming Co-Pilot Chat:** Real-time Server-Sent Events (`SSE`) streaming via `POST /api/v1/chat/stream` with live step-by-step progress indicators (`Updating your resume...`, `Polishing wording...`, `Searching exact-location openings...`, `Switching template...`).
- **Second-Person Peer Mentor:** Guides users naturally step by step (target role & summary → skills → projects → experience & education → bullet refinement & job search) without dead-end replies or robotic phrasing.
- **Message Actions:** Copy any message, edit and resend previous user turns, and click suggested follow-up chips to accelerate drafting.
- **Multiple Input Paths:** Start from scratch, click a starter prompt, upload a PDF or resume image, paste raw resume text through a dedicated modal, or load a built-in sample student profile.

### Live Split-Screen Studio
- **Desktop:** Full-viewport 2-pane workspace (`Session` on the left, `Resume Builder` on the right) with independent scrolling so the browser shell stays locked and clean.
- **Mobile & Tablet:** Responsive `Chat` / `Resume` tab switcher with an unseen-update indicator dot when CORA modifies the resume while the user is reading chat.
- **Section Highlighting:** Automatically pulses and highlights whichever resume section (`summary`, `skills`, `experience`, `projects`, `education`) was just updated.

### Direct Inline Editing & Live Formatting
- Click any field directly on the A4 preview sheet—name, headline, email, phone, location, links, summary, skill categories/items, experience/project entries, education, and bullets—to edit inline.
- Supports restrained Markdown bold (`**...**`) rendering for quantified metrics and core technologies across the live preview, PNG export, and server-side ReportLab PDF export.

### 4 ATS-Safe Single-Column Templates
Switch visually with the template toolbar **or** by asking CORA in plain English (e.g., *"make it modern"*, *"switch to executive"*, *"try another layout"*):

| Template | Visual Style | Typography |
| :--- | :--- | :--- |
| **Classic** | Balanced, traditional single-column layout with crisp slate rules | Plus Jakarta Sans / Inter (`Helvetica` in PDF) |
| **Modern** | Electric Indigo (`#4F46E5`) top accent bar, indigo section titles, and styled skill tags | Inter (`Helvetica` in PDF) |
| **Minimal** | Extra whitespace, generous margins, and letter-spaced light headings | Inter (`Helvetica` in PDF) |
| **Executive** | Centered formal header with double horizontal rule and serif hierarchy | Instrument Serif / Georgia (`Times-Roman` in PDF) |

### Multimodal Resume Parsing
- Accepts **PDF** (`.pdf`), **PNG**, **JPG/JPEG**, and **WebP** files up to **5 MB** via `POST /api/v1/parse-pdf`.
- Extracts structured candidate profile, contact links, skills, experience, projects, education, and fact-locked bullets directly into the live workspace with an immediate critique and next-step suggestions.

### Live ATS Score Breakdown
- Always-visible `ATS SCORE` badge in the top bar (and mobile sub-header) with a hover/click breakdown popover.
- Computes an overall score (0–100) weighted across:
  - **Keywords (40%):** Headline, summary depth, and skill coverage.
  - **Formatting (35%):** Single-column safety plus contact/links/section completeness.
  - **Impact (25%):** Bullet count, strong action-verb usage, and quantified metrics.
- Labels profiles honestly as `Strong Match` (≥ 80), `Good Fit` (≥ 60), `Needs Impact` (≥ 35), or `Getting Started` (< 35).

### Integrated Job Research & Matching
- Built-in **Jobs** tab next to **Page View**, searchable directly from the UI or via chat (e.g., *"find frontend developer jobs in Chennai"*).
- **Rich Filters:** Role/keywords, worldwide location autocomplete, company tiers (`Tier-1 / MNC`, `Tier-2 / Mid-size`, `Tier-3 / Local & SME`, `Startups`), work mode (`Remote`, `Hybrid`, `On-site`), experience level (`Intern`, `Fresher / Entry-level`, `0–2 yrs`, `2–5 yrs`, `Senior`), and job type (`Full-time`, `Part-time`, `Internship`, `Contract`).
- **Match Analysis Cards:** Displays match percentage, concise fit rationale, matching skills from the user's resume, and missing skill gaps (`+ skill`).
- **One-Click Resume Tailoring:** Clicking **Tailor Resume** on any job card sends the role context, matching skills, and missing skills straight to chat so CORA asks about any verified experience before weaving it in.

### Multi-Format Export
- **ATS-Safe PDF (`.pdf`):**
  - **Client-side:** Uses the browser's vector print engine (`window.print()`) with dedicated `@media print` / `@page { size: A4; margin: 0; }` CSS rules to produce selectable-text A4 PDFs with sanitized candidate filenames.
  - **Server-side API:** `POST /api/v1/export-pdf` builds a single-column A4 PDF via **ReportLab** mirroring all 4 templates.
- **High-Res PNG Snapshot (`.png`):** Custom 2× A4 HTML5 Canvas 2D renderer (`1588px` wide × dynamic height) exports crisp shareable images without third-party screenshot dependencies.

### Auth, Guest Mode & Library Drawer
- **Supabase Email/Password Auth:** Full Sign In / Sign Up flow with cloud sync across devices for chat sessions (`sessions`) and saved/uploaded resumes (`library_items`).
- **Guest Mode:** Start immediately without creating an account; chats, library items, and selected template persist locally in `localStorage`.
- **Slide-Over Menu & Library Drawer:** Manage chat history, reopen or delete saved resumes/uploaded files, and view desktop **hover previews** of Library items before opening them.

---

## Special Features & What Makes CORA Different

1. **Zero-Hallucination Fact-Locking Engine**
   - Every resume bullet stores a `sourceFact` referencing the user's actual statement alongside `isLiveVerified: true`.
   - Prompts explicitly prohibit inventing metrics, percentages, user counts, tools, companies, or degrees.
   - Section-isolated merging (`_merge_section_update` in `backend/graph/workflow.py`) ensures updating one section (e.g., `skills` or `projects`) never overwrites or corrupts unrelated sections or their bullets.

2. **Intelligent 5-Node LangGraph Workflow with Fast-Path Routing & Chaining**
   - Compiled once at FastAPI startup (`StateGraph(CoraState)`): `router` → `chat_node` | `synthesize_node` | `job_researcher_node` | `template_node`.
   - **Zero-latency fast path:** Deterministic regex/phrase rules handle greetings, thank-yous, simple template switches, and pure job-search commands without burning an LLM call.
   - **Multi-turn intent memory & compound chaining:** If a user asks for jobs before providing skills, CORA sets `pending_action = "job_researcher"`. When the user replies with skills—or provides skills and asks for jobs in a single message—CORA chains `synthesize_node` → `job_researcher_node` automatically in one turn.

3. **Instant Primary → Fallback Multi-Model Resilience (Free-Tier Ready)**
   - Primary LLM calls run via `google-genai` (Gemini Flash) with a 10-second timeout and `attempts=1` (zero wasted retry stalls).
   - On timeout, error, or rate limit, calls fail over seamlessly to **Groq** (`openai/gpt-oss-120b` → `llama-3.3-70b-versatile`) for both structured JSON generation and real-time SSE text streaming.
   - If all LLMs are unreachable, the router falls back to deterministic heuristic classification so the app degrades gracefully instead of crashing.

4. **Hybrid Text + Multimodal PDF Ingestion**
   - Uploaded PDFs are first inspected with `pypdf`. If extracted text fails quality checks (`< 80` non-whitespace characters or `< 55%` alphanumeric ratio—typical of scanned, image-based, or multi-column Canva/graphic PDFs), CORA automatically escalates the PDF to **Gemini multimodal vision** to read it accurately.
   - Uploaded images are validated via Pillow (`format`, corruption check, and minimum dimensions ≥ `32×32px`) before extraction, and non-resume images/documents are cleanly rejected.

5. **Strict Anti-Hallucination Job Research & Multi-Board Link Verification**
   - **Hard Location Gating:** When a specific city is searched (with `work_mode != "remote"`), CORA rejects results from other cities using normalized regional maps and Indian city alias groups (e.g., Bengaluru/Bangalore, Chennai/Madras, Gurugram/Gurgaon, Kochi/Cochin, Thiruvananthapuram/Trivandrum) rather than silently substituting another city.
   - **True Company-Tier Enforcement:** A curated Big Tech / IT MNC / unicorn filter prevents brands like Google, Amazon, TCS, Infosys, Zoho, Razorpay, or Swiggy from ever being misclassified as `Startup` or `Tier-3 / Local`.
   - **Zero Fake Apply URLs:** A link only gets the `"Direct"` badge if Gemini's `grounding_metadata` explicitly returned that exact URL. Otherwise, CORA constructs clean, filter-aware search URLs rotated across **LinkedIn**, **Naukri**, **Internshala**, regional **Indeed** domains (`in`, `uk`, `ae`, `ca`, `au`, `sg`, `de`, `www`), and **Wellfound**.
   - **Two-Tier Deterministic Caching:** Combines a bounded L1 in-memory TTL cache (15 min, 256 entries) with an L2 **Upstash Redis** cache (30 min) keyed by a SHA-256 fingerprint of `(role, location, company_types, work_mode, experience, job_type, resume_fingerprint)`.

6. **Worldwide Live City Autocomplete**
   - `GET /api/v1/locations` proxies the **Photon OpenStreetMap API** with debouncing, request cancellation (`AbortController`), keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), and a built-in `Remote` option—no paid Google Places key required.

7. **Client-Side Canvas PNG Export + Server-Side ReportLab PDF Mirror**
   - Dual rendering pipelines keep exported PNG snapshots and ATS-safe single-column PDFs visually aligned across all 4 templates without relying on headless browsers, GTK, or WeasyPrint locally.

8. **No-Docker, Lightweight Local Development**
   - Runs cleanly on modest laptops (zero Docker Desktop, local PostgreSQL, or local Redis required). Optional Supabase Auth and Upstash Redis degrade gracefully when unconfigured in local development.

---

## System Architecture

```mermaid
flowchart LR
    U["User Browser (React 19 + Vite)"] -->|"SSE / REST"| API["FastAPI Backend + SlowAPI"]
    U -->|"Auth & RLS Sync"| SB["Supabase (Auth + PostgreSQL)"]
    U -->|"Guest Fallback"| LS["Browser localStorage"]

    API -->|"JWKS JWT Check"| SB
    API -->|"Location Autocomplete"| OSM["Photon OpenStreetMap API"]
    API -->|"PDF / Image Parse"| PARSER["pypdf + Pillow + Gemini Vision"]
    API -->|"Server-Side PDF"| RL["ReportLab A4 Exporter"]
    API -->|"L1 Memory + L2 Cache"| RD["Upstash Redis"]

    API --> LG["LangGraph StateGraph (5 Nodes)"]
    LG --> R["router_node (Fast-Path + LLM)"]
    R --> C["chat_node (SSE Stream)"]
    R --> S["synthesize_node (Section-Isolated Merge)"]
    R --> J["job_researcher_node (Grounded + Strict Gates)"]
    R --> T["template_node (Classic / Modern / Minimal / Executive)"]
    S -->|"Compound / Pending Chain"| J

    C & S & J & R --> LLM["LLM Wrapper: Gemini (Primary) -> Groq (Fallback)"]
```

---

## Tech Stack & Technologies Used

### Frontend (`/frontend`)
| Technology | Version / Package | Purpose |
| :--- | :--- | :--- |
| **React** | `^19.3.1` | Component UI and interactive studio state |
| **TypeScript** | `~7.0.2` | End-to-end static typing across resume schema, jobs, and API payloads |
| **Vite** | `^8.4.0` | Dev server and production bundler |
| **Tailwind CSS** | `^4.3.5` (`@tailwindcss/vite`) | Design tokens, layout styling, and `@media print` A4 stylesheet |
| **Lucide React** | `^1.87.0` | Crisp, minimal executive iconography |
| **Supabase JS** | `^2.120.0` | Email/password authentication and cloud persistence (`sessions`, `library_items`) |
| **Oxlint** | `^1.94.0` | Fast linting |
| **HTML5 Canvas 2D** | Native Web API | High-resolution (2× A4) PNG resume export (`exportResumePng.ts`) |
| **Google Fonts** | Web Fonts | `Inter`, `Plus Jakarta Sans`, `Instrument Serif`, `JetBrains Mono` |

### Backend (`/backend`)
| Technology | Version / Package | Purpose |
| :--- | :--- | :--- |
| **Python** | `3.11+` | Backend runtime |
| **FastAPI** | `0.165.1` | Async REST + SSE streaming API framework |
| **Uvicorn** | `0.55.0` | ASGI server |
| **Pydantic v2** | `2.14.4` | Request/response schema validation |
| **LangGraph** | `1.3.4` | 5-node stateful agent orchestration (`StateGraph`) |
| **google-genai** | `3.7.0` | Primary Gemini Flash LLM, SSE streaming, multimodal vision, and Google Search grounding |
| **groq** | `1.7.0` | Low-latency fallback LLM (`openai/gpt-oss-120b` → `llama-3.3-70b-versatile`) |
| **pypdf** | `7.4.1` | Selectable-text extraction and PDF encryption/validity checks |
| **Pillow** | `13.0.0` | Image format verification, integrity checks, and dimension validation |
| **ReportLab** | `5.1.3` | Pure-Python single-column A4 PDF generation across all 4 templates |
| **SlowAPI** | `0.1.10` | Per-endpoint IP rate limiting |
| **Upstash Redis** | `1.10.0` | Fault-tolerant REST-based L2 JSON cache |
| **Supabase Python / PyJWT** | `2.34.1` / `2.15.1` | Optional JWT verification via project JWKS (`RS256`, `ES256`, `EdDSA`) |
| **HTTPX** | `0.28.1` | Async HTTP client for Photon OpenStreetMap autocomplete |
| **Loguru** | `0.8.0` | Structured JSON logging with timing and cache-hit observability |
| **python-dotenv / python-multipart** | `1.2.4` / `0.0.34` | `.env` configuration and multipart file uploads |

### External Services & Data Sources
- **Google Gemini API** — Routing, chat streaming, resume synthesis, multimodal PDF/image extraction, and Google Search grounding for job research.
- **Groq API** — Automatic fallback provider for resilient uptime.
- **Supabase** — Managed PostgreSQL database with Row Level Security (RLS) and authentication.
- **Upstash Redis** — Serverless HTTP Redis caching for job research queries.
- **Photon OpenStreetMap API** (`photon.komoot.io`) — Free, key-less worldwide city/region autocomplete.
- **Job Search Integrations** — Direct grounded URLs when verified, plus structured search URLs for LinkedIn, Naukri, Internshala, Indeed (regionalized), and Wellfound.

---

## API Reference

All endpoints are served from FastAPI (`backend/main.py`) with per-IP rate limiting via `slowapi` and optional Bearer JWT verification (`Authorization: Bearer <supabase_access_token>`).

| Method | Endpoint | Rate Limit | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | — | Readiness and uptime check (`{"status": "ok"}`). |
| `POST` | `/api/v1/chat` | `20/min` | Runs the full LangGraph workflow for one turn and returns a structured `ChatResponse` (reply, updated `resume_json`, `verified_facts`, `updated_section`, `action_taken`, `jobs`, `target_location`, `template`). |
| `POST` | `/api/v1/chat/stream` | `20/min` | Streams Server-Sent Events (`status`, `delta`, `done`, `error`) for conversational turns and emits the final structured `ChatResponse` on `done`. |
| `POST` | `/api/v1/parse-pdf` | `10/min` | Parses uploaded **PDF, PNG, JPG, JPEG, or WebP** resumes (≤ 5 MB) using `pypdf` + automatic Gemini multimodal fallback for scanned/graphic PDFs or images. |
| `POST` | `/api/v1/export-pdf` | `15/min` | Generates and streams an ATS-safe single-column A4 PDF via ReportLab using the requested template (`classic`, `modern`, `minimal`, `executive`). |
| `POST` | `/api/v1/research-jobs` | `10/min` | Returns up to 8 strictly location-matched, tier-enforced job matches with skill-gap analysis and L1/L2 caching. |
| `GET` | `/api/v1/locations?q=...` | `30/min` | Returns worldwide location suggestions from Photon OpenStreetMap API. |

---

## Project Structure

```text
CORA/
├── backend/
│   ├── graph/
│   │   ├── state.py            # CoraState TypedDict, template/section/action types, trim_messages()
│   │   └── workflow.py         # 5-node LangGraph StateGraph (router, chat, synthesize, jobs, template)
│   ├── services/
│   │   ├── auth.py             # Optional Supabase JWT verification via JWKS (PyJWT)
│   │   ├── cache.py            # Fault-tolerant Upstash Redis REST JSON cache
│   │   ├── job_researcher.py   # Strict city gating, company tiers, multi-board links, L1 TTL cache
│   │   ├── llm.py              # Gemini primary + Groq fallback wrapper (JSON, stream, grounded, vision)
│   │   ├── pdf_exporter.py     # ReportLab single-column A4 PDF generator (4 templates)
│   │   ├── pdf_parser.py       # pypdf + Pillow validation + Gemini multimodal fallback parser
│   │   └── resume_schema.py    # Shared ResumeDocument shape & bullet normalization helpers
│   ├── .env.example            # Backend environment variable template
│   ├── main.py                 # FastAPI entrypoint, endpoints, CORS, rate limiting, logging
│   ├── requirements.txt        # Pinned Python dependencies
│   └── supabase_schema.sql     # PostgreSQL tables & RLS policies for sessions & library_items
├── frontend/
│   ├── public/                 # Static assets
│   ├── src/
│   │   ├── components/
│   │   │   ├── AuthForm.tsx          # Email/password Sign In & Sign Up form
│   │   │   ├── AuthGate.tsx          # Entry gate with "Continue as Guest"
│   │   │   ├── CoPilotPane.tsx       # Chat thread, welcome state, composer, upload & paste modal
│   │   │   ├── CoraLogo.tsx          # Brand SVG mark
│   │   │   ├── DownloadMenu.tsx      # Keyboard-accessible PDF / PNG export dropdown
│   │   │   ├── Navbar.tsx            # Top bar, ATS SCORE popover, account menu & auth modal
│   │   │   └── ResumeBuilderPane.tsx # Live A4 sheet, inline editing, 4 templates, Jobs tab
│   │   ├── data/
│   │   │   └── mockCoraData.ts       # Starter/sample profile, text parser & company playbook presets
│   │   ├── lib/
│   │   │   ├── atsScore.ts           # Live Keywords/Formatting/Impact ATS scorer
│   │   │   ├── exportResumePng.ts    # 2x A4 HTML5 Canvas 2D PNG renderer
│   │   │   ├── formatResumeText.tsx  # Restrained Markdown **bold** segment parser/renderer
│   │   │   └── supabase.ts           # Conditional Supabase browser client
│   │   ├── types/
│   │   │   └── cora.ts               # Shared TypeScript interfaces
│   │   ├── App.tsx                   # Split-screen studio, SSE client, History/Library drawer
│   │   ├── index.css                 # Tailwind v4 theme tokens, animations & @media print rules
│   │   └── main.tsx                  # React root entrypoint
│   ├── .env.example            # Frontend environment variable template
│   ├── index.html              # Title, SVG favicon & Google Fonts imports
│   ├── package.json            # NPM scripts and dependencies
│   └── vite.config.ts          # Vite + React + Tailwind v4 config
├── .gitignore
├── agents.md                   # Project constitution & design guidelines
└── README.md
```

---

## Local Setup & Installation

### Prerequisites
- **Python 3.11+**
- **Node.js 20+** and **npm**
- At least one LLM API key (**Gemini** or **Groq**)
- *(Optional)* **Supabase** project (for cloud auth & sync) and **Upstash Redis** instance (for persistent job cache)

### 1. Clone the repository
```bash
git clone <your-repo-url>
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

Open `http://localhost:5173`. You can sign in (once Supabase is configured) or click **Continue as Guest** to start immediately with `localStorage` persistence.

### 4. Useful Frontend Scripts
```bash
npm run build   # Type-check with TypeScript and build production bundle
npm run lint    # Run oxlint checks
npm run preview # Preview the production build locally
```

---

## Environment Variables

> **Never commit `.env` files or API keys.** Both `.env` and `required_api.txt` are excluded in `.gitignore`.

### Backend (`backend/.env`)

| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | Recommended | — | Google Gemini API key (primary LLM, vision parser, Google Search grounding) |
| `GROQ_API_KEY` | Recommended | — | Groq API key (automatic fallback LLM for JSON & streaming) |
| `GEMINI_QUESTION_MODEL` | Optional | `gemini-2.5-flash` | Model used for intent routing and mentor chat |
| `GEMINI_REWRITE_MODEL` | Optional | `gemini-2.5-flash` | Model used for resume synthesis, parsing, and job research |
| `GROQ_MODEL` | Optional | `openai/gpt-oss-120b` | Primary Groq fallback model (falls back next to `llama-3.3-70b-versatile`) |
| `ENABLE_JOB_SEARCH_GROUNDING` | Optional | `true` | Enables Gemini Google Search grounding for verified direct apply URLs |
| `ALLOWED_ORIGINS` | Optional | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated CORS allowed origins |
| `SUPABASE_URL` | Optional | — | Enables JWKS JWT verification on API routes |
| `SUPABASE_ANON_KEY` | Optional | — | Supabase project anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional | — | Supabase service role key (server-side only; never expose to frontend) |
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

Run [`backend/supabase_schema.sql`](backend/supabase_schema.sql) in the Supabase SQL Editor to create the tables, indexes, and strict per-user Row Level Security policies:

- **`public.sessions`** — Stores chat sessions (`id`, `user_id`, `title`, `messages` JSONB, `resume_json` JSONB, `verified_facts` JSONB, `updated_at`), indexed by `(user_id, updated_at desc)`.
- **`public.library_items`** — Stores saved generated resumes and uploaded PDF/image extracts (`id`, `user_id`, `title`, `subtitle`, `resume_json` JSONB, `verified_facts` JSONB, `source` constrained to `'generated' | 'uploaded_pdf'`, `updated_at`), indexed by `(user_id, updated_at desc)`.
- **Row Level Security (RLS):** Both tables enforce `SELECT`, `INSERT`, `UPDATE`, and `DELETE` policies restricted strictly to `auth.uid() = user_id`.

---

## Design System & Accessibility

CORA follows a restrained, **Minimalist Paper Studio** aesthetic:

| Token | Value | Usage |
| :--- | :--- | :--- |
| **Warm Paper (`--color-paper`)** | `#FAF9F6` | App shell, navbar, calm background |
| **Sand (`--color-sand`)** | `#F3EFEA` | Preview frame behind the A4 sheet |
| **Deep Slate (`--color-slate-deep`)** | `#0F172A` | Primary headings, active controls, user actions |
| **Electric Indigo (`--color-indigo-electric`)** | `#4F46E5` | Primary download CTA, Modern template accent, focus highlights |
| **Verified Emerald (`--color-emerald-verified`)** | `#10B981` | Verified facts, `ATS-Safe` badge, matching skills, high ATS score |

- **Accessibility & Polish:** Keyboard-navigable tabs, radio groups, dropdown menus, and location combobox (`role="combobox"` / `aria-activedescendant`), focus-visible rings, live status announcements (`aria-live="polite"`), semantic modals (`<dialog>`), and full `@media (prefers-reduced-motion: reduce)` support.

---

## Security & Reliability Guardrails

- **Rate Limiting:** Per-IP limits enforced across chat, parsing, export, job research, and autocomplete endpoints via `slowapi`.
- **Upload Validation:** Enforces 5 MB limit, `%PDF-` magic-byte checks, encrypted/corrupt PDF handling, MIME/extension checks, and Pillow image integrity + minimum dimension verification (`≥ 32×32px`).
- **Safe Rendering & Links:** Escapes all dynamic text for ReportLab XML, rejects non-HTTP(S) job apply URLs on the frontend, and renders Markdown safely without `dangerouslySetInnerHTML`.
- **Optional Auth Verification:** Validates Supabase Bearer tokens via cached JWKS keys (`lifespan=3600s`) using `RS256`, `ES256`, or `EdDSA`, while allowing unauthenticated guest usage when no token is sent.
- **Fault-Tolerant Caching & Fallbacks:** Redis outages, Photon API timeouts, or Gemini rate limits degrade cleanly without breaking the workspace.

---

## Local Hardware & Dev Philosophy

CORA is engineered to run smoothly on everyday laptops (including older hardware like an HP Pavilion g6):
- **No Docker Desktop** required locally.
- **No local PostgreSQL or Redis** daemons—connects to cloud URLs or degrades gracefully to guest/in-memory mode.
- **No GTK / WeasyPrint** dependency headaches on Windows—PDF rendering uses clean browser `@media print` A4 stylesheets on the frontend and pure-Python **ReportLab** on the backend.
