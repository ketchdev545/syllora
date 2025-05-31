// Comparaison locale entre ce que l'élève devait dire et ce qui a été entendu.
// Tout se passe dans le navigateur : c'est ce qui permet à Lucia d'interrompre en direct.

export type WordStatus = 'ok' | 'bad' | 'missing' | 'pending';

export function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`´]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const words = (s: string): string[] => {
  const n = norm(s);
  return n ? n.split(' ') : [];
};

function lev(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

export function sim(a: string, b: string): number {
  if (a === b) return 1;
  const m = Math.max(a.length, b.length);
  return m ? 1 - lev(a, b) / m : 1;
}

export function isClose(a: string, b: string): boolean {
  if (a === b) return true;
  const m = Math.max(a.length, b.length);
  if (m <= 2) return false;
  const s = sim(a, b);
  return m === 3 ? s >= 0.66 : s >= 0.7;
}

export type Alignment = {
  status: WordStatus[];
  heard: (string | null)[];
  heardIdx: number[];
};

/**
 * Aligne les mots attendus et les mots entendus (programmation dynamique).
 * En mode « live », les mots attendus non encore atteints restent « pending ».
 */
export function align(exp: string[], hrd: string[], live: boolean): Alignment {
  const E = exp.length;
  const H = hrd.length;
  const GAP_E = 0.9;
  const GAP_H = 0.8;
  const sub = (i: number, j: number) =>
    isClose(hrd[i], exp[j]) ? (1 - sim(hrd[i], exp[j])) * 0.5 : 1.0;

  const dp: number[][] = Array.from({ length: H + 1 }, () => new Array(E + 1).fill(0));
  for (let j = 1; j <= E; j++) dp[0][j] = j * GAP_E;
  for (let i = 1; i <= H; i++) dp[i][0] = i * GAP_H;
  for (let i = 1; i <= H; i++) {
    for (let j = 1; j <= E; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j - 1] + sub(i - 1, j - 1),
        dp[i - 1][j] + GAP_H,
        dp[i][j - 1] + GAP_E,
      );
    }
  }

  let jEnd = E;
  if (live) {
    let best = Infinity;
    for (let j = 0; j <= E; j++) {
      if (dp[H][j] <= best) {
        best = dp[H][j];
        jEnd = j;
      }
    }
  }

  const status: WordStatus[] = new Array(E).fill(live ? 'pending' : 'missing');
  const heard: (string | null)[] = new Array(E).fill(null);
  const heardIdx: number[] = new Array(E).fill(-1);

  let i = H;
  let j = jEnd;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && Math.abs(dp[i][j] - (dp[i - 1][j - 1] + sub(i - 1, j - 1))) < 1e-9) {
      status[j - 1] = isClose(hrd[i - 1], exp[j - 1]) ? 'ok' : 'bad';
      heard[j - 1] = hrd[i - 1];
      heardIdx[j - 1] = i - 1;
      i--;
      j--;
    } else if (i > 0 && Math.abs(dp[i][j] - (dp[i - 1][j] + GAP_H)) < 1e-9) {
      i--;
    } else {
      if (j > 0) status[j - 1] = 'missing';
      j--;
    }
  }
  return { status, heard, heardIdx };
}

export type LiveHit = { index: number; heard: string };

/** Détecte, pendant que l'élève parle, un mot clairement faux suivi d'au moins un autre mot. */
export function liveCheck(expected: string, heardText: string): LiveHit | null {
  const exp = words(expected);
  const hrd = words(heardText);
  // Le dernier mot entendu est peut-être incomplet : il ne peut pas être « le mot faux »,
  // mais sa présence prouve que le mot précédent est terminé.
  if (hrd.length < 2 || exp.length < 2) return null;
  const al = align(exp, hrd, true);
  for (let k = 0; k < exp.length; k++) {
    if (al.status[k] === 'bad' && exp[k].length >= 3 && al.heardIdx[k] <= hrd.length - 2) {
      return { index: k, heard: al.heard[k] ?? '' };
    }
  }
  return null;
}

export type Verdict = {
  status: WordStatus[];
  heardFor: (string | null)[];
  pass: boolean;
  offTopic: boolean;
  worst: number | null;
};

export function evaluate(expected: string, heardText: string): Verdict {
  const exp = words(expected);
  const hrd = words(heardText);
  const al = align(exp, hrd, false);
  const errors = al.status.map((s, k) => (s === 'ok' ? -1 : k)).filter((k) => k >= 0);
  const E = exp.length;
  const okRatio = E ? (E - errors.length) / E : 0;
  const tolerance = E <= 10 ? 0 : E <= 16 ? 1 : 2;
  const pass = errors.length <= tolerance;
  const offTopic = (E >= 3 && okRatio < 0.25) || hrd.length > E * 2 + 3;

  let worst: number | null = null;
  if (!pass) {
    worst =
      errors.find((k) => al.status[k] === 'bad' && exp[k].length >= 3) ??
      errors.find((k) => exp[k].length >= 3) ??
      errors[0] ??
      null;
  }
  return { status: al.status, heardFor: al.heard, pass, offTopic, worst };
}

export function evaluateWord(target: string, heardText: string): { pass: boolean; heard: string } {
  const t = words(target).join(' ');
  const hrd = words(heardText);
  let best = '';
  let bestSim = -1;
  for (const h of hrd) {
    if (isClose(h, t)) return { pass: true, heard: h };
    const s = sim(h, t);
    if (s > bestSim) {
      bestSim = s;
      best = h;
    }
  }
  return { pass: false, heard: best };
}

/** Découpe l'affichage en mots cliquables, avec les indices des mots normalisés correspondants. */
export type Token = { display: string; idx: number[] };

export function tokenize(text: string): Token[] {
  let cursor = 0;
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((display) => {
      const n = words(display).length;
      const idx = Array.from({ length: n }, (_, k) => cursor + k);
      cursor += n;
      return { display, idx };
    });
}

export const stripPunct = (s: string): string => s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

export function tokenStatus(t: Token, status: WordStatus[] | null): WordStatus | undefined {
  if (!status || t.idx.length === 0) return undefined;
  const list = t.idx.map((k) => status[k]).filter(Boolean);
  if (list.includes('bad')) return 'bad';
  if (list.includes('missing')) return 'missing';
  if (list.includes('pending')) return 'pending';
  return list.length ? 'ok' : undefined;
}
