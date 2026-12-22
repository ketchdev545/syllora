import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const PY = process.env.PRONONCIA_URL || "http://127.0.0.1:8000";

export async function GET() {
  let evaluator: "ok" | "off" = "off";
  try {
    const r = await fetch(`${PY}/sante`, { signal: AbortSignal.timeout(1500), cache: "no-store" });
    if (r.ok) evaluator = "ok";
  } catch {
    evaluator = "off";
  }
  return NextResponse.json({ groq: Boolean(process.env.GROQ_API_KEY), evaluator });
}
