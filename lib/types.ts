import type { Settings } from "./languages";

export interface Phoneme {
  expected: string;
  heard: string;
  score: number;
  advice: string | null;
}
export interface WordResult {
  word: string;
  index: number;
  accuracy: number;
  error_type: string;
  error_label: string;
  expected_ipa: string;
  phonemes: Phoneme[];
  stress: { score: number; expected_syllable: number; heard_syllable: number } | null;
}
export interface Assessment {
  fallback?: boolean;
  reference_text: string | null;
  recognized_text: string | null;
  scores: {
    pronunciation: number;
    accuracy: number;
    fluency: number;
    completeness: number | null;
    prosody: number | null;
  } | null;
  level?: string;
  words: WordResult[];
  feedback?: string[];
  summary_for_llm?: string;
  fluency?: { articulation_rate: number | null; rate_verdict: string; hesitations: number };
}

export interface LangError {
  type: string;
  wrong: string;
  right: string;
  explanation: string;
}

export type TeacherAction =
  | "start_conversation"
  | "conversation_turn"
  | "new_sentence"
  | "pronunciation_feedback"
  | "dictation_check"
  | "exercise"
  | "exercise_check"
  | "explain"
  | "translate";

export interface TeacherRequest {
  action: TeacherAction;
  settings: Settings;
  payload: Record<string, unknown>;
}

export interface Example {
  text: string;
  translation: string;
}
export interface ConversationReply {
  /** "question" : l'élève a demandé une aide (traduction, explication) */
  kind: "turn" | "question";
  answer_fr: string | null;
  examples: Example[];
  explanation_fr: string | null;
  astuce: string | null;
  correct: boolean;
  corrected: string | null;
  errors: LangError[];
  pique: string | null;
  pronunciation_comment: string | null;
  say: string;
  translation: string;
}
export interface StartReply {
  say: string;
  translation: string;
  topic: string;
}
export interface SentenceReply {
  sentence: string;
  translation: string;
  focus: string;
}
export interface PronFeedbackReply {
  pique: string | null;
  comment: string;
  tip: string | null;
  retry: boolean;
}
export interface DictationReply {
  correct: boolean;
  score: number;
  corrected: string;
  errors: LangError[];
  pique: string | null;
}
export interface Exercise {
  kind: "qcm" | "trou" | "traduction";
  instruction: string;
  question: string;
  options?: string[];
  answer: string;
  explanation: string;
}
export interface ExerciseCheckReply {
  correct: boolean;
  feedback: string;
  pique: string | null;
  expected: string;
}
export interface ExplainReply {
  explanation: string;
  en_francais: string | null;
  en_langue: string | null;
  astuce: string | null;
  examples: Example[];
}
export interface TranslateReply {
  translation: string;
  note: string | null;
  alternatives: Example[];
}
