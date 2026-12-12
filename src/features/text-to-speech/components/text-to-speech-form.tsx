"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { formOptions } from "@tanstack/react-form";

import { Skeleton } from "@/components/ui/skeleton";
import { useAppForm } from "@/hooks/use-app-form";
import type { SpeechInput } from "../data/constants";
import { BEFORE_BILLING_REDIRECT } from "@/features/billing/hooks/use-billing-return";
import { editorDraft, readPending, speechDraft } from "../data/session";
import { useSpeechScope } from "../hooks/use-speech-draft";
import { useSpeechJob } from "../hooks/use-speech-job";

export type TTSFormValues = Omit<SpeechInput, "requestId">;

export const defaultTTSValues: TTSFormValues = {
  text: "",
  voiceId: "",
  language: "auto",
  temperature: 0.8,
  topP: 0.95,
  topK: 1000,
  repetitionPenalty: 1.2,
};

export const ttsFormOptions = formOptions({ defaultValues: defaultTTSValues });

const JobContext = createContext<ReturnType<typeof useSpeechJob> | null>(null);

export function useCurrentJob() {
  const job = useContext(JobContext);
  if (!job) throw new Error("Missing speech form");
  return job;
}

interface FormProps {
  children: React.ReactNode;
  defaultValues: TTSFormValues;
  generationId?: string;
}

const subscribe = () => () => {};

export function TextToSpeechForm(props: FormProps) {
  const scope = useSpeechScope();
  // Read tab-local drafts on the client before initializing the editable form.
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  if (!scope || !hydrated) return <Skeleton className="m-4 flex-1" />;
  return <SpeechEditor key={scope} scope={scope} {...props} />;
}

function SpeechEditor({ children, defaultValues, scope, generationId }: FormProps & { scope: string }) {
  const jobScope = generationId ? `${scope}:${generationId}` : scope;
  const [restored] = useState(() => readPending(jobScope));
  const [initial] = useState(() => {
    if (restored) return restored.input;
    if (generationId) return defaultValues;
    const text = speechDraft.read(scope);
    if (text !== null) return { ...defaultValues, text };
    return editorDraft.read(scope) ?? defaultValues;
  });
  useEffect(() => {
    if (!generationId && !restored) {
      speechDraft.clear(scope);
      editorDraft.clear(scope);
    }
  }, [generationId, restored, scope]);

  const job = useSpeechJob(jobScope, restored);
  const form = useAppForm({
    ...ttsFormOptions,
    defaultValues: initial,
    onSubmit: ({ value }) => job.submit(value),
  });
  useEffect(() => {
    function saveEditor(event: Event) {
      const values = form.state.values;
      if (!job.active && values.text.trim() && !editorDraft.save(scope, values)) event.preventDefault();
    }
    window.addEventListener(BEFORE_BILLING_REDIRECT, saveEditor);
    return () => window.removeEventListener(BEFORE_BILLING_REDIRECT, saveEditor);
  }, [form, scope, job.active]);
  return (
    <JobContext.Provider value={job}>
      <form.AppForm>{children}</form.AppForm>
    </JobContext.Provider>
  );
}
