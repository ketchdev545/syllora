import { NextResponse } from 'next/server';
import { parseQuota, type Quota } from '../../lib/quota';
import { clientIp, rateLimit } from '../../lib/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 15;

// Mémoire courte pour ne pas consommer le quota à chaque ouverture des réglages.
let cache: { quota: Quota; at: number } | null = null;

export async function GET(req: Request) {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({ error: 'GROQ_API_KEY manquante.' }, { status: 500 });
  }
  if (!rateLimit(`quota:${clientIp(req)}`, 10)) {
    return NextResponse.json({ error: 'Trop de requêtes. Attends une minute.' }, { status: 429 });
  }
  if (cache && Date.now() - cache.at < 20_000) {
    return NextResponse.json({ quota: cache.quota });
  }

  try {
    // Appel minimal (1 token de sortie) : les en-têtes de limite ne sont renvoyés que par les appels de chat.
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.GROQ_CHAT_MODEL?.trim() || 'llama-3.3-70b-versatile',
        messages: [{ role: 'user', content: '.' }],
        max_tokens: 1,
      }),
    });
    const quota = parseQuota(res.headers);
    if (!quota.tokens && !quota.requests) {
      return NextResponse.json({ error: 'Quota indisponible.' }, { status: 502 });
    }
    cache = { quota, at: Date.now() };
    return NextResponse.json({ quota });
  } catch {
    return NextResponse.json({ error: 'Impossible de joindre le service IA.' }, { status: 502 });
  }
}
