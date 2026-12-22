import { NextResponse } from "next/server";
import { chatJSON, GroqError } from "@/lib/groq";
import { LANGS } from "@/lib/languages";
import { buildMessages, randomTopic } from "@/lib/prompts";
import type { TeacherAction, TeacherRequest } from "@/lib/types";

export const runtime = "nodejs";

const ACTIONS = new Set([
  "start_conversation", "conversation_turn", "new_sentence", "pronunciation_feedback",
  "dictation_check", "exercise", "exercise_check", "explain", "translate",
]);

// champs sans lesquels l'écran n'aurait rien à montrer
const REQUIRED: Record<TeacherAction, string[]> = {
  start_conversation: ["say"], conversation_turn: ["say"], new_sentence: ["sentence"], pronunciation_feedback: ["comment"],
  dictation_check: ["corrected"], exercise: ["question", "answer"], exercise_check: ["feedback"], explain: ["explanation"], translate: ["translation"],
};
const LISTS = ["errors", "examples", "alternatives", "options"];

/** Le modèle oublie parfois un champ ou écrit "null" en toutes lettres. */
const bare = (v: unknown) => (typeof v === "string" ? v.replace(/\[\[|\]\]/g, "") : v);

function tidy(j: Record<string, unknown>) {
  // les [[ ]] n'ont de sens que dans les textes en français
  for (const k of ["say", "corrected", "sentence", "question", "answer", "expected", "en_langue"]) if (k in j) j[k] = bare(j[k]);
  for (const k of ["examples", "alternatives", "errors"])
    if (Array.isArray(j[k])) j[k] = (j[k] as Record<string, unknown>[]).filter((x) => x && typeof x === "object").map((x) => ({ ...x, ...("text" in x ? { text: bare(x.text) } : {}), ...("wrong" in x ? { wrong: bare(x.wrong) ?? "", right: bare(x.right) } : {}) }));
  for (const k of Object.keys(j)) if (j[k] === "null" || j[k] === "") j[k] = null;
  for (const k of LISTS) if (k in j && !Array.isArray(j[k])) j[k] = [];
  if (Array.isArray(j.errors)) j.errors = j.errors.filter((e) => e && typeof e.right === "string" && e.right && e.wrong !== e.right).slice(0, 4);
  return j;
}

export async function POST(req: Request) {
  let body: TeacherRequest;
  try {
    body = (await req.json()) as TeacherRequest;
  } catch {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }
  if (!ACTIONS.has(body.action) || !body.settings || !LANGS[body.settings.lang]) {
    return NextResponse.json({ error: "Action ou langue inconnue" }, { status: 400 });
  }
  const payload = { ...(body.payload ?? {}) };
  if (body.action === "start_conversation" && !payload.topic) payload.topic = randomTopic();

  // corrections : réponses plus constantes ; génération : plus de variété
  const strict = ["dictation_check", "exercise_check", "translate"].includes(body.action);
  const need = REQUIRED[body.action];
  try {
    const data = await chatJSON(buildMessages(body.action, body.settings, payload), {
      temperature: strict ? 0.3 : 0.85,
      effort: body.action === "explain" ? "medium" : "low",
      valid: (j) => need.every((k) => typeof j[k] === "string" && j[k] !== ""),
    });
    return NextResponse.json(tidy(data));
  } catch (e) {
    const err = e as GroqError;
    return NextResponse.json({ error: err.message }, { status: err.status ?? 500 });
  }
}
