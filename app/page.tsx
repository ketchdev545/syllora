'use client';

import { FormEvent, Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { GREETINGS, LANGS, LANG_CODES, isLang, type LangCode } from './lib/languages';
import type { Lesson, Phrase } from './lib/lesson';
import {
  bestVoiceIsBasic,
  getPreferredVoice,
  hasVoiceFor,
  isAppleBrowser,
  listVoices,
  pickMime,
  previewVoice,
  setPreferredVoice,
  speakQueue,
  srCtor,
  stopSpeech,
  type SRInstance,
  type SpeechItem,
  type VoiceLang,
} from './lib/speech';
import {
  GOALS,
  LEVELS,
  TONES,
  TONE_PHRASES,
  isGoal,
  isLevel,
  type Goal,
  type Level,
  type Tone,
} from './lib/profile';
import type { Quota, QuotaBucket } from './lib/quota';
import {
  align,
  evaluate,
  evaluateWord,
  liveCheck,
  norm,
  stripPunct,
  tokenStatus,
  tokenize,
  words,
  type WordStatus,
} from './lib/compare';
import Wave, { type WaveKind } from './components/Wave';
import Pron from './components/Pron';
import * as I from './components/Icons';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Phase = 'idle' | 'speaking' | 'listening' | 'thinking' | 'paused';
type Mode = 'free' | 'repeat' | 'word';

type Turn =
  | { role: 'user'; text: string; raw: string; hidden?: boolean }
  | { role: 'assistant'; lesson: Lesson; raw: string };

type Drill = { index: number; word: string; full: string; attempts: number; heard: string | null; done: boolean };
type Settings = { speakFr: boolean; autoListen: boolean; interrupt: boolean; tone: Tone };
type Profile = { level: Level | null; goal: Goal | null };

type Listener = {
  id: number;
  mode: Mode;
  target: string;
  done: boolean;
  stream: MediaStream | null;
  src: MediaStreamAudioSourceNode | null;
  analyser: AnalyserNode | null;
  buf: Uint8Array | null;
  rec: MediaRecorder | null;
  chunks: Blob[];
  mime: string;
  sr: SRInstance | null;
  srText: string;
  startedAt: number;
  voiceAt: number;
  spoke: boolean;
  voiceRun: number;
  floor: number;
  bump: number;
  interrupted: boolean;
  timer: number;
  hitIndex: number;
  hitCount: number;
  drilled: string | null;
};

const DEFAULT_SETTINGS: Settings = { speakFr: true, autoListen: true, interrupt: true, tone: 'direct' };
const DEFAULT_PROFILE: Profile = { level: null, goal: null };

const SAMPLES: Record<VoiceLang, string> = {
  fr: 'Bonjour, je suis Lucia.',
  nl: 'Goedendag, ik ben Lucia.',
  it: 'Ciao, sono Lucia.',
  en: 'Hello, I am Lucia.',
};

const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function Home() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [lang, setLang] = useState<LangCode>('nl');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [heard, setHeard] = useState('');
  const [listenMode, setListenMode] = useState<Mode>('free');
  const [wordStatus, setWordStatus] = useState<WordStatus[] | null>(null);
  const [drill, setDrill] = useState<Drill | null>(null);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [passedCount, setPassedCount] = useState(0);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [sheet, setSheet] = useState(false);
  const [composer, setComposer] = useState(false);
  const [draft, setDraft] = useState('');
  const [voiceOk, setVoiceOk] = useState<boolean | null>(null);
  const [liveSupported, setLiveSupported] = useState(true);
  const [carnet, setCarnet] = useState(false);
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [quota, setQuota] = useState<Quota | null>(null);
  const [now, setNow] = useState(0);
  const [, setVoiceTick] = useState(0);

  const langRef = useRef<LangCode>('nl');
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const profileRef = useRef<Profile>(DEFAULT_PROFILE);
  const turnsRef = useRef<Turn[]>([]);
  const sessionRef = useRef(0);
  const flowRef = useRef(0);
  const listenIdRef = useRef(0);
  const listenRef = useRef<Listener | null>(null);
  const levelRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const drillRef = useRef<Drill | null>(null);
  const passedRef = useRef<Set<string>>(new Set());
  const drillCountRef = useRef<Map<string, number>>(new Map());
  const srBrokenRef = useRef(false);

  const getLevel = useCallback(() => levelRef.current, []);
  const tp = () => TONE_PHRASES[settingsRef.current.tone];

  /* ----- préférences ----- */

  useEffect(() => {
    try {
      const s = localStorage.getItem('lucia:settings');
      if (s) setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(s) });
      const l = localStorage.getItem('lucia:lang');
      if (isLang(l)) setLang(l);
      const pr = localStorage.getItem('lucia:profile');
      if (pr) {
        const o = JSON.parse(pr) as { level?: unknown; goal?: unknown };
        setProfile({ level: isLevel(o.level) ? o.level : null, goal: isGoal(o.goal) ? o.goal : null });
      }
    } catch {
      /* ignore */
    }
    setLiveSupported(!!srCtor());
  }, []);

  useEffect(() => {
    settingsRef.current = settings;
    try {
      localStorage.setItem('lucia:settings', JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings]);

  useEffect(() => {
    profileRef.current = profile;
    try {
      localStorage.setItem('lucia:profile', JSON.stringify(profile));
    } catch {
      /* ignore */
    }
  }, [profile]);

  // Quota IA : on rafraîchit à l'ouverture des réglages, et on fait avancer le compte à rebours.
  useEffect(() => {
    if (!sheet) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [sheet]);

  useEffect(() => {
    if (!sheet) return;
    if (quota && Date.now() - quota.at < 30_000) return;
    let off = false;
    fetch('/api/quota')
      .then((r) => r.json())
      .then((d: { quota?: Quota }) => {
        if (!off && d.quota) setQuota(d.quota);
      })
      .catch(() => {
        /* ignore */
      });
    return () => {
      off = true;
    };
  }, [sheet]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    langRef.current = lang;
    try {
      localStorage.setItem('lucia:lang', lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  useEffect(() => {
    if (!('speechSynthesis' in window)) {
      setVoiceOk(false);
      return;
    }
    const synth = window.speechSynthesis;
    const check = () => {
      const r = hasVoiceFor(lang);
      if (r !== null) setVoiceOk(r);
      setVoiceTick((n) => n + 1);
    };
    check();
    synth.addEventListener('voiceschanged', check);
    return () => synth.removeEventListener('voiceschanged', check);
  }, [lang]);

  useEffect(() => () => stopEverything(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (next: Turn[]) => {
    turnsRef.current = next;
    setTurns(next);
  };

  /* ------------------------------------------------------------------ */
  /* Voix de Lucia                                                       */
  /* ------------------------------------------------------------------ */

  async function speakLesson(lesson: Lesson, preface: SpeechItem[] = []) {
    const L = langRef.current;
    const fr = settingsRef.current.speakFr;
    const items: SpeechItem[] = [...preface];
    if (fr && lesson.explication) items.push({ text: lesson.explication, lang: 'fr', rate: 1 });
    lesson.phrases.forEach((p, i) =>
      items.push({ text: p.cible, lang: L, rate: p.lent ? 0.55 : 0.85, key: `p${i}` }),
    );
    if (fr && lesson.consigne) items.push({ text: lesson.consigne, lang: 'fr', rate: 1 });
    await speakQueue(items, (it) => setSpeakingKey(it.key ?? null));
    setSpeakingKey(null);
  }

  async function afterLesson(lesson: Lesson, sid: number, preface: SpeechItem[] = []) {
    const fid = ++flowRef.current;
    drillRef.current = null;
    setDrill(null);
    setWordStatus(null);
    setHeard('');
    setPhase('speaking');
    await speakLesson(lesson, preface);
    if (sid !== sessionRef.current || fid !== flowRef.current) return;
    if (lesson.repeter) void listen('repeat', lesson.repeter);
    else if (settingsRef.current.autoListen) void listen('free');
    else setPhase('paused');
  }

  /* ------------------------------------------------------------------ */
  /* Envoi au professeur                                                 */
  /* ------------------------------------------------------------------ */

  async function send(text: string, opts: { display?: string; hidden?: boolean; preface?: SpeechItem[] } = {}) {
    const t = text.trim();
    if (!t) return;
    const sid = sessionRef.current;
    setError(null);
    stopSpeech();
    cancelListener();
    const fid = ++flowRef.current;

    const history: Turn[] = [
      ...turnsRef.current,
      { role: 'user', text: opts.display ?? t, raw: t, hidden: opts.hidden },
    ];
    commit(history);
    setPhase('thinking');

    const request = fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lang: langRef.current,
        tone: settingsRef.current.tone,
        level: profileRef.current.level,
        goal: profileRef.current.goal,
        messages: history.map((h) => ({ role: h.role, content: h.raw })),
      }),
    }).then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur du serveur.');
      return data as { lesson: Lesson; raw: string; quota?: Quota };
    });
    const settled = request.then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, e }),
    );

    try {
      if (opts.preface?.length) {
        setPhase('speaking');
        await speakQueue(opts.preface);
        if (sid !== sessionRef.current || fid !== flowRef.current) return;
        setPhase('thinking');
      }
      const r = await settled;
      if (sid !== sessionRef.current || fid !== flowRef.current) return;
      if (!r.ok) throw r.e;
      if (r.v.quota) setQuota(r.v.quota);
      commit([...history, { role: 'assistant', lesson: r.v.lesson, raw: r.v.raw }]);
      await afterLesson(r.v.lesson, sid);
    } catch (e) {
      if (sid !== sessionRef.current) return;
      setError(e instanceof Error ? e.message : 'Erreur inconnue.');
      setPhase('paused');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Reprise d'un mot (Lucia interrompt)                                 */
  /* ------------------------------------------------------------------ */

  async function startDrill(target: string, index: number, heardWord: string | null, live: boolean) {
    const sid = sessionRef.current;
    const key = norm(target);
    const n = (drillCountRef.current.get(key) ?? 0) + 1;
    drillCountRef.current.set(key, n);

    const tok = tokenize(target).find((t) => t.idx.includes(index));
    const word = stripPunct(tok?.display ?? words(target)[index] ?? '');
    if (!word) {
      await send(`[Événement] Difficulté sur « ${target} » : l’élève bute sur un mot. Aide-le.`, { hidden: true });
      return;
    }
    if (n > 3) {
      await escalate(target, word, heardWord ?? '');
      return;
    }

    const d: Drill = { index, word, full: target, attempts: 0, heard: heardWord, done: false };
    drillRef.current = d;
    setDrill(d);
    setWordStatus((prev) => {
      const base = prev && prev.length === words(target).length ? [...prev] : words(target).map(() => 'ok' as WordStatus);
      base[index] = 'bad';
      return base;
    });

    const fid = ++flowRef.current;
    setPhase('speaking');
    const L = langRef.current;
    await speakQueue([
      { text: pick(live ? tp().cuts : tp().soft), lang: 'fr', rate: 1.05 },
      { text: 'Écoute le mot.', lang: 'fr', rate: 1 },
      { text: word, lang: L, rate: 0.5 },
      { text: word, lang: L, rate: 0.8 },
      { text: 'À toi.', lang: 'fr', rate: 1 },
    ]);
    if (sid !== sessionRef.current || fid !== flowRef.current) return;
    void listen('word', word);
  }

  async function escalate(full: string, word: string, heardWord: string) {
    drillRef.current = null;
    setDrill(null);
    await send(
      `[Événement] Difficulté : l’élève n’arrive pas à dire « ${word} » dans « ${full} ». Le mot entendu est « ${heardWord || 'rien de net'} ». Donne un conseil d’articulation concret, une version syllabée lente, puis fais répéter.`,
      { hidden: true, preface: [{ text: tp().escalate, lang: 'fr', rate: 1 }] },
    );
  }

  async function succeed(target: string, drilledWord: string | null) {
    passedRef.current.add(norm(target));
    setPassedCount(passedRef.current.size);
    drillCountRef.current.delete(norm(target));
    const ev = drilledWord
      ? `[Événement] Répétition réussie : « ${target} » (après reprise du mot « ${drilledWord} »).`
      : `[Événement] Répétition réussie : « ${target} ».`;
    await send(ev, { hidden: true, preface: [{ text: pick(tp().praise), lang: 'fr', rate: 1 }] });
  }

  async function handleHeard(text: string, L: Listener) {
    const sid = sessionRef.current;

    if (L.mode === 'free') {
      await send(text);
      return;
    }

    if (L.mode === 'repeat') {
      const v = evaluate(L.target, text);
      setWordStatus(v.status);
      if (v.offTopic) {
        await send(text);
        return;
      }
      if (v.pass) {
        await succeed(L.target, L.drilled);
        return;
      }
      if (v.worst !== null) {
        await startDrill(L.target, v.worst, v.heardFor[v.worst], false);
        return;
      }
      await send(text);
      return;
    }

    // mode « word »
    const d = drillRef.current;
    if (!d) {
      await send(text);
      return;
    }
    const r = evaluateWord(d.word, text);
    if (r.pass) {
      const fid = ++flowRef.current;
      const done = { ...d, done: true };
      drillRef.current = done;
      setDrill(done);
      setPhase('speaking');
      await speakQueue([
        { text: pick(tp().praise), lang: 'fr', rate: 1 },
        { text: 'Maintenant, la phrase entière.', lang: 'fr', rate: 1 },
      ]);
      if (sid !== sessionRef.current || fid !== flowRef.current) return;
      drillRef.current = null;
      setDrill(null);
      void listen('repeat', d.full, d.word);
      return;
    }

    const attempts = d.attempts + 1;
    if (attempts >= 3) {
      await escalate(d.full, d.word, r.heard);
      return;
    }
    const nd = { ...d, attempts, heard: r.heard || null };
    drillRef.current = nd;
    setDrill(nd);
    const fid = ++flowRef.current;
    setPhase('speaking');
    const L2 = langRef.current;
    await speakQueue([
      { text: attempts === 1 ? tp().retry1 : tp().retry2, lang: 'fr', rate: 1 },
      { text: d.word, lang: L2, rate: 0.45 },
      { text: 'À toi.', lang: 'fr', rate: 1 },
    ]);
    if (sid !== sessionRef.current || fid !== flowRef.current) return;
    void listen('word', d.word);
  }

  /* ------------------------------------------------------------------ */
  /* Écoute (micro, onde, reconnaissance en direct)                      */
  /* ------------------------------------------------------------------ */

  function releaseListener(L: Listener) {
    try {
      L.src?.disconnect();
    } catch {
      /* ignore */
    }
    L.stream?.getTracks().forEach((t) => t.stop());
    L.stream = null;
  }

  function cancelListener() {
    const L = listenRef.current;
    if (L) void finishListening(L, 'cancel');
  }

  async function listen(mode: Mode, target = '', drilledWord: string | null = null) {
    const sid = sessionRef.current;
    ++flowRef.current;
    cancelListener();
    stopSpeech();
    setError(null);
    setHeard('');
    setListenMode(mode);
    if (mode === 'repeat') setWordStatus(words(target).map(() => 'pending' as WordStatus));
    else if (mode === 'free') setWordStatus(null);

    const Ctor = srCtor();
    const useSR = mode !== 'free' && !!Ctor && !srBrokenRef.current;
    const apple = isAppleBrowser();
    const needStream = !useSR || !apple;
    const needRecorder = !useSR;

    const L: Listener = {
      id: ++listenIdRef.current,
      mode,
      target,
      done: false,
      stream: null,
      src: null,
      analyser: null,
      buf: null,
      rec: null,
      chunks: [],
      mime: '',
      sr: null,
      srText: '',
      startedAt: performance.now(),
      voiceAt: 0,
      spoke: false,
      voiceRun: 0,
      floor: 0.01,
      bump: 0,
      interrupted: false,
      timer: 0,
      hitIndex: -1,
      hitCount: 0,
      drilled: drilledWord,
    };
    listenRef.current = L;
    setPhase('listening');

    if (needStream && !navigator.mediaDevices?.getUserMedia) {
      L.done = true;
      listenRef.current = null;
      setError('Ce navigateur ne permet pas l’enregistrement audio. Utilise le clavier.');
      setPhase('paused');
      return;
    }

    try {
      if (needStream) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        if (L.done || sid !== sessionRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        L.stream = stream;

        const AC =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = audioCtxRef.current ?? (audioCtxRef.current = new AC());
        if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
        L.src = ctx.createMediaStreamSource(stream);
        L.analyser = ctx.createAnalyser();
        L.analyser.fftSize = 1024;
        L.src.connect(L.analyser);
        L.buf = new Uint8Array(L.analyser.fftSize);

        if (needRecorder) {
          const mime = pickMime();
          const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
          L.mime = rec.mimeType || mime || 'audio/webm';
          rec.ondataavailable = (e) => {
            if (e.data.size > 0) L.chunks.push(e.data);
          };
          rec.start();
          L.rec = rec;
        }
      }

      if (useSR && Ctor) {
        const sr = new Ctor();
        sr.lang = LANGS[langRef.current].sr;
        sr.continuous = true;
        sr.interimResults = true;
        sr.maxAlternatives = 1;
        sr.onresult = (e) => {
          if (L.done) return;
          let t = '';
          for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript + ' ';
          L.srText = t.trim();
          L.voiceAt = performance.now();
          L.spoke = true;
          L.bump = 1;
          onLive(L, !!e.results[e.results.length - 1]?.isFinal);
        };
        sr.onerror = (e) => {
          if (L.done || e.error === 'no-speech' || e.error === 'aborted') return;
          if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
            void finishListening(L, 'cancel');
            setError('Autorise le micro et la reconnaissance vocale dans le navigateur.');
            setPhase('paused');
            return;
          }
          // Reconnaissance en direct indisponible : on bascule sur enregistrement + transcription.
          srBrokenRef.current = true;
          setLiveSupported(false);
          void finishListening(L, 'cancel').then(() => {
            if (sid === sessionRef.current) void listen(mode, target, drilledWord);
          });
        };
        sr.onend = () => {
          if (!L.done) void finishListening(L, L.spoke ? 'silence' : 'timeout');
        };
        L.sr = sr;
        sr.start();
      }

      L.startedAt = performance.now();
      L.timer = window.setInterval(() => tick(L), 60);
    } catch {
      L.done = true;
      releaseListener(L);
      if (listenRef.current === L) listenRef.current = null;
      setError('Micro inaccessible. Autorise-le dans le navigateur (HTTPS ou localhost requis).');
      setPhase('paused');
    }
  }

  function tick(L: Listener) {
    if (L.done) return;
    const now = performance.now();

    if (L.analyser && L.buf) {
      L.analyser.getByteTimeDomainData(L.buf as Uint8Array<ArrayBuffer>);
      let sum = 0;
      for (let i = 0; i < L.buf.length; i++) {
        const v = (L.buf[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / L.buf.length);
      if (now - L.startedAt < 400) L.floor = Math.max(L.floor, Math.min(rms, 0.06));
      const voice = rms > Math.max(0.03, L.floor * 2.4);
      L.voiceRun = voice ? L.voiceRun + 1 : 0;
      if (voice) L.voiceAt = now;
      if (L.voiceRun >= 3) L.spoke = true;
      levelRef.current = Math.min(1, Math.max(0, (rms - L.floor) * 9));
    } else {
      L.bump *= 0.9;
      levelRef.current = L.bump * 0.7;
    }

    const silence = L.mode === 'free' ? 1500 : L.mode === 'repeat' ? 1300 : 1100;
    if (L.spoke && L.voiceAt) {
      const quiet = now - L.voiceAt;
      if (L.sr && !L.srText && quiet < silence + 1800) return; // on laisse la reconnaissance rattraper
      if (quiet > silence) {
        void finishListening(L, 'silence');
        return;
      }
    }
    if (!L.spoke && now - L.startedAt > 12000) {
      void finishListening(L, 'timeout');
      return;
    }
    if (now - L.startedAt > 60000) void finishListening(L, 'silence');
  }

  function onLive(L: Listener, isFinal: boolean) {
    setHeard(L.srText);
    if (L.mode !== 'repeat') return;

    const exp = words(L.target);
    const hrd = words(L.srText);
    const al = align(exp, hrd, true);
    const status = al.status.map((s, k) =>
      !isFinal && s === 'bad' && al.heardIdx[k] === hrd.length - 1 ? ('pending' as WordStatus) : s,
    );
    setWordStatus(status);

    if (!settingsRef.current.interrupt || L.interrupted) return;
    const hit = liveCheck(L.target, L.srText);
    if (!hit) {
      L.hitIndex = -1;
      L.hitCount = 0;
      return;
    }
    if (hit.index === L.hitIndex) L.hitCount++;
    else {
      L.hitIndex = hit.index;
      L.hitCount = 1;
    }
    if (L.hitCount >= 2) {
      L.interrupted = true;
      void finishListening(L, 'cancel');
      void startDrill(L.target, hit.index, hit.heard, true);
    }
  }

  async function finishListening(L: Listener, reason: 'silence' | 'timeout' | 'manual' | 'cancel') {
    if (L.done) return;
    L.done = true;
    if (listenRef.current === L) listenRef.current = null;
    window.clearInterval(L.timer);
    levelRef.current = 0;
    const sid = sessionRef.current;

    if (L.sr) {
      const s = L.sr;
      s.onresult = null;
      s.onerror = null;
      s.onend = null;
      try {
        s.abort();
      } catch {
        /* ignore */
      }
    }

    let blob: Blob | null = null;
    if (L.rec && L.rec.state !== 'inactive') {
      const r = L.rec;
      blob = await new Promise<Blob>((resolve) => {
        r.onstop = () => resolve(new Blob(L.chunks, { type: L.mime }));
        try {
          r.stop();
        } catch {
          resolve(new Blob(L.chunks, { type: L.mime }));
        }
      });
    }
    releaseListener(L);
    if (reason === 'cancel' || sid !== sessionRef.current) return;

    const duration = performance.now() - L.startedAt;
    let text = '';

    if (L.rec) {
      const nothing = !L.spoke || !blob || blob.size < 1500 || duration < 700;
      if (nothing) {
        setPhase('paused');
        if (reason === 'manual') setError('Je n’ai rien entendu. Touche, parle, puis touche à nouveau.');
        return;
      }
      setPhase('thinking');
      try {
        const form = new FormData();
        const ext = L.mime.includes('mp4') ? 'mp4' : L.mime.includes('ogg') ? 'ogg' : 'webm';
        form.append('file', blob as Blob, `audio.${ext}`);
        if (L.mode !== 'free') form.append('language', LANGS[langRef.current].stt);
        const res = await fetch('/api/transcribe', { method: 'POST', body: form });
        const data = await res.json().catch(() => ({}));
        if (sid !== sessionRef.current) return;
        if (!res.ok) throw new Error(data.error || 'La transcription a échoué.');
        text = (data.text as string) || '';
      } catch (e) {
        if (sid !== sessionRef.current) return;
        setError(e instanceof Error ? e.message : 'Erreur inconnue.');
        setPhase('paused');
        return;
      }
      if (!text) {
        setError('Je n’ai rien entendu. Rapproche-toi du micro et réessaie.');
        setPhase('paused');
        return;
      }
    } else {
      text = L.srText.trim();
      if (!text) {
        setPhase('paused');
        if (reason !== 'timeout') setError('Je n’ai rien entendu. Rapproche-toi du micro et réessaie.');
        return;
      }
    }

    setHeard(text);
    await handleHeard(text, L);
  }

  /* ------------------------------------------------------------------ */
  /* Actions                                                             */
  /* ------------------------------------------------------------------ */

  function latestLesson(): Lesson | null {
    for (let i = turnsRef.current.length - 1; i >= 0; i--) {
      const t = turnsRef.current[i];
      if (t.role === 'assistant') return t.lesson;
    }
    return null;
  }

  function listenDefault() {
    const d = drillRef.current;
    if (d && !d.done) return void listen('word', d.word);
    const lesson = latestLesson();
    if (lesson?.repeter && !passedRef.current.has(norm(lesson.repeter))) return void listen('repeat', lesson.repeter);
    return void listen('free');
  }

  function stopEverything() {
    sessionRef.current++;
    flowRef.current++;
    stopSpeech();
    cancelListener();
    levelRef.current = 0;
    drillRef.current = null;
  }

  async function startSession(code: LangCode) {
    stopEverything();
    langRef.current = code;
    setLang(code);
    setError(null);
    setSheet(false);
    setComposer(false);
    setCarnet(false);

    // iOS/Safari : la synthèse vocale et l'audio doivent être « débloqués » par un geste.
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(''));
      } catch {
        /* ignore */
      }
    }
    try {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current) audioCtxRef.current = new AC();
      void audioCtxRef.current.resume();
    } catch {
      /* ignore */
    }

    const sid = ++sessionRef.current;
    passedRef.current = new Set();
    drillCountRef.current = new Map();
    setPassedCount(0);
    const g = GREETINGS[code];
    const prof = profileRef.current;
    if (prof.level) {
      // Niveau donné d'avance : Lucia démarre directement la leçon, sans questions.
      commit([]);
      const lv = LEVELS.find((x) => x.code === prof.level);
      const gl = GOALS.find((x) => x.code === prof.goal);
      await send(
        `[Événement] Début du cours. L’élève a déjà indiqué son niveau : ${lv?.label ?? prof.level} (${lv?.desc ?? ''})${gl ? ` et son objectif : ${gl.label.toLowerCase()}` : ''}. Ne pose aucune question de niveau : commence directement la première leçon à ce niveau.`,
        { hidden: true },
      );
      if (sid !== sessionRef.current) return;
      if (!turnsRef.current.some((t) => t.role === 'assistant')) {
        commit([...turnsRef.current, { role: 'assistant', lesson: g, raw: JSON.stringify(g) }]);
      }
      return;
    }
    commit([{ role: 'assistant', lesson: g, raw: JSON.stringify(g) }]);
    await afterLesson(g, sid);
  }

  function endSession() {
    stopEverything();
    commit([]);
    setPhase('idle');
    setError(null);
    setDraft('');
    setDrill(null);
    setWordStatus(null);
    setHeard('');
    setSheet(false);
    setComposer(false);
  }

  function onPill() {
    if (phase === 'idle') void startSession(lang);
    else if (phase === 'speaking') {
      stopSpeech();
      listenDefault();
    } else if (phase === 'listening') {
      const L = listenRef.current;
      if (L) void finishListening(L, 'manual');
    } else if (phase === 'paused') listenDefault();
  }

  function onSubmitText(e: FormEvent) {
    e.preventDefault();
    const t = draft.trim();
    if (!t || phase === 'thinking') return;
    setDraft('');
    setComposer(false);
    void send(t);
  }

  function playWord(w: string, rate = 0.6) {
    if (!w || phase === 'listening' || phase === 'thinking') return;
    void speakQueue([{ text: w, lang: langRef.current, rate }]);
  }

  async function playPhrase(p: Phrase, slow: boolean) {
    if (phase === 'listening' || phase === 'thinking' || phase === 'idle') return;
    void speakQueue([{ text: p.cible, lang: langRef.current, rate: slow ? 0.5 : 0.85 }]);
  }

  function replay() {
    const lesson = latestLesson();
    if (!lesson || phase === 'thinking' || phase === 'idle') return;
    void afterLesson(lesson, sessionRef.current);
  }

  /* ------------------------------------------------------------------ */
  /* Rendu                                                               */
  /* ------------------------------------------------------------------ */

  const assistants = turns.filter((t): t is Extract<Turn, { role: 'assistant' }> => t.role === 'assistant');
  const current = assistants.length ? assistants[assistants.length - 1].lesson : null;
  const older = assistants.slice(0, -1);
  const stepNo = assistants.length;
  const busy = phase === 'thinking';

  const targetNorm = current?.repeter ? norm(current.repeter) : '';
  const targetIdx = current ? current.phrases.findIndex((p) => norm(p.cible) === targetNorm) : -1;
  const showStatus =
    !!wordStatus && !!current?.repeter && ((phase === 'listening' && listenMode === 'repeat') || !!drill);

  const drillPron = (() => {
    if (!drill || !current) return '';
    const p = current.phrases.find((x) => norm(x.cible) === norm(drill.full));
    if (!p) return '';
    const toks = tokenize(p.cible);
    const pr = p.prononciation.split(/\s+/).filter(Boolean);
    if (toks.length !== pr.length) return '';
    const k = toks.findIndex((t) => t.idx.includes(drill.index));
    return k >= 0 ? pr[k] : '';
  })();

  const waveKind: WaveKind =
    phase === 'listening' ? 'user' : phase === 'speaking' ? 'lucia' : phase === 'thinking' ? 'think' : 'rest';

  let caption = '';
  if (error) caption = error;
  else if (phase === 'speaking') caption = drill ? 'Lucia reprend le mot' : 'Lucia parle · touche pour l’interrompre';
  else if (phase === 'listening') {
    caption = heard
      ? `« ${heard} »`
      : listenMode === 'word'
        ? `Dis seulement « ${drill?.word ?? ''} »`
        : listenMode === 'repeat'
          ? 'À toi : répète la phrase'
          : 'Je t’écoute';
  } else if (phase === 'thinking') caption = 'Lucia réfléchit…';
  else if (phase === 'paused') caption = 'Touche pour répondre';

  const pillLabel =
    phase === 'idle'
      ? 'Commencer le cours'
      : phase === 'speaking'
        ? 'Lucia parle'
        : phase === 'listening'
          ? 'Je t’écoute'
          : phase === 'thinking'
            ? 'Un instant'
            : 'Parler à Lucia';

  const info = LANGS[lang];

  const dock = (
    <div className="dock">
      <div className="dock-inner">
        <p className={`caption ${error ? 'is-error' : ''}`} aria-live="polite">
          {phase === 'idle' ? '' : caption}
        </p>

        {composer && phase !== 'idle' ? (
          <form className="composer" onSubmit={onSubmitText}>
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Écris en français ou en ${info.name.toLowerCase()}`}
              aria-label="Message écrit"
              enterKeyHint="send"
            />
            <button type="submit" className="round is-ink" disabled={!draft.trim() || busy} aria-label="Envoyer">
              <I.Send />
            </button>
            <button type="button" className="round" onClick={() => setComposer(false)} aria-label="Fermer le clavier">
              <I.Close />
            </button>
          </form>
        ) : (
          <div className={`controls ${phase === 'idle' ? 'solo' : ''}`}>
            {phase !== 'idle' && (
              <button className="round" onClick={() => setComposer(true)} aria-label="Écrire un message">
                <I.Keyboard />
              </button>
            )}
            <button
              className={`pill is-${phase}`}
              onClick={onPill}
              disabled={busy}
              aria-label={pillLabel}
            >
              <Wave kind={phase === 'idle' ? 'rest' : waveKind} getLevel={getLevel} />
              <span>{pillLabel}</span>
            </button>
            {phase !== 'idle' && (
              <button className="round" onClick={replay} disabled={busy} aria-label="Réécouter Lucia">
                <I.Replay />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  /* ----- Accueil ----- */
  if (phase === 'idle') {
    return (
      <main className="landing">
        <div className="col">
          <header className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>Lucia</span>
          </header>

          <section className="hero" data-enter>
            <p className="eyebrow">Cours de langue · à l’oral</p>
            <h1>
              Parle d’abord.
              <br />
              <em>Le reste suit.</em>
            </h1>
            <p className="lede">
              Lucia t’écoute pendant que tu répètes. Quand un mot accroche, elle t’arrête, te le fait redire, et
              reprend la phrase jusqu’à ce que ça sonne juste.
            </p>
          </section>

          <section className="langs" role="radiogroup" aria-label="Langue du cours" data-enter>
            {LANG_CODES.map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={lang === c}
                className="lang-row"
                onClick={() => setLang(c)}
              >
                <span className="lang-native">{LANGS[c].native}</span>
                <span className="lang-name">{LANGS[c].name}</span>
                <span className="lang-dot" aria-hidden="true" />
              </button>
            ))}
          </section>

          <section className="profile" data-enter>
            <p className="eyebrow">
              Ton niveau <span className="opt">facultatif</span>
            </p>
            <div className="chips" role="radiogroup" aria-label="Ton niveau">
              {LEVELS.map((l) => (
                <button
                  key={l.code}
                  role="radio"
                  aria-checked={profile.level === l.code}
                  className="opt-chip"
                  onClick={() =>
                    setProfile((p) =>
                      p.level === l.code ? { level: null, goal: null } : { ...p, level: l.code },
                    )
                  }
                >
                  {l.label}
                </button>
              ))}
            </div>
            {profile.level ? (
              <>
                <p className="hint">
                  {LEVELS.find((l) => l.code === profile.level)?.desc}. Lucia démarre directement à ce niveau.
                </p>
                <p className="eyebrow">
                  Ton objectif <span className="opt">facultatif</span>
                </p>
                <div className="chips" role="radiogroup" aria-label="Ton objectif">
                  {GOALS.map((g) => (
                    <button
                      key={g.code}
                      role="radio"
                      aria-checked={profile.goal === g.code}
                      className="opt-chip"
                      onClick={() => setProfile((p) => ({ ...p, goal: p.goal === g.code ? null : g.code }))}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="hint">Tu peux passer cette étape : Lucia te posera elle-même quelques questions.</p>
            )}
          </section>

          {voiceOk === false && (
            <p className="note">
              Aucune voix {info.name.toLowerCase()} détectée sur cet appareil : installe-en une dans les réglages du
              système pour entendre Lucia correctement.
            </p>
          )}
          {!liveSupported && (
            <p className="note">
              Ce navigateur ne permet pas à Lucia de t’interrompre en direct. Elle te corrigera après chaque phrase.
              Chrome et Safari offrent l’expérience complète.
            </p>
          )}
          <p className="fine">Rien n’est enregistré. Ta voix n’est envoyée qu’au moment de la transcription.</p>
        </div>
        {dock}
      </main>
    );
  }

  /* ----- Cours ----- */
  return (
    <main className="session" data-phase={phase}>
      <header className="bar">
        <div className="bar-inner">
          <button className="chip" onClick={() => setSheet(true)} aria-label="Changer de langue">
            {info.native}
            <I.Chevron />
          </button>
          <span className="bar-title">Lucia</span>
          <button className="icon-btn" onClick={() => setSheet(true)} aria-label="Réglages">
            <I.Dots />
          </button>
        </div>
        <span className={`progress ${busy ? 'is-on' : ''}`} aria-hidden="true" />
      </header>

      <div className="col course">
        {voiceOk === false && (
          <p className="note">Aucune voix {info.name.toLowerCase()} détectée : Lucia ne pourra pas lire correctement.</p>
        )}

        {current && (
          <article key={stepNo} className={`lesson ${busy ? 'is-dim' : ''}`} data-enter>
            <div className="meta">
              <span>Étape {String(stepNo).padStart(2, '0')}</span>
              <span className="meta-sep" aria-hidden="true" />
              <span>
                {passedCount} {passedCount > 1 ? 'phrases réussies' : 'phrase réussie'}
              </span>
            </div>

            {current.titre && <h2 className="title">{current.titre}</h2>}
            {current.explication && <p className="explain">{current.explication}</p>}

            {current.correction && (
              <div className="correction">
                {current.correction.entendu && (
                  <p>
                    <span className="label">Entendu</span>
                    <s>{current.correction.entendu}</s>
                  </p>
                )}
                {current.correction.attendu && (
                  <p>
                    <span className="label">Attendu</span>
                    <strong>{current.correction.attendu}</strong>
                  </p>
                )}
                {current.correction.conseil && <p className="advice">{current.correction.conseil}</p>}
              </div>
            )}

            {drill && (
              <section className="drill" data-done={drill.done}>
                <p className="eyebrow">{drill.done ? 'Voilà' : 'Reprends ce mot'}</p>
                <p className="drill-word" lang={lang}>
                  {drill.word}
                </p>
                {drillPron && <Pron text={drillPron} />}
                {drill.heard && !drill.done && <p className="drill-heard">J’ai entendu « {drill.heard} »</p>}
                <div className="tries" aria-hidden="true">
                  {[0, 1, 2].map((n) => (
                    <span key={n} className={n < drill.attempts ? 'is-used' : ''} />
                  ))}
                </div>
              </section>
            )}

            {current.phrases.map((p, i) => {
              const isTarget = i === targetIdx;
              const toks = tokenize(p.cible);
              return (
                <section
                  className="phrase"
                  key={i}
                  data-target={isTarget}
                  data-speaking={speakingKey === `p${i}`}
                  data-live={isTarget && showStatus}
                >
                  {isTarget && <span className="tag">À répéter</span>}
                  <p className="cible" lang={lang}>
                    {toks.map((t, k) => (
                      <Fragment key={k}>
                        <button
                          className="w"
                          data-s={isTarget && showStatus ? tokenStatus(t, wordStatus) : undefined}
                          onClick={() => playWord(stripPunct(t.display))}
                        >
                          {t.display}
                        </button>{' '}
                      </Fragment>
                    ))}
                  </p>
                  {p.prononciation && <Pron text={p.prononciation} />}
                  {p.fr && <p className="trad">{p.fr}</p>}
                  <div className="tools">
                    <button className="tool" onClick={() => playPhrase(p, false)} disabled={busy}>
                      <I.Speaker /> Écouter
                    </button>
                    <button className="tool" onClick={() => playPhrase(p, true)} disabled={busy}>
                      <I.Slow /> Lentement
                    </button>
                  </div>
                </section>
              );
            })}

            {current.repeter && targetIdx < 0 && (
              <section className="phrase" data-target="true" data-live={showStatus}>
                <span className="tag">À répéter</span>
                <p className="cible" lang={lang}>
                  {tokenize(current.repeter).map((t, k) => (
                    <Fragment key={k}>
                      <button
                        className="w"
                        data-s={showStatus ? tokenStatus(t, wordStatus) : undefined}
                        onClick={() => playWord(stripPunct(t.display))}
                      >
                        {t.display}
                      </button>{' '}
                    </Fragment>
                  ))}
                </p>
              </section>
            )}

            {current.notes.length > 0 && (
              <section className="notes">
                <p className="eyebrow">À retenir</p>
                <ul>
                  {current.notes.map((n, i) => (
                    <li key={i}>
                      <button onClick={() => playWord(n.mot, 0.7)}>
                        <b lang={lang}>{n.mot}</b>
                        <span>{n.fr}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {current.consigne && (
              <p className="consigne">
                <span aria-hidden="true">→</span> {current.consigne}
              </p>
            )}

            {listenMode === 'repeat' && phase === 'listening' && (
              <button className="ask" onClick={() => void listen('free')}>
                Poser une question à Lucia
              </button>
            )}
          </article>
        )}

        {older.length > 0 && (
          <section className="carnet">
            <button className="carnet-toggle" onClick={() => setCarnet((c) => !c)} aria-expanded={carnet}>
              <span>Carnet de la session</span>
              <span className="count">{older.reduce((n, a) => n + a.lesson.phrases.length, 0)}</span>
            </button>
            {carnet && (
              <ul>
                {[...older].reverse().flatMap((a, ai) =>
                  a.lesson.phrases.map((p, pi) => (
                    <li key={`${ai}-${pi}`}>
                      <button onClick={() => playPhrase(p, false)}>
                        <span className="c-cible" lang={lang}>
                          {p.cible}
                          {passedRef.current.has(norm(p.cible)) && (
                            <span className="c-ok" aria-label="réussie">
                              <I.Check />
                            </span>
                          )}
                        </span>
                        <span className="c-fr">{p.fr}</span>
                      </button>
                    </li>
                  )),
                )}
              </ul>
            )}
          </section>
        )}
      </div>

      {dock}

      {sheet && (
        <div className="sheet-wrap" role="dialog" aria-modal="true" aria-label="Réglages">
          <button className="scrim" aria-label="Fermer" onClick={() => setSheet(false)} />
          <div className="sheet">
            <div className="sheet-head">
              <h3>Réglages</h3>
              <button className="icon-btn" onClick={() => setSheet(false)} aria-label="Fermer">
                <I.Close />
              </button>
            </div>

            <p className="eyebrow">Langue du cours</p>
            <div className="sheet-langs" role="radiogroup">
              {LANG_CODES.map((c) => (
                <button
                  key={c}
                  role="radio"
                  aria-checked={lang === c}
                  className="lang-row small"
                  onClick={() => (c === lang ? setSheet(false) : void startSession(c))}
                >
                  <span className="lang-native">{LANGS[c].native}</span>
                  <span className="lang-name">{LANGS[c].name}</span>
                  <span className="lang-dot" aria-hidden="true" />
                </button>
              ))}
            </div>
            <p className="hint">Changer de langue recommence le cours.</p>

            <p className="eyebrow">Lucia</p>
            <Toggle
              label="Peut m’interrompre en direct"
              hint={liveSupported ? 'Elle t’arrête dès qu’un mot est faux.' : 'Indisponible sur ce navigateur.'}
              checked={settings.interrupt && liveSupported}
              disabled={!liveSupported}
              onChange={(v) => setSettings((s) => ({ ...s, interrupt: v }))}
            />
            <Toggle
              label="Écoute automatique"
              hint="Le micro s’ouvre dès qu’elle a fini de parler."
              checked={settings.autoListen}
              onChange={(v) => setSettings((s) => ({ ...s, autoListen: v }))}
            />
            <Toggle
              label="Lit les explications en français"
              checked={settings.speakFr}
              onChange={(v) => setSettings((s) => ({ ...s, speakFr: v }))}
            />

            <p className="eyebrow">Ton de Lucia</p>
            <div className="seg" role="radiogroup" aria-label="Ton de Lucia">
              {TONES.map((t) => (
                <button
                  key={t.code}
                  role="radio"
                  aria-checked={settings.tone === t.code}
                  onClick={() => setSettings((st) => ({ ...st, tone: t.code }))}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <p className="hint">{TONES.find((t) => t.code === settings.tone)?.hint} S’applique à la prochaine réponse.</p>

            <p className="eyebrow">Voix</p>
            <VoicePicker label={`Voix en ${info.name.toLowerCase()}`} lang={lang} />
            <VoicePicker label="Voix en français" lang="fr" />
            {isAppleBrowser() && (bestVoiceIsBasic(lang) || bestVoiceIsBasic('fr')) && (
              <p className="hint">
                Les voix de cet iPhone sont basiques, d’où le son métallique. Dans Réglages › Accessibilité › Contenu
                énoncé › Voix, télécharge une voix « Améliorée » ou « Premium » pour le français et pour {info.name.toLowerCase()},
                puis reviens ici et choisis-la.
              </p>
            )}

            <p className="eyebrow">Quota IA</p>
            {quota && (quota.tokens || quota.requests) ? (
              <>
                <QuotaBar label="Jetons par minute" bucket={quota.tokens} now={now} />
                <QuotaBar label="Requêtes aujourd’hui" bucket={quota.requests} now={now} />
                <p className="hint">Quota partagé de l’application, mis à jour à chaque réponse de Lucia.</p>
              </>
            ) : (
              <p className="hint">Lecture du quota…</p>
            )}

            <button className="end" onClick={endSession}>
              Terminer la session
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

function fmtNum(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.0', '')}k` : String(n);
}

function fmtWait(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.round(m / 60)} h`;
}

function QuotaBar({ label, bucket, now }: { label: string; bucket: QuotaBucket | null; now: number }) {
  if (!bucket) return null;
  const refilled = now > bucket.resetAt;
  const remaining = refilled ? bucket.limit : bucket.remaining;
  const pct = Math.round((remaining / bucket.limit) * 100);
  return (
    <div className="quota">
      <div className="quota-head">
        <span>{label}</span>
        <span>
          {fmtNum(remaining)} / {fmtNum(bucket.limit)}
        </span>
      </div>
      <div className="quota-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${pct}%` }} data-low={pct < 20} />
      </div>
      {!refilled && remaining < bucket.limit && now > 0 && (
        <small>Se recharge dans {fmtWait(bucket.resetAt - now)}</small>
      )}
    </div>
  );
}

function VoicePicker({ label, lang }: { label: string; lang: VoiceLang }) {
  const [, force] = useState(0);
  const voices = listVoices(lang);
  const current = getPreferredVoice(lang) ?? '';
  return (
    <div className="voice">
      <label>
        <span>{label}</span>
        <select
          value={voices.some((v) => v.id === current) ? current : ''}
          onChange={(e) => {
            setPreferredVoice(lang, e.target.value || null);
            force((n) => n + 1);
            previewVoice(lang, SAMPLES[lang]);
          }}
        >
          <option value="">Automatique (la meilleure)</option>
          {voices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
      </label>
      <button className="tool" onClick={() => previewVoice(lang, SAMPLES[lang])} disabled={voices.length === 0}>
        <I.Speaker /> Écouter
      </button>
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      className="toggle"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-text">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      <span className="switch" aria-hidden="true" />
    </button>
  );
}
