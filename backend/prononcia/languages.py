"""Profils de langue : voix espeak, normes des natifs et conseils ciblés.

Les normes (débit, rythme) sont des valeurs de départ tirées de la
littérature sur la parole lue. Le script d'étalonnage
(scripts/calibrer_natifs.py) les remplace par des valeurs mesurées sur de
vrais enregistrements de natifs.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from importlib import resources
from typing import Optional

from .phonetics import generic_advice


@dataclass
class LanguageProfile:
    code: str                       # code court utilisé par l'API
    name: str
    espeak_voice: str
    whisper_code: str
    lexical_stress: bool            # accent tonique de mot (pas en français)
    articulation_rate: tuple[float, float]   # syllabes/s, fourchette native (lecture)
    npvi_vowel: float               # rythme : nPVI des durées vocaliques chez les natifs
    pitch_sd_native: float = 2.8    # variabilité mélodique typique (demi-tons)
    wh_words: tuple[str, ...] = ()  # mots interrogatifs (questions partielles)
    wh_question_falls: bool = True  # question partielle → intonation descendante
    fillers: tuple[str, ...] = ()   # « euh » de la langue (pour Whisper)
    tips: dict[tuple[str, str], str] = field(default_factory=dict)
    inventory: list[str] = field(default_factory=list)

    def advice(self, expected: str, heard: Optional[str]) -> str:
        key_h = heard if heard is not None else "∅"
        for k in ((expected, key_h), (expected, "*")):
            if k in self.tips:
                base = (f"Attendu /{expected}/" + (f", entendu /{heard}/" if heard else ", son absent"))
                return f"{base} : {self.tips[k]}"
        return generic_advice(expected, heard)


# --- Conseils ciblés (pensés pour un francophone) ---------------------------

TIPS_IT = {
    ("tː", "t"): "consonne double ! Bloque l'air un instant avant de relâcher : « not-te », pas « note ».",
    ("kː", "k"): "consonne double : marque une courte tenue, « ec-co ».",
    ("pː", "p"): "consonne double : tiens le « p » avant de relâcher.",
    ("tʃː", "tʃ"): "consonne double : « fac-cia », tiens le « tch ».",
    ("dʒː", "dʒ"): "consonne double : « og-gi », tiens le « dj ».",
    ("tsː", "ts"): "consonne double : « paz-zo », tiens le « ts ».",
    ("ʎ", "*"): "« gli » : plaque le dos de la langue contre le palais, comme un « li » très mouillé (« fi-glio »).",
    ("ɲ", "*"): "« gn » : dos de la langue contre le palais, comme dans « agneau ».",
    ("r", "ʁ"): "le « r » italien est roulé avec la pointe de la langue, pas le « r » de gorge français.",
    ("r", "*"): "roule le « r » avec la pointe de la langue derrière les dents du haut.",
    ("ɾ", "ʁ"): "« r » battu : un seul coup de pointe de langue, jamais dans la gorge.",
    ("dʒ", "ʒ"): "« gi/ge » se dit « dj » (giorno = « djorno »), pas « j ».",
    ("tʃ", "ʃ"): "« ci/ce » se dit « tch » (ciao = « tchao »), pas « ch ».",
    ("ts", "s"): "le « z » italien se dit souvent « ts » (grazie = « gratsié »).",
    ("dz", "z"): "« z » sonore : « dz » (zero = « dzéro »).",
    ("u", "y"): "le « u » italien se dit « ou » (luna = « louna »).",
    ("ɛ", "e"): "« è » ouvert : ouvre plus la bouche, comme dans « fête ».",
    ("e", "ɛ"): "« é » fermé : bouche plus fermée, comme dans « été ».",
    ("ɔ", "o"): "« o » ouvert, comme dans « porte ».",
    ("o", "ɔ"): "« o » fermé, comme dans « eau ».",
    ("ʃ", "s"): "« sci/sce » se dit « ch » (pesce = « péché »).",
}

TIPS_EN = {
    ("θ", "*"): "le « th » sourd : pointe de la langue entre les dents, souffle sans voix (think).",
    ("ð", "*"): "le « th » sonore : langue entre les dents ET vibration de la gorge (this).",
    ("h", "∅"): "le « h » anglais s'expire : souffle audible avant la voyelle (house).",
    ("ɹ", "ʁ"): "le « r » anglais ne touche rien : pointe de la langue relevée et recourbée, pas de gorge.",
    ("ɹ", "*"): "« r » anglais : langue recourbée vers l'arrière sans toucher le palais.",
    ("ɪ", "iː"): "« i » court et relâché (ship), pas le « i » long de « sheep ».",
    ("iː", "ɪ"): "« ee » long et tendu (sheep), étire les lèvres.",
    ("æ", "*"): "« a » de cat : bouche très ouverte, entre « è » et « a ».",
    ("ʌ", "*"): "« u » de cup : un « a » bref et neutre, bouche détendue.",
    ("w", "v"): "« w » : lèvres arrondies comme pour « ou », sans toucher les dents.",
    ("ŋ", "n"): "« ng » : l'arrière de la langue touche le voile du palais, sans « g » audible.",
    ("ə", "*"): "syllabe inaccentuée : réduis-la à un son neutre et très bref (« euh » léger).",
    ("ɚ", "*"): "« er » américain : voyelle neutre colorée par le « r » recourbé (water).",
    ("ɜː", "*"): "« ir/ur » (bird) : voyelle centrale longue avec la langue recourbée.",
    ("oʊ", "o"): "c'est une diphtongue : « o » qui glisse vers « ou » (go).",
    ("eɪ", "e"): "c'est une diphtongue : « é » qui glisse vers « i » (day).",
    ("ʊ", "uː"): "« u » court et relâché (book), pas le « ou » long de « boot ».",
    ("uː", "ʊ"): "« oo » long et tendu (boot).",
    ("dʒ", "ʒ"): "« j » anglais = « dj » (judge).",
    ("tʃ", "ʃ"): "« ch » anglais = « tch » (church).",
}

TIPS_DE = {
    ("ç", "ʃ"): "« ich-Laut » : sourire, langue contre le palais, souffle comme un chat qui crache, sans avancer les lèvres.",
    ("ç", "*"): "« ich-Laut » : souffle sourd avec le dos de la langue contre le palais dur.",
    ("x", "ʁ"): "« ach-Laut » : frottement sourd au fond de la bouche, sans voix (Bach).",
    ("x", "k"): "« ach-Laut » : pas d'occlusion, un frottement continu (Bach, pas « Bak »).",
    ("h", "∅"): "le « h » allemand s'expire : souffle audible (Haus).",
    ("yː", "*"): "« ü » long : lèvres très arrondies, langue en avant, comme le « u » français long.",
    ("ʏ", "*"): "« ü » bref (Hütte) : plus ouvert et plus court que « ü » long.",
    ("øː", "*"): "« ö » long (schön) : comme « eu » de « deux », long.",
    ("œ", "*"): "« ö » bref (Hölle) : comme « eu » de « peur », bref.",
    ("ts", "z"): "le « z » allemand se dit « ts » (Zeit = « tsaït »).",
    ("ts", "s"): "le « z » allemand se dit « ts », avec une petite occlusion.",
    ("pf", "f"): "« pf » : ferme les lèvres pour le « p » puis enchaîne le « f ».",
    ("ʃ", "s"): "« st/sp » en début de mot se disent « cht/chp » (Stein = « chtaïn »).",
    ("t", "d"): "en fin de mot, « d » se prononce « t » (Rad = « raat ») : dévoisement final.",
    ("p", "b"): "en fin de mot, « b » se prononce « p » : dévoisement final.",
    ("k", "ɡ"): "en fin de mot, « g » se prononce « k » (Tag = « taak ») : dévoisement final.",
    ("ɐ", "*"): "« -er » final se dit comme un « a » bref et sombre (Vater = « fata »), pas « èr ».",
    ("eː", "ɛ"): "« e » long fermé (Leben) : bouche plus fermée et voyelle longue.",
    ("aɪ", "*"): "« ei » se dit « aï » (Eis = « aïs »).",
    ("ɔø", "*"): "« eu/äu » se dit « oï » (heute = « hoïte »).",
}

TIPS_NL = {
    ("x", "ʁ"): "le « g/ch » néerlandais : frottement sourd au fond de la bouche, plus en arrière et sans voix.",
    ("ɣ", "ʁ"): "le « g » néerlandais : frottement doux au fond de la bouche (goed), pas un « r ».",
    ("ɣ", "ɡ"): "le « g » néerlandais n'est jamais « g » dur : c'est un frottement (gaan).",
    ("x", "*"): "« ch/g » : frottement continu au fond de la bouche (lachen).",
    ("œy", "*"): "« ui » : pars de « eu » bouche ouverte, glisse vers un « u » arrondi (huis).",
    ("ɛɪ", "*"): "« ij/ei » : pars de « è » et glisse vers « i » (ijs).",
    ("ʌʊ", "*"): "« ou/au » : pars d'un « a » sombre et glisse vers « ou » (koud).",
    ("ʋ", "w"): "« w » néerlandais : lèvre inférieure posée légèrement contre les dents, sans arrondir.",
    ("ʋ", "v"): "« w » néerlandais : plus doux que « v », presque sans frottement.",
    ("ʏ", "*"): "« u » bref (bus) : entre « eu » et « u », bref et détendu.",
    ("y", "*"): "« uu » (buur) : comme le « u » français.",
    ("aː", "ɑ"): "« aa » long et clair (kaas), plus long et plus en avant que le « a » bref.",
    ("ɑ", "aː"): "« a » bref et sombre (kat), plus court.",
    ("eː", "*"): "« ee » (twee) : « é » long qui glisse légèrement vers « i ».",
    ("oː", "*"): "« oo » (ook) : « o » long qui glisse légèrement vers « ou ».",
    ("øː", "*"): "« eu » (deur) : comme « eu » de « deux », long.",
    ("t", "d"): "en fin de mot, « d » se prononce « t » (goed = « khout ») : dévoisement final.",
    ("h", "∅"): "le « h » se prononce : souffle audible (huis).",
    ("ə", "*"): "syllabe inaccentuée : « e » muet très bref (de, goede).",
}

TIPS_FR = {
    ("y", "u"): "« u » français : dis « i » puis arrondis fortement les lèvres sans bouger la langue.",
    ("u", "y"): "« ou » : langue en arrière, lèvres arrondies.",
    ("ʁ", "*"): "« r » français : frottement au fond de la gorge, pointe de la langue derrière les dents du bas.",
    ("ɑ̃", "*"): "« an/en » : bouche ouverte, l'air passe par le nez, sans prononcer de « n ».",
    ("ɔ̃", "*"): "« on » : lèvres arrondies, air par le nez, sans « n ».",
    ("ɛ̃", "*"): "« in/ain » : bouche étirée, air par le nez, sans « n ».",
    ("œ̃", "*"): "« un » : arrondis les lèvres, air par le nez.",
    ("ø", "*"): "« eu » fermé (deux) : lèvres arrondies, bouche peu ouverte.",
    ("œ", "*"): "« eu » ouvert (peur) : lèvres arrondies, bouche plus ouverte.",
    ("ə", "*"): "« e » muet léger et bref.",
    ("e", "ɛ"): "« é » fermé (été) : bouche moins ouverte.",
    ("ɛ", "e"): "« è » ouvert (mère) : bouche plus ouverte.",
    ("ɥ", "*"): "« ui » (nuit) : glisse rapidement de « u » à « i ».",
}


def _load_inventories() -> dict[str, list[str]]:
    try:
        txt = resources.files("prononcia.data").joinpath("inventories.json").read_text("utf-8")
        return json.loads(txt)
    except Exception:
        return {}


_INV = _load_inventories()

LANGUAGES: dict[str, LanguageProfile] = {
    "fr": LanguageProfile(
        "fr", "Français (France)", "fr-fr", "fr", lexical_stress=False,
        articulation_rate=(4.8, 6.6), npvi_vowel=43.0, pitch_sd_native=2.6,
        wh_words=("qui", "que", "quoi", "où", "quand", "comment", "pourquoi", "combien",
                  "quel", "quelle", "quels", "quelles", "lequel", "laquelle", "qu'est-ce"),
        wh_question_falls=False, fillers=("euh", "bah", "ben", "hum"),
        tips={k: v for k, v in TIPS_FR.items()}, inventory=_INV.get("fr-fr", []),
    ),
    "it": LanguageProfile(
        "it", "Italien (standard)", "it", "it", lexical_stress=True,
        articulation_rate=(5.2, 7.2), npvi_vowel=48.0, pitch_sd_native=3.0,
        wh_words=("chi", "che", "cosa", "dove", "quando", "come", "perché", "perche",
                  "quanto", "quanta", "quanti", "quante", "quale", "quali"),
        wh_question_falls=True, fillers=("ehm", "eh", "mmm", "cioè"),
        tips=TIPS_IT, inventory=_INV.get("it", []),
    ),
    "en": LanguageProfile(
        "en", "Anglais (américain)", "en-us", "en", lexical_stress=True,
        articulation_rate=(4.2, 6.2), npvi_vowel=57.0, pitch_sd_native=3.0,
        wh_words=("what", "who", "whom", "whose", "where", "when", "why", "how", "which"),
        wh_question_falls=True, fillers=("uh", "um", "er", "erm"),
        tips=TIPS_EN, inventory=_INV.get("en-us", []),
    ),
    "de": LanguageProfile(
        "de", "Allemand (Allemagne)", "de", "de", lexical_stress=True,
        articulation_rate=(4.2, 6.2), npvi_vowel=59.0, pitch_sd_native=2.7,
        wh_words=("was", "wer", "wen", "wem", "wessen", "wo", "wann", "warum", "wieso",
                  "weshalb", "wie", "welche", "welcher", "welches", "woher", "wohin"),
        wh_question_falls=True, fillers=("äh", "ähm", "hm"),
        tips=TIPS_DE, inventory=_INV.get("de", []),
    ),
    "nl": LanguageProfile(
        "nl", "Néerlandais (Pays-Bas)", "nl", "nl", lexical_stress=True,
        articulation_rate=(4.3, 6.3), npvi_vowel=55.0, pitch_sd_native=2.7,
        wh_words=("wat", "wie", "waar", "wanneer", "waarom", "hoe", "welke", "welk", "hoeveel"),
        wh_question_falls=True, fillers=("eh", "ehm", "uh"),
        tips=TIPS_NL, inventory=_INV.get("nl", []),
    ),
}

ALIASES = {"fr-fr": "fr", "it-it": "it", "en-us": "en", "en-gb": "en", "de-de": "de", "nl-nl": "nl"}


def get_language(code: str) -> LanguageProfile:
    c = code.lower().strip()
    c = ALIASES.get(c, c)
    if c not in LANGUAGES:
        raise ValueError(f"Langue non prise en charge : {code}. Langues : {', '.join(LANGUAGES)}")
    return LANGUAGES[c]
