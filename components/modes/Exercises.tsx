"use client";
import { ArrowRight, ArrowUp, Check, GraduationCap, X } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Pique, Rich } from "@/components/Feedback";
import { Busy, ErrorNote, Intro, spring } from "@/components/ui";
import { askTeacher } from "@/lib/client";
import { choosePique, recentLines } from "@/lib/piques";
import { speak } from "@/lib/tts";
import type { Settings } from "@/lib/languages";
import type { Exercise, ExerciseCheckReply } from "@/lib/types";

const norm = (s: string) => s.trim().toLowerCase().replace(/[.!?]+$/, "").replace(/’/g, "'").replace(/\s+/g, " ");

export default function Exercises({ settings, recentErrors }: { settings: Settings; recentErrors: string[] }) {
  const [ex, setEx] = useState<Exercise | null>(null);
  const [previous, setPrevious] = useState<string[]>([]);
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<ExerciseCheckReply | null>(null);
  const [score, setScore] = useState({ ok: 0, total: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const next = async () => {
    setError(null);
    setBusy("Je prépare un exercice");
    try {
      const e = await askTeacher<Exercise>("exercise", settings, { recentErrors: recentErrors.slice(-8), previous: previous.slice(-10) });
      setEx(e);
      setPrevious((p) => [...p, e.question]);
      setAnswer("");
      setResult(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const done = (r: ExerciseCheckReply) => {
    setScore((s) => ({ ok: s.ok + (r.correct ? 1 : 0), total: s.total + 1 }));
    setResult(r);
  };
  const submit = async (value: string) => {
    if (!ex || !value.trim() || result || busy) return;
    setAnswer(value);
    setError(null);
    if (norm(value) === norm(ex.answer)) return done({ correct: true, feedback: ex.explanation, pique: choosePique(null, settings.severity, "parfait", { lang: settings.lang }), expected: ex.answer });
    // réponse différente : le prof juge si la variante est acceptable
    setBusy("Je corrige");
    try {
      const r = await askTeacher<ExerciseCheckReply>("exercise_check", settings, { instruction: ex.instruction, question: ex.question, answer: ex.answer, userAnswer: value, avoid: recentLines() });
      r.pique = choosePique(r.pique, settings.severity, r.correct ? "parfait" : "erreur", { lang: settings.lang, wrong: value, right: ex.answer });
      done(r);
      if (settings.speakReplies && settings.explainAloud) void speak([r.pique, r.feedback].filter(Boolean).join(" "), "fr", settings);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!ex) {
    return (
      <Intro icon={<GraduationCap size={34} />} title="Répare tes erreurs"
        text={recentErrors.length ? `Des exercices courts sur tes ${recentErrors.length} dernières erreurs.` : "Des exercices courts de grammaire et de vocabulaire. Ils cibleront tes erreurs dès que tu en feras."}
        action="Premier exercice" busy={busy} onStart={() => void next()} error={error} />
    );
  }
  const isQcm = ex.kind === "qcm" && !!ex.options?.length;
  return (
    <div className="page">
      <motion.section key={ex.question} className="panel" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
        <div className="ex-head">
          <p className="muted">{ex.instruction}</p>
          {score.total > 0 && <span className="tally">{score.ok} sur {score.total}</span>}
        </div>
        <p className="target">{ex.question}</p>
      </motion.section>
      {isQcm ? (
        <div className="options">
          {ex.options!.map((o, i) => {
            const st = !result ? "" : norm(o) === norm(ex.answer) ? "ok" : norm(o) === norm(answer) ? "ko" : "";
            return (
              <motion.button type="button" key={i} className={`option ${st}`} whileTap={{ scale: 0.97 }} disabled={!!result || !!busy} onClick={() => void submit(o)}>
                {o}
                {st === "ok" && <Check size={18} />}
                {st === "ko" && <X size={18} />}
              </motion.button>
            );
          })}
        </div>
      ) : (
        <form className="type-row" onSubmit={(e) => { e.preventDefault(); void submit(answer); }}>
          <input value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={!!result} placeholder="Ta réponse" aria-label="Ta réponse" spellCheck={false} />
          <button type="submit" className="round" aria-label="Valider" disabled={!!busy || !!result || !answer.trim()}><ArrowUp size={20} /></button>
        </form>
      )}
      {busy && <Busy>{busy}</Busy>}
      <ErrorNote>{error}</ErrorNote>
      {result && (
        <>
          <motion.section className="panel" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
            {result.correct ? <div className="all-good"><Check size={18} /> Bonne réponse</div> : <p>Réponse attendue : <b>{result.expected}</b></p>}
            <Pique text={result.pique} lang={settings.lang} />
            <p><Rich text={result.feedback} lang={settings.lang} /></p>
          </motion.section>
          <button type="button" className="btn primary wide" onClick={() => void next()} disabled={!!busy}>Exercice suivant <ArrowRight size={17} /></button>
        </>
      )}
    </div>
  );
}
