"use client";
import { ArrowUp, Mic, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { stopSpeaking } from "@/lib/tts";
import { useRecorder } from "@/lib/useRecorder";
import { ErrorNote, spring } from "./ui";

const BARS = 36;
const MAX_SECONDS = 60;
const HOLD_MS = 450;

/** Onde vocale en direct : confirme que le micro entend bien. */
function Wave({ stream }: { stream: MediaStream }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    void ctx.resume();
    const data = new Uint8Array(an.fftSize);
    const levels: number[] = new Array(BARS).fill(0);
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 55) return;
      last = t;
      an.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      levels.push(Math.min(1, Math.sqrt(sum / data.length) * 5));
      levels.shift();
      const kids = box.current?.children;
      if (kids) levels.forEach((l, i) => ((kids[i] as HTMLElement).style.transform = `scaleY(${0.1 + l * 0.9})`));
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      void ctx.close();
    };
  }, [stream]);
  return (
    <div className="wave" ref={box} aria-hidden="true">
      {Array.from({ length: BARS }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  );
}

interface Props {
  onAudio: (audio: Blob) => void;
  disabled?: boolean;
  hint?: string;
  /** barre d'espace active (seulement pour l'onglet affiché) */
  active: boolean;
}

/** Appuie une fois pour parler, une fois pour envoyer. Ou maintiens, puis relâche. */
export default function MicBar({ onAudio, disabled, hint = "Appuie pour parler", active }: Props) {
  const { recording, stream, error, start, stop, cancel, elapsed } = useRecorder();
  const [secs, setSecs] = useState(0);
  const send = useRef(onAudio);
  send.current = onAudio;

  const finish = async () => {
    const blob = await stop();
    if (blob) send.current(blob);
  };
  const press = () => {
    if (recording) return void finish();
    if (disabled) return;
    stopSpeaking(); // le prof se tait, le micro ne l'entendra pas
    void start();
  };
  // relâché après un vrai maintien : on envoie. Appui court : l'écoute continue.
  const releaseHold = () => {
    if (elapsed() > HOLD_MS) void finish();
  };
  const api = useRef({ press, releaseHold, finish, cancel });
  api.current = { press, releaseHold, finish, cancel };
  const pressedToStart = useRef(false);

  useEffect(() => {
    if (!recording) return setSecs(0);
    const t0 = Date.now();
    const id = setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      setSecs(s);
      if (s >= MAX_SECONDS) void api.current.finish();
    }, 200);
    return () => clearInterval(id);
  }, [recording]);

  // onglet quitté pendant l'enregistrement : on coupe le micro
  useEffect(() => {
    if (!active) api.current.cancel();
  }, [active]);

  useEffect(() => {
    if (!active) return;
    let down = false;
    const ignore = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!document.querySelector("[data-sheet]") || !!t?.closest?.("input,textarea,select") || !!t?.matches?.("button:focus-visible:not(.mic)");
    };
    const kd = (e: KeyboardEvent) => {
      if (e.code !== "Space" || ignore(e)) return;
      e.preventDefault();
      if (e.repeat || down) return;
      down = true;
      pressedToStart.current = elapsed() === 0;
      api.current.press();
    };
    const ku = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !down) return;
      e.preventDefault();
      down = false;
      if (pressedToStart.current) api.current.releaseHold();
    };
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    return () => {
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
    };
  }, [active, elapsed]);

  return (
    <div className="mic-area">
      <ErrorNote>{error}</ErrorNote>
      <div className={`mic-bar ${recording ? "is-rec" : ""}`}>
        <AnimatePresence initial={false} mode="popLayout">
          {recording && stream ? (
            <motion.div key="live" className="mic-live" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <button type="button" className="icon-btn" onClick={cancel} aria-label="Annuler l'enregistrement">
                <X size={20} />
              </button>
              <Wave stream={stream} />
              <span className="mic-time">0:{String(Math.min(59, Math.floor(secs))).padStart(2, "0")}</span>
            </motion.div>
          ) : (
            <motion.span key="hint" className="mic-hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {disabled ? "Un instant…" : hint}
            </motion.span>
          )}
        </AnimatePresence>
        <motion.button
          type="button" className="mic" disabled={disabled && !recording}
          aria-label={recording ? "Envoyer" : "Parler"}
          whileTap={{ scale: 0.9 }} animate={{ scale: recording ? 1.06 : 1 }} transition={spring}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            pressedToStart.current = !recording;
            press();
          }}
          onPointerUp={() => {
            if (pressedToStart.current) releaseHold();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.repeat) {
              e.preventDefault();
              press();
            }
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {recording ? <ArrowUp size={26} strokeWidth={2.4} /> : <Mic size={26} />}
        </motion.button>
      </div>
    </div>
  );
}
