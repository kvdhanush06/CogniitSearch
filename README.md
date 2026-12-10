# CogniitSearch

## Short Description

CogniitSearch retrieves web sources and streams citation-backed answers, organizing research in conversations, projects, collections, and saved query templates.

## Main Features

- Built a retrieval pipeline with **3 BullMQ workflow queues** for search, crawling, and answer generation, with retry handling.
- Implemented Redis caching with a **1-hour search TTL** and **24-hour context TTL**, alongside query rewriting, streamed answers, citation checks, and multi-turn research workflows.
- Organize multi-turn research in conversations, projects, collections, and saved query templates.

## Project Layout

~~~
backend/
├── src/
│   ├── config/              Runtime configuration
│   ├── integrations/        External service integrations
│   ├── queues/              Queue setup and jobs
│   ├── routes/              API routes
│   ├── services/            Application services
│   └── workers/             Background workers
└── Dockerfile
frontend/
├── src/
│   ├── components/          React components
│   ├── pages/               Application pages
│   ├── routes/              Frontend routes
│   └── store/               Client state
├── Dockerfile
└── nginx.conf
supabase/migrations/          Database schema migrations
~~~

## Local Development

Requirements: Node.js 24 or later, Redis, a Supabase project with the migrations applied, and Groq and Tinyfish credentials.

In one PowerShell terminal, configure and start the backend:

~~~powershell
Set-Location backend
Copy-Item .env.example .env
npm ci
npm run dev
~~~

In a second terminal, configure and start the frontend:

~~~powershell
Set-Location frontend
Copy-Item .env.example .env
npm ci
npm run dev
~~~

Set provider, Redis, and Supabase values in backend/.env. Set public frontend values in frontend/.env. Keep private credentials in the backend environment only.

## Production Builds

Build each application from its own directory:

~~~sh
cd backend
npm ci
npm run build
npm start
~~~

~~~sh
cd frontend
npm ci
npm run build
~~~

The backend worker process is started separately with npm run start:workers. The frontend production image uses Nginx to serve the built static application and proxy API requests.

## License

MIT. See the LICENSE file.

## Live Links

- Hosted app: [cogniitsearch.allkvd.dev](https://cogniitsearch.allkvd.dev/)

## Creator

- GitHub: [kvdhanush06](https://github.com/kvdhanush06)
- Personal portfolio: [portfolio.allkvd.dev](https://portfolio.allkvd.dev/)
- AllKVD landing page: [allkvd.dev](https://allkvd.dev/)
