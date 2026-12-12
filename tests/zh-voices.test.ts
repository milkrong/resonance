import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadVoices, pendingVoices } from "../scripts/zh-voices";

function sample(index: number) {
  const wav = Buffer.alloc(44 + 160000, index);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

function manifest() {
  return [1, 2, 3, 4].map((i) => ({
    name: `测试${i}`,
    description: "本地测试",
    category: "GENERAL",
    language: "zh-CN",
    file: `${i}.wav`,
    permission: {
      rightsHolder: "测试",
      evidenceFile: "evidence.txt",
      grantedOn: "2020-01-01",
      validUntil: null as string | null,
      allowCloning: true,
      allowCommercialUse: true,
      allowSystemVoice: true,
    },
  }));
}
let dir: string;
let voices: ReturnType<typeof manifest>;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "zh-voices-"));
  voices = manifest();
  await writeFile(join(dir, "evidence.txt"), "test fixture only");
  for (const [i, entry] of voices.entries()) await writeFile(join(dir, entry.file), sample(i));
});
afterEach(() => rm(dir, { recursive: true }));

async function load() {
  const path = join(dir, "voices.json");
  await writeFile(path, JSON.stringify(voices));
  return loadVoices(path);
}

it("defaults to a dry run without application credentials", async () => {
  const path = join(dir, "voices.json");
  await writeFile(path, JSON.stringify(voices));
  const output = execFileSync(process.execPath, ["--import", "tsx", "scripts/seed-zh-voices.ts", path], {
    encoding: "utf8",
    env: { NODE_ENV: "test", DATABASE_URL: "", R2_ACCOUNT_ID: "" },
  });
  expect(output).toContain("仅检查，未上传音频或写入数据库");
});

it("validates the whole batch locally and skips unchanged imports without overwriting conflicts", async () => {
  const batch = await load();
  expect(batch).toHaveLength(4);
  const rows = batch.map((v) => v.data);
  expect(rows[0]).toMatchObject({ variant: "SYSTEM", language: "zh-CN", orgId: null });
  expect(rows[0].r2ObjectKey).toMatch(/^voices\/system\/[a-z0-9-]+$/);
  expect(rows[0]).not.toHaveProperty("permission");
  expect(pendingVoices(await load(), rows)).toHaveLength(0);
  await writeFile(join(dir, "1.wav"), sample(9));
  const changed = await load();
  expect(() => pendingVoices(changed, rows)).toThrow(/冲突/);
});

const invalidCases: [string, () => unknown][] = [
  ["too few", () => voices.pop()],
  ["wrong language", () => (voices[0].language = "en-US")],
  ["duplicate name", () => (voices[0].name = " 测试2 ")],
  ["existing English voice", () => (voices[0].name = "aaron")],
  ["duplicate audio", () => writeFile(join(dir, "2.wav"), sample(0))],
  ["invalid WAV", () => writeFile(join(dir, "2.wav"), "text")],
  ["no permission", () => (voices[0].permission.allowCloning = false)],
  ["future grant", () => (voices[0].permission.grantedOn = "2999-01-01")],
  ["expired grant", () => (voices[0].permission.validUntil = "2020-02-01")],
  ["missing evidence", () => (voices[0].permission.evidenceFile = "absent.txt")],
  ["empty evidence", () => writeFile(join(dir, "evidence.txt"), "")],
  ["audio used as evidence", () => (voices[0].permission.evidenceFile = "1.wav")],
  ["directory traversal", () => (voices[0].permission.evidenceFile = "../outside.txt")],
];

it.each(invalidCases)("rejects %s", async (_, change) => {
  await change();
  await expect(load()).rejects.toThrow();
});
it("retains the UTC expiry and proof hash of temporary grants", async () => {
  voices[0].permission.validUntil = "2099-01-31";
  const [entry] = await load();
  expect(entry.data).toMatchObject({
    permissionExpiresAt: new Date("2099-02-01T00:00:00Z"),
    permissionDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
});
