"use client";
import type { Settings } from "./languages";
import type { Assessment, TeacherAction } from "./types";

export async function askTeacher<T>(action: TeacherAction, settings: Settings, payload: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch("/api/teacher", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, settings, payload }),
  });
  const j = await res.json().catch(() => ({ error: "Réponse illisible du serveur" }));
  if (!res.ok || j.error) throw new Error(j.error ?? `Erreur ${res.status}`);
  return j as T;
}

export async function evaluateAudio(audio: Blob, lang: string, text?: string): Promise<Assessment> {
  const fd = new FormData();
  const ext = audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm";
  fd.append("audio", audio, `audio.${ext}`);
  fd.append("langue", lang);
  if (text) fd.append("texte", text);
  const res = await fetch("/api/evaluate", { method: "POST", body: fd });
  const j = await res.json().catch(() => ({ error: "Réponse illisible du serveur" }));
  if (!res.ok || j.error) throw new Error(j.error ?? `Erreur ${res.status}`);
  return j as Assessment;
}

/** Transcription seule (questions en français, traducteur). */
export async function transcribeAudio(audio: Blob, lang: string): Promise<string> {
  const fd = new FormData();
  fd.append("audio", audio, "audio");
  fd.append("langue", lang);
  fd.append("transcrire", "1");
  const res = await fetch("/api/evaluate", { method: "POST", body: fd });
  const j = await res.json().catch(() => ({ error: "Réponse illisible du serveur" }));
  if (!res.ok || j.error) throw new Error(j.error ?? `Erreur ${res.status}`);
  const text = (j.recognized_text ?? "").trim();
  if (!text) throw new Error("Rien d'audible. Recommence plus près du micro.");
  return text;
}
