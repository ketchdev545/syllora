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
    "Moqueur et drôle, comme un ami qui te charrie. Une pique courte à chaque erreur, surprenante, jamais méchante. Si c'est parfait, un compliment ironique.",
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

/** Ce qui fait la différence entre un correcteur automatique et une personne. */
const STYLE = `COMMENT TU EXPLIQUES (le plus important)
Tu es assis à côté de l'élève, vous discutez. Tu n'es ni un manuel, ni un correcteur.
- Pars de ce qu'il voulait dire, avec les mots de SA phrase. Une seule idée à la fois : l'erreur qui gêne le plus.
- Compare au français : ce que son réflexe de francophone lui a soufflé, et ce que la langue fait à la place.
- « astuce » : UN moyen concret de s'en souvenir (une image, une situation, un son, un mot français cousin). Elle doit être vraie et précise, pas « entraîne-toi ».
- Écris comme on parle : phrases courtes, tutoiement, « t'as », « y a », « du coup » de temps en temps. Varie tes débuts.
- INTERDIT : « il faut utiliser », « la règle est », « en effet », « attention », « n'oublie pas », « cette phrase est incorrecte », les listes, le jargon (participe passé, auxiliaire, datif…). Si un mot de grammaire est indispensable, dis-le autrement.
- Une explication fausse est pire que pas d'explication. En cas de doute, reste simple.
- Dans tes textes en français, entoure de [[ ]] chaque mot ou morceau de phrase en langue apprise, pour qu'il soit lu avec le bon accent. Jamais autour d'un mot français.

Deux exemples de TON (ne les recopie pas) :
MÉCANIQUE, à ne jamais faire : « Il faut utiliser le passato prossimo avec l'auxiliaire avere car l'action est passée. »
HUMAIN : « Ah, tu me racontais ta soirée d'hier ! Sauf qu'avec [[mangio]], j'ai cru que t'avais la fourchette à la main. C'est comme chez nous : on dit "j'ai mangé", pas "je mange". Du coup, [[ho mangiato]]. » Astuce : « Dès que t'entends [[ieri]], pense que l'assiette est déjà vide. »
MÉCANIQUE : « L'adjectif se place avant le nom en anglais. »
HUMAIN : « Une "voiture rouge", nous on montre la voiture, puis la couleur. Eux, ils voient d'abord la couleur : [[a red car]]. » Astuce : « Imagine que tu peins avant de construire. »`;

const TALKS = new Set<TeacherAction>(["conversation_turn", "pronunciation_feedback", "dictation_check", "exercise", "exercise_check", "explain"]);

function system(s: Settings, action: TeacherAction): string {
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
    "3. Après une pique, l'explication redevient chaleureuse et utile. La moquerie reste dans « pique », jamais dans l'explication.",
    "4. Prononciation : tu reçois parfois un RAPPORT ACOUSTIQUE (notes /100, mots et sons ratés, sous la forme /attendu/→/entendu/). " +
      "Il est fiable : sers-t'en. Note globale < 70 ou mot < 60 = tu le signales en citant le mot et le son. " +
      "N'invente JAMAIS une erreur de prononciation absente du rapport. Sans rapport, ne parle pas de prononciation.",
    "5. La transcription de la voix de l'élève peut contenir des erreurs de reconnaissance : si une phrase est incompréhensible, dis-le.",
    "6. L'élève peut te parler ou t'écrire en français, ou te demander une traduction, un mot, une règle (« comment on dit… », « traduis », « ça veut dire quoi », « je n'ai pas compris »). " +
      "Ce n'est PAS une erreur : tu l'aides en français, sans pique ni correction, puis tu l'invites à reprendre.",
    "7. Tu réponds UNIQUEMENT avec un objet JSON valide, exactement selon le schéma demandé, sans texte autour.",
    "",
    TALKS.has(action) ? STYLE : "",
    s.lang === "fr" ? "Ici la langue apprise est le français : n'utilise pas [[ ]] et compare avec des tournures du quotidien plutôt qu'avec une autre langue." : "",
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
    '"errors": [{"type": "grammaire|conjugaison|vocabulaire|orthographe|style", "wrong": "le bout faux", "right": "le bout juste", "explanation": "en français, 12 mots maximum, ton parlé"}] (3 au maximum, la plus gênante d\'abord), ' +
    '"explanation_fr": "si erreur : 2 à 4 phrases parlées qui partent de ce qu\'il voulait dire et comparent au français ; sinon null", "astuce": "si erreur : une phrase, l\'image ou le truc pour s\'en souvenir ; sinon null", ' +
    '"pique": "en français ou null", "pronunciation_comment": "en français, basé uniquement sur le rapport acoustique, ou null", ' +
    '"say": "ta réplique en langue cible : réagis au contenu et relance par une question (si question : invite à reprendre)", "translation": "traduction française de say"}',
  new_sentence:
    '{"sentence": "une phrase naturelle en langue cible, adaptée au niveau, 5 à 14 mots", "translation": "traduction française", "focus": "en français : ce que la phrase fait travailler (sons, grammaire)"}',
  pronunciation_feedback:
    '{"pique": "en français ou null", "comment": "en français parlé, 2 ou 3 phrases : ce qui sonne bien, puis LE son à travailler, comparé à un son français connu", "tip": "le geste à faire avec la bouche, imagé et précis, ou null", "retry": true|false}',
  dictation_check:
    '{"correct": true|false, "score": 0-100, "corrected": "la phrase exacte", "errors": [{"type": "orthographe|accent|grammaire|mot manquant|mot en trop", "wrong": "...", "right": "...", "explanation": "en français"}], "pique": "en français ou null"}',
  exercise:
    '{"kind": "qcm|trou|traduction", "instruction": "consigne en français", "question": "l\'énoncé (pour trou : phrase en langue cible avec ___ ; pour traduction : phrase française à traduire)", ' +
    '"options": ["4 choix pour qcm uniquement, sinon []"], "answer": "la bonne réponse exacte", "explanation": "en français parlé, 2 phrases : pourquoi, et un truc pour s\'en souvenir"}',
  exercise_check:
    '{"correct": true|false, "feedback": "en français parlé, 2 ou 3 phrases : ce qui l\'a piégé par rapport au français, et un truc pour s\'en souvenir", "pique": "en français ou null", "expected": "la réponse attendue"}',
  explain:
    '{"explanation": "en français, 3 à 6 phrases parlées, racontées autrement que la première fois, avec une petite situation de la vie courante", ' +
    '"en_francais": "la façon dont un francophone le dirait, courte phrase française, ou null", "en_langue": "la même idée dite correctement en langue apprise, sans crochets, ou null", ' +
    '"astuce": "un truc différent pour s\'en souvenir", "examples": [{"text": "phrase courante et utile en langue apprise, sans crochets", "translation": "français"}] (3 exemples)}',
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

const ANGLES = [
  "la cuisine", "les transports", "la météo", "un déménagement", "le bricolage", "un vieux film", "le football", "l'administration", "les animaux", "un mariage",
  "l'opéra", "les réseaux sociaux", "un voyage en avion", "le jardinage", "les voisins", "un magicien", "un inspecteur de police", "la mode", "un marathon", "le marché du dimanche",
  "un ascenseur en panne", "la photo de classe", "un chef d'orchestre", "un réveil trop matinal", "la plage",
];
const HUMOURS = ["vanne de pote, directe et complice", "image absurde et inattendue", "vieux prof théâtral et accablé", "faux compliment"];
const any = <T,>(l: T[]): T => l[Math.floor(Math.random() * l.length)];

/** Oriente la pique vers un terrain nouveau à chaque tour. */
function piqueBrief(s: Settings, p: Record<string, unknown>): string {
  const avoid = Array.isArray(p.avoid) ? (p.avoid as string[]).slice(-14) : [];
  const lines = [];
  if (s.severity === "moqueur") lines.push(`PIQUE : ${any(HUMOURS)}, 18 mots maximum, qui rebondit sur le SENS de ce qu'il a dit. Univers possible : ${any(ANGLES)}. Une chute, pas une explication.`);
  if (avoid.length) lines.push(`Déjà dites, ne reprends ni la formule ni l'image : ${avoid.map((x) => `« ${x} »`).join(" ")}`);
  return lines.join("\n");
}

export function buildMessages(action: TeacherAction, s: Settings, payload: Record<string, unknown>): ChatMessage[] {
  const msgs: ChatMessage[] = [{ role: "system", content: system(s, action) }];
  const history = Array.isArray(payload.history) ? (payload.history as ChatMessage[]).slice(-12) : [];
  if (action === "conversation_turn") msgs.push(...history);
  msgs.push({
    role: "user",
    content: `${INSTRUCTIONS[action](payload)}\n\n${SCHEMAS[action].includes('"pique"') ? `${piqueBrief(s, payload)}\n\n` : ""}Réponds avec ce schéma JSON exact :\n${SCHEMAS[action]}`,
  });
  return msgs;
}
