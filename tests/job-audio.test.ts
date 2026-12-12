import { once } from "node:events";
import { createServer } from "node:http";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { GenerationJob } from "@/generated/prisma/client";

const wav = Buffer.alloc(48);
wav.write("RIFF");
wav.writeUInt32LE(wav.byteLength - 8, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(24000, 24);
wav.writeUInt32LE(48000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(4, 40);

let body: Record<string, unknown>;
const server = createServer(async (req, res) => {
  if (req.headers["x-api-key"] !== "local-fixture") return res.writeHead(403).end();
  if (req.method === "GET" && req.url === "/generate?result=2") {
    return res.writeHead(200, { "Content-Type": "audio/wav" }).end(wav);
  }
  if (req.method === "GET" && req.url === "/generate?result=1") {
    return res.writeHead(303, { location: "/generate?result=2" }).end();
  }
  if (req.method !== "POST" || req.url !== "/generate") return res.writeHead(404).end();
  let text = "";
  req.setEncoding("utf8");
  for await (const chunk of req) text += chunk;
  body = JSON.parse(text);
  if (body.prompt === "bad") return res.writeHead(422).end("invalid");
  if (body.prompt === "truncated")
    return res.writeHead(200, { "Content-Type": "audio/wav" }).end(wav.subarray(0, 46));
  if (body.prompt === "external")
    return res.writeHead(303, { location: "http://127.0.0.1:1/generate" }).end();
  return res.writeHead(303, { location: "/generate?result=1" }).end();
});

let audio: typeof import("@/lib/job-audio").jobAudio;
beforeAll(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("local test server not bound");
  vi.stubEnv("CHATTERBOX_API_URL", "http://127.0.0.1:" + address.port);
  vi.stubEnv("CHATTERBOX_API_KEY", "local-fixture");
  audio = (await import("@/lib/job-audio")).jobAudio;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
  vi.unstubAllEnvs();
});

const key = "voices/system/test";
const fixture = {
  language: "zh",
  text: "测试",
  temperature: 0.8,
  topP: 0.95,
  topK: 500,
  repetitionPenalty: 1.2,
} as GenerationJob;
it("follows result redirects with the same request lifetime and sends model-specific settings", async () => {
  expect(await audio.synthesize(fixture, key)).toEqual(wav);
  expect(body).toMatchObject({ language: "zh", prompt: "测试", voice_key: key });
  expect(body).not.toHaveProperty("top_k");
  await audio.synthesize({ ...fixture, language: "en", text: "hello" }, key);
  expect(body).toMatchObject({ language: "en", top_k: 500, norm_loudness: true });
});
it("does not accept a broken WAV or retry input failures", async () => {
  await expect(audio.synthesize({ ...fixture, text: "truncated" }, key)).rejects.toThrow("Invalid WAV");
  await expect(audio.synthesize({ ...fixture, text: "bad" }, key)).rejects.toThrow("无法处理");
});
it("keeps the API key on the inference host", async () => {
  await expect(audio.synthesize({ ...fixture, text: "external" }, key)).rejects.toThrow(
    "Unexpected inference redirect",
  );
});
