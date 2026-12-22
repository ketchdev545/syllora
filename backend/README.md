# Prononcia — évaluateur de prononciation open source

Note la prononciation d'un élève **par rapport à un natif**, en **français, anglais (US), italien, allemand et néerlandais**. Le format des résultats s'inspire d'Azure Pronunciation Assessment : précision, fluidité, complétude, prosodie, puis le détail **par mot et par phonème**, avec des conseils d'articulation **en français**.

**Aucun entraînement n'est nécessaire.** L'évaluateur assemble des modèles open source déjà entraînés :

| Brique | Rôle |
|---|---|
| **espeak-ng** (via `phonemizer`) | Donne la prononciation native attendue : phonèmes, accent tonique, liaisons. |
| **wav2vec2-lv-60-espeak-cv-ft** (Meta) | Entend les sons réellement prononcés, sans les « corriger » vers des mots connus. |
| **GOP sans alignement** (calcul CTC maison, fenêtré) | Pour chaque son, compare « bon son » contre « tous les autres sons » ou « son absent ». Environ 0,1 s par phrase sur CPU. |
| **Whisper** (`faster-whisper`, CPU int8) | Repère les mots oubliés, ajoutés ou répétés, et transcrit en conversation libre. |
| **Praat** (`parselmouth`) | Mesure la mélodie et l'intensité pour l'accent tonique, l'intonation et la monotonie. |

---

## 1. Installation (Windows ou Linux, CPU)

```bash
cd prononcia
python -m venv .venv
.venv\Scripts\activate            # Linux/Mac : source .venv/bin/activate

# torch version CPU (bien plus léger que la version GPU)
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt

# vérifie la logique (sans télécharger de modèle)
pytest -q

# télécharge les modèles (~1,8 Go, une seule fois) et vérifie tout
python scripts/telecharger_modeles.py
```

espeak-ng est fourni par le paquet `espeakng-loader`, il n'y a rien à installer à la main. Si tu préfères utiliser un espeak-ng déjà installé sur ta machine, définis `PHONEMIZER_ESPEAK_LIBRARY`.

## 2. Tester en ligne de commande

```bash
# lecture d'une phrase imposée (le mode le plus précis)
python -m prononcia moi.wav --langue it --texte "La notte è bella, ma fa freddo."

# conversation libre (Whisper transcrit, puis on évalue sur la transcription)
python -m prononcia moi.webm --langue en

# JSON complet
python -m prononcia moi.wav --langue de --texte "Ich möchte ein Buch lesen." --json
```

Exemple de sortie :

```
Italien (standard) — « La notte è bella, ma fa freddo. »
Note globale : 89.4/100  (Très bon)
 ✓ La          99.2  /l a/
 ✗ notte       49.6  /n ɔ tː e/   Mauvaise prononciation
 ✗ freddo      55.8  /f r e dː o/  Mauvaise prononciation
Conseils :
  • « notte » — Attendu /tː/, entendu /t/ : consonne double ! Bloque l'air un instant avant de relâcher…
  • « freddo » — Attendu /r/, entendu /ʁ/ : le « r » italien est roulé avec la pointe de la langue, pas le « r » de gorge français.
```

## 3. Lancer l'API

```bash
uvicorn prononcia.api:app --host 0.0.0.0 --port 8000
# documentation interactive : http://localhost:8000/docs
```

| Route | Rôle |
|---|---|
| `POST /evaluer` | Formulaire multipart : `audio` (fichier), `langue` (fr/en/it/de/nl), `texte` (optionnel ; sans texte = conversation libre). |
| `POST /phonetiser` | `texte`, `langue` : renvoie la prononciation native attendue et la syllabe accentuée, à afficher à l'élève. |
| `GET /langues` | Liste des langues prises en charge. |
| `GET /sante` | Indique si l'API tourne et si les modèles sont chargés. |

Variables d'environnement :

| Variable | Rôle | Défaut |
|---|---|---|
| `PRONONCIA_THREADS` | Nombre de cœurs CPU utilisés. | tous |
| `PRONONCIA_QUANTIZE` | `1` = modèle int8, environ 2× plus rapide, un peu moins précis. | `0` |
| `PRONONCIA_ASR` | `0` = sans Whisper. | `1` |
| `PRONONCIA_WHISPER` | Taille du modèle Whisper : `base`, `small` ou `medium`. | `small` |
| `PRONONCIA_CORS` | Origines autorisées. | `*` |
| `PRONONCIA_MODEL` | Autre modèle de phonèmes, par exemple `facebook/wav2vec2-xlsr-53-espeak-cv-ft`. | — |

### Côté appli web : enregistrement fiable (« maintenir pour parler »)

Ce code règle les problèmes d'écoute du type « l'IA me coupe » : c'est l'élève qui décide quand il a fini, et le micro est coupé pendant que le prof parle.

```ts
let rec: MediaRecorder | null = null;
let chunks: Blob[] = [];

export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  rec = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
  chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();
}

export async function stopAndEvaluate(langue: string, texte?: string) {
  if (!rec) return;
  const done = new Promise<void>((r) => (rec!.onstop = () => r()));
  rec.stop();
  await done;
  rec.stream.getTracks().forEach((t) => t.stop()); // libère le micro
  const form = new FormData();
  form.append("audio", new Blob(chunks, { type: "audio/webm" }), "audio.webm");
  form.append("langue", langue);
  if (texte) form.append("texte", texte);
  const res = await fetch("http://localhost:8000/evaluer", { method: "POST", body: form });
  return res.json(); // → result.summary_for_llm à donner au prof IA
}
```

Le champ **`summary_for_llm`** est un résumé compact en français (note, mots ratés, sons entendus, conseils). Tu le passes au LLM « prof » : il s'en sert pour corriger, piquer et relancer la conversation.

## 4. Ce qui est mesuré

### Précision (par phonème, puis par mot)

Pour chaque son attendu *p*, on calcule :

> LPR(p) = log P(phrase correcte | audio) − max<sub>q</sub> log P(phrase où p devient q, ou disparaît | audio)

Les sons *q* testés couvrent **les 5 langues**. Si tu dis un « r » de gorge français en italien, l'évaluateur le nomme précisément (/ʁ/), au lieu d'un vague « faux ».

- **LPR > 0** : c'est bien le bon son.
- **LPR < 0** : un autre son a été entendu. Il est renvoyé dans le champ `heard`, avec un conseil d'articulation.

Les conseils viennent de deux sources :

- **des conseils ciblés par langue**, pensés pour un francophone : consonnes doubles italiennes, *th* anglais, *ich-Laut* allemand, *g* néerlandais, dévoisement final, voyelles longues ou brèves… ;
- **un moteur articulatoire générique**, qui compare les traits des deux sons (lieu, mode, voisement, aperture, arrondissement, nasalité, longueur) et en déduit le geste à corriger.

La note d'un mot vaut 70 % la moyenne de ses sons + 30 % son pire son. Il est marqué *Mauvaise prononciation* sous 60.

### Complétude

Pourcentage de mots réellement prononcés. Avec Whisper, l'évaluateur détecte aussi les **répétitions**, les **hésitations** (« euh ») et les **mots ajoutés**.

### Fluidité

- **Débit d'articulation** (syllabes/s, pauses exclues), comparé à la fourchette des natifs.
- **Pauses** : une pause à la ponctuation est normale. Une pause de 0,25 s ou plus au milieu d'un groupe de mots est pénalisée (*Pause inattendue*).
- **Hésitations et répétitions.**
- **Indicateurs détaillés** : taux de phonation, et longueur moyenne des segments sans pause.

### Prosodie

- **Accent tonique** (anglais, allemand, néerlandais, italien) : pour chaque mot de 2 syllabes ou plus, on mesure la proéminence de chaque voyelle (durée, intensité, hauteur). Elle doit être maximale sur la syllabe accentuée donnée par espeak.
- **Français** : il n'y a pas d'accent de mot. On vérifie l'**allongement de la dernière syllabe** de chaque groupe rythmique.
- **Intonation finale** :
  - affirmation : la voix descend ;
  - question totale : la voix monte ;
  - question partielle : la voix descend en anglais, en allemand, en néerlandais et en italien, et peut monter ou descendre en français.
- **Monotonie** : variabilité de la mélodie, en demi-tons.
- **Rythme** (nPVI des durées vocaliques) : les langues « accentuelles » (anglais, allemand, néerlandais) alternent syllabes longues et brèves, contrairement au français et à l'italien.
- **Pauses** manquantes ou en trop à la ponctuation.

### Note globale

0,4 × précision + 0,2 × fluidité + 0,2 × complétude + 0,2 × prosodie, plafonnée si des mots manquent.

Niveaux : *Natif* (95 et plus, sans erreur), *Très bon* (85 et plus), *Correct* (70 et plus), *À travailler* (50 et plus), *Difficile à comprendre*.

## 5. Étalonnage sur des natifs (fortement recommandé)

Sans étalonnage, les notes utilisent des valeurs par défaut raisonnables. Pour obtenir de vraies notes « comme un natif », fais passer des phrases lues par des natifs. Il n'y a **aucun entraînement**, seulement des statistiques :

```bash
# avec Common Voice (dossier de la langue : validated.tsv + clips/)
python scripts/calibrer_natifs.py --langue it --common-voice D:/commonvoice/it --n 400

# ou avec ton propre dossier : audio + .txt du même nom
python scripts/calibrer_natifs.py --langue nl --dossier D:/natifs_nl
```

Compte environ 10 minutes pour 400 phrases sur CPU. Le fichier `prononcia/data/calibration/<langue>.json` est ensuite chargé automatiquement. Un son prononcé comme un natif typique vaut alors environ 95, et chaque écart-type en dessous fait chuter la note. L'étalonnage remplace aussi les normes de débit, de rythme et de mélodie par des valeurs mesurées. Bonus : il compense automatiquement les petites approximations d'espeak.

## 6. Limites connues (à lire avant de juger les notes)

- **Lecture contre conversation libre.** Le mode lecture (texte imposé) est le plus fiable. En conversation libre, la référence est la transcription Whisper, qui a tendance à « corriger » : une grosse faute peut donc passer pour un autre mot correct. La précision par phonème reste mesurée, mais la complétude n'a pas de sens dans ce mode (elle vaut `null`).
- **Accent tonique et intonation.** Ce sont des heuristiques acoustiques, fiables sur des phrases de longueur normale et moins sur des phrases de 2 ou 3 mots.
- **Bruit.** Un micro correct et une pièce calme améliorent nettement les résultats.
- **Vitesse sur CPU.** Compte environ 1 à 3 s pour une phrase de 5 s (modèle de phonèmes + Whisper small). `PRONONCIA_QUANTIZE=1` et `PRONONCIA_WHISPER=base` accélèrent.
- **Licences.** Le modèle wav2vec2 est sous Apache-2.0 et Whisper sous MIT. **espeak-ng est sous GPL-3** : sans conséquence pour un usage perso ou une API hébergée, mais à vérifier avant de distribuer le logiciel lui-même.

## 7. Structure

```
prononcia/
  g2p.py          prononciation native (espeak-ng), accent, liaisons
  acoustic.py     modèle de phonèmes wav2vec2 + correspondance du vocabulaire
  ctc.py          CTC en numpy : vraisemblance par lots, Viterbi, décodage libre
  gop.py          qualité par phonème (GOP sans alignement) + sons ajoutés
  phonetics.py    traits articulatoires IPA + conseils génériques en français
  languages.py    profils des 5 langues : normes natives + conseils ciblés
  asr.py          Whisper + alignement des mots (omis, répétés, hésitations)
  fluency.py      débit, pauses, hésitations
  prosody.py      accent tonique, intonation, monotonie, rythme
  calibration.py  conversion en notes, étalonnage natif
  assessor.py     orchestration + résultat JSON + résumé pour le LLM
  api.py          API FastAPI (évaluation, port 8000)
  voix.py         voix du prof (synthèse locale, port 8001)
scripts/          téléchargement des modèles, étalonnage natif
tests/            tests sans téléchargement de modèle (faux modèle + audio synthétique)
```

## 8. Voix du prof

`prononcia/voix.py` utilise Supertonic 3 à travers `sherpa-onnx`. Le code est sous licence MIT. Les poids du modèle ont leur propre licence, à relire sur la page du modèle (https://huggingface.co/Supertone/supertonic-3) avant de vendre un produit qui l'embarque.
