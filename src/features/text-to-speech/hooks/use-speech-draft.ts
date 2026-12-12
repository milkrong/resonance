"use client";

import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { speechDraft, speechScope } from "../data/session";

export function useSpeechScope() {
  const { orgId, userId } = useAuth();
  return orgId && userId ? speechScope(orgId, userId) : null;
}

export function useSpeechDraft() {
  const router = useRouter();
  const scope = useSpeechScope();
  return (text: string) => {
    if (!scope || !speechDraft.save(scope, text.trim())) {
      toast.error("无法暂存文字，请检查浏览器的存储权限");
      return;
    }
    router.push("/text-to-speech");
  };
}
