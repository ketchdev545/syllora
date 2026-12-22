"""Prosodie : accent tonique des mots, intonation de fin de phrase, richesse
mélodique (monotonie), rythme (nPVI) et pauses à la ponctuation.

Mesures acoustiques avec Praat (parselmouth) : F0 et intensité."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

import numpy as np

from .audio import SAMPLE_RATE


@dataclass
class VowelMeasure:
    word_index: int
    ipa: str
    stressed: bool
    start: float
    end: float
    duration: float = 0.0
    intensity: float = np.nan     # dB
    f0: float = np.nan            # demi-tons (réf. 100 Hz)


@dataclass
class StressResult:
    word_index: int
    score: float
    expected_syllable: int        # 1 = première syllabe
    heard_syllable: int


@dataclass
class ProsodyResult:
    score: Optional[float]
    stress: list[StressResult] = field(default_factory=list)
    stress_score: Optional[float] = None
    final_lengthening_score: Optional[float] = None
    intonation_expected: Optional[str] = None
    intonation_heard: Optional[str] = None
    intonation_score: Optional[float] = None
    pitch_sd_semitones: Optional[float] = None
    range_score: Optional[float] = None
    monotone: bool = False
    npvi: Optional[float] = None
    rhythm_score: Optional[float] = None
    break_score: Optional[float] = None


class PitchTrack:
    def __init__(self, times: np.ndarray, st: np.ndarray, int_times: np.ndarray, db: np.ndarray):
        self.times, self.st, self.int_times, self.db = times, st, int_times, db

    @classmethod
    def from_wav(cls, wav: np.ndarray, sr: int = SAMPLE_RATE) -> "PitchTrack":
        import parselmouth

        snd = parselmouth.Sound(wav.astype(np.float64), sampling_frequency=sr)
        pitch = snd.to_pitch(time_step=0.01, pitch_floor=70.0, pitch_ceiling=500.0)
        f0 = pitch.selected_array["frequency"].astype(float)
        t = pitch.xs()
        f0[f0 <= 0] = np.nan
        if np.isfinite(f0).sum() > 5:  # nettoyage des sauts d'octave
            med = np.nanmedian(f0)
            f0[(f0 > med * 1.9) | (f0 < med * 0.55)] = np.nan
        st = 12 * np.log2(f0 / 100.0)
        inten = snd.to_intensity(minimum_pitch=70.0, time_step=0.01)
        return cls(t, st, np.asarray(inten.xs()), inten.values[0].astype(float))

    def f0_between(self, a: float, b: float) -> np.ndarray:
        m = (self.times >= a) & (self.times < b)
        v = self.st[m]
        return v[np.isfinite(v)]

    def db_between(self, a: float, b: float) -> float:
        m = (self.int_times >= a) & (self.int_times < b)
        return float(np.mean(self.db[m])) if m.any() else np.nan


def _z(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    ok = np.isfinite(x)
    out = np.zeros_like(x)
    if ok.sum() >= 2 and np.nanstd(x) > 1e-6:
        out[ok] = (x[ok] - np.nanmean(x)) / np.nanstd(x)
    return out


def measure_vowels(vowels: list[VowelMeasure], track: PitchTrack) -> None:
    for v in vowels:
        v.duration = max(0.02, min(v.end - v.start, 0.40))
        v.intensity = track.db_between(v.start, v.start + v.duration)
        f = track.f0_between(v.start, v.start + v.duration)
        v.f0 = float(np.median(f)) if f.size else np.nan


def analyze_stress(vowels: list[VowelMeasure], last_word: int) -> list[StressResult]:
    if len(vowels) < 2:
        return []
    zd = _z([v.duration for v in vowels])
    zi = _z([v.intensity for v in vowels])
    zf = _z([v.f0 for v in vowels])
    prom = 0.40 * zd + 0.35 * zi + 0.25 * zf
    # l'allongement de fin de phrase gonfle la durée du dernier mot
    for k, v in enumerate(vowels):
        if v.word_index == last_word:
            prom[k] = 0.15 * zd[k] + 0.50 * zi[k] + 0.35 * zf[k]
    out = []
    by_word: dict[int, list[int]] = {}
    for k, v in enumerate(vowels):
        by_word.setdefault(v.word_index, []).append(k)
    for w, idx in by_word.items():
        stressed = [k for k in idx if vowels[k].stressed]
        if len(idx) < 2 or len(stressed) != 1:
            continue
        s = stressed[0]
        others = [k for k in idx if k != s]
        diff = prom[s] - max(prom[k] for k in others)
        score = float(min(100.0, 200.0 / (1.0 + np.exp(-3.0 * diff))))
        heard = idx[int(np.argmax([prom[k] for k in idx]))]
        out.append(StressResult(w, score, idx.index(s) + 1, idx.index(heard) + 1))
    return out


def final_lengthening(vowels: list[VowelMeasure], group_end_words: set[int]) -> Optional[float]:
    """Français : la dernière syllabe de chaque groupe rythmique est allongée."""
    if len(vowels) < 4:
        return None
    durs = np.array([v.duration for v in vowels])
    scores = []
    for w in group_end_words:
        idx = [k for k, v in enumerate(vowels) if v.word_index == w]
        if not idx:
            continue
        last = idx[-1]
        others = np.delete(durs, last)
        ratio = durs[last] / max(np.median(others), 1e-3)
        scores.append(np.clip((ratio - 0.9) / (1.4 - 0.9), 0, 1) * 100)
    return float(np.mean(scores)) if scores else None


def classify_final_contour(track: PitchTrack, speech_end: float, span: float = 0.6) -> Optional[str]:
    f = track.f0_between(max(0.0, speech_end - span), speech_end + 0.05)
    if f.size < 8:
        return None
    q = max(2, f.size // 4)
    delta = float(np.mean(f[-q:]) - np.mean(f[:-q]))
    if delta > 1.5:
        return "montante"
    if delta < -1.0:
        return "descendante"
    return "plate"


def expected_contour(text: str, first_words: list[str], wh_words: tuple[str, ...], wh_falls: bool) -> str:
    t = text.strip()
    if t.endswith("?"):
        fw = {w.lower().replace("’", "'") for w in first_words[:2]}
        if fw & set(wh_words):
            return "descendante" if wh_falls else "libre"
        return "montante"
    return "descendante"


def contour_score(expected: str, heard: Optional[str]) -> Optional[float]:
    if heard is None:
        return None
    if expected == "libre" or expected == heard:
        return 100.0
    if heard == "plate":
        return 70.0 if expected == "descendante" else 40.0
    return 25.0


def npvi(durations: list[float]) -> Optional[float]:
    if len(durations) < 6:
        return None
    d = np.asarray(durations)
    return float(100 * np.mean(np.abs(d[1:] - d[:-1]) / ((d[1:] + d[:-1]) / 2)))


def combine(parts: dict[str, tuple[Optional[float], float]]) -> Optional[float]:
    num = den = 0.0
    for val, w in parts.values():
        if val is not None:
            num += val * w
            den += w
    return num / den if den else None
