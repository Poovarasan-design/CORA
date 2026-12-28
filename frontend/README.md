# CORA Frontend

React 19 + TypeScript + Vite + Tailwind CSS v4 studio UI for **CORA (Context-Oriented Resume Architect)**.

For full architecture, features, API reference, environment setup, and database schema, see the root [`README.md`](../README.md).

## Setup & Scripts

```bash
npm install
cp .env.example .env   # Windows PowerShell: Copy-Item .env.example .env
npm run dev            # Start Vite dev server at http://localhost:5173
```

| Script | Description |
| :--- | :--- |
| `npm run dev` | Start local development server with HMR |
| `npm run build` | Type-check (`tsc -b`) and build production bundle (`vite build`) |
| `npm run lint` | Run Oxlint checks |
| `npm run preview` | Preview the built bundle locally |
