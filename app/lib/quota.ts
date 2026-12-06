// Lecture des limites de débit renvoyées par Groq dans les en-têtes HTTP.

export type QuotaBucket = { limit: number; remaining: number; resetAt: number };
export type Quota = { tokens: QuotaBucket | null; requests: QuotaBucket | null; at: number };

/** « 1m30.5s », « 7.66s », « 2h3m », « 450ms » → secondes. */
function durationToSeconds(s: string | null): number {
  if (!s) return 0;
  let total = 0;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) {
    const n = parseFloat(m[1]);
    total += m[2] === 'h' ? n * 3600 : m[2] === 'm' ? n * 60 : m[2] === 's' ? n : n / 1000;
  }
  return total;
}

function bucket(h: Headers, limitKey: string, remainingKey: string, resetKey: string): QuotaBucket | null {
  const limit = Number(h.get(limitKey));
  const remaining = Number(h.get(remainingKey));
  if (!Number.isFinite(limit) || !Number.isFinite(remaining) || !h.get(limitKey) || limit <= 0) return null;
  return {
    limit,
    remaining: Math.max(0, Math.min(limit, remaining)),
    resetAt: Date.now() + durationToSeconds(h.get(resetKey)) * 1000,
  };
}

export function parseQuota(h: Headers): Quota {
  return {
    tokens: bucket(h, 'x-ratelimit-limit-tokens', 'x-ratelimit-remaining-tokens', 'x-ratelimit-reset-tokens'),
    requests: bucket(h, 'x-ratelimit-limit-requests', 'x-ratelimit-remaining-requests', 'x-ratelimit-reset-requests'),
    at: Date.now(),
  };
}
