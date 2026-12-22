"use client";
import { AudioLines, ChevronDown, GraduationCap, Headphones, Languages, MessageCircle, Settings2 } from "lucide-react";
import { motion, MotionConfig } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import Conversation from "@/components/modes/Conversation";
import Dictation from "@/components/modes/Dictation";
import Exercises from "@/components/modes/Exercises";
import Pronunciation from "@/components/modes/Pronunciation";
import Translate from "@/components/modes/Translate";
import { LanguageSheet, SettingsSheet } from "@/components/SettingsSheet";
import { ErrorNote, Flag, spring } from "@/components/ui";
import { DEFAULT_SETTINGS, LANGS, teacherName, type Settings } from "@/lib/languages";
import { stopSpeaking, useSpeaking } from "@/lib/tts";
import type { LangError } from "@/lib/types";

const TABS = [
  { code: "parler", label: "Parler", Icon: MessageCircle },
  { code: "prononcer", label: "Prononcer", Icon: AudioLines },
  { code: "dictee", label: "Dictée", Icon: Headphones },
  { code: "exercices", label: "Exercices", Icon: GraduationCap },
  { code: "traduire", label: "Traduire", Icon: Languages },
] as const;
type Tab = (typeof TABS)[number]["code"];

export default function Home() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>("parler");
  const [sheet, setSheet] = useState<"lang" | "settings" | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [thinking, setThinking] = useState(false);
  const [health, setHealth] = useState<{ groq: boolean; evaluator: boolean; voice: boolean } | null>(null);
  const speaking = useSpeaking();

  // réglages mémorisés dans le navigateur (pas de compte, pas de base de données)
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("coach-settings") ?? "{}");
      setSettings({ ...DEFAULT_SETTINGS, ...s, voiceIds: { ...DEFAULT_SETTINGS.voiceIds, ...s.voiceIds }, lang: s.lang in LANGS ? s.lang : DEFAULT_SETTINGS.lang });
    } catch {}
    setLoaded(true);
    return () => stopSpeaking();
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem("coach-settings", JSON.stringify(settings));
    } catch {}
  }, [settings, loaded]);

  // vérifie souvent pendant le démarrage, puis une fois par minute
  useEffect(() => {
    let alive = true;
    let id: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let ok = false;
      try {
        const h = await (await fetch("/api/health", { cache: "no-store" })).json();
        ok = h.groq && h.evaluator && h.voice;
        if (alive) setHealth(h);
      } catch {}
      if (alive) id = setTimeout(poll, ok ? 60_000 : 5_000);
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, []);

  const update = (p: Partial<Settings>) => {
    if ((p.lang && p.lang !== settings.lang) || p.voice) stopSpeaking();
    if (p.lang && p.lang !== settings.lang) {
      setErrors([]);
      setThinking(false);
    }
    setSettings((s) => ({ ...s, ...p }));
  };
  const addErrors = useCallback((e: LangError[]) => setErrors((prev) => [...prev, ...e.map((x) => `${x.wrong} → ${x.right} (${x.type})`)].slice(-30)), []);
  const go = (t: Tab) => {
    if (t !== tab) stopSpeaking();
    setTab(t);
  };

  const name = teacherName(settings);
  const status = speaking ? "parle" : thinking ? "réfléchit" : health && !health.evaluator ? "échauffe son oreille, encore un instant" : "disponible";

  return (
    <MotionConfig reducedMotion="user">
      <div className="shell" data-lang={settings.lang}>
        <header className="top">
          <div className={`avatar ${speaking ? "is-speaking" : ""}`} aria-hidden="true">
            <span>{name[0]}</span>
          </div>
          <div className="who">
            <h1>{name}</h1>
            <p role="status">{status}</p>
          </div>
          <button type="button" className="lang-btn" onClick={() => setSheet("lang")} aria-label={`Langue : ${LANGS[settings.lang].name}. Changer`}>
            <Flag lang={settings.lang} size={24} />
            <span>{LANGS[settings.lang].name}</span>
            <ChevronDown size={16} />
          </button>
          <button type="button" className="icon-btn big" onClick={() => setSheet("settings")} aria-label="Réglages"><Settings2 size={21} /></button>
        </header>

        <nav className="tabs" aria-label="Modes">
          {TABS.map(({ code, label, Icon }) => (
            <button type="button" key={code} aria-current={tab === code ? "page" : undefined} onClick={() => go(code)}>
              {tab === code && <motion.span layoutId="tab" className="tab-pill" transition={spring} />}
              <motion.span className="tab-icon" animate={{ scale: tab === code ? 1.08 : 1 }} transition={spring}><Icon size={23} strokeWidth={tab === code ? 2.3 : 1.9} /></motion.span>
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <main>
          {health && !health.groq && (
            <div className="page-note">
              <ErrorNote>Clé Groq absente. Colle-la dans le fichier .env.local après GROQ_API_KEY=, puis relance npm run dev.</ErrorNote>
            </div>
          )}
          {loaded && (
            <div className="panes" key={settings.lang}>
              <div className="pane" hidden={tab !== "parler"}><Conversation settings={settings} onErrors={addErrors} onThinking={setThinking} active={tab === "parler"} /></div>
              <div className="pane" hidden={tab !== "prononcer"}><Pronunciation settings={settings} active={tab === "prononcer"} /></div>
              <div className="pane" hidden={tab !== "dictee"}><Dictation settings={settings} onErrors={addErrors} /></div>
              <div className="pane" hidden={tab !== "exercices"}><Exercises settings={settings} recentErrors={errors} /></div>
              <div className="pane" hidden={tab !== "traduire"}><Translate settings={settings} active={tab === "traduire"} /></div>
            </div>
          )}
        </main>

        <LanguageSheet open={sheet === "lang"} onClose={() => setSheet(null)} settings={settings} update={update} />
        <SettingsSheet open={sheet === "settings"} onClose={() => setSheet(null)} settings={settings} update={update} voiceReady={health?.voice} />
      </div>
    </MotionConfig>
  );
}
