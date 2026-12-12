import { z } from "zod";
import { speechInput, type SpeechInput } from "./constants";

export function speechScope(orgId: string, userId: string) {
  return `resonance:tts:${orgId}:${userId}`;
}

function read(key: string) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export const speechDraft = {
  read: (scope: string) => read(`${scope}:draft`),
  save: (scope: string, text: string) => write(`${scope}:draft`, text),
  clear: (scope: string) => write(`${scope}:draft`, null),
};

const pendingSpeech = z.object({
  input: speechInput,
  jobId: z.string().min(1).optional(),
});
export type PendingSpeech = z.infer<typeof pendingSpeech>;

export function readPending(scope: string) {
  const stored = read(`${scope}:pending`);
  if (!stored) return null;
  try {
    return pendingSpeech.parse(JSON.parse(stored));
  } catch {
    return null;
  }
}

export function savePending(scope: string, pending: PendingSpeech | null) {
  return write(`${scope}:pending`, pending ? JSON.stringify(pending) : null);
}

export function audioFilename(text: string) {
  const name = Array.from(text.trim())
    .slice(0, 50)
    .join("")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
  return `${name || "语音"}.wav`;
}

// Only used when a hosted billing redirect interrupts the editor.
const editorSchema = speechInput.omit({ requestId: true }).extend({
  text: z.string(),
  voiceId: z.string(),
});
export const editorDraft = {
  read(scope: string) {
    try {
      const entry = read(scope + ":editor");
      if (entry) return editorSchema.parse(JSON.parse(entry));
    } catch {
      return null;
    }
    return null;
  },
  save: (scope: string, values: Omit<SpeechInput, "requestId">) =>
    write(scope + ":editor", JSON.stringify(values)),
  clear: (scope: string) => write(scope + ":editor", null),
};
