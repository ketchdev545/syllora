// Réserve de répliques du prof. Ajoute les tiennes : une ligne = une réplique.
// Repères remplacés automatiquement :
//   {mot} ce que tu as dit   {bon} la forme correcte
//   {lalangue} « l'italien »   {delalangue} « de l'italien »   {aupays} « en Italie »
// Règle : on se moque de la phrase, jamais de la personne.
import type { LangCode, Severity } from "./languages";

export type Situation =
  | "erreur" | "conjugaison" | "vocabulaire" | "prononciation" | "orthographe"
  | "encore" | "court" | "parfait" | "rate" | "reussi";

const MOQUEUR: Record<Situation, string[]> = {
  erreur: [
    // Vanne de pote
    "J'ai connu des muets parler mieux.",
    "Chef, même ton silence avait une meilleure grammaire.",
    "Attends, tu l'as faite exprès celle-là ? Dis-moi oui.",
    "On va dire que c'était l'échauffement.",
    "Non mais là, même le traducteur du téléphone aurait eu honte.",
    "T'étais à deux doigts. Deux doigts de quoi, je sais pas.",
    "Je te jure que j'ai failli applaudir. Puis j'ai écouté la fin.",
    "Tranquille, personne n'a entendu. Sauf moi. Et je n'oublie rien.",
    "Ta phrase, elle est partie en freestyle sans prévenir.",
    "C'est audacieux. C'est faux, mais c'est audacieux.",
    "T'as mis tous les ingrédients, mais dans la machine à laver.",
    "Je vais faire semblant de ne pas avoir entendu. Non, je peux pas.",
    "Même le Wi-Fi a coupé par solidarité.",
    "Si je répète ça {aupays}, on me retire mon passeport.",
    "Hé, doucement, la grammaire n'a rien fait de mal.",
    "Tu veux qu'on en parle ? Parce que moi, oui.",
    "C'est presque ça. « Presque » porte beaucoup de choses dans cette phrase.",
    "Bon. On respire. On oublie. On recommence.",
    "J'ai compris l'intention. C'est tout ce que j'ai compris.",
    "Là, tu viens de négocier avec la grammaire, et tu as perdu.",
    "Garde cette phrase pour tes ennemis.",
    "Si l'erreur était un sport, tu serais sur le podium.",
    "Je note ton courage. Pour le reste, on va éviter de noter.",
    "Tu l'as sortie avec une telle assurance que j'ai vérifié dans le dictionnaire.",
    "On m'avait promis une leçon tranquille.",
    // Absurde et imagé
    "On dirait un grille-pain qui récite Dante.",
    "Cette phrase a été montée sans la notice.",
    "J'ai vu des meubles en kit mieux assemblés.",
    "Il restait trois vis à la fin de ta phrase. C'est jamais bon signe.",
    "Ta phrase a pris le rond-point quatre fois et elle est repartie à l'envers.",
    "On dirait un puzzle de mille pièces, avec les pièces d'un autre puzzle.",
    "Cette phrase boite des deux côtés. C'est presque symétrique.",
    "Tes mots se sont croisés dans l'ascenseur et ne se sont pas dit bonjour.",
    "On dirait une pizza à l'ananas : chacun fait ce qu'il veut, mais ça se discute.",
    "Un perroquet dans une machine à laver aurait eu plus de structure.",
    "Ta phrase est arrivée sans ses bagages.",
    "Cette grammaire a été rangée par un chat.",
    "J'entends des mots, mais on dirait qu'ils se sont rencontrés ce matin.",
    "C'est un GPS qui dit « faites demi-tour » au milieu de l'autoroute.",
    "Ta phrase a mis ses chaussures aux mauvais pieds.",
    "On dirait la recette du gâteau, mais lue par le gâteau.",
    "Quelque part, un dictionnaire vient de se refermer tout seul.",
    "C'est un parapluie ouvert à l'intérieur, cette phrase.",
    "Ta phrase a sauté du plongeoir avant qu'on remplisse la piscine.",
    "Même un pigeon aurait contourné cette construction.",
    "On dirait un orchestre où chacun a reçu une partition différente.",
    "Ta phrase vient de sonner chez le voisin.",
    "C'est un sandwich avec le pain au milieu.",
    "Tu as garé le verbe en double file.",
    // Vieux prof théâtral
    "Trente ans de métier, et c'est toi qui m'achèves.",
    "Qu'on m'apporte un café. Un grand. Et une chaise.",
    "J'ai enseigné sous la pluie, sans craie, sans tableau. Jamais je n'ai entendu ça.",
    "Je pose mes lunettes. Je les remets. Non, c'est toujours faux.",
    "La grammaire est en deuil. Les obsèques auront lieu dans la phrase suivante.",
    "Silence dans la salle. Même les chaises ont grincé.",
    "Un jour, on étudiera cette phrase. Pas pour les bonnes raisons.",
    "Mon propre professeur vient de se retourner dans son fauteuil.",
    "J'ai consacré ma vie à {lalangue}. Et voilà le remerciement.",
    "Qu'ai-je fait pour mériter cette syntaxe ?",
    "Je sens que je vais prendre une retraite anticipée. Là. Maintenant.",
    "Rideau. Entracte. On reprend la scène depuis le début.",
    "Le souffleur a quitté le théâtre.",
    "Acte un, scène un : l'élève parle. Acte un, scène deux : le prof pleure.",
    "Je vais accrocher cette phrase au mur, en guise d'avertissement.",
    "Mes ancêtres t'entendent. Ils ont baissé les yeux.",
    "On m'avait prévenu. Je n'ai pas voulu y croire.",
    "Il y a des silences qui valent mieux qu'un long discours. Celui-ci, par exemple.",
    // Faux compliments
    "Magnifique. Personne n'avait encore raté une phrase avec autant de style.",
    "Quelle confiance ! Dommage que la grammaire n'ait pas suivi.",
    "Félicitations, tu viens de créer un dialecte.",
    "C'est très original. {lalangue} ne s'en remettra pas.",
    "Bravo, tu as évité presque toutes les bonnes réponses.",
    "Quel talent : une seule phrase, et tant de choses à dire dessus.",
    "Tu progresses. L'erreur est beaucoup mieux articulée qu'avant.",
    "J'admire. Se tromper avec cette régularité, ça se travaille.",
    "Superbe. On dirait presque une phrase.",
    "Belle prise de risque. Le risque a gagné.",
    "Rien à dire sur l'enthousiasme. Sur le reste, j'ai une liste.",
    "Tu as un vrai don. Je cherche encore pour quoi.",
    "Excellent choix de mots. Pour une autre phrase.",
    "Très créatif. La grammaire, elle, préfère les classiques.",
    "Impressionnant. Même mes exemples de fautes sont moins réussis.",
    "Quelle aisance dans l'erreur, c'en est presque élégant.",
  ],
  conjugaison: [
    "Ton verbe s'est trompé de siècle.",
    "Tu voyages dans le temps, mais sans ceinture.",
    "Le passé, le présent, le futur : tu as tiré au sort ?",
    "Ce verbe n'a rien demandé, et tu l'as mis au mauvais temps.",
    "Il y a un temps pour tout. Là, c'était pas celui-là.",
    "« {mot} »… Le verbe a démissionné.",
    "Ta conjugaison a pris un train, mais dans l'autre sens.",
    "Le verbe t'attendait à la gare. Toi, tu cherchais l'aéroport.",
    "On dirait une montre qui donne l'heure d'hier.",
    "Félicitations, tu viens de conjuguer au conditionnel du n'importe quoi.",
    "Ce verbe a changé de personne en pleine phrase. Crise d'identité.",
    "Même une horloge cassée donne le bon temps deux fois par jour.",
    "Tu as conjugué ça à la roulette ?",
    "Le verbe voulait bien coopérer. Tu ne lui as pas laissé sa chance.",
    "J'ai vu ce verbe entrer. Je ne l'ai pas reconnu à la sortie.",
    "Ta terminaison s'est terminée trop tôt.",
    "C'est un verbe, pas une surprise-partie.",
    "Le temps passe, sauf dans ta phrase.",
    "Trente ans que je conjugue, et ce temps-là, je ne le connaissais pas.",
    "Bescherelle a appelé. Il pleurait.",
    "Belle tentative de verbe. On sent qu'il y a eu une lutte.",
    "Le verbe et le sujet ne se parlent plus. Tu fais le médiateur ?",
    "Conjuguer, c'est accorder. Toi, tu as désaccordé.",
  ],
  vocabulaire: [
    "« {mot} » ? Ce mot passait par là, et tu l'as embauché.",
    "Tu as ouvert le dictionnaire les yeux fermés.",
    "Mauvais mot, mais quelle conviction.",
    "Ce mot-là voulait dire autre chose. Il me l'a dit.",
    "Tu as commandé une pizza et tu viens de demander une chaussure.",
    "Dis ça au restaurant {aupays}, et je te souhaite bon courage pour l'assiette.",
    "Ce mot vit dans une autre phrase. Ramène-le chez lui.",
    "Le bon mot était juste à côté. Il t'a fait signe.",
    "Tu viens de remplacer le sel par du sucre.",
    "Avec ce mot, tu n'aurais pas eu un café, mais un avocat.",
    "C'est du français déguisé, ça. La moustache se décolle.",
    "Tu as mis une perruque à un mot français en espérant que ça passe.",
    "J'ai cherché ce mot partout. Même lui ne sait pas qu'il existe.",
    "Un faux ami, et tu l'as invité à dîner.",
    "« {mot} », très joli. Tu m'expliqueras ce que c'est ?",
    "Ton vocabulaire a improvisé. Il aurait dû répéter.",
    "Tu as pris le mot du rayon d'à côté.",
    "Bel effort d'invention. Je l'envoie à l'Académie, ils ont besoin de rire.",
    "Ce mot, c'est le cousin éloigné du bon. Très éloigné.",
    "Tu cherchais un marteau, tu m'as tendu une banane.",
    "Le dictionnaire a deux mille pages, et tu as trouvé la sortie de secours.",
  ],
  prononciation: [
    "Ton accent vient d'un pays qui n'existe pas encore.",
    "Même un GPS mal réglé prononce mieux ça.",
    "Tu as mâché ce mot, mais tu as oublié de l'avaler.",
    "On dirait que tu parles avec une cuillère dans la bouche. Et la soupe.",
    "J'ai reconnu le mot à sa silhouette.",
    "Ce son est tombé en chemin. Tu veux qu'on retourne le chercher ?",
    "Ta langue a pris la mauvaise sortie.",
    "Chef, ouvre la bouche, le mot est encore dedans.",
    "Là, tu parlais {lalangue} ou tu te gargarisais ?",
    "Même l'écho a répondu « pardon ? ».",
    "J'ai entendu un aspirateur qui avait des choses à dire.",
    "Tu as prononcé toutes les lettres. Surtout celles qu'il ne fallait pas.",
    "Bravo pour l'accent. On devine tout de suite que tu viens d'ailleurs, et de loin.",
    "Le mot était bon. C'est toi qui l'as bousculé.",
    "On dirait un robot qui découvre l'amour.",
    "Mes oreilles ont demandé une pause syndicale.",
    "Cette voyelle a pleuré, je l'ai entendue.",
    "Tu as avalé la moitié du mot. Il était bon, au moins ?",
    "Cent ans d'opéra, et voilà ce qu'on fait des voyelles.",
    "Un trombone dans un escalier, mais avec de la bonne volonté.",
    "Ce son existe. Chez les phoques, mais il existe.",
    "La consonne était là, bien rangée. Tu es passé dessus en camion.",
    "Tu l'as dit tellement vite que même toi, tu n'as pas entendu.",
    "Presque parfait, si on enlève le son.",
    "{aupays}, on t'aurait répondu en anglais. Par pitié.",
    "On dirait la radio entre deux stations.",
    "J'ai fermé les yeux pour mieux entendre. Mauvaise idée.",
    "Le micro a rougi.",
    "Quel relief ! On dirait une route de montagne sans rambarde.",
    "C'est un mot, pas un éternuement.",
    "Ta bouche a voulu, ta langue a dit non.",
    "Même ton téléphone aurait proposé « vouliez-vous dire… ».",
    "Splendide. Tu viens de réveiller un volcan.",
    "Mon oreille gauche a compris. La droite dépose plainte.",
  ],
  orthographe: [
    "Tu économises les lettres ? Elles sont gratuites.",
    "Tu as écrit ça avec le coude ?",
    "Les lettres y sont presque toutes. Dans le désordre, mais elles y sont.",
    "Le correcteur automatique vient de donner sa démission.",
    "Ton clavier t'en veut, ou c'est personnel ?",
    "On dirait un mot écrit dans un bus. Sur des pavés.",
    "J'ai lu ton mot à voix haute. Le chien est parti.",
    "Ton stylo a pris des libertés.",
    "« {mot} » : le mot est ressemblant, comme un portrait-robot.",
    "Belle orthographe. Pour un mot que tu viens d'inventer.",
    "Tu l'as écrit comme tu l'entends. Il faut qu'on parle de tes oreilles.",
    "Une dictée, c'est pas un concours de poésie libre.",
    "Les voyelles ont voté, et elles ne sont pas d'accord avec toi.",
    "Mot livré incomplet. Merci de contacter le service client.",
    "Encore un peu, et c'était un mot.",
    "Je l'encadre ou je le brûle ?",
  ],
  encore: [
    "Encore elle ! Cette erreur a pris un abonnement.",
    "On se connaît, cette faute et moi. On va finir par se tutoyer.",
    "Nouveau passage. Elle a sa carte de fidélité.",
    "Je l'ai corrigée tout à l'heure. Elle est revenue par la fenêtre.",
    "À ce stade, c'est plus une erreur, c'est une colocataire.",
    "Tu y tiens, à celle-là. Je devrais la déclarer aux impôts.",
    "Déjà vu. Déjà corrigé. Déjà pleuré.",
    "La même, encore. Tu fais une collection ?",
    "J'ai une impression de rediffusion.",
    "Le retour de la vengeance de la faute. Nouvelle saison.",
    "Cette erreur connaît le chemin de la maison.",
    "Tu l'as apprise par cœur, ma parole. Pas la règle, la faute.",
    "Même endroit, même faute. J'installe un panneau ?",
    "On tourne en rond, mais avec beaucoup de panache.",
    "J'ai gardé ma correction d'avant. Je la ressors, elle est encore chaude.",
    "Je vais finir par lui donner un prénom.",
  ],
  court: [
    "Quelques mots. Ménage-toi, surtout.",
    "Quel discours. J'ai à peine eu le temps de cligner des yeux.",
    "C'est une réponse ou un télégramme ?",
    "Tu paies au mot ?",
    "Développe. J'ai annulé ma soirée.",
    "J'ai connu des panneaux de signalisation plus bavards.",
    "Très bien. Maintenant, la même chose avec un verbe, un sujet et une âme.",
    "On dirait un SMS de rupture.",
    "Vas-y, lâche-toi : une phrase entière.",
    "C'est concis. C'est même vide.",
  ],
  parfait: [
    "Correct. Je suis sous le choc. Laisse-moi un instant.",
    "Rien à corriger. Je ne sais plus quoi faire de mes mains.",
    "Qui t'a soufflé ? Montre-moi tes poches.",
    "Parfait. Je n'aime pas ça, ça me met au chômage.",
    "Je cherche l'erreur depuis dix secondes. C'est vexant.",
    "Pas mal. Ne prends pas la grosse tête, elle ne passera plus la porte.",
    "Même une horloge arrêtée… non, là, c'était vraiment bien.",
    "Je retire la moitié de ce que j'ai pensé de toi.",
    "Bravo. Je l'écris dans mon journal, avec la date et l'heure.",
    "C'est juste. Je répète : c'est juste. Prévenez la presse.",
    "Tu m'as volé ma réplique méchante. Rends-la-moi.",
    "Impeccable. J'ai vérifié deux fois, par habitude.",
    "Une phrase sans faute. Il va neiger {aupays}.",
    "Voilà. Tu vois, quand tu ne fais pas exprès de me faire souffrir.",
    "Ça, c'était propre. On dirait presque que tu travailles.",
    "J'ai failli sourire. Failli.",
    "Bien. Très bien, même. Ne le répète à personne.",
    "Un sans-faute. J'ai ressorti ma chaise pour rien.",
    "Mes trente ans de métier viennent de trouver un sens.",
    "Qui es-tu, et qu'as-tu fait de mon élève ?",
    "J'avais préparé une moquerie. Quel gâchis.",
    "Là, {lalangue} et toi, vous vous êtes serré la main.",
    "Pas une faute. Je vais vérifier si le micro marche.",
    "Bon, d'accord. Celle-là, je te l'accorde.",
    "Presque agaçant tellement c'est juste.",
    "Continue comme ça et je vais devoir trouver un vrai travail.",
    "On dirait que quelqu'un a mangé un dictionnaire ce matin.",
    "C'est bien. Voilà, je l'ai dit. On passe à autre chose.",
    "Même ma grand-mère aurait hoché la tête, et elle est difficile.",
    "Rideau, applaudissements, une rose sur la scène. Une petite.",
  ],
  rate: [
    "On y est presque. Enfin, on voit la côte.",
    "Encore une fois, et cette fois avec la bouche.",
    "Je t'ai donné la réponse. Je te l'ai même lue.",
    "C'est un karaoké, chef, le texte est écrit.",
    "On la refait. J'ai toute la nuit, et toi aussi.",
    "La phrase était devant toi. Elle t'a vu passer.",
    "Même recopier, ça s'apprend. On recommence.",
    "Ma propre phrase, et je ne l'ai pas reconnue.",
    "Tu as fait une reprise très libre. Je veux l'originale.",
    "Doucement. Un mot après l'autre, ils ne vont pas se sauver.",
    "Presque. Le mot « presque » fait des heures sup aujourd'hui.",
    "Nouvelle prise. On coupe, on se recoiffe, on recommence.",
    "C'est mieux que tout à l'heure, et tout à l'heure, c'était grave.",
    "Écoute-moi encore, puis fais semblant d'être moi.",
    "J'ai entendu l'air, mais pas la chanson.",
    "Allez, on relance le moteur. Il a toussé, c'est bon signe.",
    "Tu as sauté un morceau. Je l'ai vu tomber.",
    "La prochaine sera la bonne. J'ai besoin d'y croire.",
  ],
  reussi: [
    "Ah ! Voilà. C'était si dur ?",
    "Enfin. J'allais commander à manger.",
    "Là, oui. Garde cette version et brûle l'autre.",
    "Tu vois, quand tu m'écoutes.",
    "Très bien. On efface les preuves et on continue.",
    "C'est ça. Je pleure, mais de joie cette fois.",
    "Voilà une phrase que je peux montrer à ma famille.",
    "Propre. La précédente n'a jamais existé.",
    "Oui ! Encadre-la, celle-là.",
    "Bien rattrapé. J'avais déjà mis mon manteau.",
    "Mieux. Beaucoup mieux. Je range mon mouchoir.",
    "La grammaire te pardonne. Moi, je réfléchis.",
    "Validé. On avance avant que ça change.",
    "Et dire que tout ça était caché au fond de toi.",
    "Miracle. Sobre, mais miracle quand même.",
    "Là, {aupays}, on t'offre le café.",
    "Parfait. Je savais que j'étais un génie de l'enseignement.",
    "On tient quelque chose. Lâche rien.",
  ],
};

const IMPITOYABLE: Partial<Record<Situation, string[]>> = {
  erreur: [
    "Non.", "Faux. On reprend.", "Insuffisant.", "Tu connais la règle. Applique-la.", "Je n'accepte pas cette phrase.",
    "Approximatif. Donc faux.", "Aucun natif ne dirait ça.", "Tu vas trop vite pour ton niveau.", "C'est du français traduit mot à mot.",
    "Concentre-toi. Celle-ci était facile.", "Je t'ai compris. Ça ne suffit pas.", "Cette phrase ne passe pas.",
    "On ne construit rien sur une base pareille.", "Tu devines. Arrête de deviner.", "Refusé.",
  ],
  conjugaison: ["Mauvais temps. Révise.", "Un verbe se conjugue, il ne s'improvise pas.", "La terminaison. Toujours la terminaison.", "Ce temps n'a rien à faire ici."],
  vocabulaire: ["Mauvais mot.", "Ce mot ne veut pas dire ça.", "Un faux ami. Classique, et évitable.", "Apprends-le une bonne fois."],
  prononciation: ["Inaudible pour un natif.", "Articule.", "Ce son est faux.", "Tu parles français avec des mots étrangers.", "Recommence, plus lentement.", "Ce n'est pas un détail, ça change le mot."],
  orthographe: ["Relis-toi.", "Tu écris au son. Ça ne marche pas."],
  encore: ["Deuxième fois. Ça commence à bien faire.", "Je l'ai déjà corrigée. Note-la.", "Même faute. Tu n'as pas écouté.", "Encore. On ne quittera pas cette règle."],
  court: ["Une phrase entière.", "Trop court pour être noté.", "Développe."],
  parfait: ["Correct.", "Bien. Garde ce niveau.", "Rien à redire. Pour une fois.", "Acceptable. Vraiment.", "Voilà ce que j'attends à chaque phrase."],
  rate: ["Non. Encore.", "Écoute mieux, puis répète.", "Pas encore. Recommence.", "Plus lentement. Chaque son compte."],
  reussi: ["Bien. On continue.", "Voilà.", "C'est ça. Retiens-la.", "Accepté."],
};

const NORMAL: Partial<Record<Situation, string[]>> = {
  erreur: [
    "Pas tout à fait, mais je vois l'idée.", "Aïe, petit dérapage.", "Tu y étais presque.", "La phrase est jolie, il lui manque juste d'être juste.",
    "Bien tenté !", "Oh, le piège classique. Il en a eu d'autres que toi.", "Celle-là, tout le monde la fait. Une fois.", "On rembobine un peu.",
    "C'est l'intention qui compte. Enfin, pas seulement.", "Tu m'as fait lever un sourcil.",
  ],
  prononciation: ["Ce son-là mérite un deuxième essai.", "J'ai compris, mais j'ai dû tendre l'oreille.", "Ta langue a hésité en chemin.", "Encore un petit accent de chez nous."],
  encore: ["Tiens, la revoilà, cette petite faute.", "On l'a déjà croisée, celle-là.", "Elle insiste. Nous aussi."],
  parfait: ["Très bien !", "Joli, rien à corriger.", "Ça sonne naturel.", "Nickel. On continue."],
  rate: ["Presque ! Encore une fois.", "On la refait, tranquillement.", "Tu tiens le bon bout."],
  reussi: ["Voilà, c'est ça !", "Bien mieux.", "Impeccable, on continue."],
};

const DOUX: Partial<Record<Situation, string[]>> = {
  erreur: ["C'est comme ça qu'on apprend.", "Bonne idée, on ajuste juste un petit détail.", "Se lancer, c'est le plus dur.", "On t'aurait compris, et c'est déjà beaucoup."],
  parfait: ["Bravo, c'est très bien dit.", "Superbe phrase.", "Tu progresses, ça s'entend.", "Parfait, rien à changer."],
  rate: ["Tu y es presque, réessaie calmement.", "Prends ton temps, écoute encore une fois."],
  reussi: ["Bravo, c'est exactement ça.", "Très beau progrès.", "Voilà, elle est à toi maintenant."],
};

const BANK: Record<Severity, Partial<Record<Situation, string[]>>> = { moqueur: MOQUEUR, impitoyable: IMPITOYABLE, normal: NORMAL, doux: DOUX };

const WORDS: Record<LangCode, [string, string, string]> = {
  it: ["l'italien", "de l'italien", "en Italie"], nl: ["le néerlandais", "du néerlandais", "aux Pays-Bas"],
  en: ["l'anglais", "de l'anglais", "aux États-Unis"], de: ["l'allemand", "de l'allemand", "en Allemagne"], fr: ["le français", "du français", "en France"],
};

/* ---- Mémoire des répliques déjà sorties (gardée d'une session à l'autre) ---- */
const STORE = "coach-piques";
const KEEP = 260;
let used: string[] | null = null;
function memory(): string[] {
  if (!used) {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) ?? "[]");
      used = Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
    } catch {
      used = [];
    }
  }
  return used;
}
export function remember(line: string) {
  used = [...memory().filter((x) => x !== line), line].slice(-KEEP);
  try {
    localStorage.setItem(STORE, JSON.stringify(used));
  } catch {}
}
export const recentLines = (n = 14) => memory().slice(-n);

const words = (s: string) => new Set(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z]{4,}/g) ?? []);
/** Trop proche d'une réplique déjà entendue ? */
export function tooSimilar(line: string, past = memory()): boolean {
  const a = words(line);
  if (!a.size) return past.includes(line);
  return past.some((p) => {
    const b = words(p);
    const common = [...a].filter((w) => b.has(w)).length;
    return common / Math.min(a.size, Math.max(1, b.size)) >= 0.6;
  });
}

interface Context {
  lang: LangCode;
  wrong?: string;
  right?: string;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Réplique de la réserve, jamais la même tant qu'il en reste d'autres. */
export function pickLine(severity: Severity, situation: Situation, ctx: Context): string | null {
  const own = BANK[severity][situation] ?? [];
  // les situations précises piochent aussi dans les répliques générales
  const general = ["conjugaison", "vocabulaire", "prononciation", "orthographe"].includes(situation) ? BANK[severity].erreur ?? [] : [];
  const usable = (l: string) =>
    !(ctx.lang === "en" && l.includes("en anglais")) &&
    (!l.includes("{mot}") || (!!ctx.wrong && ctx.wrong.length <= 28)) && (!l.includes("{bon}") || (!!ctx.right && ctx.right.length <= 28));
  const past = memory();
  const fresh = (list: string[]) => list.filter((l) => usable(l) && !past.includes(l));
  let pool = fresh(own);
  if (general.length && (Math.random() < 0.35 || !pool.length)) pool = fresh(general).length ? fresh(general) : pool;
  if (!pool.length) {
    // tout a servi : on reprend les plus anciennes d'abord
    const all = [...own, ...general].filter(usable).sort((a, b) => past.indexOf(a) - past.indexOf(b));
    pool = all.slice(0, Math.max(1, Math.floor(all.length / 3)));
  }
  const raw = pool[Math.floor(Math.random() * pool.length)];
  if (!raw) return null;
  remember(raw);
  const [la, dela, au] = WORDS[ctx.lang];
  return cap(raw.replaceAll("{mot}", `[[${ctx.wrong}]]`).replaceAll("{bon}", `[[${ctx.right}]]`)
    .replaceAll("{lalangue}", la).replaceAll("{delalangue}", dela).replaceAll("{aupays}", au))
    .replace(/([.!?] )(\p{Ll})/gu, (_, p, c) => p + c.toUpperCase());
}

/** Choisit entre la réplique inventée par le prof (liée à la phrase) et la réserve. */
export function choosePique(fromTeacher: string | null | undefined, severity: Severity, situation: Situation, ctx: Context): string | null {
  const own = fromTeacher?.trim();
  if (own && !tooSimilar(own) && Math.random() < 0.55) {
    remember(own);
    return own;
  }
  if (severity === "normal" && situation !== "parfait" && Math.random() < 0.35) return null;
  return pickLine(severity, situation, ctx) ?? own ?? null;
}

export const bankSize = (s: Severity) => Object.values(BANK[s]).reduce((n, l) => n + (l?.length ?? 0), 0);
