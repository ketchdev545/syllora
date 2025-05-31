// Types et utilitaires partagés entre le client et le serveur.

export type Phrase = {
  cible: string; // phrase dans la langue étudiée
  prononciation: string; // prononciation figurée « à la française »
  fr: string; // traduction
  lent: boolean; // à lire lentement (correction, mot difficile)
};

export type Correction = {
  entendu: string;
  attendu: string;
  conseil: string;
};

export type Note = { mot: string; fr: string };

export type Lesson = {
  titre: string; // 2 à 5 mots
  explication: string; // explication en français
  phrases: Phrase[];
  correction: Correction | null;
  repeter: string; // phrase exacte que l'élève doit répéter ('' si aucune)
  notes: Note[]; // mots à retenir
  consigne: string; // ce que l'élève doit faire maintenant
};

const str = (v: unknown, max = 600): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

/** Nettoie / valide ce que le modèle a renvoyé pour avoir toujours un objet exploitable. */
export function normalizeLesson(input: unknown): Lesson {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const phrasesIn = Array.isArray(o.phrases) ? o.phrases : [];

  const phrases: Phrase[] = phrasesIn
    .slice(0, 6)
    .map((p) => {
      const q = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
      return {
        cible: str(q.cible ?? q.nl ?? q.texte, 300),
        prononciation: str(q.prononciation, 300),
        fr: str(q.fr, 300),
        lent: q.lent === true,
      };
    })
    .filter((p) => p.cible.length > 0);

  let correction: Correction | null = null;
  if (o.correction && typeof o.correction === 'object') {
    const c = o.correction as Record<string, unknown>;
    const candidate = {
      entendu: str(c.entendu, 300),
      attendu: str(c.attendu, 300),
      conseil: str(c.conseil, 500),
    };
    if (candidate.attendu || candidate.conseil) correction = candidate;
  }

  const notesIn = Array.isArray(o.notes) ? o.notes : [];
  const notes: Note[] = notesIn
    .slice(0, 4)
    .map((n) => {
      const q = (n && typeof n === 'object' ? n : {}) as Record<string, unknown>;
      return { mot: str(q.mot, 60), fr: str(q.fr, 80) };
    })
    .filter((n) => n.mot.length > 0);

  return {
    titre: str(o.titre, 60),
    explication: str(o.explication, 1200),
    phrases,
    correction,
    repeter: str(o.repeter, 300),
    notes,
    consigne: str(o.consigne, 300),
  };
}
