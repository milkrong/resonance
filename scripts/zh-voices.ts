import { createHash, randomUUID } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { validateUploadSize } from "../src/features/voices/data/uploads";
import { VOICE_CATEGORIES } from "../src/features/voices/data/voice-categories";
import { CANONICAL_SYSTEM_VOICE_NAMES } from "../src/features/voices/data/voice-scoping";
import { validateVoiceFile } from "../src/lib/voice-file";

const text = z.string().trim().min(1);
const manifest = z
  .array(
    z.strictObject({
      name: text.max(80),
      description: text.max(500),
      language: z.literal("zh-CN"),
      category: z.enum(VOICE_CATEGORIES),
      file: text.regex(/\.wav$/i),
      permission: z.strictObject({
        rightsHolder: text,
        evidenceFile: text,
        grantedOn: z.iso.date(),
        validUntil: z.iso.date().nullable(),
        allowCloning: z.literal(true),
        allowCommercialUse: z.literal(true),
        allowSystemVoice: z.literal(true),
      }),
    }),
  )
  .min(4);

const normalize = (name: string) => name.normalize("NFKC").trim().toLowerCase();
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

export async function loadVoices(path: string) {
  const source = await realpath(path);
  const root = dirname(source);
  const entries = manifest.parse(JSON.parse(await readFile(source, "utf8")));
  const names = new Set(CANONICAL_SYSTEM_VOICE_NAMES.map(normalize));
  const hashes = new Set<string>();
  const today = new Date().toISOString().slice(0, 10);
  const batch = [];

  async function localFile(file: string) {
    const target = await realpath(resolve(root, file));
    const back = relative(root, target);
    if (isAbsolute(file) || back === ".." || back.startsWith(".." + sep) || target === source)
      throw new Error(`请使用清单目录中的独立文件 ${file}`);
    const info = await stat(target);
    if (!info.isFile() || !info.size) throw new Error(`文件为空或无效 ${file}`);
    return { target, size: info.size };
  }

  for (const { file, permission, ...metadata } of entries) {
    const name = normalize(metadata.name);
    if (names.has(name)) throw new Error(`声音名称重复 ${metadata.name}`);
    names.add(name);
    const { evidenceFile, grantedOn, validUntil } = permission;
    if (grantedOn > today || (validUntil && validUntil < today))
      throw new Error(`${metadata.name} 的授权尚未生效或已过期`);
    const evidence = await localFile(evidenceFile).catch(() => null);
    if (!evidence || /\.wav$/i.test(evidence.target))
      throw new Error(`${metadata.name} 缺少独立的非空授权证明文件 ${evidenceFile}`);
    const permissionExpiresAt = validUntil
      ? new Date(Date.parse(validUntil + "T00:00:00Z") + 86_400_000)
      : null;
    const permissionDigest = digest(await readFile(evidence.target));
    const audio = await localFile(file);
    if (!validateUploadSize(audio.size)) throw new Error(`${file} 超过 20 MB`);
    const buffer = await readFile(audio.target);
    await validateVoiceFile(buffer, "audio/wav");
    const hash = digest(buffer);
    if (hashes.has(hash)) throw new Error(`音频内容重复 ${file}`);
    hashes.add(hash);
    // Stable primary key prevents concurrent imports of the same name.
    // A fresh upload key isolates each attempt from outstanding cleanup jobs.
    const prefix = `voices/system/zh-${hash}-`;
    const data = {
      ...metadata,
      permissionDigest,
      permissionExpiresAt,
      id: `zh-${digest(name)}`,
      orgId: null,
      variant: "SYSTEM" as const,
      r2ObjectKey: prefix + randomUUID(),
    };
    batch.push({ data, buffer, prefix });
  }
  return batch;
}

type Batch = Awaited<ReturnType<typeof loadVoices>>;
type ExistingVoice = {
  id: string;
  name: string;
  language: string;
  description: string | null;
  permissionExpiresAt: Date | null;
  permissionDigest: string | null;
  category: string;
  r2ObjectKey: string | null;
  orgId: string | null;
};

export function pendingVoices(batch: Batch, existing: ExistingVoice[]) {
  return batch.filter(({ data, prefix }) => {
    const matches = existing.filter(
      (v) =>
        v.id === data.id ||
        normalize(v.name) === normalize(data.name) ||
        v.r2ObjectKey?.startsWith(prefix),
    );
    if (!matches.length) return true;
    const [v] = matches;
    if (
      matches.length !== 1 ||
      v.id !== data.id ||
      v.orgId !== null ||
      v.name !== data.name ||
      v.language !== data.language ||
      v.category !== data.category ||
      v.description !== data.description ||
      v.permissionDigest !== data.permissionDigest ||
      v.permissionExpiresAt?.getTime() !== data.permissionExpiresAt?.getTime() ||
      !v.r2ObjectKey?.startsWith(prefix)
    )
      throw new Error(`已有声音与清单冲突 ${data.name}`);
    return false;
  });
}
