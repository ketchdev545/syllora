// Comparaison mot à mot pour la dictée (affichage vert / rouge).
export interface DiffPart {
  text: string;
  kind: "ok" | "wrong" | "missing" | "extra";
  expected?: string;
}

const clean = (w: string) => w.toLowerCase().replace(/[.,;:!?¿¡«»"“”()]/g, "").replace(/’/g, "'");

/** 0 = identiques ; de 0,3 à 1,5 selon la ressemblance, pour associer
 * « note » à « notte » plutôt qu'à un mot voisin. */
function cost(x: string, y: string): number {
  const a = clean(x), b = clean(y);
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return 0.3 + 1.2 * (prev[b.length] / Math.max(a.length, b.length, 1));
}

export function diffWords(expected: string, typed: string): DiffPart[] {
  const a = expected.split(/\s+/).filter(Boolean);
  const b = typed.split(/\s+/).filter(Boolean);
  const n = a.length, m = b.length;
  const D: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + cost(a[i - 1], b[j - 1]));
  const out: DiffPart[] = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + cost(a[i - 1], b[j - 1])) {
      const same = clean(a[i - 1]) === clean(b[j - 1]);
      out.push(same ? { text: b[j - 1], kind: "ok" } : { text: b[j - 1], kind: "wrong", expected: a[i - 1] });
      i--; j--;
    } else if (j > 0 && D[i][j] === D[i][j - 1] + 1) {
      out.push({ text: b[j - 1], kind: "extra" });
      j--;
    } else {
      out.push({ text: a[i - 1], kind: "missing" });
      i--;
    }
  }
  return out.reverse();
}
