"use client";
import { useCallback, useEffect, useRef, useState } from "react";

const RATE = 16000;
const MIN_MS = 500;
/** La fin d'un mot arrive souvent juste après avoir relâché le bouton. */
const TAIL_MS = 220;

interface Take {
  ctx: AudioContext;
  stream: MediaStream;
  chunks: Float32Array[];
  startedAt: number;
}

/** Assemble, ramène à 16 kHz et écrit un WAV : un fichier toujours complet,
 * contrairement au webm du navigateur qui pouvait arriver vide ou coupé. */
async function toWav(chunks: Float32Array[], rate: number): Promise<{ blob: Blob; peak: number }> {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil((total * RATE) / rate)), RATE);
  const buf = off.createBuffer(1, total, rate);
  const data = buf.getChannelData(0);
  let at = 0;
  for (const c of chunks) {
    data.set(c, at);
    at += c.length;
  }
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);

  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  str(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.max(-1, Math.min(1, pcm[i]));
    peak = Math.max(peak, Math.abs(v));
    view.setInt16(44 + i * 2, v * 32767, true);
  }
  return { blob: new Blob([view.buffer], { type: "audio/wav" }), peak };
}

const explain = (e: unknown) => {
  const name = (e as DOMException)?.name;
  if (name === "NotFoundError") return "Aucun micro détecté. Branche un micro ou un casque, puis réessaie.";
  if (name === "NotReadableError") return "Le micro est déjà utilisé par une autre application. Ferme-la, puis réessaie.";
  if (name === "NotAllowedError") return "Le navigateur bloque le micro. Clique sur l'icône à gauche de l'adresse et autorise-le.";
  return "Le micro n'a pas pu démarrer. Recharge la page, puis réessaie.";
};

/** Enregistrement piloté par l'élève. Le micro est relâché à chaque arrêt :
 * l'IA ne peut ni couper la parole ni s'entendre elle-même. */
export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const take = useRef<Take | null>(null);
  const starting = useRef(false);
  const stopping = useRef(false);
  const alive = useRef(true);
  const level = useRef(0);

  const release = useCallback(() => {
    const t = take.current;
    take.current = null;
    level.current = 0;
    t?.stream.getTracks().forEach((x) => x.stop());
    void t?.ctx.close().catch(() => {});
    if (alive.current) setRecording(false);
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      release();
    };
  }, [release]);

  const start = useCallback(async () => {
    if (take.current || starting.current) return;
    setError(null);
    starting.current = true;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      ctx = new AudioContext();
      await ctx.audioWorklet.addModule("/capture.js");
      await ctx.resume();
      if (!alive.current) throw new DOMException("page quittée", "AbortError");
      const node = new AudioWorkletNode(ctx, "capture", { numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
      const t: Take = { ctx, stream, chunks: [], startedAt: performance.now() };
      node.port.onmessage = (e: MessageEvent<Float32Array>) => {
        t.chunks.push(e.data);
        let sum = 0;
        for (const v of e.data) sum += v * v;
        level.current = Math.min(1, Math.sqrt(sum / e.data.length) * 6);
      };
      ctx.createMediaStreamSource(stream).connect(node);
      node.connect(ctx.destination); // sortie muette, garde le nœud actif
      stream.getAudioTracks()[0].addEventListener("ended", () => {
        if (take.current !== t) return;
        release();
        setError("Le micro s'est déconnecté. Rebranche-le, puis recommence.");
      });
      take.current = t;
      setRecording(true);
    } catch (e) {
      stream?.getTracks().forEach((x) => x.stop());
      void ctx?.close().catch(() => {});
      if (alive.current) setError(explain(e));
    } finally {
      starting.current = false;
    }
  }, [release]);

  /** Durée d'enregistrement en ms (0 si rien n'est en cours). */
  const elapsed = useCallback(() => (take.current ? performance.now() - take.current.startedAt : 0), []);

  const cancel = useCallback(() => {
    if (take.current && !stopping.current) release();
  }, [release]);

  const stop = useCallback(async (): Promise<Blob | null> => {
    const t = take.current;
    if (!t || stopping.current) return null;
    const ms = performance.now() - t.startedAt;
    stopping.current = true;
    try {
      if (ms >= MIN_MS) await new Promise((r) => setTimeout(r, TAIL_MS));
      const rate = t.ctx.sampleRate;
      const chunks = t.chunks;
      release();
      if (ms < MIN_MS) {
        setError("Trop court. Dis ta phrase en entier, puis envoie.");
        return null;
      }
      const { blob, peak } = await toWav(chunks, rate);
      if (!chunks.length || peak < 0.004) {
        setError("Le micro n'a rien capté. Vérifie qu'il n'est pas coupé et que c'est le bon micro.");
        return null;
      }
      return blob;
    } catch {
      release();
      setError("L'enregistrement a échoué. Recommence ta phrase.");
      return null;
    } finally {
      stopping.current = false;
    }
  }, [release]);

  return { recording, level, error, start, stop, cancel, elapsed };
}
