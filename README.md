# Coach de langues : un prof IA qui ne laisse rien passer

Une appli web pour apprendre **l'italien, le néerlandais, l'anglais, l'allemand ou le français** avec un prof IA exigeant (et drôle si tu le règles en « Moqueur »). Elle est construite en trois parties :

- **Site (Next.js)** : conversation, prononciation, dictée, grammaire et vocabulaire.
- **Évaluateur de prononciation (Python, sur ton PC)** : note chaque mot et chaque son « comme un natif ».
- **Groq** : le cerveau du prof (modèle `openai/gpt-oss-120b`) et la transcription de ta voix (Whisper).

Pas de base de données, pas de compte. Tes réglages restent dans ton navigateur.

---

## Installation (une seule fois)

Il te faut :

- **Node.js 20 ou plus récent** : https://nodejs.org
- **Python 3.12** : https://www.python.org/downloads/ (coche « Add python.exe to PATH »). `py` suffit, le script le trouve tout seul.
- **Une clé Groq** : https://console.groq.com/keys

Dans PowerShell, dans le dossier du projet :

```powershell
npm run setup
```

Cette commande fait tout, dans l'ordre :

1. crée `.env.local` ;
2. installe les paquets Node ;
3. trouve Python ;
4. crée un environnement Python isolé dans `backend\.venv` ;
5. installe torch (version CPU), puis le reste ;
6. télécharge le modèle de phonèmes (environ 1,3 Go) et vérifie tout.

Compte 10 à 20 minutes la première fois, selon ta connexion.

Ouvre ensuite **`.env.local`** et colle ta clé :

```
GROQ_API_KEY=gsk_...ta_clé...
```

## Lancer

```powershell
npm run dev
```

Puis ouvre **http://localhost:3000**.

`npm run dev` lance l'évaluateur (port 8000), la voix du prof (port 8001) et le site (port 3000). Ctrl+C arrête tout. Au premier démarrage, l'évaluateur met 30 à 60 s à charger son modèle : le prof « échauffe son oreille » sous son nom. En attendant, la conversation marche déjà, mais sans notes de prononciation détaillées.

## Mettre à jour depuis une version précédente

1. Arrête l'appli (Ctrl+C).
2. Dézippe par-dessus l'ancien dossier et accepte de remplacer les fichiers. Ta clé (`.env.local`) et l'environnement Python sont conservés.
3. Lance `npm run setup`, puis `npm run dev`. Seules les nouvelles voix sont téléchargées (130 Mo).

## Les 5 onglets

| Onglet | Ce qui se passe |
|---|---|
| **Parler** | Le prof lance un sujet au hasard. Chaque phrase est corrigée et expliquée en français. « Explique-moi mieux » détaille la règle avec des exemples. |
| **Prononcer** | Une phrase à lire, une note par mot et par son, le geste à corriger. |
| **Dictée** | Le prof lit, tu écris, correction mot à mot. |
| **Exercices** | QCM, trous et traductions qui ciblent tes erreurs de la session. |
| **Traduire** | Du français vers la langue apprise ou l'inverse, à l'écrit ou à la voix. |

**Poser une question en français :** dans « Parler », choisis « Question en français » puis demande par exemple « comment on dit j'ai faim ? ». Au clavier, écris directement en français.

**Micro :** appuie une fois, parle, appuie pour envoyer. Ou maintiens le bouton (ou la barre d'espace) et relâche. L'onde doit bouger quand tu parles.

**Voix du prof :** 5 voix de femme et 5 d'homme, dans les réglages. Elles sont calculées sur ton PC (moteur Supertonic 3), sans compte ni limite, et marchent dans n'importe quel navigateur. Dans une explication en français, les mots étrangers sont lus avec leur vrai accent.
Trop lent ? Mets `PRONONCIA_VOIX_QUALITE=5` dans `.env.local`. Encore plus soigné ? `12`.

**Après une erreur :** le prof explique, donne une astuce, puis te fait redire la phrase (3 essais, bouton « Passer »). Ça se coupe dans les réglages.

**Ajouter tes propres répliques :** ouvre `lib/piques.ts`. Une ligne, une réplique. Celles déjà sorties ne reviennent pas tant qu'il en reste d'autres.

## Commandes utiles

| Commande | Rôle |
|---|---|
| `npm run setup` | Installe ou répare tout (relançable sans risque). |
| `npm run setup -- --sans-modeles` | Installe sans télécharger les modèles maintenant. |
| `npm run dev` | Lance le site et l'évaluateur. |
| `npm run dev:api` | Lance seulement l'évaluateur. |
| `npm run test:api` | Lance les tests de l'évaluateur Python. |

## Problèmes fréquents

| Symptôme | Solution |
|---|---|
| « Python 3.10+ introuvable » | Installe Python 3.12 en cochant « Add to PATH », puis relance `npm run setup`. |
| « Clé Groq absente » | La clé n'est pas dans `.env.local`, ou tu n'as pas relancé `npm run dev` après l'avoir ajoutée. |
| « Le modèle … n'est plus disponible » | Groq a retiré ce modèle : remplace `GROQ_CHAT_MODEL` dans `.env.local` par un modèle de https://console.groq.com/docs/models |
| Le prof « échauffe son oreille » sans fin | Regarde les lignes `[api]` dans le terminal et envoie-les pour qu'on corrige. |
| La voix redevient robotique | Les voix locales ne tournent pas, le navigateur a pris le relais. Regarde les lignes `[voix]` du terminal et relance `npm run setup`. |
| « Le navigateur bloque le micro » | Autorise le micro dans le navigateur (icône à gauche de l'adresse). Utilise bien `localhost` et pas une adresse IP. |
| Analyse lente | Mets `PRONONCIA_QUANTIZE=1` dans `.env.local` pour un modèle allégé, environ 2× plus rapide. |

## Structure

```
app/                 pages et routes API Next.js
  api/teacher        le prof (Groq) : conversation, phrases, corrections, exercices
  api/evaluate       envoie ta voix à l'évaluateur (secours : transcription Groq seule)
  api/health         état du prof et de l'évaluateur
components/          micro, affichage des notes, les 5 onglets
lib/prompts.ts       personnalité du prof, règles, niveaux de sévérité  ← à personnaliser
backend/             évaluateur de prononciation Python (voir backend/README.md)
scripts/             setup.mjs (installation) et dev.mjs (lancement)
```

Pour rendre l'évaluateur encore plus juste, étalonne-le sur des enregistrements de natifs (Common Voice). Toutes les explications sont dans `backend/README.md`, section 5.
