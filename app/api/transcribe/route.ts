import { NextResponse } from 'next/server';
import { clientIp, rateLimit } from '../../lib/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 30;

const MAX_BYTES = 10 * 1024 * 1024;

// Phrases que Whisper « invente » parfois sur du silence ou du bruit.
const HALLUCINATIONS = [
  /^sous-?titr/i,
  /^merci d'avoir regard/i,
  /^ondertitel/i,
  /^bedankt voor het kijken/i,
  /^thanks for watching/i,
  /^sottotitoli/i,
  /^grazie per la visione/i,
];

export async function POST(req: Request) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: 'GROQ_API_KEY manquante : ajoute-la dans .env.local puis relance le serveur.' },
      { status: 500 },
    );
  }

  if (!rateLimit(`stt:${clientIp(req)}`, 30)) {
    return NextResponse.json(
      { error: 'Trop de requêtes en peu de temps. Attends une minute.' },
      { status: 429 },
    );
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!form || !(file instanceof Blob)) {
    return NextResponse.json({ error: 'Audio manquant.' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'Enregistrement trop long.' }, { status: 413 });
  }

  const language = form.get('language');
  const out = new FormData();
  out.append('file', file, (file as File).name || 'audio.webm');
  out.append('model', process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo');
  out.append('response_format', 'json');
  out.append('temperature', '0');
  if (language === 'fr' || language === 'nl' || language === 'it' || language === 'en') out.append('language', language);

  try {
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: out,
    });

    if (res.status === 429) {
      return NextResponse.json(
        { error: 'Quota gratuit de transcription atteint. Réessaie dans quelques instants.' },
        { status: 429 },
      );
    }
    if (!res.ok) {
      return NextResponse.json(
        { error: `La transcription a échoué (${res.status}).` },
        { status: 502 },
      );
    }

    const data = (await res.json()) as { text?: string };
    let text = (data.text ?? '').trim();
    if (text.length < 2 || HALLUCINATIONS.some((re) => re.test(text))) text = '';

    return NextResponse.json({ text });
  } catch {
    return NextResponse.json({ error: 'Impossible de joindre le service de transcription.' }, { status: 502 });
  }
}
