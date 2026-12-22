import { NextResponse } from "next/server";
import { GroqError, transcribe } from "@/lib/groq";

export const runtime = "nodejs";
const PY = process.env.PRONONCIA_URL || "http://127.0.0.1:8000";

const fail = (e: unknown) => {
  const err = e as GroqError;
  return NextResponse.json({ error: err.message }, { status: err.status ?? 502 });
};

/** Envoie l'audio à l'évaluateur Python. S'il est arrêté ou charge encore,
 * la transcription Groq suffit pour continuer (sans notes). */
export async function POST(req: Request) {
  const form = await req.formData();
  const audio = form.get("audio");
  const lang = String(form.get("langue") ?? "");
  const text = form.get("texte");
  if (!(audio instanceof Blob) || !lang) return NextResponse.json({ error: "L'enregistrement n'est pas arrivé. Recommence." }, { status: 400 });
  if (audio.size < 1000) return NextResponse.json({ error: "L'enregistrement est vide. Refais ta phrase." }, { status: 422 });

  const plain = async () =>
    NextResponse.json({
      fallback: true, reference_text: typeof text === "string" ? text : null,
      recognized_text: await transcribe(audio, lang), scores: null, words: [],
    });

  // Question en français ou traduction : on transcrit, on ne note pas
  if (form.get("transcrire") === "1") return plain().catch(fail);

  const fwd = new FormData();
  fwd.append("audio", audio, "audio.wav");
  fwd.append("langue", lang);
  if (typeof text === "string" && text.trim()) fwd.append("texte", text);
  try {
    const res = await fetch(`${PY}/evaluer`, { method: "POST", body: fwd, signal: AbortSignal.timeout(90_000) });
    if (res.ok) return NextResponse.json(await res.json());
    const detail = (await res.json().catch(() => ({}))).detail;
    // l'audio lui-même pose problème : inutile de l'envoyer ailleurs
    if (res.status === 422) return NextResponse.json({ error: typeof detail === "string" ? detail : "Enregistrement inexploitable. Recommence." }, { status: 422 });
    console.warn("[evaluate] évaluateur :", res.status, detail);
  } catch (e) {
    console.warn("[evaluate] évaluateur injoignable :", (e as Error).message);
  }
  return plain().catch(fail);
}
