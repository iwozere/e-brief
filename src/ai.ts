import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { withRetry } from "./retry.js";
import type { PipelineStep, PipelineResult } from "./types.js";

const gemini = new GoogleGenerativeAI(process.env.GEMINI_API_KEY ?? "");
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY ?? "" });

async function callGemini(prompt: string): Promise<string> {
  const model = gemini.getGenerativeModel({ model: "gemini-2.5-flash" });
  const result = await model.generateContent(prompt);
  return result.response.text();
}

async function callClaudeHaiku(prompt: string): Promise<string> {
  const message = await anthropic.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 8192,
    messages: [{ role: "user", content: prompt }],
  });
  const content = message.content[0];
  if (content.type !== "text") throw new Error("Unexpected response type from Claude");
  return content.text;
}

export async function callAI(
  prompt: string,
  onRetry?: (provider: "gemini" | "claude", attempt: number, retriesLeft: number) => void
): Promise<string> {
  try {
    return await withRetry(() => callGemini(prompt), (attempt, retriesLeft) => {
      onRetry?.("gemini", attempt, retriesLeft);
    });
  } catch (geminiErr) {
    console.warn("Gemini failed after retries, falling back to Claude Haiku:", geminiErr);
    return await withRetry(() => callClaudeHaiku(prompt), (attempt, retriesLeft) => {
      onRetry?.("claude", attempt, retriesLeft);
    });
  }
}

export function buildSummarizePrompt(transcript: string): string {
  return `You are summarizing a YouTube video transcript.
Produce a structured summary with:
1. A 2-3 sentence overview
2. Key topics covered (as a list with brief descriptions)
3. Main takeaways

Transcript:
${transcript}`;
}

export function buildTranslatePrompt(text: string, targetLang: string): string {
  return `Translate the following text to ${targetLang}.
Preserve paragraph structure. Return only the translated text, no commentary.

Text:
${text}`;
}

export async function runPipeline(
  transcript: string,
  pipeline: PipelineStep[],
  targetLang: string,
  onStatus?: (message: string) => void,
  onRetry?: (provider: "gemini" | "claude", attempt: number, retriesLeft: number) => void
): Promise<PipelineResult> {
  let workingText = transcript;
  let workingIsTranslated = false;
  let workingIsSummarized = false;

  let summary: string | null = null;
  let translatedTranscript: string | null = null;
  let translatedSummary: string | null = null;

  for (const step of pipeline) {
    if (step === "summarize") {
      onStatus?.(workingIsTranslated ? "Summarizing translated text…" : "Summarizing transcript…");
      workingText = await callAI(buildSummarizePrompt(workingText), onRetry);
      workingIsSummarized = true;

      if (workingIsTranslated) {
        translatedSummary = workingText;
      } else {
        summary = workingText;
      }
    }

    if (step === "translate") {
      onStatus?.(workingIsSummarized ? "Translating summary…" : "Translating transcript…");
      workingText = await callAI(buildTranslatePrompt(workingText, targetLang), onRetry);
      workingIsTranslated = true;

      if (workingIsSummarized) {
        // Translated a summary → translatedSummary
        translatedSummary = workingText;
      } else {
        // Translated the full transcript
        translatedTranscript = workingText;
      }
    }
  }

  return { summary, translatedTranscript, translatedSummary };
}
