import { NextResponse } from "next/server";

export const runtime = "nodejs";
const VOIX = process.env.VOIX_URL || "http://127.0.0.1:8001";

/** Relaie la synthèse vocale locale. En cas d'échec, le navigateur prend le relais. */
export async function POST(req: Request) {
  try {
    const r = await fetch(`${VOIX}/synthese`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: await req.text(),
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(30_000)]),
    });
    if (r.ok) return new Response(await r.arrayBuffer(), { headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" } });
    console.warn("[voix]", r.status, (await r.text()).slice(0, 200));
    return NextResponse.json({ error: "Voix indisponible" }, { status: 503 });
  } catch (e) {
    if (!req.signal.aborted) console.warn("[voix] injoignable :", (e as Error).message);
    return NextResponse.json({ error: "Voix indisponible" }, { status: 503 });
  }
}
