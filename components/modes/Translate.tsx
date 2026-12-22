"use client";
import { ArrowLeftRight, Check, Copy, Turtle, Volume2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Examples, Rich, Tip } from "@/components/Feedback";
import MicBar from "@/components/MicBar";
import { Busy, ErrorNote, spring } from "@/components/ui";
import { askTeacher, transcribeAudio } from "@/lib/client";
import { LANGS, type Settings } from "@/lib/languages";
import { speak } from "@/lib/tts";
import type { TranslateReply } from "@/lib/types";

export default function Translate({ settings, active }: { settings: Settings; active: boolean }) {
  const L = LANGS[settings.lang];
  const [toFrench, setToFrench] = useState(false);
  const [text, setText] = useState("");
  const [res, setRes] = useState<(TranslateReply & { toFrench: boolean }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const from = toFrench ? L.name : "Français";
  const to = toFrench ? "Français" : L.name;

  const run = async (t: string) => {
    if (!t.trim()) return;
    setError(null);
    setBusy("Je traduis");
    try {
      const r = await askTeacher<TranslateReply>("translate", settings, { text: t.trim(), toFrench });
      setRes({ ...r, toFrench });
      setCopied(false);
      if (settings.speakReplies && !toFrench) void speak(r.translation, settings.lang, settings);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const onAudio = async (b: Blob) => {
    setError(null);
    setBusy("J'écoute");
    try {
      const t = await transcribeAudio(b, toFrench ? settings.lang : "fr");
      setText(t);
      await run(t);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };
  if (settings.lang === "fr") {
    return <div className="intro"><h2>Tu apprends le français</h2><p>Choisis une autre langue en haut de l&apos;écran pour traduire depuis le français.</p></div>;
  }
  const tts = res?.toFrench ? "fr" : settings.lang;
  return (
    <div className="page">
      <div className="swap">
        <span>{from}</span>
        <motion.button type="button" className="icon-btn tint" aria-label="Inverser le sens" whileTap={{ scale: 0.88 }} animate={{ rotate: toFrench ? 180 : 0 }} transition={spring}
          onClick={() => { setToFrench(!toFrench); setText(res?.translation ?? ""); setRes(null); setError(null); }}>
          <ArrowLeftRight size={18} />
        </motion.button>
        <span>{to}</span>
      </div>
      <textarea rows={3} value={text} aria-label={`Texte en ${from.toLowerCase()}`} placeholder={`Écris ou dicte en ${from.toLowerCase()}`}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!busy) void run(text); } }} />
      <button type="button" className="btn primary wide" disabled={!!busy || !text.trim()} onClick={() => void run(text)}>Traduire</button>
      <MicBar onAudio={(b) => void onAudio(b)} disabled={!!busy} active={active} hint={`Dicte en ${from.toLowerCase()}`} />
      {busy && <Busy>{busy}</Busy>}
      <ErrorNote>{error}</ErrorNote>
      {res && (
        <motion.section key={res.translation} className="panel" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
          <p className="target">{res.translation}</p>
          <div className="turn-actions">
            <button type="button" className="text-btn" onClick={() => void speak(res.translation, tts, settings)}><Volume2 size={16} /> Écouter</button>
            <button type="button" className="text-btn" onClick={() => void speak(res.translation, tts, settings, 0.7)}><Turtle size={16} /> Lentement</button>
            <button type="button" className="text-btn" onClick={() => { navigator.clipboard.writeText(res.translation).then(() => setCopied(true), () => setError("Copie impossible. Sélectionne le texte à la main.")); }}>
              {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copié" : "Copier"}
            </button>
          </div>
          {res.note && <Tip><Rich text={res.note} lang={settings.lang} /></Tip>}
          {!res.toFrench && <Examples items={res.alternatives} settings={settings} />}
        </motion.section>
      )}
    </div>
  );
}
