"""Traits articulatoires de l'API (IPA) et génération de conseils en français.

Chaque phonème est décrit par ses traits (lieu, mode, voisement pour les
consonnes ; aperture, antériorité, arrondissement, nasalité, longueur pour
les voyelles). Quand l'élève prononce un son à la place d'un autre, on
compare les traits pour dire précisément quoi changer dans l'articulation.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

LENGTH = "ː"
HALF_LONG = "ˑ"
NASAL = "̃"        # ◌̃
SYLLABIC = "̩"     # ◌̩
NONSYL = "̯"       # ◌̯
PALATALIZED = "ʲ"
RHOTIC = "˞"

# aperture : 0 fermée … 6 ouverte ; antériorité : 0 antérieure, 1 centrale, 2 postérieure
VOWELS: dict[str, tuple[int, int, bool]] = {
    "i": (0, 0, False), "y": (0, 0, True), "ɨ": (0, 1, False), "ʉ": (0, 1, True),
    "ɯ": (0, 2, False), "u": (0, 2, True),
    "ɪ": (1, 0, False), "ʏ": (1, 0, True), "ʊ": (1, 2, True), "ᵻ": (1, 1, False),
    "e": (2, 0, False), "ø": (2, 0, True), "ɘ": (2, 1, False), "ɵ": (2, 1, True),
    "ɤ": (2, 2, False), "o": (2, 2, True),
    "ə": (3, 1, False), "ɚ": (3, 1, False),
    "ɛ": (4, 0, False), "œ": (4, 0, True), "ɜ": (4, 1, False), "ɞ": (4, 1, True),
    "ʌ": (4, 2, False), "ɔ": (4, 2, True),
    "æ": (5, 0, False), "ɐ": (5, 1, False),
    "a": (6, 0, False), "ɶ": (6, 0, True), "ɑ": (6, 2, False), "ɒ": (6, 2, True),
}

# (voisée, lieu, mode)
CONSONANTS: dict[str, tuple[bool, str, str]] = {
    "p": (False, "bilabial", "plosive"), "b": (True, "bilabial", "plosive"),
    "t": (False, "alveolar", "plosive"), "d": (True, "alveolar", "plosive"),
    "c": (False, "palatal", "plosive"), "ɟ": (True, "palatal", "plosive"),
    "k": (False, "velar", "plosive"), "ɡ": (True, "velar", "plosive"), "g": (True, "velar", "plosive"),
    "q": (False, "uvular", "plosive"), "ʔ": (False, "glottal", "plosive"),
    "m": (True, "bilabial", "nasal"), "ɱ": (True, "labiodental", "nasal"),
    "n": (True, "alveolar", "nasal"), "ɲ": (True, "palatal", "nasal"),
    "ŋ": (True, "velar", "nasal"), "ɴ": (True, "uvular", "nasal"),
    "r": (True, "alveolar", "trill"), "ʀ": (True, "uvular", "trill"),
    "ɾ": (True, "alveolar", "tap"),
    "ɸ": (False, "bilabial", "fricative"), "β": (True, "bilabial", "fricative"),
    "f": (False, "labiodental", "fricative"), "v": (True, "labiodental", "fricative"),
    "θ": (False, "dental", "fricative"), "ð": (True, "dental", "fricative"),
    "s": (False, "alveolar", "fricative"), "z": (True, "alveolar", "fricative"),
    "ʃ": (False, "postalveolar", "fricative"), "ʒ": (True, "postalveolar", "fricative"),
    "ç": (False, "palatal", "fricative"), "ʝ": (True, "palatal", "fricative"),
    "x": (False, "velar", "fricative"), "ɣ": (True, "velar", "fricative"),
    "χ": (False, "uvular", "fricative"), "ʁ": (True, "uvular", "fricative"),
    "h": (False, "glottal", "fricative"), "ɦ": (True, "glottal", "fricative"),
    "ʋ": (True, "labiodental", "approximant"), "ɹ": (True, "alveolar", "approximant"),
    "j": (True, "palatal", "approximant"), "w": (True, "labiovelar", "approximant"),
    "ɥ": (True, "labiopalatal", "approximant"),
    "l": (True, "alveolar", "lateral"), "ɫ": (True, "alveolar", "lateral"),
    "ʎ": (True, "palatal", "lateral"),
}

AFFRICATES: dict[str, tuple[bool, str]] = {
    "ts": (False, "alveolar"), "dz": (True, "alveolar"),
    "tʃ": (False, "postalveolar"), "dʒ": (True, "postalveolar"),
    "pf": (False, "labiodental"),
}

PLACE_FR = {
    "bilabial": "avec les deux lèvres",
    "labiodental": "lèvre inférieure contre les dents du haut",
    "dental": "langue contre (ou entre) les dents",
    "alveolar": "pointe de la langue juste derrière les dents du haut",
    "postalveolar": "langue un peu plus en arrière, lèvres légèrement avancées",
    "retroflex": "pointe de la langue recourbée vers l'arrière",
    "palatal": "dos de la langue plaqué contre le palais dur",
    "labiopalatal": "lèvres arrondies et langue contre le palais",
    "velar": "arrière de la langue contre le voile du palais",
    "labiovelar": "lèvres arrondies et arrière de la langue relevé",
    "uvular": "au fond de la bouche, près de la luette",
    "glottal": "dans la gorge, au niveau de la glotte",
}
MANNER_FR = {
    "plosive": "un blocage complet de l'air puis un relâchement net",
    "nasal": "l'air qui passe par le nez",
    "trill": "un roulement (plusieurs battements de la pointe de la langue)",
    "tap": "un seul battement rapide de la pointe de la langue",
    "fricative": "un frottement continu de l'air",
    "affricate": "un blocage suivi d'un frottement (comme « t » + « ch »)",
    "approximant": "un passage de l'air sans frottement",
    "lateral": "l'air qui passe sur les côtés de la langue",
}


@dataclass(frozen=True)
class Features:
    symbol: str
    kind: str                     # "vowel" | "consonant" | "diphthong" | "unknown"
    height: Optional[int] = None
    backness: Optional[int] = None
    rounded: Optional[bool] = None
    nasal: bool = False
    long: bool = False
    voiced: Optional[bool] = None
    place: Optional[str] = None
    manner: Optional[str] = None
    geminate: bool = False
    rhotic: bool = False
    second: Optional["Features"] = None   # 2e élément d'une diphtongue


def _strip(sym: str) -> str:
    for d in (LENGTH, HALF_LONG, NASAL, SYLLABIC, NONSYL, PALATALIZED, RHOTIC, "ʰ", "ʷ"):
        sym = sym.replace(d, "")
    return sym


def features(sym: str) -> Features:
    long_ = LENGTH in sym
    nasal = NASAL in sym
    base = _strip(sym)
    if base == "ss":  # notation espeak de la double s italienne
        base, long_ = "s", True
    if base in AFFRICATES:
        v, place = AFFRICATES[base]
        return Features(sym, "consonant", voiced=v, place=place, manner="affricate", geminate=long_)
    if base in CONSONANTS:
        v, place, manner = CONSONANTS[base]
        return Features(sym, "consonant", voiced=v, place=place, manner=manner, geminate=long_, long=long_)
    vowel_chars = [c for c in base if c in VOWELS]
    if vowel_chars and len(vowel_chars) == len(base):
        h, b, r = VOWELS[vowel_chars[0]]
        f1 = Features(sym, "vowel", h, b, r, nasal=nasal, long=long_, rhotic=base == "ɚ")
        if len(vowel_chars) >= 2:
            h2, b2, r2 = VOWELS[vowel_chars[1]]
            return Features(sym, "diphthong", h, b, r, nasal, long_,
                            second=Features(vowel_chars[1], "vowel", h2, b2, r2))
        return f1
    # voyelle + r (anglais « ɑːɹ », « ɔːɹ »…) ou voyelle + l
    if vowel_chars and base[0] in VOWELS:
        h, b, r = VOWELS[base[0]]
        return Features(sym, "vowel", h, b, r, nasal=nasal, long=long_, rhotic="ɹ" in base)
    return Features(sym, "unknown")


def is_vowel(sym: str) -> bool:
    return features(sym).kind in ("vowel", "diphthong") or SYLLABIC in sym


def articulatory_distance(a: str, b: str) -> float:
    """Distance 0 (identique) … 1 (très différent), pour aligner des suites
    de phonèmes en tenant compte de la proximité des sons."""
    if a == b:
        return 0.0
    fa, fb = features(a), features(b)
    if fa.kind == "unknown" or fb.kind == "unknown":
        return 1.0
    va = fa.kind in ("vowel", "diphthong")
    vb = fb.kind in ("vowel", "diphthong")
    if va != vb:
        return 1.0
    if va:
        d = abs(fa.height - fb.height) / 6 * 0.4 + abs(fa.backness - fb.backness) / 2 * 0.3
        d += 0.15 * (fa.rounded != fb.rounded) + 0.1 * (fa.nasal != fb.nasal)
        d += 0.05 * (fa.long != fb.long) + 0.1 * (fa.kind != fb.kind)
        return min(1.0, d)
    d = 0.25 * (fa.voiced != fb.voiced) + 0.35 * (fa.place != fb.place) + 0.35 * (fa.manner != fb.manner)
    d += 0.05 * (fa.geminate != fb.geminate)
    return min(1.0, d)


def _vowel_advice(e: Features, h: Features) -> list[str]:
    tips = []
    if e.kind == "diphthong" and h.kind != "diphthong":
        tips.append(f"c'est une diphtongue : pars de /{_strip(e.symbol)[0]}/ et glisse vers /{e.second.symbol}/")
    elif h.kind == "diphthong" and e.kind != "diphthong":
        tips.append("c'est une voyelle simple : garde la bouche stable, sans glisser vers un autre son")
    if e.height is not None and h.height is not None:
        if h.height > e.height + 0.5:
            tips.append("ta voyelle est trop ouverte : ferme davantage la bouche")
        elif h.height < e.height - 0.5:
            tips.append("ta voyelle est trop fermée : ouvre davantage la bouche")
    if e.backness is not None and h.backness is not None:
        if h.backness > e.backness:
            tips.append("avance la langue vers l'avant de la bouche")
        elif h.backness < e.backness:
            tips.append("recule la langue vers l'arrière de la bouche")
    if e.rounded is not None and h.rounded is not None and e.rounded != h.rounded:
        tips.append("arrondis et avance les lèvres" if e.rounded else "n'arrondis pas les lèvres, étire-les légèrement")
    if e.nasal != h.nasal:
        tips.append("laisse passer l'air par le nez (voyelle nasale)" if e.nasal
                    else "ne nasalise pas : l'air sort uniquement par la bouche")
    if e.long != h.long:
        tips.append("allonge la voyelle" if e.long else "fais une voyelle plus brève")
    if e.rhotic and not h.rhotic:
        tips.append("colore la voyelle avec un « r » anglais (langue recourbée)")
    return tips


def _consonant_advice(e: Features, h: Features) -> list[str]:
    tips = []
    if e.voiced is not None and h.voiced is not None and e.voiced != h.voiced:
        tips.append("fais vibrer les cordes vocales (consonne sonore)" if e.voiced
                    else "sans vibration des cordes vocales (consonne sourde)")
    if e.place != h.place and e.place:
        tips.append(f"lieu d'articulation : {PLACE_FR.get(e.place, e.place)}")
    if e.manner != h.manner and e.manner:
        tips.append(f"il faut {MANNER_FR.get(e.manner, e.manner)}")
    if e.geminate and not h.geminate:
        tips.append("consonne double : tiens-la plus longtemps avant de relâcher")
    elif h.geminate and not e.geminate:
        tips.append("consonne simple : ne la prolonge pas")
    return tips


def generic_advice(expected: str, heard: Optional[str]) -> str:
    if heard is None:
        return f"Le son /{expected}/ n'a pas été prononcé."
    e, h = features(expected), features(heard)
    if e.kind == "unknown" or h.kind == "unknown":
        return f"Attendu /{expected}/, entendu plutôt /{heard}/."
    ev = e.kind in ("vowel", "diphthong")
    hv = h.kind in ("vowel", "diphthong")
    if ev and hv:
        tips = _vowel_advice(e, h)
    elif not ev and not hv:
        tips = _consonant_advice(e, h)
    else:
        tips = ["tu as remplacé une " + ("voyelle par une consonne" if ev else "consonne par une voyelle")]
    tips = tips or ["le son n'est pas assez net"]
    return f"Attendu /{expected}/, entendu plutôt /{heard}/ : " + " ; ".join(tips) + "."
