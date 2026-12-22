"""Fluidité : débit d'articulation, pauses (attendues ou non), hésitations,
répétitions, longueur des segments sans pause."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

import numpy as np

from .audio import Interval

UNEXPECTED_PAUSE = 0.25   # s : pause hors ponctuation au-delà de laquelle on pénalise
LONG_PAUSE = 0.60
BREAK_MIN = 0.08          # s : pause minimale attendue à un point / point-virgule…
STRONG_PUNCT = set(".;:!?…")


@dataclass
class WordTiming:
    index: int
    text: str
    start: float
    end: float
    punct_after: str
    n_syllables: int
    omitted: bool = False


@dataclass
class Pause:
    after_word: int
    start: float
    end: float
    kind: str                  # "attendue" | "inattendue" | "longue"

    @property
    def duration(self) -> float:
        return self.end - self.start


@dataclass
class FluencyResult:
    score: float
    articulation_rate: Optional[float]     # syllabes/s hors pauses
    speech_rate: Optional[float]           # syllabes/s pauses comprises
    phonation_ratio: Optional[float]
    mean_length_of_run: Optional[float]    # syllabes entre deux pauses
    pauses: list[Pause] = field(default_factory=list)
    missing_breaks: list[int] = field(default_factory=list)   # mots suivis d'une ponctuation sans pause
    hesitations: int = 0
    repetitions: int = 0
    rate_score: Optional[float] = None
    rate_verdict: str = ""


def assign_pauses(words: list[WordTiming], silences: list[Interval]) -> list[Pause]:
    """Rattache chaque silence à la frontière de mots la plus proche."""
    pauses: list[Pause] = []
    spoken = [w for w in words if not w.omitted]
    if len(spoken) < 2:
        return pauses
    bounds = [(spoken[k].index, spoken[k + 1].start) for k in range(len(spoken) - 1)]
    for s in silences:
        k_best, d_best = None, 1e9
        for widx, b in bounds:
            d = abs(s.end - b)
            if d < d_best:
                k_best, d_best = widx, d
        if k_best is None or d_best > 0.30:
            continue
        w = words[k_best]
        expected = bool(w.punct_after)
        if expected:
            kind = "attendue"
        elif s.duration >= LONG_PAUSE:
            kind = "longue"
        elif s.duration >= UNEXPECTED_PAUSE:
            kind = "inattendue"
        else:
            continue  # micro-pause naturelle
        pauses.append(Pause(k_best, s.start, s.end, kind))
    return pauses


def rate_score(rate: float, lo: float, hi: float) -> tuple[float, str]:
    if rate < lo:
        sc = 100.0 * (rate / lo) ** 1.6
        verdict = "trop lent" if rate < 0.8 * lo else "un peu lent"
    elif rate > hi * 1.2:
        sc = max(55.0, 100.0 - 25.0 * (rate - hi * 1.2))
        verdict = "trop rapide (précipité)"
    else:
        sc, verdict = 100.0, "naturel"
    return float(np.clip(sc, 0, 100)), verdict


def analyze_fluency(words: list[WordTiming], silences: list[Interval], region: Interval,
                    native_rate: tuple[float, float], hesitations: int = 0,
                    repetitions: int = 0) -> FluencyResult:
    spoken = [w for w in words if not w.omitted]
    total_syll = sum(w.n_syllables for w in spoken)
    if not spoken or total_syll == 0 or region.duration <= 0:
        return FluencyResult(0.0, None, None, None, None, hesitations=hesitations, repetitions=repetitions)

    pauses = assign_pauses(words, silences)
    pause_time = sum(p.duration for p in pauses)
    phonation = max(region.duration - pause_time, 0.05)
    art_rate = total_syll / phonation
    speech_rate = total_syll / region.duration

    # longueur moyenne des segments entre deux pauses (en syllabes)
    cut = {p.after_word for p in pauses}
    runs, cur = [], 0
    for w in spoken:
        cur += w.n_syllables
        if w.index in cut:
            runs.append(cur)
            cur = 0
    runs.append(cur)
    mlr = float(np.mean([r for r in runs if r > 0])) if runs else None

    # ponctuation forte non marquée par une pause
    paused_at = {p.after_word for p in pauses}
    short_breaks = set()
    for s in silences:
        if s.duration >= BREAK_MIN:
            for w in spoken[:-1]:
                if abs(s.start - w.end) < 0.25 or (w.start <= s.start <= w.end + 0.25):
                    short_breaks.add(w.index)
    missing = [w.index for w in spoken[:-1]
               if w.punct_after and set(w.punct_after) & STRONG_PUNCT
               and w.index not in paused_at and w.index not in short_breaks]

    r_score, verdict = rate_score(art_rate, *native_rate)
    n = len(spoken)
    scale = min(1.0, 10.0 / max(n, 1)) if n > 10 else 1.0
    penalty = 0.0
    for p in pauses:
        if p.kind in ("inattendue", "longue"):
            penalty += 25.0 * min(p.duration, 1.5)
    penalty += 10.0 * hesitations + 8.0 * repetitions
    penalty *= scale if n > 10 else 1.0
    score = float(np.clip(0.5 * r_score + 50.0 - penalty, 0, 100))
    return FluencyResult(
        score=score, articulation_rate=art_rate, speech_rate=speech_rate,
        phonation_ratio=phonation / region.duration, mean_length_of_run=mlr,
        pauses=pauses, missing_breaks=missing, hesitations=hesitations,
        repetitions=repetitions, rate_score=r_score, rate_verdict=verdict,
    )
