import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const PY = process.env.PRONONCIA_URL || "http://127.0.0.1:8000";
const VOIX = process.env.VOIX_URL || "http://127.0.0.1:8001";

async function check(url: string, key: string): Promise<boolean> {
  try {
    const r = await fetch(`${url}/sante`, { signal: AbortSignal.timeout(1500), cache: "no-store" });
    return r.ok && Boolean((await r.json())[key]);
  } catch {
    return false;
  }
}

export async function GET() {
  const [evaluator, voice] = await Promise.all([check(PY, "modeles_charges"), check(VOIX, "ok")]);
  return NextResponse.json({ groq: Boolean(process.env.GROQ_API_KEY), evaluator, voice });
}
