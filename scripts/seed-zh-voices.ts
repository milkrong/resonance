import { z } from "zod";
import { loadVoices, pendingVoices } from "./zh-voices";

async function main() {
  const [path, flag] = process.argv.slice(2);
  if (
    !path ||
    path.startsWith("-") ||
    (flag !== undefined && flag !== "--apply") ||
    process.argv.length > 4
  )
    throw new Error("用法 npx tsx scripts/seed-zh-voices.ts <manifest.json> [--apply]");
  const batch = await loadVoices(path);
  console.log(`本地检查通过，共 ${batch.length} 个声音。音频语言与授权文件内容需人工核实。`);
  if (!flag) return console.log("仅检查，未上传音频或写入数据库。");

  await import("dotenv/config");
  const { prisma } = await import("../src/lib/db");
  try {
    const { uploadAudio } = await import("../src/lib/r2");
    const pending = pendingVoices(batch, await prisma.voice.findMany({ where: { variant: "SYSTEM" } }));
    if (!pending.length) return console.log("所有声音已导入。");

    // The worker removes abandoned uploads even after an interrupted process.
    const availableAt = new Date(Date.now() + 3600_000);
    await prisma.audioCleanup.createMany({
      data: pending.map(({ data }) => ({ key: data.r2ObjectKey, availableAt })),
    });
    for (const { buffer, data } of pending) await uploadAudio({ buffer, key: data.r2ObjectKey });
    await prisma.$transaction(
      async (tx) => {
        const current = await tx.voice.findMany({ where: { variant: "SYSTEM" } });
        if (pendingVoices(batch, current).length !== pending.length)
          throw new Error("声音列表已变化，请重试");
        await tx.voice.createMany({ data: pending.map((v) => v.data) });
        for (const { data } of pending)
          await tx.audioCleanup.delete({ where: { key: data.r2ObjectKey, attempts: 0 } });
      },
      { isolationLevel: "Serializable" },
    );
    console.log(`新增 ${pending.length} 个中文系统声音。`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  if (error instanceof z.ZodError) console.error("请检查声音清单及授权信息\n" + z.prettifyError(error));
  else console.error(error instanceof Error ? error.message : "导入失败");
  process.exitCode = 1;
});
