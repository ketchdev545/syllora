"""Phonétisation native de référence (G2P) avec espeak-ng.

Transforme un texte en suite de phonèmes « comme le prononcerait un natif »,
mot par mot, en gardant l'accent tonique (ˈ) et les liaisons/assimilations
entre mots que produit espeak quand on phonétise la phrase entière.
"""
from __future__ import annotations

import os
import re
import unicodedata
from dataclasses import dataclass, field
from functools import lru_cache

from .phonetics import is_vowel

_WORD_RE = re.compile(r"[^\W_]+(?:['’\-][^\W_]+)*", re.UNICODE)
_PUNCT_AFTER_RE = re.compile(r"^\s*([,;:.!?…]+)")


def _setup_espeak() -> None:
    """Utilise espeak-ng installé sur le système, sinon la version embarquée
    par le paquet pip ``espeakng-loader`` (pratique sous Windows)."""
    if os.environ.get("PHONEMIZER_ESPEAK_LIBRARY"):
        return
    try:
        import espeakng_loader  # type: ignore
        from phonemizer.backend.espeak.wrapper import EspeakWrapper

        EspeakWrapper.set_library(espeakng_loader.get_library_path())
        os.environ.setdefault("ESPEAK_DATA_PATH", espeakng_loader.get_data_path())
        if hasattr(EspeakWrapper, "set_data_path"):
            EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
    except ImportError:
        pass  # on compte sur un espeak-ng installé sur le système


@dataclass
class Phone:
    ipa: str                 # phonème espeak (ex. "tː", "ɑ̃", "aɪ")
    word_index: int
    stressed: bool = False   # accent tonique primaire
    secondary: bool = False  # accent secondaire
    vowel: bool = False


@dataclass
class Word:
    text: str
    index: int
    phones: list[Phone] = field(default_factory=list)
    punct_after: str = ""    # ponctuation qui suit le mot (pause attendue)

    @property
    def ipa(self) -> str:
        return " ".join(p.ipa for p in self.phones)


def tokenize_words(text: str) -> list[tuple[str, str]]:
    """Découpe le texte en (mot, ponctuation_qui_suit)."""
    out: list[tuple[str, str]] = []
    matches = list(_WORD_RE.finditer(text))
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        tail = text[m.end():end]
        pm = _PUNCT_AFTER_RE.match(tail)
        out.append((m.group(0), pm.group(1) if pm else ""))
    return out


def normalize_word(w: str) -> str:
    w = unicodedata.normalize("NFKC", w).lower().replace("’", "'")
    return w


@lru_cache(maxsize=8)
def _backend(voice: str, stress: bool):
    _setup_espeak()
    from phonemizer.backend import EspeakBackend

    return EspeakBackend(
        voice,
        with_stress=stress,
        preserve_punctuation=False,
        language_switch="remove-flags",
    )


def _split_phones(espeak_word: str) -> list[tuple[str, bool, bool]]:
    """'n ˈɔ tː e' -> [('n',F,F), ('ɔ',T,F), ('tː',F,F), ('e',F,F)]"""
    res = []
    pending_primary = pending_secondary = False
    for tok in espeak_word.split():
        primary = "ˈ" in tok
        secondary = "ˌ" in tok
        tok = tok.replace("ˈ", "").replace("ˌ", "").replace("-", "").strip()
        if not tok:
            pending_primary |= primary
            pending_secondary |= secondary
            continue
        res.append((tok, primary or pending_primary, secondary or pending_secondary))
        pending_primary = pending_secondary = False
    # espeak place parfois l'accent sur la consonne d'attaque : on le reporte
    # sur la voyelle suivante du même mot.
    fixed = []
    carry_p = carry_s = False
    for tok, p, s in res:
        p, s = p or carry_p, s or carry_s
        if (p or s) and not is_vowel(tok):
            carry_p, carry_s = p, s
            fixed.append((tok, False, False))
        else:
            carry_p = carry_s = False
            fixed.append((tok, p, s))
    return fixed


def _phonemize(voice: str, chunks: list[str]) -> list[str]:
    from phonemizer.separator import Separator

    return _backend(voice, True).phonemize(
        chunks, separator=Separator(phone=" ", word=" | "), strip=True, njobs=1
    )


def phonemize_text(text: str, espeak_voice: str) -> list[Word]:
    """Phonétise la phrase entière (liaisons, enchaînements) puis rattache
    chaque groupe de phonèmes à son mot. Repli mot par mot si espeak a
    découpé autrement (nombres, sigles…)."""
    pairs = tokenize_words(text)
    if not pairs:
        return []
    words = [Word(text=w, index=i, punct_after=p) for i, (w, p) in enumerate(pairs)]

    sentence = " ".join(w for w, _ in pairs)
    espeak_words = [x.strip() for x in _phonemize(espeak_voice, [sentence])[0].split("|")]
    espeak_words = [x for x in espeak_words if x]

    if len(espeak_words) == len(words):
        groups = espeak_words
    else:
        groups = []
        per_word = _phonemize(espeak_voice, [w for w, _ in pairs])
        for g in per_word:
            groups.append(" ".join(x.strip() for x in g.split("|") if x.strip()))

    for w, g in zip(words, groups):
        for tok, p, s in _split_phones(g):
            w.phones.append(Phone(ipa=tok, word_index=w.index, stressed=p, secondary=s, vowel=is_vowel(tok)))
    return words
