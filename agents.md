# CORA — Project Constitution & Always-On Rules

## 1. Product Identity & Core Philosophy
- **Name:** CORA (Context-Oriented Resume Architect)
- **Tagline:** "Get interviewed first. Hired second."
- **Zero-Hallucination Rule (CRITICAL):** Never allow the AI rewriter to invent metrics, tools, percentages, or claims not explicitly verified by the user's interview answers or uploaded resume. Every generated bullet must trace back to a verified user fact (`fact_locked: true`).
- **Workflow:** Intent Intake (Role + Company Playbook + Optional PDF) -> 3 to 5 Micro-Questions with clickable suggestion chips -> Fact-Locked XYZ Bullet Synthesis -> Live Split-Screen Preview (Page View + ATS X-Ray).

## 2. Approved ₹0 Tech Stack
- **Frontend (`/frontend`):** React, Vite, TypeScript, Tailwind CSS, Lucide Icons.
- **Backend (`/backend`):** Python 3.11+, FastAPI, Pydantic v2, `google-genai` (Gemini Free Tier), `groq` (Llama-3.3 fallback), `pymupdf` (`fitz` for ATS X-Ray text extraction), `slowapi`.
- **Database & Auth:** Supabase (PostgreSQL + RLS + Google OAuth).
- **Cache & Rate Limiting:** Upstash Redis.

## 3. UI/UX Design Tokens (Minimalist Paper Studio)
- **Mature Executive Aesthetic Only (CRITICAL):** Never use glowing dots, bouncy animations, bloated rounded-full pills, emoji icons, or toy-like gradients. Use crisp `rounded-md` / `rounded-lg` corners, `1px` hairline borders, and restrained Linear/Stripe typography.
- **Background:** Warm Off-White (`#FAF9F6`)
- **Primary Text:** Deep Slate (`#0F172A`)
- **Primary Accent:** Electric Indigo (`#4F46E5`)
- **Verified / ATS-Safe Badges:** Emerald Green (`#10B981`)
- **Layout (LOCKED — Full-Viewport 2-Card Studio):** Never revert to a multi-step wizard, top `1 -> 2 -> 3` stepper, or quiz-style `Question X of 4` form. Lock the outer app shell to `h-screen flex flex-col overflow-hidden` (`print:h-auto print:overflow-visible`) on `#FAF9F6` so the browser window itself never scrolls:
  - **Top Navbar (`Navbar.tsx`):** Fixed `56px` (`h-14 shrink-0`) with a `1px solid #E2E8F0` bottom border on `#FAF9F6`. Left = `CORA` wordmark (`font-semibold tracking-tight text-lg text-[#0F172A]`) + subtle vertical divider + `Resume Architect` (`text-xs font-medium text-slate-500`); Right = low-profile `Sign in with Google` button when signed out, or `28px` (`w-7 h-7`) sharp monogram button (`rounded-md bg-slate-900`) opening a flat dropdown menu (`New Session`, `Sign out`) when signed in.
  - **Main Grid (`flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-6`):**
    - **Left Card (`Session`):** `flex flex-col h-full min-h-0 overflow-hidden` white `#FFFFFF` rounded-2xl card (`1px solid #E5E7EB`). Ultra-minimal pinned header (`h-12 border-b border-slate-200`, `Session` `text-xs font-medium text-slate-500` on the left + `Reset / Clear chat` icon button on the right; no `"CORA Co-Pilot"` branding, no model-status badges, no hardcoded company playbook dropdowns). **Gemini-Style Zero-State Welcome Screen (CRITICAL):** Never auto-send a bot message on load; when `messages.length === 0`, render the centered editorial empty state (`"Where should we start?"` + 3 starter cards: `Build from scratch`, `Tailor for target company`, `Load sample student profile`). Conversational thread renders left-aligned editorial assistant text paired with an uppercase `24px` `C` monogram (`bg-slate-900`) and optional restrained emerald status lines / 2–3 subtle follow-up pills, plus right-aligned softened user bubbles (`bg-slate-100 text-slate-900 border border-slate-200`). Pinned bottom composer (`rounded-lg border border-slate-300 focus-within:border-slate-900 bg-white p-2.5`, `Enter` to send, `Shift+Enter` for newline) features an interactive `+` attachment popover menu (`Upload Resume PDF` with removable composer pill, `Paste Resume Text` inline modal, `Load Sample Draft`).
    - **Right Card (`Resume Builder`):** `flex flex-col h-full min-h-0 overflow-hidden` white `#FFFFFF` rounded-2xl card (`1px solid #E5E7EB`). Pinned header (`Resume Builder` + `Download ATS-Safe PDF` `#4F46E5` button, muted/disabled when zero verified bullets exist) and underlined `Page View` / `ATS X-Ray` tabs, with an independently scrollable `#F3EFEA` preview frame (`flex-1 overflow-y-auto p-3 sm:p-4`) holding the crisp white single-column A4 sheet (muted `text-slate-300` placeholders for unfilled name/contact fields, honest `✓ Fact-Locked` badges shown only when a section has verified entries and `"No verified entries yet"` when empty) or raw monospace ATS X-Ray stream (`[PARSED OK]`).

## 4. Hardware & Local Dev Constraints (HP Pavilion g6)
- NEVER install or run Docker Desktop locally.
- NEVER run local PostgreSQL or Redis instances; connect via cloud `.env` URLs.
- Keep `WeasyPrint` out of local Windows/OS execution if GTK dependencies are missing; reserve `WeasyPrint` for the production cloud `Dockerfile` and use clean HTML/print preview locally.
- Never commit `.env` files or expose API keys in frontend code.