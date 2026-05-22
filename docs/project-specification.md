# brief.e-music.win — Project Specification

## Overview

A single-page web application that accepts a YouTube URL, fetches its closed captions, and lets the user translate and/or summarize the content in a chosen order. Hosted at `brief.e-music.win`.

---

## Tech Stack Recommendation

### Why a single-file backend (Hono on Node.js)

| Concern | Choice | Reason |
|---|---|---|
| Runtime | Node.js 20+ | Broad ecosystem, yt-dlp bindings, easy deploy |
| Framework | **Hono** | Tiny (~14kb), fast, TypeScript-first, runs on Node/Bun/Cloudflare Workers |
| Frontend | Vanilla JS + single HTML file | No build step, instant deploy, zero framework overhead for this scope |
| AI (primary) | **Gemini 2.5 Flash** (Google AI Studio) | Free tier, 1M token context, excellent translation |
| AI (fallback) | **Claude Haiku** (Anthropic) | Cheap fallback if Gemini is overloaded (~$0.001/transcript) |
| Retry | `p-retry` | Exponential backoff, max 3 attempts per AI step |
| Captions | `youtube-caption-extractor` or direct `timedtext` API | No binary dependency, pure HTTP |
| Deploy | **Railway** or **Fly.io** | One-command deploy, free tier sufficient for MVP |

> **Why not Express?** Hono is a drop-in replacement that is faster and has better TypeScript ergonomics.  
> **Why not Next.js / Remix?** Overkill for a single page. No SSR needed, adds build complexity the agent doesn't need.  
> **Why not Cloudflare Workers?** Great future option, but YouTube caption fetch may need Node APIs; start on Railway, migrate later if needed.

### Project structure

```
brief/
├── src/
│   ├── server.ts          # Hono app — all routes
│   ├── captions.ts        # YouTube caption fetching logic
│   ├── ai.ts              # AI calls — Gemini primary, Claude Haiku fallback
│   ├── retry.ts           # p-retry wrapper with exponential backoff
│   └── types.ts           # Shared TypeScript types
├── public/
│   └── index.html         # Single-page UI (vanilla JS, no framework)
├── package.json
├── tsconfig.json
└── .env                   # GEMINI_API_KEY, ANTHROPIC_API_KEY
```

---

## API Routes

### `POST /api/process`

Main endpoint. Accepts a YouTube URL and a processing pipeline config.

**Request body:**
```json
{
  "url": "https://www.youtube.com/watch?v=XXXXXXXXXXX",
  "sourceLang": "en",
  "pipeline": ["translate", "summarize"],
  "targetLang": "de"
}
```

**Pipeline field** controls order and what to do:
- `["summarize"]` — summarize only, in original language
- `["summarize", "translate"]` — summarize first, then translate summary
- `["translate"]` — translate full transcript only
- `["translate", "summarize"]` — translate full transcript, then summarize in target language

**Response (success):**
```json
{
  "status": "ok",
  "videoTitle": "...",
  "captionLanguagesAvailable": ["en", "de", "fr"],
  "transcript": "...",
  "summary": "...",
  "translatedTranscript": "...",
  "translatedSummary": "..."
}
```

**Response (no captions):**
```json
{
  "status": "no_captions",
  "message": "This video has no closed captions. Audio transcription is on the roadmap."
}
```

---

## Caption Fetching Logic (`captions.ts`)

1. Extract video ID from URL (handle all YouTube URL formats)
2. Fetch available caption tracks via YouTube's `timedtext` API:
   ```
   https://www.youtube.com/api/timedtext?v={VIDEO_ID}&type=list
   ```
3. If no tracks found → return `no_captions` status
4. Select the best track (prefer manual over auto-generated; prefer `sourceLang` if specified)
5. Fetch raw XML caption data and parse into plain text with timestamps stripped
6. Return: `{ text: string, availableLanguages: string[] }`

---

## AI Processing Logic (`ai.ts`)

### Primary model: Gemini 2.5 Flash
- Provider: Google AI Studio (free tier)
- SDK: `@google/generative-ai`
- Limits: 1,500 req/day, 1M token context window — sufficient for even 3hr transcripts
- Key env var: `GEMINI_API_KEY`

### Fallback model: Claude Haiku
- Provider: Anthropic
- Triggered automatically if Gemini returns a 429 / 503 / network error
- Cost: ~$0.001 per average transcript
- Key env var: `ANTHROPIC_API_KEY`

### Retry logic (`retry.ts`)

Use `p-retry` with exponential backoff. Each AI step is retried independently — if the transcript was already fetched and step 1 succeeded, only the failed step is retried.

```typescript
import pRetry from "p-retry";

export async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  return pRetry(fn, {
    retries: 3,
    factor: 2,           // 1s → 2s → 4s
    minTimeout: 1000,
    onFailedAttempt: (err) => {
      console.warn(`Attempt ${err.attemptNumber} failed. Retries left: ${err.retriesLeft}`);
    }
  });
}
```

### Provider fallback pattern

```typescript
export async function callAI(prompt: string): Promise<string> {
  try {
    return await withRetry(() => callGemini(prompt));
  } catch (geminiErr) {
    console.warn("Gemini failed after retries, falling back to Claude Haiku:", geminiErr);
    return await withRetry(() => callClaudeHaiku(prompt));
  }
}
```

### Summarize prompt
```
You are summarizing a YouTube video transcript.
Produce a structured summary with:
1. A 2-3 sentence overview
2. Key topics covered (as a list with brief descriptions)
3. Main takeaways

Transcript:
{transcript}
```

### Translate prompt
```
Translate the following text to {targetLang}.
Preserve paragraph structure. Return only the translated text, no commentary.

Text:
{text}
```

### Pipeline execution

Each step calls `callAI()` which handles retry + fallback transparently. Intermediate results are held in memory so a retry of step 2 never re-runs step 1.

```typescript
async function runPipeline(transcript: string, pipeline: string[], targetLang: string) {
  let workingText = transcript;
  let summary = null;
  let translatedTranscript = null;

  for (const step of pipeline) {
    if (step === "summarize") {
      summary = await callAI(summarizePrompt(workingText));
    }
    if (step === "translate") {
      workingText = await callAI(translatePrompt(workingText, targetLang));
      translatedTranscript = workingText;
    }
  }

  return { summary, translatedTranscript };
}
```

---

## Frontend UI (`public/index.html`)

Single HTML file, no framework, no build step.

### Layout (top to bottom)

```
[ brief.e-music.win ]              ← header, minimal

[ YouTube URL input          ] [Go]  ← URL bar

--- (after URL is pasted, appears below) ---

Available languages: EN  DE  FR     ← chips, detected from video

What would you like?
  ○ Summary only
  ○ Summary → Translate to [lang ▾]
  ○ Translate full transcript to [lang ▾]
  ○ Translate → Summarize in [lang ▾]

                        [Process →]

--- (results) ---

[ Summary ]  [ Full Transcript ]    ← tabs

{content}
```

### States to handle

| State | UI |
|---|---|
| Idle | URL input only |
| Loading captions | Spinner: "Checking for captions…" |
| No captions | Yellow notice + roadmap message |
| Captions found | Show language chips + action selector |
| Processing | Spinner: "Translating… / Summarizing…" with attempt count if retrying ("Retrying… attempt 2/3") |
| Done | Show result tabs |
| Error | Red inline error message |

---

## Environment Variables

```
GEMINI_API_KEY=...          # Google AI Studio — primary AI (free)
ANTHROPIC_API_KEY=sk-ant-... # Anthropic — fallback AI
PORT=3000
```

---

## Roadmap (Out of Scope for MVP)

- **Audio transcription** for videos without captions (Whisper / AssemblyAI)
- Timestamp-linked topic segments ("jump to 14:32")
- Ask questions about the transcript (RAG / Q&A mode)
- Save / share results via permalink
- Browser extension for one-click processing from YouTube

---

## Non-Goals

- No user accounts or auth in MVP
- No database — all processing is stateless and ephemeral
- No caching — repeated requests re-fetch and re-process (add Redis later if needed)

---

## Acceptance Criteria

- [ ] Paste any YouTube URL → system detects captions within 2 seconds
- [ ] All 4 pipeline options produce correct output in the correct order
- [ ] "No captions" state is clearly communicated with roadmap note
- [ ] Language selector shows only languages YouTube has for that video
- [ ] Works on mobile (responsive single-column layout)
- [ ] No crashes on private/deleted/region-locked videos (graceful error)
- [ ] AI step retries up to 3 times with exponential backoff before escalating to fallback
- [ ] If Gemini fails all retries, Claude Haiku fallback is triggered transparently
- [ ] If both providers fail, user sees a clear error — transcript is not lost (can retry manually)
- [ ] Retry attempt count is visible in the UI spinner during retries
