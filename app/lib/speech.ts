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
// Qualité : voix « améliorées », neuronales ou naturelles.
const QUALITY = /premium|enhanced|am[ée]lior[ée]e|neural|natural|online|siri/i;
// Voix compactes (iOS / macOS) : légères, métalliques, mal articulées.
const COMPACT = /compact/i;
// Voix gadget d'Apple : à ne jamais utiliser pour enseigner.
const NOVELTY =
  /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|deranged|hysterical/i;

const PREF_KEY = 'lucia:voice:';

function voiceId(v: SpeechSynthesisVoice): string {
  return v.voiceURI || v.name;
}

function voiceScore(v: SpeechSynthesisVoice, lang: VoiceLang, idx: number): number {
  const tag = `${v.name} ${v.voiceURI}`;
  let score = 0;
  if (NOVELTY.test(v.name)) score -= 200;
  if (COMPACT.test(tag)) score -= 40;
  if (QUALITY.test(tag)) score += 60;
  if (/google/i.test(v.name)) score += 15;
  if (FEMALE[lang].test(v.name)) score += 20;
  score += (3 - Math.min(idx, 3)) * 5; // locale préférée d'abord (nl-NL avant nl-BE…)
  return score;
}

function poolFor(lang: VoiceLang): { v: SpeechSynthesisVoice; score: number }[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const voices = window.speechSynthesis.getVoices();
  const out: { v: SpeechSynthesisVoice; score: number }[] = [];
  for (const v of voices) {
    const code = v.lang.replace('_', '-');
    const idx = LOCALES[lang].findIndex((c) => c.toLowerCase() === code.toLowerCase());
    if (idx >= 0) out.push({ v, score: voiceScore(v, lang, idx) });
  }
  if (out.length === 0) {
    for (const v of voices) {
      if (v.lang.toLowerCase().startsWith(lang)) out.push({ v, score: voiceScore(v, lang, 3) });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export type VoiceChoice = { id: string; label: string; quality: 'haute' | 'standard' | 'basique' };

/** Voix disponibles pour une langue, les meilleures d'abord (sans les voix gadget). */
export function listVoices(lang: VoiceLang): VoiceChoice[] {
  return poolFor(lang)
    .filter(({ v }) => !NOVELTY.test(v.name))
    .map(({ v }) => {
      const tag = `${v.name} ${v.voiceURI}`;
      const quality = QUALITY.test(tag) ? 'haute' : COMPACT.test(tag) ? 'basique' : 'standard';
      const mark = quality === 'haute' ? ' · haute qualité' : quality === 'basique' ? ' · basique' : '';
      return { id: voiceId(v), label: `${v.name}${mark}`, quality };
    });
}

export function getPreferredVoice(lang: VoiceLang): string | null {
  try {
    return localStorage.getItem(PREF_KEY + lang);
  } catch {
    return null;
  }
}

export function setPreferredVoice(lang: VoiceLang, id: string | null) {
  try {
    if (id) localStorage.setItem(PREF_KEY + lang, id);
    else localStorage.removeItem(PREF_KEY + lang);
  } catch {
    /* ignore */
  }
}

/** Vrai si la meilleure voix trouvée est basique (typique d'un iPhone sans voix améliorée). */
export function bestVoiceIsBasic(lang: VoiceLang): boolean {
  const best = listVoices(lang)[0];
  return !!best && best.quality !== 'haute';
}

let token = 0;

export function getVoice(lang: VoiceLang): SpeechSynthesisVoice | undefined {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
  const pref = getPreferredVoice(lang);
  const pool = poolFor(lang);
  if (pref) {
    const chosen = pool.find(({ v }) => voiceId(v) === pref);
    if (chosen) return chosen.v;
  }
  return pool.find(({ v }) => !NOVELTY.test(v.name))?.v ?? pool[0]?.v;
}

/** Sur Apple, une vitesse très lente rend les voix métalliques et hachées : on la borne. */
function adjustRate(rate: number): number {
  return isAppleBrowser() ? Math.max(rate, 0.62) : rate;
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
      u.rate = adjustRate(item.rate);
      u.pitch = 1;
      u.volume = 1;
      u.onend = next;
      u.onerror = next;
      onItem?.(item);
      synth.speak(u);
    };
    next();
  });
}

/** Fait entendre un court échantillon de la voix choisie. */
export function previewVoice(lang: VoiceLang, text: string) {
  void speakQueue([{ text, lang, rate: 0.9 }]);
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
