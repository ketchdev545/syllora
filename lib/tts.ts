"use client";
// Voix du prof : synthèse vocale du navigateur (gratuite).
// Le navigateur n'indique pas le genre d'une voix : on le déduit de son nom.
import { useSyncExternalStore } from "react";
import type { VoiceGender } from "./languages";

const FEMALE =
  /female|femme|elsa|isabella|fiamma|imelda|irma|fabiola|palmira|pierina|alice|federica|emma|paola|colette|fenna|dena|ellen|claire|hanna|zira|aria|jenny|michelle|\bana\b|\bava|susan|samantha|allison|joanna|victoria|karen|moira|tessa|sonia|libby|katja|hedda|amala|seraphina|louisa|tanja|klarissa|gisela|elke|\banna\b|petra|helena|marlene|vicki|denise|eloise|vivienne|hortense|julie|brigitte|celeste|coralie|jacqueline|josephine|yvette|sylvie|charline|audrey|am[ée]lie|aurelie|marie|google (us english|italiano|nederlands|deutsch|fran[çc]ais)/i;
const MALE =
  /\bmale\b|homme|diego|giuseppe|cosimo|luca|benigno|calimero|cataldo|gianni|lisandro|rinaldo|maarten|frank|xander|david|mark|guy|christopher|\beric\b|roger|steffan|andrew|brian|ryan|george|daniel|alex\b|fred|tom\b|stefan|conrad|killian|florian|bernd|christoph|kasper|klaus|ralf|markus|yannick|viktor|henri|remy|r[ée]mi|paul|claude|alain|jerome|maurice|yves|gerard|thomas|nicolas/i;

export interface VoiceInfo {
  name: string;
  /** false : aucune voix du genre demandé, on adapte la hauteur d'une autre */
  exact: boolean;
}

let cache: SpeechSynthesisVoice[] = [];
let ready: Promise<SpeechSynthesisVoice[]> | null = null;

function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (cache.length) return Promise.resolve(cache);
  ready ??= new Promise((resolve) => {
    const done = () => {
      cache = speechSynthesis.getVoices();
      ready = null;
      resolve(cache);
    };
    if (speechSynthesis.getVoices().length) return done();
    speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500);
  });
  return ready;
}

export function genderOf(name: string): VoiceGender | null {
  if (/multilingual/i.test(name) && /\bremy|andrew|brian|florian|giuseppe/i.test(name)) return "homme";
  if (FEMALE.test(name)) return "femme";
  if (MALE.test(name)) return "homme";
  return null;
}

const quality = (v: SpeechSynthesisVoice) => (/natural|neural/i.test(v.name) ? 3 : /google|online|premium|enhanced/i.test(v.name) ? 2 : 1);

function pick(voices: SpeechSynthesisVoice[], lang: string, gender: VoiceGender) {
  const tag = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-").toLowerCase();
  const sameLang = voices.filter((v) => tag(v).startsWith(lang.slice(0, 2)));
  const rank = (v: SpeechSynthesisVoice) => quality(v) + (tag(v) === lang.toLowerCase() ? 10 : 0);
  const sorted = [...sameLang].sort((a, b) => rank(b) - rank(a));
  const match = sorted.find((v) => genderOf(v.name) === gender);
  const voice = match ?? sorted[0];
  return { voice, exact: Boolean(match), actual: voice ? genderOf(voice.name) : null };
}

/** Voix réellement utilisée, pour l'afficher dans les réglages. */
export async function describeVoice(lang: string, gender: VoiceGender): Promise<VoiceInfo | null> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const { voice, exact } = pick(await loadVoices(), lang, gender);
  if (!voice) return null;
  return { name: voice.name.replace(/^Microsoft /, "").replace(/ Online \(Natural\)/, "").replace(/ - .*$/, ""), exact };
}

/* ---- état « le prof parle » ---- */
let speaking = false;
const listeners = new Set<() => void>();
function setSpeaking(v: boolean) {
  if (speaking === v) return;
  speaking = v;
  listeners.forEach((l) => l());
}
export function useSpeaking(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => speaking,
    () => false,
  );
}

let session = 0;
let current: SpeechSynthesisUtterance | null = null; // évite que le navigateur l'efface en cours de lecture

export function stopSpeaking() {
  session++;
  if (typeof window !== "undefined" && "speechSynthesis" in window) speechSynthesis.cancel();
  setSpeaking(false);
}

export interface SpeechPart {
  text: string;
  lang: string;
  rate?: number;
}

// Chrome coupe les lectures trop longues : on lit phrase par phrase.
const sentences = (t: string) => t.match(/[^.!?…]+[.!?…]*\s*/g)?.map((x) => x.trim()).filter(Boolean) ?? [t];

/** Lit plusieurs morceaux à la suite, chacun avec la voix de sa langue. */
export async function speakAll(parts: SpeechPart[], gender: VoiceGender): Promise<void> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  stopSpeaking();
  const mine = session;
  const voices = await loadVoices();
  if (mine !== session) return;
  for (const p of parts) {
    if (!p.text) continue;
    const { voice, exact, actual } = pick(voices, p.lang, gender);
    for (const s of sentences(p.text)) {
      if (mine !== session) return;
      await new Promise<void>((resolve) => {
        const u = new SpeechSynthesisUtterance(s);
        current = u;
        u.lang = p.lang;
        if (voice) u.voice = voice;
        u.rate = p.rate ?? 0.95;
        if (!exact && actual !== gender) u.pitch = gender === "homme" ? 0.6 : 1.35;
        // filet de sécurité : certains navigateurs oublient l'événement de fin
        const guard = setTimeout(resolve, 4000 + s.length * 220);
        const end = () => {
          clearTimeout(guard);
          resolve();
        };
        u.onend = end;
        u.onerror = end;
        setSpeaking(true);
        speechSynthesis.speak(u);
      });
    }
  }
  if (mine === session) {
    current = null;
    setSpeaking(false);
  }
}

export const speak = (text: string, lang: string, gender: VoiceGender, rate = 0.95) => speakAll([{ text, lang, rate }], gender);
