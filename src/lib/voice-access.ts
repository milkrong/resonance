import type { Prisma } from "@/generated/prisma/client";

export function permittedVoice(now = new Date()): Prisma.VoiceWhereInput {
  return { OR: [{ permissionExpiresAt: null }, { permissionExpiresAt: { gt: now } }] };
}
