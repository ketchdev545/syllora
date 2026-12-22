"use client";
import { ArrowUp, Check, Keyboard, Languages, MessageCircle, Mic, RotateCcw, Volume2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { ErrorList, Examples, Pique, PronunciationView, Tip } from "@/components/Feedback";
import MicBar from "@/components/MicBar";
import { ErrorNote, Intro, Segmented, spring } from "@/components/ui";
import { askTeacher, evaluateAudio, transcribeAudio } from "@/lib/client";
import { LANGS, teacherName, type Settings } from "@/lib/languages";
import { speak, speakAll, stopSpeaking, type SpeechPart } from "@/lib/tts";
import type { Assessment, ConversationReply, LangError, StartReply } from "@/lib/types";

type Msg =
  | { role: "teacher"; say: string; translation: string; topic?: string }
  | { role: "student"; text: string; inFrench: boolean; assessment?: Assessment; reply?: ConversationReply };

interface Props {
  settings: Settings;
  onErrors: (e: LangError[]) => void;
  onThinking: (t: boolean) => void;
  active: boolean;
}

export default function Conversation({ settings, onErrors, onThinking, active }: Props) {
  const L = LANGS[settings.lang];
  const teacher = teacherName(settings);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [history, setHistory] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [typing, setTyping] = useState(false);
  const [mode, setMode] = useState<"target" | "fr">("target");
  const [showTr, setShowTr] = useState<Record<number, boolean>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const canAskInFrench = settings.lang !== "fr";
  const inFrench = canAskInFrench && mode === "fr";

  // Accolades obligatoires : scrollTo/scrollIntoView peuvent renvoyer une
  // Promise, et React n'accepte qu'une fonction de nettoyage en retour.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // après une correction, on se cale sur ta phrase pour lire la correction d'abord
    const mine = el.querySelectorAll<HTMLElement>(".turn.right");
    const last = mine[mine.length - 1];
    const corrected = msgs.length > 1 && msgs[msgs.length - 1].role === "teacher" && last;
    const top = corrected ? last.offsetTop - el.offsetTop - 8 : el.scrollHeight;
    el.scrollTo({ top, behavior: "smooth" });
  }, [msgs, busy]);
  useEffect(() => {
    onThinking(!!busy);
  }, [busy, onThinking]);

  const startConv = async () => {
    setError(null);
    setBusy(`${teacher} choisit un sujet`);
    try {
      const r = await askTeacher<StartReply>("start_conversation", settings);
      setMsgs([{ role: "teacher", say: r.say, translation: r.translation, topic: r.topic }]);
      setHistory([{ role: "assistant", content: r.say }]);
      if (settings.speakReplies) void speak(r.say, L.tts, settings.voice);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const readAloud = (r: ConversationReply) => {
    if (!settings.speakReplies) return;
    const parts: SpeechPart[] = [];
    if (r.kind === "question") {
      if (r.answer_fr) parts.push({ text: r.answer_fr, lang: "fr-FR", rate: 1 });
      (r.examples ?? []).slice(0, 1).forEach((x) => parts.push({ text: x.text, lang: L.tts, rate: 0.85 }));
    } else if (settings.explainAloud) {
      if (r.pique) parts.push({ text: r.pique, lang: "fr-FR", rate: 1 });
      if (r.explanation_fr) parts.push({ text: r.explanation_fr, lang: "fr-FR", rate: 1 });
      if (r.corrected && !r.correct) parts.push({ text: r.corrected, lang: L.tts, rate: 0.85 });
    }
    parts.push({ text: r.say, lang: L.tts });
    void speakAll(parts, settings.voice);
  };

  const sendTurn = async (transcript: string, french: boolean, assessment?: Assessment) => {
    const idx = msgs.length;
    setMsgs((m) => [...m, { role: "student", text: transcript, inFrench: french, assessment }]);
    setBusy(`${teacher} réfléchit`);
    try {
      const reply = await askTeacher<ConversationReply>("conversation_turn", settings, {
        transcript, inFrench: french, report: assessment?.summary_for_llm ?? null, history,
      });
      setMsgs((m) => {
        const next = m.map((x, i) => (i === idx && x.role === "student" ? { ...x, reply } : x));
        return reply.say ? [...next, { role: "teacher" as const, say: reply.say, translation: reply.translation }] : next;
      });
      setHistory((h) => [...h, { role: "user" as const, content: transcript }, { role: "assistant" as const, content: reply.say || reply.answer_fr || "" }].slice(-12));
      if (reply.kind !== "question" && reply.errors?.length) onErrors(reply.errors);
      readAloud(reply);
      if (french) setMode("target");
    } catch (e) {
      // message non traité : on le retire et on le remet dans le champ pour le renvoyer
      setMsgs((m) => m.slice(0, idx));
      setTyped(transcript);
      setTyping(true);
      setError(`${(e as Error).message} Ta phrase est gardée dans le champ, renvoie-la.`);
    } finally {
      setBusy(null);
    }
  };

  const onAudio = async (blob: Blob) => {
    setError(null);
    setBusy(inFrench ? "J'écoute ta question" : "J'écoute ta prononciation");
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
        text={`${teacher} lance un sujet au hasard en ${L.name.toLowerCase()}. Tu réponds à voix haute, chaque erreur est corrigée et expliquée en français.`}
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
            <button type="button" className="text-btn" disabled={!!busy} onClick={() => { stopSpeaking(); setMsgs([]); setHistory([]); setShowTr({}); setError(null); }}>
              <RotateCcw size={14} /> Changer de sujet
            </button>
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
                <button type="button" className="text-btn" onClick={() => void speak(m.say, L.tts, settings.voice)}><Volume2 size={15} /> Écouter</button>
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
          {busy && (
            <motion.div key="busy" className="thinking" role="status" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
              <span className="dots"><i /><i /><i /></span>
              {busy}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="composer">
        <ErrorNote>{error}</ErrorNote>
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
          <MicBar onAudio={(b) => void onAudio(b)} disabled={!!busy} active={active} hint={inFrench ? "Pose ta question en français" : "Appuie, parle, puis envoie"} />
        )}
      </div>
    </div>
  );
}

function Reply({ m, settings }: { m: Extract<Msg, { role: "student" }>; settings: Settings }) {
  const r = m.reply!;
  const s = m.assessment?.scores;
  if (r.kind === "question") {
    return (
      <motion.div className="correction" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
        {r.answer_fr && <p>{r.answer_fr}</p>}
        <Examples items={r.examples} settings={settings} />
      </motion.div>
    );
  }
  const flawed = !r.correct || !!r.errors?.length;
  return (
    <motion.div className="correction" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
      <Pique text={r.pique} />
      {flawed ? r.corrected && (
        <div className="corrected">
          <button type="button" className="icon-btn tint" aria-label="Écouter la phrase corrigée" onClick={() => void speak(r.corrected!, LANGS[settings.lang].tts, settings.voice, 0.85)}><Volume2 size={17} /></button>
          <b lang={settings.lang}>{r.corrected}</b>
        </div>
      ) : (
        <div className="all-good"><Check size={18} /> Phrase correcte</div>
      )}
      {r.explanation_fr && <p>{r.explanation_fr}</p>}
      <ErrorList errors={r.errors} settings={settings} context={m.text} />
      {r.pronunciation_comment && <Tip>{r.pronunciation_comment}</Tip>}
      {s && m.assessment && (
        <details className="more">
          <summary>Prononciation : {Math.round(s.pronunciation)} sur 100</summary>
          <PronunciationView a={m.assessment} compact />
        </details>
      )}
    </motion.div>
  );
}
