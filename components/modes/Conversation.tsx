"use client";
import { ArrowUp, Check, Keyboard, Languages, MessageCircle, Mic, Repeat2, RotateCcw, Turtle, Volume2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { ErrorList, Examples, ExplainMore, Pique, PronunciationView, Rich, Tip, Trick } from "@/components/Feedback";
import MicBar from "@/components/MicBar";
import { ErrorNote, Intro, Segmented, spring } from "@/components/ui";
import { askTeacher, evaluateAudio, transcribeAudio } from "@/lib/client";
import { diffWords } from "@/lib/diff";
import { LANGS, teacherName, type Settings } from "@/lib/languages";
import { choosePique, pickLine, recentLines, type Situation } from "@/lib/piques";
import { speak, speakAll, stopSpeaking, type SpeechPart } from "@/lib/tts";
import type { Assessment, ConversationReply, LangError, StartReply } from "@/lib/types";

type Student = { role: "student"; text: string; inFrench: boolean; assessment?: Assessment; reply?: ConversationReply; repeated?: number };
type Msg = { role: "teacher"; say: string; translation: string; topic?: string } | Student;

/** Étape « redis la phrase » : la suite de la conversation attend. */
interface Drill {
  idx: number;
  target: string;
  reply: ConversationReply;
  tries: number;
  line: string | null;
  last: Assessment | null;
}

interface Props {
  settings: Settings;
  onErrors: (e: LangError[]) => void;
  onThinking: (t: boolean) => void;
  active: boolean;
}

const PASS: Record<Settings["severity"], number> = { doux: 60, normal: 70, moqueur: 72, impitoyable: 82 };
const MAX_TRIES = 3;

/** Note de la répétition : sons si l'évaluateur est prêt, sinon mots reconnus. */
function repeatScore(a: Assessment, target: string): number {
  if (a.scores) return Math.round(Math.min(a.scores.accuracy, a.scores.completeness ?? 100));
  const parts = diffWords(target, a.recognized_text ?? "");
  return Math.round((100 * parts.filter((p) => p.kind === "ok").length) / Math.max(1, parts.length));
}

export default function Conversation({ settings, onErrors, onThinking, active }: Props) {
  const L = LANGS[settings.lang];
  const teacher = teacherName(settings);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [history, setHistory] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [drill, setDrill] = useState<Drill | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [typing, setTyping] = useState(false);
  const [mode, setMode] = useState<"target" | "fr">("target");
  const [showTr, setShowTr] = useState<Record<number, boolean>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const seenErrors = useRef<Record<string, number>>({});
  const canAskInFrench = settings.lang !== "fr";
  const inFrench = canAskInFrench && mode === "fr";

  // Accolades obligatoires : scrollTo peut renvoyer une Promise, et React
  // n'accepte qu'une fonction de nettoyage en retour.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // après une correction, on se cale sur ta phrase pour lire la correction d'abord
    const mine = el.querySelectorAll<HTMLElement>(".turn.right");
    const last = mine[mine.length - 1];
    const lastStudent = [...msgs].reverse().find((m): m is Student => m.role === "student");
    const top = !busy && last && lastStudent?.reply ? last.offsetTop - el.offsetTop - 8 : el.scrollHeight;
    el.scrollTo({ top, behavior: "smooth" });
  }, [msgs, busy]);
  useEffect(() => {
    onThinking(!!busy);
  }, [busy, onThinking]);

  const reset = () => {
    stopSpeaking();
    setMsgs([]);
    setHistory([]);
    setShowTr({});
    setDrill(null);
    setError(null);
  };

  const startConv = async () => {
    setError(null);
    setBusy(`${teacher} choisit un sujet`);
    try {
      const r = await askTeacher<StartReply>("start_conversation", settings);
      setMsgs([{ role: "teacher", say: r.say, translation: r.translation, topic: r.topic }]);
      setHistory([{ role: "assistant", content: r.say }]);
      if (settings.speakReplies) void speak(r.say, settings.lang, settings);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  /** Le prof pose enfin sa question suivante. */
  const goOn = (reply: ConversationReply, before: SpeechPart[] = []) => {
    setDrill(null);
    setMsgs((m) => [...m, { role: "teacher", say: reply.say, translation: reply.translation }]);
    if (settings.speakReplies) void speakAll([...before, { text: reply.say, lang: settings.lang }], settings);
  };

  const situation = (r: ConversationReply, transcript: string, a?: Assessment): Situation => {
    const first = r.errors?.[0];
    if (!r.correct && first) {
      const key = first.right.toLowerCase();
      seenErrors.current[key] = (seenErrors.current[key] ?? 0) + 1;
      if (seenErrors.current[key] > 1) return "encore";
      return (["conjugaison", "vocabulaire", "orthographe"] as const).find((t) => first.type?.toLowerCase().startsWith(t)) ?? "erreur";
    }
    if (a?.scores && a.scores.accuracy < 62) return "prononciation";
    return transcript.split(/\s+/).length <= 2 ? "court" : "parfait";
  };

  const sendTurn = async (transcript: string, french: boolean, assessment?: Assessment) => {
    const idx = msgs.length;
    setMsgs((m) => [...m, { role: "student", text: transcript, inFrench: french, assessment }]);
    setBusy(`${teacher} réfléchit`);
    try {
      const reply = await askTeacher<ConversationReply>("conversation_turn", settings, {
        transcript, inFrench: french, report: assessment?.summary_for_llm ?? null, history, avoid: recentLines(),
      });
      const question = french || reply.kind === "question";
      if (question) reply.kind = "question";
      else {
        const first = reply.errors?.[0];
        reply.pique = choosePique(reply.pique, settings.severity, situation(reply, transcript, assessment), { lang: settings.lang, wrong: first?.wrong, right: first?.right });
        if (reply.errors?.length) onErrors(reply.errors);
      }
      setMsgs((m) => m.map((x, i) => (i === idx && x.role === "student" ? { ...x, reply } : x)));
      setHistory((h) => [...h, { role: "user" as const, content: transcript }, { role: "assistant" as const, content: reply.say }].slice(-10));
      if (french) setMode("target");

      const parts: SpeechPart[] = [];
      if (question) {
        parts.push({ text: reply.answer_fr ?? "", lang: "fr" });
        reply.examples?.slice(0, 1).forEach((x) => parts.push({ text: x.text, lang: settings.lang, rate: 0.88 }));
        return goOn(reply, parts);
      }
      if (reply.pique) parts.push({ text: reply.pique, lang: "fr" });
      if (settings.explainAloud) parts.push({ text: reply.explanation_fr ?? "", lang: "fr" }, { text: reply.astuce ?? "", lang: "fr" });

      const target = reply.corrected?.trim() ?? "";
      const needsDrill = settings.repeatAfterError && !reply.correct && target && target.split(/\s+/).length <= 20;
      if (!needsDrill) return goOn(reply, parts);
      setTyping(false);
      setDrill({ idx, target, reply, tries: 0, line: null, last: null });
      if (settings.speakReplies) void speakAll([...parts, { text: "À toi, répète.", lang: "fr" }, { text: target, lang: settings.lang, rate: 0.88 }], settings);
    } catch (e) {
      // message non traité : on le retire et on le remet dans le champ pour le renvoyer
      setMsgs((m) => m.slice(0, idx));
      setTyped(transcript);
      setTyping(true);
      setError(`${(e as Error).message} Ta phrase est gardée dans le champ.`);
    } finally {
      setBusy(null);
    }
  };

  const onRepeat = async (blob: Blob) => {
    if (!drill) return;
    setError(null);
    setBusy("J'écoute ta répétition");
    try {
      const a = await evaluateAudio(blob, settings.lang, drill.target);
      const score = repeatScore(a, drill.target);
      const tries = drill.tries + 1;
      const ok = score >= PASS[settings.severity];
      const line = pickLine(settings.severity, ok ? "reussi" : "rate", { lang: settings.lang });
      if (ok || tries >= MAX_TRIES) {
        setMsgs((m) => m.map((x, i) => (i === drill.idx && x.role === "student" ? { ...x, repeated: score } : x)));
        goOn(drill.reply, [{ text: ok ? line ?? "" : "On avance, on y reviendra.", lang: "fr" }]);
        return;
      }
      setDrill({ ...drill, tries, line, last: a });
      if (settings.speakReplies) void speakAll([{ text: line ?? "Encore une fois.", lang: "fr" }, { text: drill.target, lang: settings.lang, rate: 0.75 }], settings);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const onAudio = async (blob: Blob) => {
    setError(null);
    setBusy(inFrench ? "J'écoute ta question" : "J'écoute ta phrase");
    try {
      if (inFrench) return await sendTurn(await transcribeAudio(blob, "fr"), true);
      const a = await evaluateAudio(blob, settings.lang);
      const text = (a.recognized_text ?? "").trim();
      if (!text) throw new Error("Rien d'audible. Recommence plus près du micro.");
      await sendTurn(text, false, a);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  if (!msgs.length) {
    return (
      <Intro
        icon={<MessageCircle size={34} />} title={`Parle avec ${teacher}`}
        text={`${teacher} lance un sujet au hasard en ${L.name.toLowerCase()}. Tu réponds à voix haute, puis tu redis chaque phrase corrigée avant de continuer.`}
        action="Commencer à parler" busy={busy} onStart={() => void startConv()} error={error}
      />
    );
  }

  return (
    <div className="conv">
      <div className="chat" ref={scroller}>
        {msgs[0].role === "teacher" && msgs[0].topic && (
          <div className="topic">
            {msgs[0].topic}
            <button type="button" className="text-btn" disabled={!!busy} onClick={reset}><RotateCcw size={14} /> Changer de sujet</button>
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === "teacher" ? (
            <motion.div key={i} className="turn left" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={spring} style={{ originX: 0, originY: 1 }}>
              <div className="bubble teacher" lang={settings.lang}>{m.say}</div>
              <AnimatePresence initial={false}>
                {showTr[i] && (
                  <motion.div className="reveal" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                    <p className="translation">{m.translation}</p>
                  </motion.div>
                )}
              </AnimatePresence>
              <div className="turn-actions">
                <button type="button" className="text-btn" onClick={() => void speak(m.say, settings.lang, settings)}><Volume2 size={15} /> Écouter</button>
                <button type="button" className="text-btn" aria-expanded={!!showTr[i]} onClick={() => setShowTr((s) => ({ ...s, [i]: !s[i] }))}>
                  <Languages size={15} /> {showTr[i] ? "Masquer" : "Traduire"}
                </button>
              </div>
            </motion.div>
          ) : (
            <motion.div key={i} className="turn right" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={spring} style={{ originX: 1, originY: 1 }}>
              <div className="bubble student" lang={m.inFrench ? "fr" : settings.lang}>{m.text}</div>
              {m.reply && <Reply m={m} settings={settings} />}
            </motion.div>
          ),
        )}
        <AnimatePresence>
          {busy && !drill && (
            <motion.div key="busy" className="thinking" role="status" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
              <span className="dots"><i /><i /><i /></span>
              {busy}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="composer">
        <ErrorNote>{error}</ErrorNote>
        {drill ? (
          <motion.section className="drill" aria-label="Répète la phrase" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
            <div className="drill-head">
              <span><Repeat2 size={17} /> {drill.tries ? `Essai ${drill.tries + 1} sur ${MAX_TRIES}` : "À toi, répète"}</span>
              <button type="button" className="text-btn" disabled={!!busy} onClick={() => goOn(drill.reply)}>Passer</button>
            </div>
            {drill.line && <Pique text={drill.line} lang={settings.lang} />}
            {drill.last?.scores ? <PronunciationView a={drill.last} compact /> : <p className="drill-target" lang={settings.lang}>{drill.target}</p>}
            <div className="turn-actions">
              <button type="button" className="text-btn" onClick={() => void speak(drill.target, settings.lang, settings)}><Volume2 size={15} /> Écouter</button>
              <button type="button" className="text-btn" onClick={() => void speak(drill.target, settings.lang, settings, 0.7)}><Turtle size={15} /> Lentement</button>
            </div>
            <MicBar key="drill" onAudio={(b) => void onRepeat(b)} disabled={!!busy} active={active} hint="Redis la phrase" />
          </motion.section>
        ) : (
          <>
            <div className="composer-top">
              {canAskInFrench ? (
                <Segmented
                  label="Langue dans laquelle tu parles" value={mode} onChange={setMode}
                  options={[{ value: "target", label: `Je réponds en ${L.name.toLowerCase()}` }, { value: "fr", label: "Question en français" }]}
                />
              ) : <span />}
              <button type="button" className="icon-btn tint" onClick={() => setTyping((t) => !t)} aria-label={typing ? "Utiliser le micro" : "Écrire au clavier"}>
                {typing ? <Mic size={19} /> : <Keyboard size={19} />}
              </button>
            </div>
            {typing ? (
              <form className="type-row" onSubmit={(e) => {
                e.preventDefault();
                const t = typed.trim();
                if (!t || busy) return;
                setTyped("");
                setError(null);
                stopSpeaking();
                void sendTurn(t, inFrench);
              }}>
                <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Ton message"
                  placeholder={inFrench ? "Comment on dit… ?" : `Écris en ${L.name.toLowerCase()}`} />
                <button type="submit" className="round" disabled={!!busy || !typed.trim()} aria-label="Envoyer"><ArrowUp size={20} /></button>
              </form>
            ) : (
              <MicBar key="talk" onAudio={(b) => void onAudio(b)} disabled={!!busy} active={active} hint={inFrench ? "Pose ta question en français" : "Appuie, parle, puis envoie"} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Reply({ m, settings }: { m: Student; settings: Settings }) {
  const r = m.reply!;
  const s = m.assessment?.scores;
  const box = { className: "correction", initial: { opacity: 0, scale: 0.96 }, animate: { opacity: 1, scale: 1 }, transition: spring };
  if (r.kind === "question") {
    return (
      <motion.div {...box}>
        {r.answer_fr && <p><Rich text={r.answer_fr} lang={settings.lang} /></p>}
        <Examples items={r.examples} settings={settings} />
      </motion.div>
    );
  }
  const flawed = !r.correct && !!(r.corrected || r.errors?.length);
  const first = r.errors?.[0];
  return (
    <motion.div {...box}>
      <Pique text={r.pique} lang={settings.lang} />
      {flawed ? (
        <>
          {r.explanation_fr && <p><Rich text={r.explanation_fr} lang={settings.lang} /></p>}
          {r.corrected && (
            <div className="corrected">
              <button type="button" className="icon-btn tint" aria-label="Écouter la phrase corrigée" onClick={() => void speak(r.corrected!, settings.lang, settings, 0.88)}><Volume2 size={17} /></button>
              <b lang={settings.lang}>{r.corrected}</b>
            </div>
          )}
          <Trick text={r.astuce} lang={settings.lang} />
          <ErrorList errors={r.errors} settings={settings} context={m.text} quiet={!!r.explanation_fr} />
          {first && r.explanation_fr && <ExplainMore error={{ ...first, explanation: r.explanation_fr }} settings={settings} context={m.text} />}
        </>
      ) : (
        <div className="all-good"><Check size={18} /> Phrase correcte</div>
      )}
      {r.pronunciation_comment && <Tip><Rich text={r.pronunciation_comment} lang={settings.lang} /></Tip>}
      {m.repeated !== undefined && <div className="muted small">Répétée : {m.repeated} sur 100</div>}
      {s && m.assessment && (
        <details className="more">
          <summary>Prononciation : {Math.round(s.pronunciation)} sur 100</summary>
          <PronunciationView a={m.assessment} compact />
        </details>
      )}
    </motion.div>
  );
}
