# CogniitSearch

CogniitSearch is a research search application that retrieves web sources, streams answers with citations, and organizes research in conversations, projects, collections, and saved query templates.

## Requirements

- Node.js 24 or later
- Redis, configured through `backend/.env`
- A Supabase project with the migrations in `supabase/migrations/` applied in order
- Groq and Tinyfish credentials for model and search services

## Local development

In one PowerShell terminal, configure and start the backend:

```powershell
Set-Location backend
Copy-Item .env.example .env
npm ci
npm run dev
```

In a second terminal, configure and start the frontend:

```powershell
Set-Location frontend
Copy-Item .env.example .env
npm ci
npm run dev
```

Fill in the provider, Redis, and Supabase values in `backend/.env`. Set the public frontend values in `frontend/.env`. Keep private credentials in the backend environment only.

The backend API listens on port `4000` by default. Vite serves the frontend on port `5173` and sends API requests to the backend.

## Production builds

Run `npm run build` from `backend/` and `frontend/` to create their production outputs. The backend and frontend Dockerfiles describe their runtime images; `frontend/nginx.conf` configures static serving and API proxying.

## Project layout

- `backend/src/` contains the API, providers, retrieval pipeline, workers, and persistence layer.
- `frontend/src/` contains the browser application, research workspaces, and API client.
- `supabase/migrations/` contains the ordered database schema changes.
- `backend/.env.example` and `frontend/.env.example` list the application environment settings.
