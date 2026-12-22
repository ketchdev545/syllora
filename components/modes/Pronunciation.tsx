"use client";
import { ArrowRight, AudioLines, Languages, RotateCcw, Turtle, Volume2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Pique, PronunciationView, Rich, Tip } from "@/components/Feedback";
import MicBar from "@/components/MicBar";
import { Busy, ErrorNote, Intro, spring } from "@/components/ui";
import { askTeacher, evaluateAudio } from "@/lib/client";
import type { Settings } from "@/lib/languages";
import { choosePique, recentLines } from "@/lib/piques";
import { speak } from "@/lib/tts";
import type { Assessment, PronFeedbackReply, SentenceReply } from "@/lib/types";

export default function Pronunciation({ settings, active }: { settings: Settings; active: boolean }) {
  const [sentence, setSentence] = useState<SentenceReply | null>(null);
  const [previous, setPrevious] = useState<string[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [a, setA] = useState<Assessment | null>(null);
  const [fb, setFb] = useState<PronFeedbackReply | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showTr, setShowTr] = useState(false);

  const next = async () => {
    setError(null);
    setBusy("Je cherche une phrase");
    try {
      const s = await askTeacher<SentenceReply>("new_sentence", settings, { previous: previous.slice(-10), focus });
      setSentence(s);
      setPrevious((p) => [...p, s.sentence]);
      setA(null);
      setFb(null);
      setShowTr(false);
      if (settings.speakReplies) void speak(s.sentence, settings.lang, settings);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const onAudio = async (blob: Blob) => {
    if (!sentence) return;
    setError(null);
    setA(null);
    setFb(null);
    setBusy("J'analyse chaque son");
    try {
      const res = await evaluateAudio(blob, settings.lang, sentence.sentence);
      setA(res);
      // les sons ratés seront travaillés dans la phrase suivante
      const missed = new Set<string>();
      res.words.forEach((w) => w.phonemes.forEach((p) => p.score < 60 && missed.add(`/${p.expected}/`)));
      setFocus(missed.size ? `les sons ${[...missed].slice(0, 4).join(", ")}` : null);
      if (res.summary_for_llm) {
        setBusy("Le verdict arrive");
        const v = await askTeacher<PronFeedbackReply>("pronunciation_feedback", settings, { sentence: sentence.sentence, report: res.summary_for_llm, avoid: recentLines() });
        const missedWord = [...res.words].sort((x, y) => x.accuracy - y.accuracy)[0];
        const clean = (res.scores?.pronunciation ?? 0) >= 88;
        v.pique = choosePique(v.pique, settings.severity, clean ? "parfait" : "prononciation", { lang: settings.lang, wrong: missedWord?.word });
        setFb(v);
        if (settings.speakReplies && settings.explainAloud) void speak([v.pique, v.comment, v.tip].filter(Boolean).join(" "), "fr", settings);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!sentence) {
    return (
      <Intro icon={<AudioLines size={34} />} title="Prononce comme un natif"
        text="Lis une phrase à voix haute. Chaque mot et chaque son reçoit une note, avec le geste à corriger."
        action="Donne-moi une phrase" busy={busy} onStart={() => void next()} error={error} />
    );
  }
  return (
    <div className="page">
      <motion.section key={sentence.sentence} className="panel" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
        <p className="target" lang={settings.lang}>{sentence.sentence}</p>
        {showTr && <p className="translation">{sentence.translation}</p>}
        <div className="turn-actions">
          <button type="button" className="text-btn" onClick={() => void speak(sentence.sentence, settings.lang, settings)}><Volume2 size={16} /> Écouter</button>
          <button type="button" className="text-btn" onClick={() => void speak(sentence.sentence, settings.lang, settings, 0.7)}><Turtle size={16} /> Lentement</button>
          <button type="button" className="text-btn" aria-expanded={showTr} onClick={() => setShowTr(!showTr)}><Languages size={16} /> {showTr ? "Masquer" : "Traduire"}</button>
        </div>
        <p className="muted small">{sentence.focus}</p>
      </motion.section>

      <MicBar onAudio={(b) => void onAudio(b)} disabled={!!busy} active={active} hint={a ? "Réessaie la phrase" : "Appuie et lis la phrase"} />
      {busy && <Busy>{busy}</Busy>}
      <ErrorNote>{error}</ErrorNote>

      {a && (
        <section className="panel">
          {a.scores ? <PronunciationView a={a} /> : (
            <p>L&apos;analyse des sons n&apos;est pas encore prête. J&apos;ai compris : <b lang={settings.lang}>{a.recognized_text}</b></p>
          )}
          {fb && (
            <div className="verdict">
              <Pique text={fb.pique} lang={settings.lang} />
              <p><Rich text={fb.comment} lang={settings.lang} /></p>
              {fb.tip && <Tip><Rich text={fb.tip} lang={settings.lang} /></Tip>}
            </div>
          )}
        </section>
      )}
      {(a || error) && (
        <div className="actions">
          <button type="button" className="btn" onClick={() => { setA(null); setFb(null); setError(null); }}><RotateCcw size={17} /> Effacer</button>
          <button type="button" className="btn primary" onClick={() => void next()} disabled={!!busy}>Suivante <ArrowRight size={17} /></button>
        </div>
      )}
    </div>
  );
}
