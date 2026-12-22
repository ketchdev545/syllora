"use client";
import { ArrowRight, Headphones, Turtle, Volume2 } from "lucide-react";
import { motion } from "motion/react";
import { Fragment, useState } from "react";
import { ErrorList, Pique, ScoreRing } from "@/components/Feedback";
import { ErrorNote, Intro, spring } from "@/components/ui";
import { askTeacher } from "@/lib/client";
import { diffWords } from "@/lib/diff";
import type { Settings } from "@/lib/languages";
import { choosePique, recentLines } from "@/lib/piques";
import { speak } from "@/lib/tts";
import type { DictationReply, LangError, SentenceReply } from "@/lib/types";

export default function Dictation({ settings, onErrors }: { settings: Settings; onErrors: (e: LangError[]) => void }) {
  const [sentence, setSentence] = useState<SentenceReply | null>(null);
  const [previous, setPrevious] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<DictationReply | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const next = async () => {
    setError(null);
    setBusy("Je prépare la dictée");
    try {
      const s = await askTeacher<SentenceReply>("new_sentence", settings, {
        previous: previous.slice(-10),
        focus: "l'orthographe et les accents (lettres doubles, accents, mots qui se prononcent pareil)",
      });
      setSentence(s);
      setPrevious((p) => [...p, s.sentence]);
      setTyped("");
      setResult(null);
      void speak(s.sentence, settings.lang, settings, 0.88);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const check = async () => {
    if (!sentence || !typed.trim()) return;
    setBusy("Je corrige");
    setError(null);
    try {
      const r = await askTeacher<DictationReply>("dictation_check", settings, { sentence: sentence.sentence, typed, avoid: recentLines() });
      r.pique = choosePique(r.pique, settings.severity, r.correct ? "parfait" : "orthographe", { lang: settings.lang, wrong: r.errors?.[0]?.wrong, right: r.errors?.[0]?.right });
      if (settings.speakReplies && r.pique) void speak(r.pique, "fr", settings);
      setResult(r);
      if (r.errors?.length) onErrors(r.errors);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!sentence) {
    return (
      <Intro icon={<Headphones size={34} />} title="Écris ce que tu entends"
        text="Une phrase est lue, tu l'écris sans la voir. Les accents et les lettres doubles comptent."
        action="Commencer la dictée" busy={busy} onStart={() => void next()} error={error} />
    );
  }
  return (
    <div className="page">
      <div className="actions">
        <button type="button" className="btn" onClick={() => void speak(sentence.sentence, settings.lang, settings, 0.88)}><Volume2 size={18} /> Réécouter</button>
        <button type="button" className="btn" onClick={() => void speak(sentence.sentence, settings.lang, settings, 0.7)}><Turtle size={18} /> Lentement</button>
      </div>
      <textarea value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Écris la phrase ici" aria-label="Ta dictée" rows={3}
        disabled={!!result} spellCheck={false} autoCorrect="off" autoCapitalize="off" />
      {!result && <button type="button" className="btn primary wide" onClick={() => void check()} disabled={!!busy || !typed.trim()}>{busy ?? "Corriger"}</button>}
      <ErrorNote>{error}</ErrorNote>
      {result && (
        <>
          <motion.section className="panel" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
            <div className="dict-head">
              <ScoreRing value={Number(result.score) || 0} size={74} />
              <Pique text={result.pique} lang={settings.lang} />
            </div>
            <p className="diff" lang={settings.lang}>
              {diffWords(sentence.sentence, typed).map((p, i) => (
                <Fragment key={i}>
                  <span className={`d-${p.kind}`}>{p.text}</span>
                  {p.kind === "wrong" && <ins>{p.expected}</ins>}{" "}
                </Fragment>
              ))}
            </p>
            <p className="translation">{sentence.translation}</p>
            <ErrorList errors={result.errors} settings={settings} context={sentence.sentence} />
          </motion.section>
          <button type="button" className="btn primary wide" onClick={() => void next()} disabled={!!busy}>{busy ?? <>Dictée suivante <ArrowRight size={17} /></>}</button>
        </>
      )}
    </div>
  );
}
