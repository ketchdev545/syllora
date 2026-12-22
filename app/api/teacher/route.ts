import { NextResponse } from "next/server";
import { chatJSON, GroqError } from "@/lib/groq";
import { LANGS } from "@/lib/languages";
import { buildMessages, randomTopic } from "@/lib/prompts";
import type { TeacherRequest } from "@/lib/types";

export const runtime = "nodejs";

const ACTIONS = new Set([
  "start_conversation", "conversation_turn", "new_sentence", "pronunciation_feedback",
  "dictation_check", "exercise", "exercise_check", "explain", "translate",
]);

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
  const strict = ["dictation_check", "exercise_check", "explain", "translate"].includes(body.action);
  try {
    const data = await chatJSON<Record<string, unknown>>(
      buildMessages(body.action, body.settings, payload),
      strict ? 0.3 : 0.9,
    );
    return NextResponse.json(data);
  } catch (e) {
    const err = e as GroqError;
    return NextResponse.json({ error: err.message }, { status: err.status ?? 500 });
  }
}
