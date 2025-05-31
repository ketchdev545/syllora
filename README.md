# Lucia · cours de langues à l'oral

Néerlandais, italien, anglais. Lucia est une professeure IA qui parle avec toi : elle explique en français, lit les phrases à voix haute, **t'écoute pendant que tu répètes**, et **t'interrompt dès qu'un mot accroche** pour te le faire redire.

Aucun compte, aucune base de données : chaque session repart de zéro.

## Démarrage

1. Crée une clé API gratuite sur https://console.groq.com/keys (pas de carte bancaire).
2. Installe et configure :

```bash
npm install
cp .env.example .env.local   # puis colle ta clé dans GROQ_API_KEY
npm run dev
```

3. Ouvre http://localhost:3000 dans **Chrome, Edge ou Safari** et autorise le micro.

Le micro ne fonctionne que sur `localhost` ou en HTTPS. Pour tester sur ton téléphone, déploie sur Vercel (HTTPS automatique) en ajoutant `GROQ_API_KEY` dans les variables d'environnement.

## Comment se passe un cours

1. Tu choisis une langue, tu touches **Commencer le cours**.
2. Lucia explique et lit une phrase, puis ouvre le micro toute seule : l'onde du bouton vibre avec ta voix.
3. Tu répètes. Les mots de la phrase se colorent en direct pendant que tu parles.
4. Si un mot est faux **et que tu as continué**, Lucia t'arrête (« Attends, attends. »), lit le mot lentement, et tu le répètes seul.
5. Mot réussi : elle te fait redire la phrase entière. Trois essais ratés : elle te donne un conseil d'articulation précis (via le modèle) puis reprend.
6. Phrase réussie : elle passe à la suite.

Tu peux à tout moment toucher le bouton pour couper Lucia et répondre, taper au clavier, toucher un mot pour l'entendre seul, ou « Poser une question à Lucia » quand elle attend une répétition.

## Comment ça marche

| Étape | Technologie | Coût |
|---|---|---|
| Écoute en direct pendant une répétition | Reconnaissance vocale du navigateur (`SpeechRecognition`), comparaison locale mot à mot dans `app/lib/compare.ts` | gratuit |
| Voix vers texte (conversation libre) | Whisper (`whisper-large-v3-turbo`) via l'API Groq, `app/api/transcribe/route.ts` | gratuit, avec quotas |
| Professeure | Llama (`llama-3.3-70b-versatile`) via l'API Groq, `app/api/chat/route.ts` | gratuit, avec quotas |
| Texte vers voix | `speechSynthesis` du navigateur (voix féminine privilégiée quand elle existe) | gratuit |

La clé API reste côté serveur. Les interruptions, les reprises de mot et la vérification des répétitions se font **dans le navigateur, sans appel API** : c'est ce qui les rend instantanées.

## Réglages (icône ⋯)

- Langue du cours (recommence la session)
- Lucia peut m'interrompre en direct
- Écoute automatique (le micro s'ouvre quand elle a fini de parler)
- Lucia lit les explications en français

## Limites à connaître

- **Les interruptions en direct demandent Chrome, Edge ou Safari.** Sur Firefox, Lucia corrige après chaque phrase au lieu d'interrompre.
- **Sur iPhone / Safari**, la reconnaissance en direct fonctionne mais l'onde est simulée pendant les répétitions (le micro est occupé par la reconnaissance). Si l'écoute automatique est refusée par Safari, touche le bouton.
- **La correction de prononciation reste approximative.** Le navigateur transcrit ce qu'il comprend et corrige souvent une mauvaise articulation sans le dire. Lucia repère les mots clairement faux, pas les nuances. Pour un score phonème par phonème, il faudrait un service dédié (Azure Pronunciation Assessment).
- **Voix.** La qualité dépend des voix installées sur ton appareil. Un message t'avertit si aucune voix de la langue choisie n'est détectée.
- **Quotas gratuits.** Groq limite les requêtes par minute et par jour. En cas de dépassement, l'app affiche un message. `app/lib/rate-limit.ts` est un garde-fou simple, pas une vraie protection anti-abus.
- **Le professeur est une IA** : vérifie ce qui te paraît étrange.

## Personnaliser

- **Le comportement de Lucia** (ton, pédagogie, prononciation figurée par langue) : `app/lib/prompt.ts`.
- **Ajouter une langue** : `app/lib/languages.ts` (locales de voix et de reconnaissance, message d'accueil) et un bloc dans `app/lib/prompt.ts`.
- **Sensibilité des interruptions** : `isClose()` et `liveCheck()` dans `app/lib/compare.ts` ; `tolerance` dans `evaluate()`.
- **Style** : `app/globals.css` (variables en haut : papier, encre, rouge). Polices : Instrument Serif et Instrument Sans, installées via npm (rien n'est chargé depuis Internet).
- **Modèles** : `GROQ_CHAT_MODEL` et `GROQ_STT_MODEL` dans `.env.local`.

## Structure

```
app/
  page.tsx                  accueil, cours, écoute, interruptions, réglages
  layout.tsx, globals.css
  components/               Wave (onde qui vibre), Pron (prononciation), Icons
  lib/languages.ts          langues, voix, messages d'accueil
  lib/compare.ts            comparaison mot à mot et détection en direct
  lib/speech.ts             voix de Lucia, reconnaissance vocale
  lib/lesson.ts             types et nettoyage de la réponse du modèle
  lib/prompt.ts             prompt système de Lucia, par langue
  lib/rate-limit.ts         limiteur par IP
  api/chat/route.ts         conversation avec Lucia
  api/transcribe/route.ts   transcription audio
```
