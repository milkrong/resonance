import type { Metadata } from "next";
import { TextToSpeechView } from "@/features/text-to-speech/views/text-to-speech-view";
import { trpc, HydrateClient, prefetch } from "@/trpc/server";

export const metadata: Metadata = { title: "文字转语音" };

export default async function TextToSpeechPage({
  searchParams,
}: {
  searchParams: Promise<{ voiceId?: string }>;
}) {
  const { voiceId } = await searchParams;

  prefetch(trpc.voices.getAll.queryOptions());
  prefetch(trpc.generations.getAll.infiniteQueryOptions({}));

  return (
    <HydrateClient>
      <TextToSpeechView initialValues={{ voiceId }} />
    </HydrateClient>
  );
};

