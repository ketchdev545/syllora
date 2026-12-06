import { NextResponse } from 'next/server';
import { buildSystemPrompt } from '../../lib/prompt';
import { isLang, type LangCode } from '../../lib/languages';
import { normalizeLesson, type Lesson } from '../../lib/lesson';
import { clientIp, rateLimit } from '../../lib/rate-limit';
import { isGoal, isLevel, isTone, type Goal, type Level, type Tone } from '../../lib/profile';
import { parseQuota } from '../../lib/quota';

export const runtime = 'nodejs';
export const maxDuration = 30;

type Msg = { role: 'user' | 'assistant'; content: string };

// Modèles essayés dans l'ordre si le premier est introuvable ou en quota.
const FALLBACK_MODELS = [
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.1-8b-instant',
];

function modelCandidates(): string[] {
  const configured = process.env.GROQ_CHAT_MODEL?.trim();
  const list = configured ? [configured, ...FALLBACK_MODELS] : FALLBACK_MODELS;
  return [...new Set(list)];
}

function isMsg(m: unknown): m is Msg {
  if (!m || typeof m !== 'object') return false;
  const x = m as Record<string, unknown>;
  return (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string';
}

function extractJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    /* on tente d'isoler l'objet JSON */
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      /* ignore */
    }
  }
  return null;
}

function parseLesson(content: string): Lesson | null {
  let lesson = normalizeLesson(extractJson(content));
  const empty = (l: Lesson) => !l.explication && l.phrases.length === 0 && !l.consigne;
  if (empty(lesson)) lesson = normalizeLesson({ explication: content });
  return empty(lesson) ? null : lesson;
}

type Ctx = { lang: LangCode; tone: Tone; level: Level | null; goal: Goal | null };

async function callGroq(apiKey: string, model: string, messages: Msg[], jsonMode: boolean, ctx: Ctx) {
  const payload: Record<string, unknown> = {
    model,
    messages: [{ role: 'system', content: buildSystemPrompt(ctx.lang, ctx) }, ...messages],
    temperature: 0.5,
    max_tokens: 1500,
  };
  if (jsonMode) payload.response_format = { type: 'json_object' };

  return fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
}

async function errorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } };
    if (parsed.error?.message) return parsed.error.message;
  } catch {
    /* pas du JSON */
  }
  return text.slice(0, 300);
}

export async function POST(req: Request) {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'GROQ_API_KEY manquante : ajoute-la dans .env.local puis relance le serveur.' },
      { status: 500 },
    );
  }

  if (!rateLimit(`chat:${clientIp(req)}`, 40)) {
    return NextResponse.json(
      { error: 'Trop de requêtes en peu de temps. Attends une minute.' },
      { status: 429 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    messages?: unknown;
    lang?: unknown;
    tone?: unknown;
    level?: unknown;
    goal?: unknown;
  } | null;
  if (!body || !Array.isArray(body.messages)) {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
  }

  const ctx: Ctx = {
    lang: isLang(body.lang) ? body.lang : 'nl',
    tone: isTone(body.tone) ? body.tone : 'direct',
    level: isLevel(body.level) ? body.level : null,
    goal: isGoal(body.goal) ? body.goal : null,
  };

  const messages: Msg[] = body.messages
    .filter(isMsg)
    .slice(-24)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 3000) }));

  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
  }

  let lastStatus = 502;
  let lastMsg = '';

  try {
    for (const model of modelCandidates()) {
      let res = await callGroq(apiKey, model, messages, true, ctx);
      // Certains modèles n'acceptent pas le mode JSON : on réessaie sans.
      if (res.status === 400) res = await callGroq(apiKey, model, messages, false, ctx);

      if (res.ok) {
        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const lesson = parseLesson(data.choices?.[0]?.message?.content ?? '');
        if (lesson) {
          return NextResponse.json({ lesson, raw: JSON.stringify(lesson), model, quota: parseQuota(res.headers) });
        }
        lastStatus = 502;
        lastMsg = 'réponse vide';
        console.error(`[groq] ${model} -> réponse vide, essai du modèle suivant`);
        continue;
      }

      lastStatus = res.status;
      lastMsg = await errorMessage(res);
      console.error(`[groq] ${model} -> ${res.status}: ${lastMsg}`);

      // Modèle introuvable, refusé, en quota ou requête rejetée : on essaie le suivant.
      if ([400, 403, 404, 429].includes(res.status)) continue;
      break; // 401 (clé refusée) ou erreur serveur : inutile d'insister
    }
  } catch (e) {
    console.error('[groq] appel impossible', e);
    return NextResponse.json({ error: 'Impossible de joindre le service IA.' }, { status: 502 });
  }

  if (lastStatus === 401) {
    return NextResponse.json(
      { error: 'Clé Groq refusée (401). Vérifie GROQ_API_KEY dans .env.local.' },
      { status: 502 },
    );
  }
  if (lastStatus === 429) {
    return NextResponse.json(
      { error: 'Quota gratuit Groq atteint. Réessaie dans quelques instants.' },
      { status: 429 },
    );
  }
  return NextResponse.json(
    {
      error: `Le service IA a répondu avec une erreur (${lastStatus})${lastMsg ? ` : ${lastMsg}` : ''}`,
    },
    { status: 502 },
  );
}