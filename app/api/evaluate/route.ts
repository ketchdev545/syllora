import { NextResponse } from "next/server";
import { GroqError, transcribe } from "@/lib/groq";

export const runtime = "nodejs";
const PY = process.env.PRONONCIA_URL || "http://127.0.0.1:8000";

/** Envoie l'audio à l'évaluateur Python. S'il est arrêté ou encore en
 * chargement, on se contente d'une transcription Groq (sans notes). */
export async function POST(req: Request) {
  const form = await req.formData();
  const audio = form.get("audio");
  const lang = String(form.get("langue") ?? "");
  const text = form.get("texte");
  if (!(audio instanceof Blob) || !lang) {
    return NextResponse.json({ error: "Audio ou langue manquant" }, { status: 400 });
  }

  // Question en français ou traduction : on transcrit, on ne note pas
  if (form.get("transcrire") === "1") {
    try {
      return NextResponse.json({ recognized_text: await transcribe(audio, lang), reference_text: null, scores: null, words: [] });
    } catch (e) {
      const err = e as GroqError;
      return NextResponse.json({ error: err.message }, { status: err.status ?? 502 });
    }
  }

  const fwd = new FormData();
  fwd.append("audio", audio, "audio.webm");
  fwd.append("langue", lang);
  if (typeof text === "string" && text.trim()) fwd.append("texte", text);

  try {
    const res = await fetch(`${PY}/evaluer`, { method: "POST", body: fwd, signal: AbortSignal.timeout(60_000) });
    if (res.ok) return NextResponse.json(await res.json());
    if (res.status === 422 || res.status === 400) {
      const j = await res.json().catch(() => ({}));
      return NextResponse.json({ error: j.detail ?? "Enregistrement inexploitable" }, { status: 422 });
    }
    console.error("[evaluate] évaluateur en erreur", res.status, await res.text().catch(() => ""));
  } catch (e) {
    console.warn("[evaluate] évaluateur injoignable :", (e as Error).message);
  }

  // Secours : transcription seule
  try {
    const recognized = await transcribe(audio, lang);
    return NextResponse.json({
      fallback: true,
      reference_text: typeof text === "string" ? text : null,
      recognized_text: recognized,
      scores: null,
      words: [],
    });
  } catch (e) {
    const err = e as GroqError;
    return NextResponse.json({ error: `Évaluateur indisponible et ${err.message}` }, { status: 503 });
  }
}
