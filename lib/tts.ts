"use client";
// Voix du prof. Moteur principal : synthèse neuronale locale (backend/prononcia/voix.py).
// Secours si elle est arrêtée : la voix du navigateur, sans la déformer.
//
// Dans un texte français, les mots en langue apprise sont entourés de [[ ]] :
// ils sont lus avec la bonne prononciation, par la même voix.
import { useSyncExternalStore } from "react";
import { LANGS, type LangCode, type Settings } from "./languages";

export interface SpeechPart {
  text: string;
  lang: LangCode;
  /** 1 = normal, 0,7 = lent */
  rate?: number;
}
interface Segment {
  texte: string;
  langue: LangCode;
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

/** Découpe en phrases : la première part tout de suite, les autres se
 * préparent pendant la lecture. */
export function toSentences(text: string, lang: LangCode, target: LangCode): Segment[][] {
  const out: Segment[][] = [];
  let cur: Segment[] = [];
  const flush = () => {
    if (cur.some((s) => /[\p{L}\p{N}]/u.test(s.texte))) out.push(cur);
    cur = [];
  };
  text.split(/(\[\[.*?\]\])/g).forEach((run) => {
    if (!run) return;
    const mark = run.match(/^\[\[(.*?)\]\]$/);
    if (mark) {
      cur.push({ texte: mark[1], langue: target });
      if (/[.!?…]$/.test(mark[1].trim())) flush();
      return;
    }
    run.split(/(?<=[.!?…]["»)]?)\s+/).forEach((piece, i, all) => {
      if (piece.trim()) cur.push({ texte: piece, langue: lang });
      if (i < all.length - 1 || /[.!?…]["»)]?\s*$/.test(piece)) flush();
    });
  });
  flush();
  return out;
}

let session = 0;
let audio: HTMLAudioElement | null = null;
let abort: AbortController | null = null;
let finish: (() => void) | null = null;

export function stopSpeaking() {
  session++;
  abort?.abort();
  abort = null;
  audio?.pause();
  if (typeof window !== "undefined" && "speechSynthesis" in window) speechSynthesis.cancel();
  finish?.();
  finish = null;
  setSpeaking(false);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchVoice(segments: Segment[], voix: string, vitesse: number, signal: AbortSignal): Promise<string | null> {
  try {
    const r = await fetch("/api/speak", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal,
      body: JSON.stringify({ segments, voix, vitesse }),
    });
    return r.ok ? URL.createObjectURL(await r.blob()) : null;
  } catch {
    return null;
  }
}

function playUrl(url: string): Promise<void> {
  return new Promise((resolve) => {
    audio ??= new Audio();
    const a = audio;
    const done = () => {
      a.onended = a.onerror = null;
      if (finish === done) finish = null;
      resolve();
    };
    finish = done;
    a.onended = done;
    a.onerror = done;
    a.src = url;
    a.play().catch(done);
  });
}

function browserSay(s: Segment, gender: Settings["voice"], rate: number): Promise<void> {
  if (!("speechSynthesis" in window)) return Promise.resolve();
  const tag = LANGS[s.langue].tts.toLowerCase();
  const rank = (v: SpeechSynthesisVoice) =>
    (v.lang.replace("_", "-").toLowerCase() === tag ? 4 : 0) + (/natural|neural/i.test(v.name) ? 2 : 0) +
    (new RegExp(gender === "homme" ? "diego|henri|conrad|maarten|guy|cosimo|paul|stefan|frank|david" : "isabella|elsa|denise|katja|colette|aria|hortense|julie|zira", "i").test(v.name) ? 1 : 0);
  const voice = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(s.langue)).sort((a, b) => rank(b) - rank(a))[0];
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(s.texte);
    u.lang = LANGS[s.langue].tts;
    if (voice) u.voice = voice;
    u.rate = rate;
    const guard = setTimeout(resolve, 4000 + s.texte.length * 200);
    const done = () => {
      clearTimeout(guard);
      resolve();
    };
    finish = done;
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  });
}

/** Lit plusieurs morceaux à la suite, avec des pauses naturelles. */
export async function speakAll(parts: SpeechPart[], settings: Settings): Promise<void> {
  if (typeof window === "undefined") return;
  stopSpeaking();
  const mine = session;
  const ctl = new AbortController();
  abort = ctl;
  const voix = settings.voiceIds[settings.voice];
  const queue = parts.filter((p) => p.text).flatMap((p, k) =>
    toSentences(p.text, p.lang, settings.lang).map((segs, i) => ({ segs, rate: p.rate ?? 1, newPart: k > 0 && i === 0 })));
  const load = (i: number) => (queue[i] ? fetchVoice(queue[i].segs, voix, queue[i].rate, ctl.signal) : null);
  let next = load(0);
  let after: ReturnType<typeof load> = null;
  for (let i = 0; i < queue.length; i++) {
    const url = await next;
    if (mine !== session) {
      if (url) URL.revokeObjectURL(url);
      return;
    }
    after = load(i + 1);
    if (i > 0) await wait(queue[i].newPart ? 320 : 140);
    if (mine !== session) return;
    setSpeaking(true);
    if (url) {
      await playUrl(url);
      URL.revokeObjectURL(url);
    } else {
      for (const s of queue[i].segs) {
        if (mine !== session) return;
        await browserSay(s, settings.voice, queue[i].rate);
      }
    }
    if (mine !== session) return;
    next = after;
  }
  if (mine === session) setSpeaking(false);
}

export const speak = (text: string, lang: LangCode, settings: Settings, rate = 1) => speakAll([{ text, lang, rate }], settings);
