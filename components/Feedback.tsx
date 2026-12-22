"use client";
import { ArrowRight, BookOpen, ChevronDown, Lightbulb, LoaderCircle, Volume2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { askTeacher } from "@/lib/client";
import { LANGS, type Settings } from "@/lib/languages";
import { speak } from "@/lib/tts";
import type { Assessment, Example, ExplainReply, LangError, WordResult } from "@/lib/types";
import { ErrorNote, spring } from "./ui";

export function Pique({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <motion.p className="pique" initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
      {text.replace(/^[«"“\s]+|[»"”\s]+$/g, "")}
    </motion.p>
  );
}

export function Examples({ items, settings }: { items: Example[] | undefined; settings: Settings }) {
  if (!items?.length) return null;
  return (
    <ul className="examples">
      {items.map((x, i) => (
        <li key={i}>
          <button type="button" className="icon-btn tint" onClick={() => void speak(x.text, LANGS[settings.lang].tts, settings.voice)} aria-label={`Écouter : ${x.text}`}>
            <Volume2 size={17} />
          </button>
          <div>
            <b lang={settings.lang}>{x.text}</b>
            <span>{x.translation}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ErrorRow({ e, settings, context }: { e: LangError; settings: Settings; context?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<ExplainReply | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const toggle = async () => {
    if (open) return setOpen(false);
    if (data) return setOpen(true);
    setBusy(true);
    setErr(null);
    try {
      setData(await askTeacher<ExplainReply>("explain", settings, { ...e, context }));
      setOpen(true);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li>
      <div className="fix">
        {e.wrong && <s>{e.wrong}</s>}
        {e.wrong && <ArrowRight size={15} aria-label="devient" />}
        <b>{e.right}</b>
        <span className="etype">{e.type}</span>
      </div>
      <p>{e.explanation}</p>
      <button type="button" className="text-btn" onClick={() => void toggle()} disabled={busy} aria-expanded={open}>
        {busy ? <LoaderCircle size={15} className="spin" /> : <BookOpen size={15} />}
        {open ? "Masquer l'explication" : "Explique-moi mieux"}
      </button>
      <ErrorNote>{err}</ErrorNote>
      <AnimatePresence initial={false}>
        {open && data && (
          <motion.div className="reveal" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
            <div className="lesson">
              <p>{data.explanation}</p>
              {data.rule && <p className="rule">{data.rule}</p>}
              <Examples items={data.examples} settings={settings} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

export function ErrorList({ errors, settings, context }: { errors: LangError[] | undefined; settings: Settings; context?: string }) {
  if (!errors?.length) return null;
  return (
    <ul className="errors">
      {errors.map((e, i) => (
        <ErrorRow key={i} e={e} settings={settings} context={context} />
      ))}
    </ul>
  );
}

export function Tip({ children }: { children: React.ReactNode }) {
  return (
    <div className="tip">
      <Lightbulb size={17} />
      <span>{children}</span>
    </div>
  );
}

/* ---------- Notes de prononciation ---------- */
const tone = (v: number) => (v >= 80 ? "good" : v >= 60 ? "mid" : "bad");
const wordTone = (w: WordResult) => (w.error_type === "Omission" ? "miss" : tone(w.accuracy));

export function ScoreRing({ value, size = 92 }: { value: number; size?: number }) {
  const r = 42;
  return (
    <div className={`ring ${tone(value)}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={r} className="ring-bg" />
        <motion.circle
          cx="50" cy="50" r={r} className="ring-fg" transform="rotate(-90 50 50)"
          initial={{ pathLength: 0 }} animate={{ pathLength: Math.max(0.02, value / 100) }} transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }}
        />
      </svg>
      <span style={{ fontSize: size * 0.32 }}>{Math.round(value)}</span>
    </div>
  );
}

function Bar({ label, value }: { label: string; value: number | null | undefined }) {
  if (value === null || value === undefined) return null;
  return (
    <div className="bar">
      <span>{label}</span>
      <div className="bar-track">
        <motion.div className={`bar-fill ${tone(value)}`} initial={{ scaleX: 0 }} animate={{ scaleX: Math.max(0.02, value / 100) }} transition={{ duration: 0.8, ease: [0.2, 0.8, 0.2, 1] }} />
      </div>
      <b>{Math.round(value)}</b>
    </div>
  );
}

export function PronunciationView({ a, compact = false }: { a: Assessment; compact?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!a.scores) return null;
  const w = open !== null ? a.words[open] : null;
  return (
    <div className="pron">
      {!compact && (
        <div className="pron-head">
          <ScoreRing value={a.scores.pronunciation} />
          <div className="bars">
            <Bar label="Précision" value={a.scores.accuracy} />
            <Bar label="Fluidité" value={a.scores.fluency} />
            <Bar label="Complétude" value={a.scores.completeness} />
            <Bar label="Mélodie" value={a.scores.prosody} />
          </div>
        </div>
      )}
      <div className="words">
        {a.words.map((x, i) => (
          <button type="button" key={i} className={`word ${wordTone(x)}`} aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
            {x.word}
          </button>
        ))}
      </div>
      <AnimatePresence initial={false} mode="wait">
        {w ? (
          <motion.div key={open} className="word-detail" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
            <div className="word-title">
              <b>{w.word}</b>
              <span className="ipa">/{w.expected_ipa.replace(/ /g, "")}/</span>
              <span className="muted">{Math.round(w.accuracy)} sur 100</span>
            </div>
            {w.error_type !== "None" && <div className="muted">{w.error_label}</div>}
            <div className="phones">
              {w.phonemes.map((p, k) => (
                <span key={k} className={`phone ${tone(p.score)}`}>
                  {p.expected}
                  {p.heard !== p.expected && <small>entendu {p.heard}</small>}
                </span>
              ))}
            </div>
            {w.phonemes.filter((p) => p.advice).map((p, k) => <Tip key={k}>{p.advice}</Tip>)}
            {w.stress && w.stress.score < 50 && (
              <Tip>L&apos;accent tonique tombe sur la syllabe {w.stress.expected_syllable}, tu l&apos;as mis sur la {w.stress.heard_syllable}.</Tip>
            )}
          </motion.div>
        ) : (
          <p className="muted small">Touche un mot pour voir chaque son.</p>
        )}
      </AnimatePresence>
      {!compact && !!a.feedback?.length && (
        <details className="more">
          <summary>
            Tous les conseils <ChevronDown size={16} />
          </summary>
          {a.feedback.map((f, i) => <Tip key={i}>{f}</Tip>)}
        </details>
      )}
    </div>
  );
}
