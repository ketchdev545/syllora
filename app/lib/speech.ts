// Synthèse vocale (voix de Lucia) et reconnaissance vocale en direct, côté navigateur.
import { LANGS, type LangCode } from './languages';

export type VoiceLang = 'fr' | LangCode;
export type SpeechItem = { text: string; lang: VoiceLang; rate: number; key?: string };

const LOCALES: Record<VoiceLang, string[]> = {
  fr: ['fr-FR', 'fr-BE', 'fr-CA'],
  nl: LANGS.nl.tts,
  it: LANGS.it.tts,
  en: LANGS.en.tts,
};

// Prénoms de voix féminines courantes, pour que Lucia ait une voix de Lucia.
const FEMALE: Record<VoiceLang, RegExp> = {
  fr: /am[ée]lie|audrey|aur[ée]lie|marie|julie|denise|eloise|google fran[cç]ais/i,
  nl: /claire|ellen|colette|fenna|google nederlands/i,
  it: /alice|elsa|federica|paola|isabella|google italiano/i,
  en: /samantha|serena|kate|libby|sonia|martha|google uk english female/i,
};
const QUALITY = /natural|premium|enhanced|neural|siri/i;

let token = 0;

export function getVoice(lang: VoiceLang): SpeechSynthesisVoice | undefined {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
  const voices = window.speechSynthesis.getVoices();
  for (const code of LOCALES[lang]) {
    const pool = voices.filter((v) => v.lang.replace('_', '-') === code);
    if (pool.length) {
      return (
        pool.find((v) => FEMALE[lang].test(v.name) && QUALITY.test(v.name)) ??
        pool.find((v) => FEMALE[lang].test(v.name)) ??
        pool.find((v) => QUALITY.test(v.name)) ??
        pool[0]
      );
    }
  }
  return voices.find((v) => v.lang.toLowerCase().startsWith(lang));
}

export function hasVoiceFor(lang: LangCode): boolean | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return null;
  return voices.some((v) => v.lang.toLowerCase().startsWith(lang));
}

export function speakQueue(items: SpeechItem[], onItem?: (item: SpeechItem) => void): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const mine = ++token;
    let i = 0;

    const next = () => {
      if (mine !== token || i >= items.length) {
        resolve();
        return;
      }
      const item = items[i++];
      if (!item.text.trim()) {
        next();
        return;
      }
      const u = new SpeechSynthesisUtterance(item.text);
      u.lang = LOCALES[item.lang][0];
      const voice = getVoice(item.lang);
      if (voice) u.voice = voice;
      u.rate = item.rate;
      u.onend = next;
      u.onerror = next;
      onItem?.(item);
      synth.speak(u);
    };
    next();
  });
}

export function stopSpeech() {
  token++;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/* ------------------------------ Reconnaissance ------------------------------ */

export type SRResultEvent = {
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> & { length: number };
};
export type SRInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: SRResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

export function srCtor(): (new () => SRInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SRInstance) | null;
}

export function isAppleBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const safari = /Safari/.test(ua) && !/Chrome|Chromium|Android|Edg/.test(ua);
  return ios || safari;
}

export function pickMime(): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}
