// Appels à Groq côté serveur uniquement (la clé ne part jamais dans le navigateur).
const BASE = process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1";

export class GroqError extends Error {
  constructor(message: string, public status = 500) {
    super(message);
  }
}

function key(): string {
  const k = process.env.GROQ_API_KEY;
  if (!k) throw new GroqError("GROQ_API_KEY manquante dans .env.local", 500);
  return k;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

function extractJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const a = text.indexOf("{");
    const b = text.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(text.slice(a, b + 1));
    throw new GroqError("Réponse du prof illisible (JSON invalide).", 502);
  }
}

export async function chatJSON<T>(messages: ChatMessage[], temperature = 0.8): Promise<T> {
  const model = process.env.GROQ_CHAT_MODEL || "openai/gpt-oss-120b";
  const body: Record<string, unknown> = {
    model,
    messages,
    temperature,
    max_completion_tokens: 3000,
    response_format: { type: "json_object" },
  };
  if (model.startsWith("openai/gpt-oss")) body.reasoning_effort = "low";

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const j = await res.json();
      const text: string = j.choices?.[0]?.message?.content ?? "";
      return extractJson(text) as T;
    }
    const err = await res.text();
    if (res.status === 401) throw new GroqError("Clé Groq refusée : vérifie GROQ_API_KEY dans .env.local.", 401);
    if (res.status === 429) throw new GroqError("Quota Groq atteint pour le moment : réessaie dans une minute.", 429);
    if (res.status === 404 || err.includes("model_decommissioned") || err.includes("does not exist"))
      throw new GroqError(`Le modèle « ${model} » n'est plus disponible chez Groq : change GROQ_CHAT_MODEL dans .env.local.`, 500);
    // 2e essai sans mode JSON strict ni réglage de raisonnement
    delete body.response_format;
    delete body.reasoning_effort;
    if (attempt === 1) throw new GroqError(`Erreur Groq ${res.status} : ${err.slice(0, 300)}`, 502);
  }
  throw new GroqError("Erreur Groq inconnue", 502);
}

/** Transcription de secours si l'évaluateur Python est indisponible. */
export async function transcribe(file: Blob, lang: string): Promise<string> {
  const fd = new FormData();
  const ext = file.type.includes("mp4") ? "m4a" : file.type.includes("ogg") ? "ogg" : file.type.includes("wav") ? "wav" : "webm";
  fd.append("file", file, `audio.${ext}`);
  fd.append("model", process.env.GROQ_WHISPER_MODEL || "whisper-large-v3-turbo");
  fd.append("language", lang);
  fd.append("response_format", "json");
  fd.append("temperature", "0");
  const res = await fetch(`${BASE}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key()}` },
    body: fd,
  });
  if (!res.ok) throw new GroqError(`Transcription impossible (${res.status})`, 502);
  const j = await res.json();
  return (j.text ?? "").trim();
}
