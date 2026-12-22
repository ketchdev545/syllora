export type LangCode = "it" | "nl" | "en" | "de" | "fr";
export type Level = "A1" | "A2" | "B1" | "B2" | "C1";
export type Severity = "doux" | "normal" | "impitoyable" | "moqueur";

export const VOICES: { id: string; gender: VoiceGender; label: string }[] = [
  { id: "f2", gender: "femme", label: "Vivante" }, { id: "f1", gender: "femme", label: "Posée" },
  { id: "f3", gender: "femme", label: "Chaleureuse" }, { id: "f4", gender: "femme", label: "Claire" }, { id: "f5", gender: "femme", label: "Grave" },
  { id: "h1", gender: "homme", label: "Vivante" }, { id: "h4", gender: "homme", label: "Posée" },
  { id: "h3", gender: "homme", label: "Calme" }, { id: "h2", gender: "homme", label: "Profonde" }, { id: "h5", gender: "homme", label: "Grave" },
];
export type VoiceGender = "femme" | "homme";

export const LANGS: Record<LangCode, { name: string; tts: string; native: string; teacher: Record<VoiceGender, string> }> = {
  it: { name: "Italien", tts: "it-IT", native: "italiano", teacher: { femme: "Giulia", homme: "Marco" } },
  nl: { name: "Néerlandais", tts: "nl-NL", native: "Nederlands", teacher: { femme: "Femke", homme: "Daan" } },
  en: { name: "Anglais", tts: "en-US", native: "English", teacher: { femme: "Emma", homme: "Jake" } },
  de: { name: "Allemand", tts: "de-DE", native: "Deutsch", teacher: { femme: "Lena", homme: "Klaus" } },
  fr: { name: "Français", tts: "fr-FR", native: "français", teacher: { femme: "Margaux", homme: "Julien" } },
};

export const LEVELS: { code: Level; label: string }[] = [
  { code: "A1", label: "A1, Débutant" },
  { code: "A2", label: "A2, Élémentaire" },
  { code: "B1", label: "B1, Intermédiaire" },
  { code: "B2", label: "B2, Avancé" },
  { code: "C1", label: "C1, Autonome" },
];

export const SEVERITIES: { code: Severity; label: string; hint: string }[] = [
  { code: "doux", label: "Doux", hint: "Encourage et corrige avec tact" },
  { code: "normal", label: "Normal", hint: "Exigeant, quelques taquineries" },
  { code: "impitoyable", label: "Impitoyable", hint: "Une pique sèche à chaque erreur" },
  { code: "moqueur", label: "Moqueur", hint: "Sarcasme théâtral garanti" },
];

export interface Settings {
  lang: LangCode;
  level: Level;
  severity: Severity;
  voice: VoiceGender;
  /** voix précise choisie pour chaque genre */
  voiceIds: Record<VoiceGender, string>;
  /** le prof lit ses répliques */
  speakReplies: boolean;
  /** le prof explique aussi les erreurs à voix haute, en français */
  explainAloud: boolean;
  /** redire la phrase corrigée avant de continuer */
  repeatAfterError: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  lang: "it", level: "A2", severity: "moqueur", voice: "femme", voiceIds: { femme: "f2", homme: "h1" },
  speakReplies: true, explainAloud: true, repeatAfterError: true,
};

export const teacherName = (s: Settings) => LANGS[s.lang].teacher[s.voice] ?? LANGS[s.lang].teacher.femme;
