import type { Lesson } from './lesson';

export type LangCode = 'nl' | 'it' | 'en';
export const LANG_CODES: LangCode[] = ['nl', 'it', 'en'];

export type LangInfo = {
  code: LangCode;
  name: string; // en français
  native: string;
  tts: string[]; // locales de synthèse vocale, par ordre de préférence
  sr: string; // locale de reconnaissance vocale
  stt: string; // code Whisper
  note: string;
};

export const LANGS: Record<LangCode, LangInfo> = {
  nl: {
    code: 'nl',
    name: 'Néerlandais',
    native: 'Nederlands',
    tts: ['nl-NL', 'nl-BE'],
    sr: 'nl-NL',
    stt: 'nl',
    note: 'Standard des Pays-Bas',
  },
  it: {
    code: 'it',
    name: 'Italien',
    native: 'Italiano',
    tts: ['it-IT'],
    sr: 'it-IT',
    stt: 'it',
    note: 'Italien standard',
  },
  en: {
    code: 'en',
    name: 'Anglais',
    native: 'English',
    tts: ['en-GB', 'en-US', 'en-AU'],
    sr: 'en-GB',
    stt: 'en',
    note: 'Accent britannique',
  },
};

export const isLang = (v: unknown): v is LangCode => v === 'nl' || v === 'it' || v === 'en';

/** Messages d'accueil statiques : aucun appel API pour démarrer la session. */
export const GREETINGS: Record<LangCode, Lesson> = {
  nl: {
    titre: 'Premier mot',
    explication:
      'Bonjour, je suis Lucia, ta professeure de néerlandais. On parle dès maintenant : écoute, puis répète après moi. Je t’écoute pendant que tu parles, et si un mot accroche, je t’arrête.',
    phrases: [
      {
        cible: 'Hallo! Welkom bij de les.',
        prononciation: 'HA-lo ! VEL-kom bèï deu LÈS',
        fr: 'Salut ! Bienvenue au cours.',
        lent: false,
      },
    ],
    correction: null,
    repeter: 'Hallo! Welkom bij de les.',
    notes: [
      { mot: 'welkom', fr: 'bienvenue' },
      { mot: 'les', fr: 'leçon, cours' },
    ],
    consigne: 'Répète la phrase à voix haute. Je t’écoute.',
  },
  it: {
    titre: 'Primo incontro',
    explication:
      'Bonjour, je suis Lucia, ta professeure d’italien. On parle dès maintenant : écoute, puis répète après moi. Je t’écoute pendant que tu parles, et si un mot accroche, je t’arrête.',
    phrases: [
      {
        cible: 'Ciao! Benvenuti alla lezione.',
        prononciation: 'TCHA-o ! bèn-vé-NOU-ti AL-la lét-TSYO-né',
        fr: 'Salut ! Bienvenue au cours.',
        lent: false,
      },
    ],
    correction: null,
    repeter: 'Ciao! Benvenuti alla lezione.',
    notes: [
      { mot: 'benvenuti', fr: 'bienvenue (pluriel)' },
      { mot: 'lezione', fr: 'leçon, cours' },
    ],
    consigne: 'Répète la phrase à voix haute. Je t’écoute.',
  },
  en: {
    titre: 'First words',
    explication:
      'Bonjour, je suis Lucia, ta professeure d’anglais. On parle dès maintenant : écoute, puis répète après moi. Je t’écoute pendant que tu parles, et si un mot accroche, je t’arrête.',
    phrases: [
      {
        cible: 'Hello! Welcome to the lesson.',
        prononciation: 'heu-LOW ! OUÈL-keum tou theu LÈ-seun',
        fr: 'Salut ! Bienvenue au cours.',
        lent: false,
      },
    ],
    correction: null,
    repeter: 'Hello! Welcome to the lesson.',
    notes: [
      { mot: 'welcome', fr: 'bienvenue' },
      { mot: 'lesson', fr: 'leçon, cours' },
    ],
    consigne: 'Répète la phrase à voix haute. Je t’écoute.',
  },
};
