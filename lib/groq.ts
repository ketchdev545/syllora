// Appels à Groq côté serveur uniquement (la clé ne part jamais dans le navigateur).
const BASE = process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1";
const BACKUP_MODEL = "openai/gpt-oss-20b";

export class GroqError extends Error {
  constructor(message: string, public status = 500) {
    super(message);
  }
}

function key(): string {
  const k = process.env.GROQ_API_KEY;
  if (!k) throw new GroqError("Clé Groq absente. Colle-la dans .env.local après GROQ_API_KEY=, puis relance npm run dev.", 500);
  return k;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}
type Json = Record<string, unknown>;

/** Lit le JSON même s'il est entouré de texte ou coupé à la fin. */
export function readJson(text: string): Json | null {
  const a = text.indexOf("{");
  if (a < 0) return null;
  const body = text.slice(a);
  const tries = [body, body.slice(0, body.lastIndexOf("}") + 1)];
  // coupé en plein milieu : on referme ce qui est resté ouvert
  const open: string[] = [];
  let inStr = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{" || c === "[") open.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") open.pop();
  }
  tries.push((body + (inStr ? '"' : "")).replace(/[,:]\s*$/, "") + open.reverse().join(""));
  for (const t of tries) {
    try {
      const j = JSON.parse(t);
      if (j && typeof j === "object" && !Array.isArray(j)) return j as Json;
    } catch {}
  }
  return null;
}

interface Options {
  temperature?: number;
  effort?: "low" | "medium";
  /** la réponse contient-elle ce dont l'écran a besoin ? */
  valid: (j: Json) => boolean;
}

/** Demande une réponse JSON. Groq renvoie parfois une erreur 400 quand le
 * modèle écrit un JSON mal formé : on récupère le brouillon, puis on réessaie
 * autrement, et enfin avec le modèle de secours. */
export async function chatJSON(messages: ChatMessage[], { temperature = 0.8, effort = "low", valid }: Options): Promise<Json> {
  const main = process.env.GROQ_CHAT_MODEL || "openai/gpt-oss-120b";
  const plan = [
    { model: main, temperature, json: true },
    { model: main, temperature: Math.min(temperature, 0.5), json: true },
    { model: main, temperature: 0.4, json: false },
    { model: BACKUP_MODEL, temperature: 0.5, json: true },
  ];
  let last = new GroqError("Le prof n'a pas réussi à répondre. Renvoie ta phrase.", 502);
  let skipMain = false;

  for (const step of plan) {
    if (skipMain && step.model === main) continue;
    let res: Response;
    try {
      res = await fetch(`${BASE}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: step.model, messages, temperature: step.temperature, max_completion_tokens: 2400,
          ...(step.json ? { response_format: { type: "json_object" } } : {}),
          ...(step.model.startsWith("openai/gpt-oss") ? { reasoning_effort: effort } : {}),
        }),
        signal: AbortSignal.timeout(45_000),
      });
    } catch (e) {
      if (e instanceof GroqError) throw e;
      last = new GroqError("Groq ne répond pas. Vérifie ta connexion internet, puis réessaie.", 503);
      continue;
    }
    if (res.ok) {
      const j = readJson((await res.json()).choices?.[0]?.message?.content ?? "");
      if (j && valid(j)) return j;
      console.warn(`[groq] ${step.model} : réponse incomplète, nouvel essai`);
      continue;
    }
    const raw = await res.text();
    console.warn(`[groq] ${step.model} : ${res.status} ${raw.slice(0, 400)}`);
    if (res.status === 401) throw new GroqError("Clé Groq refusée. Vérifie GROQ_API_KEY dans .env.local.", 401);
    if (res.status === 400) {
      const draft = readJson(raw)?.error as Json | undefined;
      const j = typeof draft?.failed_generation === "string" ? readJson(draft.failed_generation) : null;
      if (j && valid(j)) return j;
    }
    if (res.status === 404 || raw.includes("model_decommissioned")) {
      skipMain = true;
      last = new GroqError(`Le modèle « ${step.model} » n'est plus proposé par Groq. Change GROQ_CHAT_MODEL dans .env.local.`, 500);
    }
    if (res.status === 429 || res.status === 413) {
      skipMain = true; // les quotas sont comptés par modèle
      const s = Number(res.headers.get("retry-after"));
      last = new GroqError(`Quota Groq atteint. Réessaie ${s > 0 && s < 600 ? `dans ${Math.ceil(s)} secondes` : "dans une minute"}.`, 429);
    }
  }
  throw last;
}

/** Transcription seule, quand l'évaluateur Python ne sert pas ou charge encore. */
export async function transcribe(file: Blob, lang: string): Promise<string> {
  const fd = new FormData();
  fd.append("file", file, "audio.wav");
  fd.append("model", process.env.GROQ_WHISPER_MODEL || "whisper-large-v3-turbo");
  fd.append("language", lang);
  fd.append("response_format", "json");
  fd.append("temperature", "0");
  let res: Response;
  try {
    res = await fetch(`${BASE}/audio/transcriptions`, {
      method: "POST", headers: { Authorization: `Bearer ${key()}` }, body: fd, signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    if (e instanceof GroqError) throw e;
    throw new GroqError("Groq ne répond pas. Vérifie ta connexion internet, puis réessaie.", 503);
  }
  if (!res.ok) {
    console.warn("[groq] transcription :", res.status, (await res.text()).slice(0, 400));
    if (res.status === 401) throw new GroqError("Clé Groq refusée. Vérifie GROQ_API_KEY dans .env.local.", 401);
    if (res.status === 429) throw new GroqError("Quota Groq atteint. Réessaie dans une minute.", 429);
    throw new GroqError("Je n'ai pas pu lire cet enregistrement. Refais ta phrase.", 422);
  }
  return ((await res.json()).text ?? "").trim();
}
