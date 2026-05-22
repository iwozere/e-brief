export type PipelineStep = "summarize" | "translate";

export interface ProcessRequest {
  url: string;
  sourceLang?: string;
  pipeline: PipelineStep[];
  targetLang?: string;
}

export interface CaptionsResult {
  text: string;
  availableLanguages: string[];
  videoTitle: string;
}

export interface PipelineResult {
  summary: string | null;
  translatedTranscript: string | null;
  translatedSummary: string | null;
}

export interface StatusEvent {
  type: "status";
  message: string;
  attempt?: number;
  maxAttempts?: number;
}

export interface ResultEvent {
  type: "result";
  status: "ok" | "no_captions" | "error";
  videoTitle?: string;
  captionLanguagesAvailable?: string[];
  transcript?: string;
  summary?: string | null;
  translatedTranscript?: string | null;
  translatedSummary?: string | null;
  message?: string;
}

export type StreamEvent = StatusEvent | ResultEvent;
