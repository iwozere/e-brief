# e-brief

YouTube transcript summarizer and translator. Paste a YouTube URL, pick a pipeline (translate, summarize, or both), and get structured output in seconds.

Live at [brief.e-music.win](https://brief.e-music.win).

## Features

- Fetches closed captions directly from YouTube (no binary dependencies)
- Four pipeline modes: summarize only, translate only, summarize → translate, translate → summarize
- Streams status updates to the UI via SSE so you see progress in real time
- Gemini 2.5 Flash as the primary AI (free tier, 1M token context)
- Claude Haiku as automatic fallback if Gemini is unavailable
- Exponential backoff retry (up to 3 attempts per step)

## Stack

| Layer | Choice |
|---|---|
| Runtime | Node.js 20+ |
| Framework | Hono + @hono/node-server |
| Frontend | Vanilla JS, single HTML file |
| Primary AI | Gemini 2.5 Flash |
| Fallback AI | Claude Haiku |
| Language | TypeScript (no build step via tsx) |

## Getting started

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
# Fill in GEMINI_API_KEY and ANTHROPIC_API_KEY

# 3. Run dev server
npm run dev
# → http://localhost:3000
```

## Environment variables

| Variable | Description |
|---|---|
| `GEMINI_API_KEY` | Google AI Studio key (primary AI) |
| `ANTHROPIC_API_KEY` | Anthropic key (fallback AI) |
| `PORT` | Server port (default: 3000) |

## Project structure

```
src/
  server.ts      — Hono app, SSE streaming for /api/process
  captions.ts    — YouTube caption fetch
  ai.ts          — Gemini + Claude Haiku, runPipeline()
  retry.ts       — withRetry() using p-retry
  types.ts       — shared TypeScript types
public/
  index.html     — single-file frontend
docs/
  project-specification.md
```

## Scripts

| Command | Action |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm start` | Production server |
| `npm run build` | Type-check via tsc |
