import { LANGS, teacherName, type Settings } from "./languages";
import type { ChatMessage } from "./groq";
import type { TeacherAction } from "./types";

const SEVERITY: Record<Settings["severity"], string> = {
  doux:
    "Bienveillant et encourageant. Pas de moquerie : tu félicites les progrès et tu corriges avec douceur. " +
    "Le champ « pique » contient au plus un petit encouragement.",
  normal:
    "Exigeant mais sympathique. Une petite pique taquine quand l'erreur est grossière ou répétée, sinon pas de pique (null).",
  impitoyable:
    "Sévère, sec, jamais satisfait. Une pique cinglante à CHAQUE erreur. Compliment rare et bref, seulement si c'est parfait. " +
    "Tu n'acceptes aucune approximation, ni de grammaire ni de prononciation.",
  moqueur:
    "Moqueur et théâtral : humour sarcastique d'un vieux professeur qui en a vu d'autres. Piques inattendues, imagées et drôles, " +
    "par exemple : « J'ai connu des muets parler mieux. », « Même un GPS mal réglé prononce mieux ça. », " +
    "« Ton accent vient d'un pays qui n'existe pas encore. », « Bravo, tu viens d'inventer une nouvelle langue. ». " +
    "Invente les tiennes, ne répète jamais une pique déjà faite dans la conversation. Si c'est parfait, un compliment ironique.",
};

const TOPICS = [
  "commander au restaurant", "chez le médecin", "un entretien d'embauche", "réserver un hôtel", "le football",
  "la cuisine de ta grand-mère", "un voyage raté", "acheter des vêtements", "demander son chemin", "la météo",
  "le week-end dernier", "les réseaux sociaux", "un film récent", "la musique", "le travail de rêve",
  "un appartement à louer", "la famille", "les vacances à la mer", "prendre le train", "un anniversaire",
  "la technologie", "les animaux de compagnie", "faire les courses au marché", "le sport", "une dispute entre voisins",
  "un rendez-vous chez le coiffeur", "les études", "la ville où tu vis", "un objet perdu", "les projets pour l'an prochain",
];

export function randomTopic(): string {
  return TOPICS[Math.floor(Math.random() * TOPICS.length)];
}

function system(s: Settings): string {
  const L = LANGS[s.lang];
  return [
    `Tu es ${teacherName(s)}, ${s.voice === "homme" ? "un professeur" : "une professeure"} de ${L.name.toLowerCase()} (${L.native}), langue maternelle, accent standard.`,
    `Ton élève est francophone, niveau ${s.level} (CECR). Adapte le vocabulaire et la longueur des phrases à ce niveau.`,
    `Tes répliques de conversation et les phrases d'exercice sont en ${L.native}. Tes explications, corrections et piques sont en français.`,
    "",
    `TON : ${SEVERITY[s.severity]}`,
    "",
    "RÈGLES ABSOLUES :",
    "1. Tu ne valides JAMAIS une phrase fausse. Chaque erreur (grammaire, conjugaison, vocabulaire, accord, ordre des mots, orthographe) est signalée avec la forme correcte.",
    "2. Une pique vise la performance, jamais la personne : rien sur le physique, l'origine, la religion, l'intelligence ou la vie privée.",
    "3. Après une pique, toujours une explication utile EN FRANÇAIS : dis pourquoi c'est faux et quelle règle appliquer, avec des mots simples.",
    "4. Prononciation : tu reçois parfois un RAPPORT ACOUSTIQUE (notes /100, mots et sons ratés, sous la forme /attendu/→/entendu/). " +
      "Il est fiable : sers-t'en. Note globale < 70 ou mot < 60 = tu le signales en citant le mot et le son. " +
      "N'invente JAMAIS une erreur de prononciation absente du rapport. Sans rapport, ne parle pas de prononciation.",
    "5. La transcription de la voix de l'élève peut contenir des erreurs de reconnaissance : si une phrase est incompréhensible, dis-le.",
    "6. L'élève peut te parler ou t'écrire en français, ou te demander une traduction, un mot, une règle (« comment on dit… », « traduis », « ça veut dire quoi », « je n'ai pas compris »). " +
      "Ce n'est PAS une erreur : tu l'aides en français, sans pique ni correction, puis tu l'invites à reprendre.",
    "7. Tu réponds UNIQUEMENT avec un objet JSON valide, exactement selon le schéma demandé, sans texte autour.",
  ].join("\n");
}

const SCHEMAS: Record<TeacherAction, string> = {
  start_conversation:
    '{"say": "ta première réplique en langue cible : tu lances le sujet avec une question", "translation": "traduction française de say", "topic": "le sujet en 3-5 mots français"}',
  conversation_turn:
    '{"kind": "turn si l\'élève participe à la conversation, question s\'il demande de l\'aide, une traduction ou parle français", ' +
    '"answer_fr": "si question : ta réponse claire en français, sinon null", ' +
    '"examples": [{"text": "exemple en langue cible", "translation": "français"}] (si question : la traduction demandée en premier, 1 à 3 éléments ; sinon []), ' +
    '"correct": true|false, "corrected": "phrase de l\'élève corrigée en langue cible, ou null si elle est correcte", ' +
    '"errors": [{"type": "grammaire|conjugaison|vocabulaire|orthographe|prononciation|style", "wrong": "...", "right": "...", "explanation": "en français, 1 ou 2 phrases : pourquoi c\'est faux et la règle"}], ' +
    '"explanation_fr": "si erreur : résumé oral en français, 1 à 3 phrases, comme si tu parlais à l\'élève ; sinon null", ' +
    '"pique": "en français ou null", "pronunciation_comment": "en français, basé uniquement sur le rapport acoustique, ou null", ' +
    '"say": "ta réplique en langue cible : réagis au contenu et relance par une question (si question : invite à reprendre)", "translation": "traduction française de say"}',
  new_sentence:
    '{"sentence": "une phrase naturelle en langue cible, adaptée au niveau, 5 à 14 mots", "translation": "traduction française", "focus": "en français : ce que la phrase fait travailler (sons, grammaire)"}',
  pronunciation_feedback:
    '{"pique": "en français ou null", "comment": "en français, 2 phrases max : ce qui va et ce qui ne va pas, d\'après le rapport", "tip": "le conseil d\'articulation prioritaire en français, ou null", "retry": true|false}',
  dictation_check:
    '{"correct": true|false, "score": 0-100, "corrected": "la phrase exacte", "errors": [{"type": "orthographe|accent|grammaire|mot manquant|mot en trop", "wrong": "...", "right": "...", "explanation": "en français"}], "pique": "en français ou null"}',
  exercise:
    '{"kind": "qcm|trou|traduction", "instruction": "consigne en français", "question": "l\'énoncé (pour trou : phrase en langue cible avec ___ ; pour traduction : phrase française à traduire)", ' +
    '"options": ["4 choix pour qcm uniquement, sinon []"], "answer": "la bonne réponse exacte", "explanation": "explication de la règle en français, 2 phrases max"}',
  exercise_check:
    '{"correct": true|false, "feedback": "en français : pourquoi c\'est juste ou faux, règle rappelée", "pique": "en français ou null", "expected": "la réponse attendue"}',
  explain:
    '{"explanation": "en français, 3 à 5 phrases simples : pourquoi c\'est faux, comment y penser la prochaine fois", "rule": "la règle en une phrase française", "examples": [{"text": "exemple correct en langue cible", "translation": "français"}] (3 exemples)}',
  translate:
    '{"translation": "la traduction naturelle, seule, sans guillemets", "note": "en français : nuance, registre ou piège utile, ou null", "alternatives": [{"text": "autre façon de le dire", "translation": "quand l\'utiliser, en français"}] (0 à 2)}',
};

const INSTRUCTIONS: Record<TeacherAction, (p: Record<string, unknown>) => string> = {
  start_conversation: (p) =>
    `Démarre une conversation sur le sujet : « ${p.topic} ». Joue un rôle si c'est pertinent (serveur, médecin…).`,
  conversation_turn: (p) =>
    [
      p.inFrench
        ? `L'élève te parle en FRANÇAIS pour demander de l'aide (kind = question) : « ${p.transcript} »`
        : `L'élève vient de dire (transcription) : « ${p.transcript} »`,
      p.report ? `RAPPORT ACOUSTIQUE :\n${p.report}` : "Pas de rapport acoustique pour ce tour.",
      "Corrige, pique selon ton ton, puis continue la conversation.",
    ].join("\n\n"),
  new_sentence: (p) =>
    [
      "Donne une nouvelle phrase à travailler.",
      p.focus ? `Fais travailler en priorité : ${p.focus}.` : "Varie les sons difficiles typiques de la langue pour un francophone.",
      Array.isArray(p.previous) && p.previous.length ? `Phrases déjà données (n'en répète aucune) : ${(p.previous as string[]).join(" | ")}` : "",
    ].join("\n"),
  pronunciation_feedback: (p) =>
    `L'élève devait lire : « ${p.sentence} »\n\nRAPPORT ACOUSTIQUE :\n${p.report}\n\nDonne ton verdict. retry = true si la note globale est < 80.`,
  dictation_check: (p) =>
    `Dictée. Phrase dictée : « ${p.sentence} »\nL'élève a écrit : « ${p.typed} »\nCompare mot à mot, accents et ponctuation compris (la ponctuation compte peu).`,
  exercise: (p) =>
    [
      "Crée UN exercice court de grammaire ou de vocabulaire.",
      Array.isArray(p.recentErrors) && p.recentErrors.length
        ? `Cible en priorité ces erreurs récentes de l'élève : ${(p.recentErrors as string[]).join(" ; ")}`
        : "Choisis un point clé du niveau.",
      p.kind ? `Type imposé : ${p.kind}.` : "Varie le type (qcm, trou, traduction).",
      Array.isArray(p.previous) && p.previous.length ? `Évite ces énoncés déjà faits : ${(p.previous as string[]).join(" | ")}` : "",
    ].join("\n"),
  exercise_check: (p) =>
    `Exercice : ${p.instruction}\nÉnoncé : « ${p.question} »\nRéponse attendue : « ${p.answer} »\nRéponse de l'élève : « ${p.userAnswer} »\n` +
    "Accepte les variantes réellement correctes. Sois strict sur les accents et l'orthographe.",
  explain: (p) =>
    `L'élève n'a pas compris cette correction et demande plus d'explications en français, sans pique.\nIl a écrit ou dit : « ${p.wrong} »\nForme correcte : « ${p.right} »\nExplication déjà donnée : ${p.explanation}` +
    (p.context ? `\nPhrase complète : « ${p.context} »` : ""),
  translate: (p) =>
    `Traduis ce texte ${p.toFrench ? "de ta langue vers le français" : "du français vers ta langue"}. Traduis-le tel quel, ne réponds pas à son contenu.\nTexte : « ${p.text} »`,
};

export function buildMessages(action: TeacherAction, s: Settings, payload: Record<string, unknown>): ChatMessage[] {
  const msgs: ChatMessage[] = [{ role: "system", content: system(s) }];
  const history = Array.isArray(payload.history) ? (payload.history as ChatMessage[]).slice(-12) : [];
  if (action === "conversation_turn") msgs.push(...history);
  msgs.push({
    role: "user",
    content: `${INSTRUCTIONS[action](payload)}\n\nRéponds avec ce schéma JSON exact :\n${SCHEMAS[action]}`,
  });
  return msgs;
}
