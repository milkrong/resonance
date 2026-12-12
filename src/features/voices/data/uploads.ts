export const CONSENT_VERSION = "voice-cloning-v1";
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MIN_DURATION = 10;
export const AUDIO_TYPES = {
  "audio/wav": [".wav"],
  "audio/mpeg": [".mp3"],
  "audio/flac": [".flac"],
  "audio/ogg": [".ogg"],
};
export const UPLOAD_HINT = "WAV、MP3、FLAC 或 OGG，至少 10 秒，最大 20 MB";

export function validateUploadSize(size: number) {
  return size > 0 && size <= MAX_UPLOAD_BYTES;
}
export function validDuration(seconds: number) {
  return Number.isFinite(seconds) && seconds >= MIN_DURATION;
}
export function audioFormat(type: string) {
  const mime = type.split(";")[0].trim().toLowerCase();
  if (["audio/x-wav", "audio/wave"].includes(mime)) return "audio/wav";
  if (mime === "audio/mp3") return "audio/mpeg";
  if (mime === "audio/x-flac") return "audio/flac";
  return Object.hasOwn(AUDIO_TYPES, mime) ? mime : undefined;
}
