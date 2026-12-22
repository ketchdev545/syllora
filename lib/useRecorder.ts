"use client";
import { useCallback, useEffect, useRef, useState } from "react";

const MIMES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

/** Enregistrement piloté par l'élève. Le micro est relâché à chaque arrêt :
 * l'IA ne peut ni couper la parole ni s'entendre elle-même. */
export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const starting = useRef(false);
  const alive = useRef(true);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);

  const release = useCallback(() => {
    rec.current?.stream.getTracks().forEach((t) => t.stop());
    rec.current = null;
    setStream(null);
    setRecording(false);
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      rec.current?.stream.getTracks().forEach((t) => t.stop());
      rec.current = null;
    };
  }, []);

  const start = useCallback(async () => {
    if (rec.current || starting.current) return;
    setError(null);
    starting.current = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      if (!alive.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      const mimeType = MIMES.find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(s, mimeType ? { mimeType } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.current.push(e.data);
      };
      r.start();
      rec.current = r;
      startedAt.current = performance.now();
      setStream(s);
      setRecording(true);
    } catch (e) {
      const name = (e as DOMException).name;
      setError(
        name === "NotFoundError"
          ? "Aucun micro détecté. Branche un micro ou un casque, puis réessaie."
          : name === "NotReadableError"
            ? "Le micro est déjà utilisé par une autre application. Ferme-la, puis réessaie."
            : "Le navigateur bloque le micro. Clique sur l'icône à gauche de l'adresse et autorise-le.",
      );
    } finally {
      starting.current = false;
    }
  }, []);

  /** Durée d'enregistrement en ms (0 si rien n'est en cours). */
  const elapsed = useCallback(() => (rec.current ? performance.now() - startedAt.current : 0), []);

  const cancel = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    r.onstop = null;
    if (r.state !== "inactive") r.stop();
    release();
  }, [release]);

  const stop = useCallback(async (): Promise<Blob | null> => {
    const r = rec.current;
    if (!r || r.state === "inactive") return null;
    const ms = performance.now() - startedAt.current;
    const done = new Promise<void>((res) => {
      r.onstop = () => res();
    });
    r.stop();
    await done;
    release();
    if (ms < 500) {
      setError("Trop court. Dis ta phrase en entier, puis envoie.");
      return null;
    }
    return new Blob(chunks.current, { type: r.mimeType || "audio/webm" });
  }, [release]);

  return { recording, stream, error, start, stop, cancel, elapsed };
}
