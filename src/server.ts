import "dotenv/config";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { checkCaptions, fetchCaptions } from "./captions.js";
import { runPipeline } from "./ai.js";
import type { ProcessRequest, StreamEvent } from "./types.js";

const app = new Hono();

app.use("*", cors());

// --- API routes ---

app.get("/api/captions", async (c) => {
  const url = c.req.query("url");
  if (!url) return c.json({ status: "error", message: "url query parameter is required" }, 400);

  try {
    const result = await checkCaptions(url);
    if (!result) {
      return c.json({
        status: "no_captions",
        message: "This video has no closed captions. Audio transcription is on the roadmap.",
      });
    }
    return c.json({
      status: "ok",
      videoTitle: result.videoTitle,
      availableLanguages: result.availableLanguages,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Caption check error:", message);
    return c.json({ status: "error", message }, 500);
  }
});

// Streaming process endpoint — sends SSE events for live progress updates
app.post("/api/process", async (c) => {
  let body: ProcessRequest;
  try {
    body = await c.req.json<ProcessRequest>();
  } catch {
    return c.json({ status: "error", message: "Invalid JSON body" }, 400);
  }

  const { url, sourceLang = "en", pipeline, targetLang = "en" } = body;

  if (!url || !Array.isArray(pipeline) || pipeline.length === 0) {
    return c.json({ status: "error", message: "url and pipeline are required" }, 400);
  }

  return streamSSE(c, async (stream) => {
    const send = async (event: StreamEvent) => {
      await stream.writeSSE({ data: JSON.stringify(event) });
    };

    try {
      await send({ type: "status", message: "Fetching captions…" });

      const captionResult = await fetchCaptions(url, sourceLang);

      if (!captionResult) {
        await send({
          type: "result",
          status: "no_captions",
          message:
            "This video has no closed captions. Audio transcription is on the roadmap.",
        });
        return;
      }

      const { text: transcript, availableLanguages, videoTitle } = captionResult;

      await send({ type: "status", message: "Running AI pipeline…" });

      const { summary, translatedTranscript, translatedSummary } = await runPipeline(
        transcript,
        pipeline,
        targetLang,
        (message) => send({ type: "status", message }),
        (provider, attempt, retriesLeft) => {
          const total = attempt + retriesLeft;
          const label = provider === "gemini" ? "Gemini" : "Claude Haiku";
          send({
            type: "status",
            message: `Retrying with ${label}… attempt ${attempt}/${total}`,
            attempt,
            maxAttempts: total,
          });
        }
      );

      await send({
        type: "result",
        status: "ok",
        videoTitle,
        captionLanguagesAvailable: availableLanguages,
        transcript,
        summary,
        translatedTranscript,
        translatedSummary,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("Process error:", message);
      await send({ type: "result", status: "error", message });
    }
  });
});

// --- Static file serving ---
app.use("/*", serveStatic({ root: "./public" }));

// --- Start server ---
const port = parseInt(process.env.PORT ?? "3000", 10);
serve({ fetch: app.fetch, port }, () => {
  console.log(`Server running at http://localhost:${port}`);
});
